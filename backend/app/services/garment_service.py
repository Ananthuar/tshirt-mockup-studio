"""Garment catalog retrieval service preserving immutable calibration revisions."""

from __future__ import annotations

import uuid

from sqlalchemy import and_, func, select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import Garment
from app.schemas.garment import GarmentListResponse, GarmentRecord

APPAREL_SIZE_SORT_RANK: dict[str, int] = {
    "XS": 0,
    "S": 1,
    "M": 2,
    "L": 3,
    "XL": 4,
    "XXL": 5,
    "3XL": 6,
}


class GarmentCatalogService:
    """Read-only catalog service for garments and their versioned calibrations."""

    def __init__(self, db: Session) -> None:
        self._db = db

    def list_garments(
        self,
        *,
        size: str | None = None,
        latest_only: bool = True,
    ) -> GarmentListResponse:
        normalized_size: str | None = None
        if size is not None:
            normalized_size = size.strip()
            if not normalized_size or len(normalized_size) > 16:
                raise AppError(
                    status_code=422,
                    code="VALIDATION_ERROR",
                    message="Request validation failed.",
                    details=[
                        {
                            "field": "size",
                            "message": "size must be between 1 and 16 non-blank characters.",
                        }
                    ],
                )

        if latest_only:
            latest_subq = (
                select(
                    Garment.name.label("name"),
                    Garment.size.label("size"),
                    func.max(Garment.calibration_version).label("max_version"),
                )
                .group_by(Garment.name, Garment.size)
                .subquery()
            )
            stmt = select(Garment).join(
                latest_subq,
                and_(
                    Garment.name == latest_subq.c.name,
                    Garment.size == latest_subq.c.size,
                    Garment.calibration_version == latest_subq.c.max_version,
                ),
            )
        else:
            stmt = select(Garment)

        if normalized_size is not None:
            stmt = stmt.where(Garment.size == normalized_size)

        stmt = stmt.order_by(
            Garment.name.asc(),
            Garment.size.asc(),
            Garment.calibration_version.desc(),
        )
        rows = list(self._db.execute(stmt).scalars().all())
        rows.sort(
            key=lambda row: (
                row.name,
                APPAREL_SIZE_SORT_RANK.get(row.size.upper(), 99),
                row.size,
                -row.calibration_version,
            )
        )
        return GarmentListResponse(
            items=[GarmentRecord.model_validate(row) for row in rows]
        )

    def get_garment(self, garment_id: uuid.UUID) -> GarmentRecord:
        garment = self._db.get(Garment, garment_id)
        if garment is None:
            raise AppError(
                status_code=404,
                code="RESOURCE_NOT_FOUND",
                message="Requested garment calibration record was not found.",
            )
        return GarmentRecord.model_validate(garment)
