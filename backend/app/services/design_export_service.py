"""Design export service producing calibrated transparent print bundles or visual mockup sheets (FR12)."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal
import io
import json
import logging
import os
from pathlib import Path
import re
import tempfile
from typing import Any
import uuid
import zipfile

from PIL import Image, ImageDraw
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.models import Artwork, Garment, Project
from app.schemas.artwork import SurfaceName
from app.schemas.export import ExportDpi, ExportFormat, ProjectExportRequest
from app.schemas.validation import SurfacePlacementInput
from app.services.file_storage_service import FileStorageService
from app.services.image_processing_service import ImageProcessingService
from app.services.print_validation_service import (
    SURFACE_ORDER,
    evaluate_surface_placement,
    extract_surface_calibration,
)
from app.services.project_service import resolve_original_artwork_ids

logger = logging.getLogger(__name__)

CM_PER_INCH_FLOAT = 2.54
SURFACE_LABELS: dict[SurfaceName, str] = {
    "front": "Front",
    "back": "Back",
    "left_sleeve": "Left Sleeve",
    "right_sleeve": "Right Sleeve",
}
DEFAULT_FALLBACK_BOX_CM: dict[SurfaceName, tuple[float, float]] = {
    "front": (30.0, 40.0),
    "back": (30.0, 40.0),
    "left_sleeve": (10.0, 10.0),
    "right_sleeve": (10.0, 10.0),
}
SLUG_RE = re.compile(r"[^a-z0-9]+")


@dataclass(frozen=True, slots=True)
class ExportArtifact:
    """Temporary export artifact ready for streaming and immediate cleanup."""

    file_path: Path
    filename: str
    media_type: str
    byte_size: int


def _safe_project_slug(name: str) -> str:
    slug = SLUG_RE.sub("-", name.lower()).strip("-")
    return (slug[:48] or "tshirt-design").strip("-") or "tshirt-design"


def _ascii_bitmap_label(text_value: str, *, max_len: int = 72) -> str:
    """Normalize text for Pillow's ASCII bitmap font and clamp length to avoid visual overlap."""
    ascii_only = text_value.encode("ascii", errors="replace").decode("ascii")
    collapsed = " ".join(ascii_only.split())
    if len(collapsed) > max_len:
        return f"{collapsed[: max_len - 3]}..."
    return collapsed


def _hex_to_rgb(hex_color: str) -> tuple[int, int, int]:
    cleaned = hex_color.lstrip("#")
    return (int(cleaned[0:2], 16), int(cleaned[2:4], 16), int(cleaned[4:6], 16))


def _alpha_composite_clipped(
    canvas: Image.Image,
    overlay: Image.Image,
    dest_x: int,
    dest_y: int,
) -> None:
    """Alpha-composite an RGBA overlay onto canvas safely even when partially out-of-bounds."""
    cw, ch = canvas.size
    ow, oh = overlay.size

    src_x0 = max(0, -dest_x)
    src_y0 = max(0, -dest_y)
    src_x1 = min(ow, cw - dest_x)
    src_y1 = min(oh, ch - dest_y)

    if src_x1 <= src_x0 or src_y1 <= src_y0:
        return

    dst_x0 = max(0, dest_x)
    dst_y0 = max(0, dest_y)
    cropped = overlay.crop((src_x0, src_y0, src_x1, src_y1))
    try:
        canvas.alpha_composite(cropped, dest=(dst_x0, dst_y0))
    finally:
        cropped.close()


def _extract_surface_printable_cm(
    surface_config: dict[str, Any] | None,
    surface: SurfaceName,
) -> tuple[float, float, bool]:
    """Return `(printable_width_cm, printable_height_cm, is_calibrated)` for a surface."""
    if isinstance(surface_config, dict) and surface_config.get("calibration_status") != "uncalibrated":
        surfaces_cfg = surface_config.get("surfaces")
        if isinstance(surfaces_cfg, dict):
            cal = surfaces_cfg.get(surface)
            if isinstance(cal, dict):
                w = cal.get("printable_width_cm")
                h = cal.get("printable_height_cm")
                if isinstance(w, (int, float)) and isinstance(h, (int, float)) and w > 0 and h > 0:
                    return float(w), float(h), True
    fb_w, fb_h = DEFAULT_FALLBACK_BOX_CM[surface]
    return fb_w, fb_h, False


