"""Pydantic schemas for garment catalog and calibration metadata (docs/API.md §2.2)."""

from __future__ import annotations

from typing import Any
import uuid

from pydantic import BaseModel, ConfigDict


class GarmentRecord(BaseModel):
    """Serialized immutable garment calibration record."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    size: str
    calibration_version: int
    model_url: str
    surface_config: dict[str, Any]


class GarmentListResponse(BaseModel):
    """Response body for GET /api/v1/garments."""

    items: list[GarmentRecord]
