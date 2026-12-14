"""Authoritative server-side print quality, DPI, and rotated boundary validation (API.md §6)."""

from __future__ import annotations

from decimal import Decimal, ROUND_HALF_UP
import math
from typing import Any
import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.errors import AppError
from app.models import Artwork, Garment, Project
from app.schemas.artwork import SurfaceName
from app.schemas.validation import (
    ProjectValidateRequest,
    ProjectValidationResponse,
    ProjectValidationSurfacesResponse,
    ReferenceOffsetsCm,
    SurfacePlacementInput,
    SurfaceValidationResult,
    TWO_DECIMALS,
    normalize_dimension_cm,
    normalize_rotation_deg,
)

CM_PER_INCH = Decimal("2.54")
SURFACE_ORDER: tuple[SurfaceName, ...] = ("front", "back", "left_sleeve", "right_sleeve")


def round_half_up_2(value: float | Decimal) -> float:
    """Round a finite number to 2 decimal places using ROUND_HALF_UP."""
    dec = value if isinstance(value, Decimal) else Decimal(str(value))
    return float(dec.quantize(TWO_DECIMALS, rounding=ROUND_HALF_UP))


def _clip_polygon_half_plane(
    polygon: list[tuple[float, float]],
    is_inside,
    intersect,
) -> list[tuple[float, float]]:
    if not polygon:
        return []
    output: list[tuple[float, float]] = []
    prev = polygon[-1]
    prev_inside = is_inside(prev)
    for curr in polygon:
        curr_inside = is_inside(curr)
        if curr_inside:
            if not prev_inside:
                output.append(intersect(prev, curr))
            output.append(curr)
        elif prev_inside:
            output.append(intersect(prev, curr))
        prev = curr
        prev_inside = curr_inside
    return output


def _polygon_area(polygon: list[tuple[float, float]]) -> float:
    if len(polygon) < 3:
        return 0.0
    acc = 0.0
    for i, (x1, y1) in enumerate(polygon):
        x2, y2 = polygon[(i + 1) % len(polygon)]
        acc += (x1 * y2) - (x2 * y1)
    return abs(acc) * 0.5


def rotated_rect_corners_cm(
    *,
    center_x_cm: float,
    center_y_cm: float,
    width_cm: float,
    height_cm: float,
    rotation_deg: float,
) -> list[tuple[float, float]]:
    """Compute the 4 corners of a clockwise-rotated rectangle in top-left (+x right, +y down) cm space."""
    rad = math.radians(rotation_deg)
    cos_t = math.cos(rad)
    sin_t = math.sin(rad)
    hw = width_cm * 0.5
    hh = height_cm * 0.5

    local_corners = [(-hw, -hh), (hw, -hh), (hw, hh), (-hw, hh)]
    return [
        (
            center_x_cm + (lx * cos_t - ly * sin_t),
            center_y_cm + (lx * sin_t + ly * cos_t),
        )
        for lx, ly in local_corners
    ]


def compute_rotated_out_of_bounds_percentage(
    *,
    position_x: float,
    position_y: float,
    width_cm: float,
    height_cm: float,
    rotation_deg: float,
    printable_width_cm: float,
    printable_height_cm: float,
) -> tuple[float, float]:
    """Compute exact percentage of rotated artwork outside [0, printable_w] x [0, printable_h]
    and the topmost rotated edge Y coordinate in cm.
    """
    center_x_cm = position_x * printable_width_cm
    center_y_cm = position_y * printable_height_cm
    corners = rotated_rect_corners_cm(
        center_x_cm=center_x_cm,
        center_y_cm=center_y_cm,
        width_cm=width_cm,
        height_cm=height_cm,
        rotation_deg=rotation_deg,
    )
    min_y_cm = min(pt[1] for pt in corners)

    poly = list(corners)
    # Clip x >= 0
    poly = _clip_polygon_half_plane(
        poly,
        lambda p: p[0] >= 0.0,
        lambda a, b: (
            0.0,
            a[1] + (b[1] - a[1]) * ((0.0 - a[0]) / (b[0] - a[0])),
        ),
    )
    # Clip x <= printable_width_cm
    poly = _clip_polygon_half_plane(
        poly,
        lambda p: p[0] <= printable_width_cm,
        lambda a, b: (
            printable_width_cm,
            a[1] + (b[1] - a[1]) * ((printable_width_cm - a[0]) / (b[0] - a[0])),
        ),
    )
    # Clip y >= 0
    poly = _clip_polygon_half_plane(
        poly,
        lambda p: p[1] >= 0.0,
        lambda a, b: (
            a[0] + (b[0] - a[0]) * ((0.0 - a[1]) / (b[1] - a[1])),
            0.0,
        ),
    )
    # Clip y <= printable_height_cm
    poly = _clip_polygon_half_plane(
        poly,
        lambda p: p[1] <= printable_height_cm,
        lambda a, b: (
            a[0] + (b[0] - a[0]) * ((printable_height_cm - a[1]) / (b[1] - a[1])),
            printable_height_cm,
        ),
    )

    total_area = width_cm * height_cm
    if total_area <= 0.0:
        return 0.0, min_y_cm
    inside_area = _polygon_area(poly)
    outside_ratio = max(0.0, min(1.0, (total_area - inside_area) / total_area))
    # Clamp floating-point dust near 0 or 100
    pct = outside_ratio * 100.0
    if pct < 1e-6:
        pct = 0.0
    elif pct > 100.0 - 1e-6:
        pct = 100.0
    return round_half_up_2(pct), min_y_cm


