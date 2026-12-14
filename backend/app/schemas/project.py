"""Pydantic schemas for project creation, retrieval, and listing (docs/API.md §2.3)."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
import re
from typing import Literal
import uuid

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.artwork import ArtworkMetadata, SurfaceName
from app.schemas.validation import SurfacesMapInput

ProjectStatus = Literal["draft", "saved", "archived"]
ProjectListFilterStatus = Literal["saved", "draft"]

HEX_COLOR_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")


class ProjectCreateRequest(BaseModel):
    """Optional request body for POST /api/v1/projects (creates a draft project)."""

    model_config = ConfigDict(extra="forbid")

    garment_id: uuid.UUID | None = None
    name: str = Field(default="Untitled Project", max_length=160)
    garment_color: str = Field(default="#FFFFFF")

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        trimmed = value.strip()
        if not trimmed or len(trimmed) > 160:
            raise ValueError("Project name must be between 1 and 160 non-blank characters.")
        return trimmed

    @field_validator("garment_color")
    @classmethod
    def validate_garment_color(cls, value: str) -> str:
        if not HEX_COLOR_RE.match(value):
            raise ValueError("garment_color must be a valid #RRGGBB hexadecimal colour.")
        return value


class ProjectSaveRequest(BaseModel):
    """Full atomic four-surface project save payload for PUT /api/v1/projects/{project_id}."""

    model_config = ConfigDict(extra="forbid")

    garment_id: uuid.UUID | None = None
    name: str = Field(max_length=160)
    garment_color: str
    surfaces: SurfacesMapInput

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        trimmed = value.strip()
        if not trimmed or len(trimmed) > 160:
            raise ValueError("Project name must be between 1 and 160 non-blank characters.")
        return trimmed

    @field_validator("garment_color")
    @classmethod
    def validate_garment_color(cls, value: str) -> str:
        if not HEX_COLOR_RE.match(value):
            raise ValueError("garment_color must be a valid #RRGGBB hexadecimal colour.")
        return value


class SurfacePlacementResponse(BaseModel):
    """Serialized persisted surface placement inside a ProjectResponse."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    artwork_id: uuid.UUID
    original_artwork_id: uuid.UUID
    position_x: float
    position_y: float
    width_cm: Decimal
    height_cm: Decimal
    rotation: float
    locked: bool


class SurfacesMapResponse(BaseModel):
    """Explicit four-surface placement map required by docs/API.md §2."""

    front: SurfacePlacementResponse | None = None
    back: SurfacePlacementResponse | None = None
    left_sleeve: SurfacePlacementResponse | None = None
    right_sleeve: SurfacePlacementResponse | None = None


class ProjectResponse(BaseModel):
    """Full project response returned by POST /projects and GET /projects/{project_id}."""

    id: uuid.UUID
    garment_id: uuid.UUID
    calibration_version: int
    name: str
    garment_color: str
    status: ProjectStatus
    surfaces: SurfacesMapResponse
    artworks: list[ArtworkMetadata]
    created_at: datetime
    updated_at: datetime


class ProjectSummary(BaseModel):
    """Summary entry returned inside GET /api/v1/projects listings."""

    id: uuid.UUID
    garment_id: uuid.UUID
    name: str
    garment_color: str
    status: ProjectStatus
    configured_surfaces: list[SurfaceName]
    created_at: datetime
    updated_at: datetime


class ProjectListResponse(BaseModel):
    """Paginated listing response returned by GET /api/v1/projects."""

    items: list[ProjectSummary]
    total: int
    limit: int
    offset: int
