"""Quotation submission and immutable design snapshot retrieval service (FR13, API.md §2.9, §8)."""

from __future__ import annotations

import copy
from typing import Any
import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.errors import AppError
from app.models import Artwork, Garment, Project, QuoteRequest
from app.schemas.quote import QuoteCreateRequest, QuoteResponse
from app.services.print_validation_service import (
    SURFACE_ORDER,
    evaluate_surface_placement,
    extract_surface_calibration,
)
from app.services.project_service import resolve_original_artwork_ids


def serialize_quote_response(quote: QuoteRequest) -> QuoteResponse:
    """Serialize a QuoteRequest ORM row into the documented public QuoteResponse schema."""
    return QuoteResponse(
        id=quote.id,
        project_id=quote.project_id,
        customer_name=quote.customer_name,
        email=quote.email,
        quantity=quote.quantity,
        notes=quote.notes,
        status=quote.status,  # type: ignore[arg-type]
        design_snapshot=quote.design_snapshot,
        created_at=quote.created_at,
    )


class QuotationService:
    """Builds authoritative immutable quotation snapshots without mutating projects or surfaces.

    Does NOT calculate commercial pricing or send outbound emails; records customer quotation
    requirements alongside an immutable server-validated design snapshot in PostgreSQL.
    """

    def __init__(self, db: Session) -> None:
        self._db = db

    def create_quote_request(
        self,
        project_id: uuid.UUID,
        payload: QuoteCreateRequest,
        *,
        commit: bool = True,
    ) -> QuoteResponse:
        """Validate design & customer requirements and persist an immutable quote_requests row."""
        project = self._db.execute(
            select(Project)
            .where(Project.id == project_id)
            .options(
                selectinload(Project.garment),
                selectinload(Project.artworks),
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
                message="Quotation requests cannot be submitted for an archived project.",
            )

        artworks_by_id: dict[uuid.UUID, Artwork] = {art.id: art for art in project.artworks}
        root_ids = resolve_original_artwork_ids(project.artworks)
        garment = project.garment
        if payload.design.garment_id is not None and payload.design.garment_id != garment.id:
            override_garment = self._db.get(Garment, payload.design.garment_id)
            if override_garment is None:
                raise AppError(
                    status_code=404,
                    code="RESOURCE_NOT_FOUND",
                    message="Specified garment calibration record was not found.",
                )
            garment = override_garment

        # Validate all referenced artwork_ids exist and belong strictly to this project.
        for surface in SURFACE_ORDER:
            placement = getattr(payload.design.surfaces, surface)
            if placement is not None and placement.artwork_id not in artworks_by_id:
                other = self._db.get(Artwork, placement.artwork_id)
                if other is not None:
                    raise AppError(
                        status_code=409,
                        code="CROSS_PROJECT_ARTWORK",
                        message=(
                            f"Artwork '{placement.artwork_id}' on surface '{surface}' "
                            "does not belong to this project."
                        ),
                    )
                raise AppError(
                    status_code=404,
                    code="RESOURCE_NOT_FOUND",
                    message=f"Referenced artwork on surface '{surface}' was not found.",
                )

        # Assemble authoritative immutable design_snapshot JSONB matching docs/API.md §2.9.
        surfaces_snapshot: dict[str, Any] = {}
        for surface in SURFACE_ORDER:
            placement = getattr(payload.design.surfaces, surface)
            if placement is None:
                surfaces_snapshot[surface] = None
                continue

            artwork = artworks_by_id[placement.artwork_id]
            val_result = evaluate_surface_placement(
                surface=surface,
                artwork_id=artwork.id,
                width_px=artwork.width_px,
                height_px=artwork.height_px,
                position_x=placement.position_x,
                position_y=placement.position_y,
                width_cm=placement.width_cm,
                height_cm=placement.height_cm,
                rotation=placement.rotation,
                surface_config=garment.surface_config,
            )
            surface_cal_available = (
                extract_surface_calibration(garment.surface_config, surface) is not None
            )

            surfaces_snapshot[surface] = {
                "artwork_id": str(artwork.id),
                "original_artwork_id": str(root_ids.get(artwork.id, artwork.id)),
                "processing_type": artwork.processing_type,
                "width_px": artwork.width_px,
                "height_px": artwork.height_px,
                "has_transparency": artwork.has_transparency,
                "position_x": float(placement.position_x),
                "position_y": float(placement.position_y),
                "width_cm": float(placement.width_cm),
                "height_cm": float(placement.height_cm),
                "rotation": float(placement.rotation),
                "locked": bool(placement.locked),
                "validation": {
                    "calibration_available": surface_cal_available,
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

        design_snapshot: dict[str, Any] = {
            "garment": {
                "garment_id": str(garment.id),
                "name": garment.name,
                "size": garment.size,
                "calibration_version": garment.calibration_version,
                "surface_config": copy.deepcopy(garment.surface_config),
            },
            "garment_color": payload.design.garment_color,
            "surfaces": surfaces_snapshot,
        }

        quote = QuoteRequest(
            project_id=project.id,
            customer_name=payload.customer_name,
            email=payload.email,
            quantity=payload.quantity,
            notes=payload.notes,
            design_snapshot=design_snapshot,
            status="submitted",
        )
        self._db.add(quote)
        if commit:
            self._db.commit()
            self._db.refresh(quote)
        else:
            self._db.flush()
            self._db.refresh(quote)

        return serialize_quote_response(quote)

    def get_quote_request(self, quote_id: uuid.UUID) -> QuoteResponse:
        """Retrieve a submitted quotation request (remains accessible even if project is archived)."""
        quote = self._db.get(QuoteRequest, quote_id)
        if quote is None:
            raise AppError(
                status_code=404,
                code="RESOURCE_NOT_FOUND",
                message="Requested quotation was not found.",
            )
        return serialize_quote_response(quote)
