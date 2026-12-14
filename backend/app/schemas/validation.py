"""Shared placement input and print validation schemas (docs/API.md §2, §2.7, §6)."""

from __future__ import annotations

from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
import math
import uuid

from pydantic import BaseModel, ConfigDict, field_validator

from app.schemas.artwork import SurfaceName

MIN_DIMENSION_CM = Decimal("0.01")
MAX_DIMENSION_CM = Decimal("999999.99")
TWO_DECIMALS = Decimal("0.01")


def normalize_dimension_cm(value: object, *, field_name: str) -> Decimal:
    """Round a finite physical cm dimension to 2 decimals (ROUND_HALF_UP) and validate bounds."""
    if isinstance(value, bool):
        raise ValueError(f"{field_name} must be a finite numeric value.")
    try:
        dec = Decimal(str(value))
    except (InvalidOperation, ValueError) as exc:
        raise ValueError(f"{field_name} must be a finite numeric value.") from exc

    if not dec.is_finite():
        raise ValueError(f"{field_name} must be finite (NaN and Infinity are rejected).")

    rounded = dec.quantize(TWO_DECIMALS, rounding=ROUND_HALF_UP)
    if rounded < MIN_DIMENSION_CM or rounded > MAX_DIMENSION_CM:
        raise ValueError(
            f"{field_name} must be between 0.01 and 999999.99 after rounding to two decimal places."
        )
    return rounded


def normalize_rotation_deg(value: object) -> float:
    """Normalize clockwise rotation in degrees to the half-open interval [0.0, 360.0)."""
    if isinstance(value, bool):
        raise ValueError("rotation must be a finite number.")
    try:
        angle = float(value)  # type: ignore[arg-type]
    except (TypeError, ValueError) as exc:
        raise ValueError("rotation must be a finite number.") from exc
    if not math.isfinite(angle):
        raise ValueError("rotation must be finite.")
    normalized = ((angle % 360.0) + 360.0) % 360.0
    if normalized == 0.0 or normalized >= 360.0:
        return 0.0
    return normalized


class SurfacePlacementInput(BaseModel):
    """Canonical placement input shared by PUT /projects/{id} and POST /projects/{id}/validate."""

    model_config = ConfigDict(extra="forbid")

    artwork_id: uuid.UUID
    position_x: float
    position_y: float
    width_cm: Decimal
    height_cm: Decimal
    rotation: float
    locked: bool

    @field_validator("position_x", "position_y", mode="before")
    @classmethod
    def validate_finite_coord(cls, value: object) -> float:
        if isinstance(value, bool):
            raise ValueError("Coordinate must be a finite float.")
        try:
            coord = float(value)  # type: ignore[arg-type]
        except (TypeError, ValueError) as exc:
            raise ValueError("Coordinate must be a finite float.") from exc
        if not math.isfinite(coord):
            raise ValueError("Coordinate must be finite (NaN and Infinity are rejected).")
        return coord

    @field_validator("width_cm", mode="before")
    @classmethod
    def validate_width_cm(cls, value: object) -> Decimal:
        return normalize_dimension_cm(value, field_name="width_cm")

    @field_validator("height_cm", mode="before")
    @classmethod
    def validate_height_cm(cls, value: object) -> Decimal:
        return normalize_dimension_cm(value, field_name="height_cm")

    @field_validator("rotation", mode="before")
    @classmethod
    def validate_rotation(cls, value: object) -> float:
        return normalize_rotation_deg(value)


class SurfacesMapInput(BaseModel):
    """Explicit four-surface placement map; all four keys are required to prevent accidental erasure."""

    model_config = ConfigDict(extra="forbid")

    front: SurfacePlacementInput | None
    back: SurfacePlacementInput | None
    left_sleeve: SurfacePlacementInput | None
    right_sleeve: SurfacePlacementInput | None

    def as_dict(self) -> dict[SurfaceName, SurfacePlacementInput | None]:
        return {
            "front": self.front,
            "back": self.back,
            "left_sleeve": self.left_sleeve,
            "right_sleeve": self.right_sleeve,
        }


class ProjectValidateRequest(BaseModel):
    """Optional override payload for POST /api/v1/projects/{project_id}/validate."""

    model_config = ConfigDict(extra="forbid")

    garment_id: uuid.UUID | None = None
    surfaces: SurfacesMapInput | None = None


class ReferenceOffsetsCm(BaseModel):
    """Physical placement offsets relative to the surface garment reference point (size M)."""

    reference_name: str
    reference_label: str
    top_from_reference_cm: float
    center_from_reference_cm: float
    horizontal_from_center_cm: float


class SurfaceValidationResult(BaseModel):
    """Authoritative per-surface DPI, boundary, and offset validation output."""

    artwork_id: uuid.UUID
    width_px: int
    height_px: int
    width_cm: float
    height_cm: float
    rotation: float
    horizontal_dpi: float
    vertical_dpi: float
    effective_dpi: float
    low_resolution_warning: bool | None
    out_of_bounds_percentage: float | None
    reference_offsets_cm: ReferenceOffsetsCm | None
    warnings: list[str]


class ProjectValidationSurfacesResponse(BaseModel):
    """Explicit four-surface validation map."""

    front: SurfaceValidationResult | None = None
    back: SurfaceValidationResult | None = None
    left_sleeve: SurfaceValidationResult | None = None
    right_sleeve: SurfaceValidationResult | None = None


class ProjectValidationResponse(BaseModel):
    """Response schema for POST /api/v1/projects/{project_id}/validate (docs/API.md §2.7)."""

    project_id: uuid.UUID
    garment_id: uuid.UUID
    calibration_version: int
    calibration_available: bool
    surfaces: ProjectValidationSurfacesResponse
