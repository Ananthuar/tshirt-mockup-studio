"""Artwork upload, immutable metadata retrieval, and controlled file streaming endpoints (API.md §2.4)."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, File, Form, Response, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.api.dependencies import get_image_processing_service, get_storage_service
from app.db.session import get_db
from app.schemas.artwork import ArtworkMetadata, ArtworkUploadResponse, SurfaceName
from app.services.artwork_service import ArtworkService
from app.services.file_storage_service import FileStorageService
from app.services.image_processing_service import ImageProcessingService

router = APIRouter(tags=["Artworks"])


@router.post(
    "/projects/{project_id}/artworks",
    response_model=ArtworkUploadResponse,
    status_code=status.HTTP_201_CREATED,
)
def upload_project_artwork(
    project_id: uuid.UUID,
    response: Response,
    file: UploadFile = File(...),
    surface: SurfaceName | None = Form(default=None),
    operation_id: str | None = Form(default=None),
    db: Session = Depends(get_db),
    storage: FileStorageService = Depends(get_storage_service),
    image_processor: ImageProcessingService = Depends(get_image_processing_service),
) -> ArtworkUploadResponse:
    """Upload and validate an original static PNG, JPEG, or WebP artwork for a non-archived project."""
    normalized_op_id = operation_id.strip() if operation_id and operation_id.strip() else None
    service = ArtworkService(db=db, storage=storage, image_processor=image_processor)
    try:
        response.headers["Cache-Control"] = "private, no-store"
        return service.upload_original_artwork(
            project_id=project_id,
            file_stream=file.file,
            surface=surface,
            operation_id=normalized_op_id,
        )
    finally:
        file.file.close()


@router.get("/artworks/{artwork_id}", response_model=ArtworkMetadata)
def get_artwork_metadata(
    artwork_id: uuid.UUID,
    response: Response,
    db: Session = Depends(get_db),
    storage: FileStorageService = Depends(get_storage_service),
    image_processor: ImageProcessingService = Depends(get_image_processing_service),
) -> ArtworkMetadata:
    """Retrieve immutable artwork metadata and lineage without exposing storage_key."""
    response.headers["Cache-Control"] = "private, no-store"
    service = ArtworkService(db=db, storage=storage, image_processor=image_processor)
    return service.get_artwork_metadata(artwork_id)


@router.get("/artworks/{artwork_id}/file")
def get_artwork_file(
    artwork_id: uuid.UUID,
    db: Session = Depends(get_db),
    storage: FileStorageService = Depends(get_storage_service),
    image_processor: ImageProcessingService = Depends(get_image_processing_service),
) -> FileResponse:
    """Stream the stored binary artwork file with conservative security and caching headers."""
    service = ArtworkService(db=db, storage=storage, image_processor=image_processor)
    file_path, mime_type = service.get_artwork_file(artwork_id)
    return FileResponse(
        path=file_path,
        media_type=mime_type,
        headers={
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
        },
    )


@router.delete("/artworks/{artwork_id}")
def delete_artwork_disabled(
    artwork_id: uuid.UUID,
    db: Session = Depends(get_db),
    storage: FileStorageService = Depends(get_storage_service),
    image_processor: ImageProcessingService = Depends(get_image_processing_service),
) -> Response:
    """Reserved artwork deletion endpoint (disabled with 409 Conflict in the initial prototype)."""
    service = ArtworkService(db=db, storage=storage, image_processor=image_processor)
    service.reject_permanent_deletion(artwork_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
