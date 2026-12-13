"""Read-only garment catalog REST API endpoints (docs/API.md §2.2)."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.schemas.garment import GarmentListResponse, GarmentRecord
from app.services.garment_service import GarmentCatalogService

router = APIRouter(prefix="/garments", tags=["Garments"])


@router.get("", response_model=GarmentListResponse)
def list_garments(
    size: str | None = Query(default=None, max_length=16),
    latest_only: bool = Query(default=True),
    db: Session = Depends(get_db),
) -> GarmentListResponse:
    """List garment catalog records and calibration metadata."""
    service = GarmentCatalogService(db)
    return service.list_garments(size=size, latest_only=latest_only)


@router.get("/{garment_id}", response_model=GarmentRecord)
def get_garment(
    garment_id: uuid.UUID,
    db: Session = Depends(get_db),
) -> GarmentRecord:
    """Retrieve a specific immutable garment calibration record by ID."""
    service = GarmentCatalogService(db)
    return service.get_garment(garment_id)
