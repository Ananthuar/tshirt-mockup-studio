"""Design export endpoint streaming print bundles or visual mockup sheets (FR12, API.md §2.8)."""

from __future__ import annotations

import logging
from pathlib import Path
import uuid

from fastapi import APIRouter, Body, Depends
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session
from starlette.background import BackgroundTask

from app.api.dependencies import (
    get_export_settings,
    get_image_processing_service,
    get_storage_service,
)
from app.core.config import Settings
from app.db.session import get_db
from app.schemas.export import ProjectExportRequest
from app.services.design_export_service import DesignExportService
from app.services.file_storage_service import FileStorageService
from app.services.image_processing_service import ImageProcessingService

logger = logging.getLogger(__name__)

router = APIRouter(tags=["Exports"])


def _cleanup_export_temp_file(file_path: Path) -> None:
    try:
        file_path.unlink(missing_ok=True)
    except OSError as exc:
        logger.warning("Best-effort export temp cleanup failed (%s).", type(exc).__name__)


@router.post("/projects/{project_id}/export")
def export_project_design(
    project_id: uuid.UUID,
    payload: ProjectExportRequest = Body(default_factory=ProjectExportRequest),
    db: Session = Depends(get_db),
    storage: FileStorageService = Depends(get_storage_service),
    image_processor: ImageProcessingService = Depends(get_image_processing_service),
    settings: Settings = Depends(get_export_settings),
) -> FileResponse:
    """Generate and stream a print surface bundle (ZIP) or visual mockup sheet (PNG)."""
    service = DesignExportService(
        db=db,
        storage=storage,
        image_processor=image_processor,
        settings=settings,
    )
    artifact = service.export_project(project_id, payload)
    return FileResponse(
        path=artifact.file_path,
        media_type=artifact.media_type,
        filename=artifact.filename,
        headers={
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
        },
        background=BackgroundTask(_cleanup_export_temp_file, artifact.file_path),
    )