class DesignExportService:
    """Generates transparent calibrated print-area bundles or visual 2D mockup sheets.

    Never mutates projects, surface_designs, original uploads, or AI-processed variants.
    Never exposes internal host filesystem paths or storage_key strings.
    """

    def __init__(
        self,
        *,
        db: Session,
        storage: FileStorageService,
        image_processor: ImageProcessingService,
        settings: Settings | None = None,
    ) -> None:
        self._db = db
        self._storage = storage
        self._image_processor = image_processor
        self._settings = settings if settings is not None else get_settings()

    def _render_surface_print_canvas(
        self,
        *,
        artwork: Artwork,
        placement: SurfacePlacementInput,
        printable_w_cm: float,
        printable_h_cm: float,
        dpi: ExportDpi,
    ) -> Image.Image:
        """Render an accurately scaled, rotated, transparent RGBA print-area canvas at target DPI."""
        canvas_w = max(1, round((printable_w_cm / CM_PER_INCH_FLOAT) * dpi))
        canvas_h = max(1, round((printable_h_cm / CM_PER_INCH_FLOAT) * dpi))

        if (canvas_w * canvas_h) > self._settings.export_max_surface_pixels:
            raise AppError(
                status_code=413,
                code="EXPORT_RESOURCE_LIMIT_EXCEEDED",
                message=(
                    f"Surface export dimensions ({canvas_w}x{canvas_h} px at {dpi} DPI) "
                    f"exceed maximum allowed surface pixels ({self._settings.export_max_surface_pixels})."
                ),
            )

        canvas = Image.new("RGBA", (canvas_w, canvas_h), (0, 0, 0, 0))
        source_path = self._storage.resolve_existing_file(artwork.storage_key)
        oriented = self._image_processor.open_oriented_image(source_path)
        try:
            rgba_src = oriented.convert("RGBA") if oriented.mode != "RGBA" else oriented
            art_w_px = max(1, round((float(placement.width_cm) / CM_PER_INCH_FLOAT) * dpi))
            art_h_px = max(1, round((float(placement.height_cm) / CM_PER_INCH_FLOAT) * dpi))

            if (art_w_px * art_h_px) > self._settings.export_max_surface_pixels * 2:
                raise AppError(
                    status_code=413,
                    code="EXPORT_RESOURCE_LIMIT_EXCEEDED",
                    message=(
                        f"Placed artwork size ({art_w_px}x{art_h_px} px at {dpi} DPI) "
                        "exceeds export memory safety limits."
                    ),
                )

            resized = rgba_src.resize((art_w_px, art_h_px), Image.Resampling.LANCZOS)
            try:
                # Pillow rotates counter-clockwise; studio rotation is clockwise -> negate angle.
                if placement.rotation != 0.0:
                    rotated = resized.rotate(
                        -float(placement.rotation),
                        resample=Image.Resampling.BICUBIC,
                        expand=True,
                    )
                else:
                    rotated = resized

                try:
                    center_x = float(placement.position_x) * canvas_w
                    center_y = float(placement.position_y) * canvas_h
                    dest_x = round(center_x - rotated.width / 2.0)
                    dest_y = round(center_y - rotated.height / 2.0)
                    _alpha_composite_clipped(canvas, rotated, dest_x, dest_y)
                finally:
                    if rotated is not resized:
                        rotated.close()
            finally:
                resized.close()
                if rgba_src is not oriented:
                    rgba_src.close()
        finally:
            oriented.close()

        return canvas

    def _render_visual_mockup_sheet(
        self,
        *,
        project_name: str,
        garment_label: str,
        garment_size: str,
        calibration_status: str,
        garment_color: str,
        surface_canvases: dict[SurfaceName, Image.Image | None],
        surface_summaries: dict[SurfaceName, dict[str, Any] | None],
    ) -> bytes:
        """Render a 4-surface visual 2D mockup & specification overview sheet (PNG).

        Explicitly labeled as a visual prototype preview (distinct from calibrated print files).
        """
        sheet_w, sheet_h = 1600, 1200
        sheet = Image.new("RGB", (sheet_w, sheet_h), (15, 23, 42))
        draw = ImageDraw.Draw(sheet)
        fabric_rgb = _hex_to_rgb(garment_color)
        luminance = 0.299 * fabric_rgb[0] + 0.587 * fabric_rgb[1] + 0.114 * fabric_rgb[2]
        guide_color = (15, 23, 42) if luminance > 150 else (226, 232, 240)

        # Header band (ASCII-safe truncated labels prevent bitmap font tofu boxes or swatch overlap)
        safe_project = _ascii_bitmap_label(project_name, max_len=68)
        safe_garment = _ascii_bitmap_label(garment_label, max_len=60)
        draw.rectangle((0, 0, sheet_w, 108), fill=(2, 6, 23))
        draw.text((36, 22), f"VISUAL 2D MOCKUP SHEET - {safe_project}", fill=(248, 250, 252))
        draw.text(
            (36, 52),
            f"{safe_garment}  |  Garment Colour: {garment_color}  |  Calibration: {calibration_status}",
            fill=(148, 163, 184),
        )
        draw.text(
            (36, 78),
            "NOTE: Visual prototype preview only - NOT a calibrated commercial manufacturing print file.",
            fill=(251, 191, 36),
        )
        draw.rectangle(
            (sheet_w - 110, 26, sheet_w - 36, 82),
            fill=fabric_rgb,
            outline=(148, 163, 184),
            width=2,
        )

        # 2x2 grid for Front, Back, Left Sleeve, Right Sleeve
        panel_specs: list[tuple[SurfaceName, int, int, int, int]] = [
            ("front", 36, 130, 748, 490),
            ("back", 816, 130, 748, 490),
            ("left_sleeve", 36, 646, 748, 490),
            ("right_sleeve", 816, 646, 748, 490),
        ]

        for surface, px, py, pw, ph in panel_specs:
            draw.rounded_rectangle(
                (px, py, px + pw, py + ph),
                radius=14,
                fill=(30, 41, 59),
                outline=(71, 85, 105),
                width=2,
            )
            label = SURFACE_LABELS[surface]
            meta = surface_summaries[surface]
            header_line = (
                f"{label.upper()} - {meta['width_cm']:.2f} x {meta['height_cm']:.2f} cm | "
                f"Rot {meta['rotation']:.1f} deg | {meta['validation']['effective_dpi']:.2f} DPI"
                if meta is not None
                else f"{label.upper()} - No artwork placed"
            )
            draw.text((px + 20, py + 16), header_line, fill=(241, 245, 249))

            # Garment fabric backdrop box preserving printable box aspect ratio
            area_x, area_y, area_w, area_h = px + 24, py + 48, pw - 48, ph - 82
            draw.rounded_rectangle(
                (area_x, area_y, area_x + area_w, area_y + area_h),
                radius=10,
                fill=fabric_rgb,
                outline=(100, 116, 139),
                width=1,
            )

            canvas = surface_canvases[surface]
            if canvas is not None:
                cw, ch = canvas.size
                scale = min((area_w - 28) / cw, (area_h - 28) / ch)
                disp_w = max(1, round(cw * scale))
                disp_h = max(1, round(ch * scale))
                ox = area_x + (area_w - disp_w) // 2
                oy = area_y + (area_h - disp_h) // 2

                # Printable area outline
                draw.rectangle(
                    (ox, oy, ox + disp_w, oy + disp_h),
                    outline=guide_color,
                    width=2,
                )
                thumb = canvas.resize((disp_w, disp_h), Image.Resampling.LANCZOS)
                try:
                    sheet.paste(thumb, (ox, oy), thumb)
                finally:
                    thumb.close()
            else:
                draw.text(
                    (area_x + area_w // 2 - 55, area_y + area_h // 2 - 6),
                    "Blank Surface",
                    fill=guide_color,
                )

            if meta is not None:
                oob = meta["validation"]["out_of_bounds_percentage"]
                oob_txt = f"Out of bounds: {oob:.2f}%" if oob is not None else "Uncalibrated"
                draw.text(
                    (px + 20, py + ph - 26),
                    f"Variant: {meta['processing_type']} | Pixels: {meta['width_px']}x{meta['height_px']} | {oob_txt}",
                    fill=(148, 163, 184),
                )

        # Footer
        draw.text(
            (36, sheet_h - 34),
            f"T-Shirt Mockup Studio | Provisional Size {garment_size} Calibration | Original artworks preserved immutably.",
            fill=(148, 163, 184),
        )

        buf = io.BytesIO()
        sheet.save(buf, format="PNG")
        sheet.close()
        return buf.getvalue()

    def export_project(
        self,
        project_id: uuid.UUID,
        payload: ProjectExportRequest,
    ) -> ExportArtifact:
        """Build a deterministic export artifact in a safe temp file without mutating DB or storage."""
        project = self._db.execute(
            select(Project)
            .where(Project.id == project_id)
            .options(
                selectinload(Project.garment),
                selectinload(Project.artworks),
                selectinload(Project.surface_designs),
            )
        ).scalar_one_or_none()

        if project is None:
            raise AppError(
                status_code=404,
                code="RESOURCE_NOT_FOUND",
                message="Target project was not found.",
            )
        if project.status == "archived":
            raise AppError(
                status_code=409,
                code="PROJECT_ARCHIVED",
                message="Design export cannot be performed on an archived project.",
            )

        artworks_by_id: dict[uuid.UUID, Artwork] = {art.id: art for art in project.artworks}
        root_ids = resolve_original_artwork_ids(project.artworks)
        garment = project.garment
        if (
            payload.design is not None
            and payload.design.garment_id is not None
            and payload.design.garment_id != garment.id
        ):
            override_garment = self._db.get(Garment, payload.design.garment_id)
            if override_garment is None:
                raise AppError(
                    status_code=404,
                    code="RESOURCE_NOT_FOUND",
                    message="Specified garment calibration record was not found.",
                )
            garment = override_garment
        calibration_status = str(garment.surface_config.get("calibration_status", "uncalibrated"))

        # Resolve target design: explicit live override OR persisted project state.
        if payload.design is not None:
            garment_color = payload.design.garment_color
            placements: dict[SurfaceName, SurfacePlacementInput | None] = {
                surface: getattr(payload.design.surfaces, surface)
                for surface in SURFACE_ORDER
            }
        else:
            garment_color = project.garment_color
            persisted = {sd.surface: sd for sd in project.surface_designs}
            placements = {}
            for surface in SURFACE_ORDER:
                row = persisted.get(surface)
                placements[surface] = (
                    SurfacePlacementInput(
                        artwork_id=row.artwork_id,
                        position_x=row.position_x,
                        position_y=row.position_y,
                        width_cm=Decimal(str(row.width_cm)),
                        height_cm=Decimal(str(row.height_cm)),
                        rotation=row.rotation,
                        locked=row.locked,
                    )
                    if row is not None
                    else None
                )

        # Verify all referenced artworks exist and belong strictly to this project.
        for surface in SURFACE_ORDER:
            pl = placements[surface]
            if pl is not None and pl.artwork_id not in artworks_by_id:
                other = self._db.get(Artwork, pl.artwork_id)
                if other is not None:
                    raise AppError(
                        status_code=409,
                        code="CROSS_PROJECT_ARTWORK",
                        message=(
                            f"Artwork '{pl.artwork_id}' on surface '{surface}' "
                            "does not belong to this project."
                        ),
                    )
                raise AppError(
                    status_code=404,
                    code="RESOURCE_NOT_FOUND",
                    message=f"Referenced artwork on surface '{surface}' was not found.",
                )

        export_format: ExportFormat = payload.export_options.format
        export_dpi: ExportDpi = payload.export_options.dpi
        slug = _safe_project_slug(project.name)
        short_id = str(project.id)[:8]

        surface_canvases: dict[SurfaceName, Image.Image | None] = {
            surface: None for surface in SURFACE_ORDER
        }
        surface_summaries: dict[SurfaceName, dict[str, Any] | None] = {
            surface: None for surface in SURFACE_ORDER
        }
        exported_surface_files: dict[str, str | None] = {}

        try:
            for surface in SURFACE_ORDER:
                pl = placements[surface]
                if pl is None:
                    exported_surface_files[surface] = None
                    continue

                artwork = artworks_by_id[pl.artwork_id]
                printable_w, printable_h, surface_is_calibrated = _extract_surface_printable_cm(
                    garment.surface_config, surface
                )
                val_result = evaluate_surface_placement(
                    surface=surface,
                    artwork_id=artwork.id,
                    width_px=artwork.width_px,
                    height_px=artwork.height_px,
                    position_x=pl.position_x,
                    position_y=pl.position_y,
                    width_cm=pl.width_cm,
                    height_cm=pl.height_cm,
                    rotation=pl.rotation,
                    surface_config=garment.surface_config,
                )
                cal_available = (
                    extract_surface_calibration(garment.surface_config, surface) is not None
                )

                # For visual mockup sheets only, cap intermediate raster at 150 DPI for fast crisp rendering.
                render_dpi: ExportDpi = 150 if export_format == "mockup_sheet_png" else export_dpi
                canvas = self._render_surface_print_canvas(
                    artwork=artwork,
                    placement=pl,
                    printable_w_cm=printable_w,
                    printable_h_cm=printable_h,
                    dpi=render_dpi,
                )
                surface_canvases[surface] = canvas
                rel_member = f"surfaces/{surface}_print_{export_dpi}dpi.png"
                exported_surface_files[surface] = rel_member

                surface_summaries[surface] = {
                    "surface": surface,
                    "export_file": rel_member if export_format == "print_bundle_zip" else None,
                    "artwork_id": str(artwork.id),
                    "original_artwork_id": str(root_ids.get(artwork.id, artwork.id)),
                    "processing_type": artwork.processing_type,
                    "width_px": artwork.width_px,
                    "height_px": artwork.height_px,
                    "has_transparency": artwork.has_transparency,
                    "printable_area_cm": {"width_cm": printable_w, "height_cm": printable_h},
                    "printable_area_source": (
                        "calibrated" if surface_is_calibrated else "uncalibrated_fallback"
                    ),
                    "output_canvas_px": {"width_px": canvas.width, "height_px": canvas.height},
                    "position_x": float(pl.position_x),
                    "position_y": float(pl.position_y),
                    "width_cm": float(pl.width_cm),
                    "height_cm": float(pl.height_cm),
                    "rotation": float(pl.rotation),
                    "locked": bool(pl.locked),
                    "validation": {
                        "calibration_available": cal_available,
                        "horizontal_dpi": val_result.horizontal_dpi,
                        "vertical_dpi": val_result.vertical_dpi,
                        "effective_dpi": val_result.effective_dpi,
                        "low_resolution_warning": val_result.low_resolution_warning,
                        "out_of_bounds_percentage": val_result.out_of_bounds_percentage,
                        "reference_offsets_cm": (
                            val_result.reference_offsets_cm.model_dump()
                            if val_result.reference_offsets_cm is not None
                            else None
                        ),
                    },
                }

            mockup_png_bytes = self._render_visual_mockup_sheet(
                project_name=project.name,
                garment_label=f"{garment.name} (Size {garment.size}, Cal v{garment.calibration_version})",
                garment_size=garment.size,
                calibration_status=calibration_status,
                garment_color=garment_color,
                surface_canvases=surface_canvases,
                surface_summaries=surface_summaries,
            )

            tmp_suffix = ".zip" if export_format == "print_bundle_zip" else ".png"
            tmp_fd, tmp_name = tempfile.mkstemp(prefix="tshirt_export_", suffix=tmp_suffix)
            tmp_path = Path(tmp_name)
            fd_owned = True

            try:
                if export_format == "mockup_sheet_png":
                    if len(mockup_png_bytes) > self._settings.export_max_total_bytes:
                        raise AppError(
                            status_code=413,
                            code="EXPORT_RESOURCE_LIMIT_EXCEEDED",
                            message="Generated mockup PNG exceeds maximum allowed export size.",
                        )
                    fd_owned = False
                    with open(tmp_fd, "wb") as fh:
                        fh.write(mockup_png_bytes)
                    return ExportArtifact(
                        file_path=tmp_path,
                        filename=f"{slug}-{short_id}-visual-mockup.png",
                        media_type="image/png",
                        byte_size=len(mockup_png_bytes),
                    )

                calibration_notice = (
                    "Garment physical calibration is unavailable (status='uncalibrated'); "
                    "surface canvases use fallback prototype bounding boxes and are NOT verified "
                    "for commercial garment manufacturing."
                    if calibration_status == "uncalibrated"
                    else (
                        "Surface printable-area dimensions and reference offsets use provisional "
                        f"size {garment.size} prototype calibration and are NOT verified for commercial garment "
                        "manufacturing without physical template verification."
                    )
                )

                manifest = {
                    "export_version": "1.0",
                    "export_kind": "provisional_print_surface_pack",
                    "exported_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
                    "export_dpi": export_dpi,
                    "calibration_status": calibration_status,
                    "provisional_calibration_notice": calibration_notice,
                    "project": {
                        "id": str(project.id),
                        "name": project.name,
                        "status": project.status,
                    },
                    "garment": {
                        "garment_id": str(garment.id),
                        "name": garment.name,
                        "size": garment.size,
                        "calibration_version": garment.calibration_version,
                        "garment_color": garment_color,
                    },
                    "included_visual_mockup": "mockup_summary.png",
                    "surfaces": surface_summaries,
                }

                fd_owned = False
                with open(tmp_fd, "wb") as raw_fh:
                    with zipfile.ZipFile(
                        raw_fh, mode="w", compression=zipfile.ZIP_DEFLATED, compresslevel=6
                    ) as zf:
                        zf.writestr(
                            "manifest.json",
                            json.dumps(manifest, indent=2, ensure_ascii=False).encode("utf-8"),
                        )
                        zf.writestr("mockup_summary.png", mockup_png_bytes)
                        for surface in SURFACE_ORDER:
                            canvas = surface_canvases[surface]
                            member_name = exported_surface_files[surface]
                            if canvas is not None and member_name is not None:
                                png_buf = io.BytesIO()
                                canvas.save(
                                    png_buf,
                                    format="PNG",
                                    dpi=(export_dpi, export_dpi),
                                    optimize=False,
                                )
                                zf.writestr(member_name, png_buf.getvalue())

                byte_size = tmp_path.stat().st_size
                if byte_size > self._settings.export_max_total_bytes:
                    tmp_path.unlink(missing_ok=True)
                    raise AppError(
                        status_code=413,
                        code="EXPORT_RESOURCE_LIMIT_EXCEEDED",
                        message=(
                            f"Export bundle ({byte_size} bytes) exceeds maximum allowed export "
                            f"limit ({self._settings.export_max_total_bytes} bytes)."
                        ),
                    )
                return ExportArtifact(
                    file_path=tmp_path,
                    filename=f"{slug}-{short_id}-print-pack-{export_dpi}dpi.zip",
                    media_type="application/zip",
                    byte_size=byte_size,
                )
            except Exception:
                if fd_owned:
                    try:
                        os.close(tmp_fd)
                    except OSError:
                        pass
                tmp_path.unlink(missing_ok=True)
                raise
        finally:
            for canvas in surface_canvases.values():
                if canvas is not None:
                    canvas.close()