def extract_surface_calibration(
    surface_config: dict[str, Any], surface: SurfaceName
) -> dict[str, Any] | None:
    """Return calibrated surface bounds dict if calibration is available, else None."""
    if surface_config.get("calibration_status") == "uncalibrated":
        return None
    surfaces = surface_config.get("surfaces")
    if not isinstance(surfaces, dict):
        return None
    entry = surfaces.get(surface)
    if not isinstance(entry, dict):
        return None
    pw = entry.get("printable_width_cm")
    ph = entry.get("printable_height_cm")
    if not isinstance(pw, (int, float)) or not isinstance(ph, (int, float)):
        return None
    if pw <= 0 or ph <= 0:
        return None
    return entry


def extract_low_dpi_threshold(surface_config: dict[str, Any]) -> Decimal | None:
    """Return configured low-resolution DPI threshold as Decimal, or None if unconfigured."""
    validation_cfg = surface_config.get("print_validation")
    if not isinstance(validation_cfg, dict):
        return None
    raw = validation_cfg.get("low_resolution_dpi_threshold")
    if isinstance(raw, bool) or not isinstance(raw, (int, float)):
        return None
    if not math.isfinite(float(raw)) or raw <= 0:
        return None
    return Decimal(str(raw))


def evaluate_surface_placement(
    *,
    artwork_id: uuid.UUID,
    width_px: int,
    height_px: int,
    position_x: float,
    position_y: float,
    width_cm: Decimal,
    height_cm: Decimal,
    rotation: float,
    surface: SurfaceName,
    surface_config: dict[str, Any],
) -> SurfaceValidationResult:
    """Authoritative pure print validation matching docs/API.md §6 and frontend selectors."""
    norm_w = normalize_dimension_cm(width_cm, field_name="width_cm")
    norm_h = normalize_dimension_cm(height_cm, field_name="height_cm")
    norm_rot = normalize_rotation_deg(rotation)

    # Unrounded DPI computed from normalized cm dimensions and authoritative pixel dimensions.
    h_dpi_unrounded = (Decimal(width_px) * CM_PER_INCH) / norm_w
    v_dpi_unrounded = (Decimal(height_px) * CM_PER_INCH) / norm_h
    eff_dpi_unrounded = min(h_dpi_unrounded, v_dpi_unrounded)

    warnings: list[str] = []

    low_dpi_threshold = extract_low_dpi_threshold(surface_config)
    low_res_warning: bool | None
    if low_dpi_threshold is None:
        low_res_warning = None
        warnings.append("DPI_THRESHOLD_UNCONFIGURED")
    else:
        # Threshold comparison MUST use unrounded effective DPI.
        low_res_warning = eff_dpi_unrounded < low_dpi_threshold
        if low_res_warning:
            warnings.append("LOW_RESOLUTION")

    cal = extract_surface_calibration(surface_config, surface)
    out_of_bounds_pct: float | None = None
    ref_offsets: ReferenceOffsetsCm | None = None

    if cal is None:
        warnings.append("CALIBRATION_UNAVAILABLE")
    else:
        printable_w = float(cal["printable_width_cm"])
        printable_h = float(cal["printable_height_cm"])
        out_of_bounds_pct, min_y_cm = compute_rotated_out_of_bounds_percentage(
            position_x=position_x,
            position_y=position_y,
            width_cm=float(norm_w),
            height_cm=float(norm_h),
            rotation_deg=norm_rot,
            printable_width_cm=printable_w,
            printable_height_cm=printable_h,
        )
        if out_of_bounds_pct > 0.0:
            warnings.append("OUT_OF_BOUNDS")

        ref = cal.get("reference_point")
        if isinstance(ref, dict):
            origin_y = float(ref.get("origin_offset_y_cm", 0.0))
            center_x = float(ref.get("center_x_cm", printable_w * 0.5))
            ref_offsets = ReferenceOffsetsCm(
                reference_name=str(ref.get("name", "reference")),
                reference_label=str(ref.get("label", "Reference Point")),
                top_from_reference_cm=round_half_up_2(origin_y + min_y_cm),
                center_from_reference_cm=round_half_up_2(
                    origin_y + (position_y * printable_h)
                ),
                horizontal_from_center_cm=round_half_up_2(
                    (position_x * printable_w) - center_x
                ),
            )

    return SurfaceValidationResult(
        artwork_id=artwork_id,
        width_px=width_px,
        height_px=height_px,
        width_cm=float(norm_w),
        height_cm=float(norm_h),
        rotation=norm_rot,
        horizontal_dpi=round_half_up_2(h_dpi_unrounded),
        vertical_dpi=round_half_up_2(v_dpi_unrounded),
        effective_dpi=round_half_up_2(eff_dpi_unrounded),
        low_resolution_warning=low_res_warning,
        out_of_bounds_percentage=out_of_bounds_pct,
        reference_offsets_cm=ref_offsets,
        warnings=warnings,
    )


