"""Pydantic schemas for artwork metadata and upload correlation context (docs/API.md §2, §2.4)."""

from __future__ import annotations

from datetime import datetime
from typing import Literal
import uuid

from pydantic import BaseModel, ConfigDict

SurfaceName = Literal["front", "back", "left_sleeve", "right_sleeve"]
ProcessingType = Literal["original", "background_removed", "enhanced"]


class UploadContext(BaseModel):
    """Originating upload correlation context echoed by POST /api/v1/projects/{id}/artworks."""

    project_id: uuid.UUID
    surface: SurfaceName | None = None
    operation_id: str | None = None


class ArtworkMetadata(BaseModel):
    """Public artwork metadata contract (strictly omits storage_key and host filesystem paths)."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    project_id: uuid.UUID
    parent_artwork_id: uuid.UUID | None
    original_artwork_id: uuid.UUID
    processing_type: ProcessingType
    width_px: int
    height_px: int
    has_transparency: bool
    file_url: str
    created_at: datetime


class ArtworkUploadResponse(ArtworkMetadata):
    """Response body for POST /api/v1/projects/{project_id}/artworks (201 Created)."""

    context: UploadContext
