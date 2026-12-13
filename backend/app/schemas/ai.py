"""Pydantic request and response schemas for AI background removal and upscaling (API.md §2.5)."""

from __future__ import annotations

from decimal import Decimal
from typing import Literal
import uuid

from pydantic import BaseModel, ConfigDict, field_validator, model_validator

from app.schemas.artwork import ArtworkMetadata, SurfaceName
from app.schemas.validation import normalize_dimension_cm

UpscaleScale = Literal[2, 4]

UPSCALE_QUALITY_NOTICE = (
    "Upscaling increases pixel resolution and recalculated effective DPI, "
    "but does not guarantee recovery of original image detail or print quality."
)


class AIOperationContext(BaseModel):
    """Correlation context echoed by AI endpoints for active-surface-independent verification."""

    project_id: uuid.UUID
    surface: SurfaceName | None = None
    source_artwork_id: uuid.UUID
    operation_id: str | None = None


class RemoveBackgroundRequest(BaseModel):
    """Request body for POST /api/v1/artworks/{artwork_id}/remove-background."""

    model_config = ConfigDict(extra="forbid")

    project_id: uuid.UUID | None = None
    surface: SurfaceName | None = None
    operation_id: str | None = None

    @field_validator("operation_id")
    @classmethod
    def normalize_operation_id(cls, value: str | None) -> str | None:
        if value is None:
            return None
        trimmed = value.strip()
        return trimmed or None


class RemoveBackgroundResponse(BaseModel):
    """Initial synchronous-mode response (201 Created) for AI background removal."""

    source_artwork: ArtworkMetadata
    result_artwork: ArtworkMetadata
    context: AIOperationContext


class UpscaleRequest(BaseModel):
    """Request body for POST /api/v1/artworks/{artwork_id}/upscale."""

    model_config = ConfigDict(extra="forbid")

    project_id: uuid.UUID | None = None
    surface: SurfaceName | None = None
    operation_id: str | None = None
    scale: UpscaleScale = 2
    physical_width_cm: Decimal | None = None
    physical_height_cm: Decimal | None = None

    @field_validator("operation_id")
    @classmethod
    def normalize_operation_id(cls, value: str | None) -> str | None:
        if value is None:
            return None
        trimmed = value.strip()
        return trimmed or None

    @field_validator("physical_width_cm", "physical_height_cm", mode="before")
    @classmethod
    def validate_physical_cm(cls, value: object, info) -> Decimal | None:
        if value is None:
            return None
        return normalize_dimension_cm(value, field_name=info.field_name or "dimension")

    @model_validator(mode="after")
    def validate_paired_physical_dimensions(self) -> UpscaleRequest:
        has_w = self.physical_width_cm is not None
        has_h = self.physical_height_cm is not None
        if has_w != has_h:
            raise ValueError(
                "physical_width_cm and physical_height_cm must both be provided together or both omitted."
            )
        return self


class DpiComparison(BaseModel):
    """Conservative effective DPI comparison before and after AI resolution enhancement."""

    before_horizontal_dpi: float
    before_vertical_dpi: float
    before_effective_dpi: float
    after_horizontal_dpi: float
    after_vertical_dpi: float
    after_effective_dpi: float


class UpscaleResponse(BaseModel):
    """Initial synchronous-mode response (201 Created) for AI resolution enhancement."""

    source_artwork: ArtworkMetadata
    result_artwork: ArtworkMetadata
    scale: UpscaleScale
    dpi_comparison: DpiComparison | None = None
    quality_notice: str = UPSCALE_QUALITY_NOTICE
    context: AIOperationContext