class PrintValidationService:
    """Validates persisted or unsaved project placements without modifying database state."""

    def __init__(self, db: Session) -> None:
        self._db = db

    def validate_project(
        self,
        project_id: uuid.UUID,
        payload: ProjectValidateRequest | None = None,
    ) -> ProjectValidationResponse:
        project = self._db.execute(
            select(Project)
            .where(Project.id == project_id)
            .options(
                selectinload(Project.garment),
                selectinload(Project.surface_designs),
                selectinload(Project.artworks),
            )
        ).scalar_one_or_none()

        if project is None:
            raise AppError(
                status_code=404,
                code="RESOURCE_NOT_FOUND",
                message="Requested project was not found.",
            )
        if project.status == "archived":
            raise AppError(
                status_code=409,
                code="PROJECT_ARCHIVED",
                message="Archived projects cannot be validated.",
            )

        target_garment = project.garment
        if payload is not None and payload.garment_id is not None:
            override_garment = self._db.get(Garment, payload.garment_id)
            if override_garment is None:
                raise AppError(
                    status_code=404,
                    code="RESOURCE_NOT_FOUND",
                    message="Specified garment calibration record was not found.",
                )
            target_garment = override_garment

        surface_config = target_garment.surface_config
        calibration_available = all(
            extract_surface_calibration(surface_config, surface) is not None
            for surface in SURFACE_ORDER
        )

        # Build surface map either from override payload or persisted surface_designs.
        placements: dict[SurfaceName, SurfacePlacementInput | None] = {
            s: None for s in SURFACE_ORDER
        }
        if payload is not None and payload.surfaces is not None:
            placements = payload.surfaces.as_dict()
        else:
            for sd in project.surface_designs:
                placements[sd.surface] = SurfacePlacementInput(  # type: ignore[index]
                    artwork_id=sd.artwork_id,
                    position_x=sd.position_x,
                    position_y=sd.position_y,
                    width_cm=sd.width_cm,
                    height_cm=sd.height_cm,
                    rotation=sd.rotation,
                    locked=sd.locked,
                )

        project_artworks: dict[uuid.UUID, Artwork] = {a.id: a for a in project.artworks}
        results: dict[str, SurfaceValidationResult | None] = {s: None for s in SURFACE_ORDER}

        for surface in SURFACE_ORDER:
            placement = placements[surface]
            if placement is None:
                continue
            artwork = project_artworks.get(placement.artwork_id)
            if artwork is None:
                other = self._db.get(Artwork, placement.artwork_id)
                if other is not None:
                    raise AppError(
                        status_code=409,
                        code="CROSS_PROJECT_ARTWORK",
                        message="Artwork does not belong to the target project.",
                    )
                raise AppError(
                    status_code=404,
                    code="RESOURCE_NOT_FOUND",
                    message="Referenced artwork was not found.",
                )

            results[surface] = evaluate_surface_placement(
                artwork_id=artwork.id,
                width_px=artwork.width_px,
                height_px=artwork.height_px,
                position_x=placement.position_x,
                position_y=placement.position_y,
                width_cm=placement.width_cm,
                height_cm=placement.height_cm,
                rotation=placement.rotation,
                surface=surface,
                surface_config=surface_config,
            )

        return ProjectValidationResponse(
            project_id=project.id,
            garment_id=target_garment.id,
            calibration_version=target_garment.calibration_version,
            calibration_available=calibration_available,
            surfaces=ProjectValidationSurfacesResponse(**results),
        )
