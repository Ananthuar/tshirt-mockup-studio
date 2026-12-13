"""AI background removal and image resolution enhancement endpoints (API.md §2.5)."""

from __future__ import annotations

import asyncio
import logging
import uuid

import anyio.to_thread
from fastapi import APIRouter, Body, Depends, Response, status
from sqlalchemy.orm import Session

from app.api.dependencies import (
    get_background_removal_service,
    get_image_enhancement_service,
)
from app.core.config import get_settings
from app.core.errors import AppError
from app.db.session import get_db
from app.schemas.ai import (
    RemoveBackgroundRequest,
    RemoveBackgroundResponse,
    UpscaleRequest,
    UpscaleResponse,
)
from app.services.background_removal_service import BackgroundRemovalService
from app.services.image_enhancement_service import ImageEnhancementService

logger = logging.getLogger(__name__)

router = APIRouter(tags=["AI Processing"])


@router.post(
    "/artworks/{artwork_id}/remove-background",
    response_model=RemoveBackgroundResponse,
    status_code=status.HTTP_201_CREATED,
)
async def remove_artwork_background(
    artwork_id: uuid.UUID,
    response: Response,
    payload: RemoveBackgroundRequest = Body(default_factory=RemoveBackgroundRequest),
    db: Session = Depends(get_db),
    service: BackgroundRemovalService = Depends(get_background_removal_service),
) -> RemoveBackgroundResponse:
    """Run CPU rembg background removal off the event loop and persist a separate transparent PNG."""
    response.headers["Cache-Control"] = "private, no-store"
    prepared = service.prepare_source(db, artwork_id=artwork_id, request=payload)
    # Release DB connection back to pool before running off-loop CPU inference.
    db.rollback()

    timeout_seconds = get_settings().ai_inference_timeout_seconds
    try:
        staged = await asyncio.wait_for(
            anyio.to_thread.run_sync(service.execute_inference_and_promote, prepared),
            timeout=timeout_seconds,
        )
    except TimeoutError as exc:
        logger.error(
            "Background removal timed out after %.1fs for artwork=%s.",
            timeout_seconds,
            artwork_id,
        )
        raise AppError(
            status_code=504,
            code="AI_PROCESSING_TIMEOUT",
            message="Background removal exceeded the maximum processing time.",
        ) from exc

    return service.commit_variant(db, prepared=prepared, staged=staged)


@router.post(
    "/artworks/{artwork_id}/upscale",
    response_model=UpscaleResponse,
    status_code=status.HTTP_201_CREATED,
)
async def upscale_artwork(
    artwork_id: uuid.UUID,
    response: Response,
    payload: UpscaleRequest = Body(default_factory=UpscaleRequest),
    db: Session = Depends(get_db),
    service: ImageEnhancementService = Depends(get_image_enhancement_service),
) -> UpscaleResponse:
    """Run CPU Real-ESRGAN super-resolution off the event loop, preserving alpha transparency."""
    response.headers["Cache-Control"] = "private, no-store"
    prepared = service.prepare_source(db, artwork_id=artwork_id, request=payload)
    # Release DB connection back to pool before running off-loop CPU inference.
    db.rollback()

    timeout_seconds = get_settings().ai_inference_timeout_seconds
    try:
        staged = await asyncio.wait_for(
            anyio.to_thread.run_sync(service.execute_inference_and_promote, prepared),
            timeout=timeout_seconds,
        )
    except TimeoutError as exc:
        logger.error(
            "Image enhancement timed out after %.1fs for artwork=%s (scale=%dx).",
            timeout_seconds,
            artwork_id,
            prepared.scale,
        )
        raise AppError(
            status_code=504,
            code="AI_PROCESSING_TIMEOUT",
            message="Image enhancement exceeded the maximum processing time.",
        ) from exc

    return service.commit_variant(db, prepared=prepared, staged=staged)
