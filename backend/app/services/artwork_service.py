"""Artwork upload, immutable metadata retrieval, and controlled file streaming service."""

from __future__ import annotations

import logging
from pathlib import Path
from typing import BinaryIO
import uuid

from sqlalchemy import select
from sqlalchemy.exc import (
    DataError,
    IntegrityError,
    OperationalError,
    ProgrammingError,
    SQLAlchemyError,
)
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import Artwork, Project
from app.schemas.artwork import (
    ArtworkMetadata,
    ArtworkUploadResponse,
    SurfaceName,
    UploadContext,
)
from app.services.file_storage_service import FileStorageService
from app.services.image_processing_service import (
    ImageProcessingService,
    detect_mime_type_from_file,
)
from app.services.project_service import serialize_artwork_metadata

logger = logging.getLogger(__name__)


class ArtworkService:
    """Coordinates file staging, validation, atomic promotion, and PostgreSQL artwork persistence."""

    def __init__(
        self,
        db: Session,
        storage: FileStorageService,
        image_processor: ImageProcessingService,
    ) -> None:
        self._db = db
        self._storage = storage
        self._image_processor = image_processor

    def _resolve_root_original_id(self, artwork: Artwork) -> uuid.UUID:
        """Walk parent_artwork_id up to the immutable root original artwork within the project."""
        current = artwork
        visited: set[uuid.UUID] = {current.id}
        while current.parent_artwork_id is not None:
            if current.parent_artwork_id in visited:
                break
            parent = self._db.execute(
                select(Artwork).where(
                    Artwork.project_id == current.project_id,
                    Artwork.id == current.parent_artwork_id,
                )
            ).scalar_one_or_none()
            if parent is None:
                break
            visited.add(parent.id)
            current = parent
        return current.id

    def upload_original_artwork(
        self,
        *,
        project_id: uuid.UUID,
        file_stream: BinaryIO,
        surface: SurfaceName | None = None,
        operation_id: str | None = None,
    ) -> ArtworkUploadResponse:
        """Validate and persist an immutable original artwork upload (docs/DATABASE.md §6.4).

        Sequence:
        1. Verify project exists and is not archived.
        2. Stage upload into isolated storage tmp/ enforcing byte limits.
        3. Validate magic bytes, static format, dimensions, full decode, EXIF, and pixel alpha.
        4. Atomically promote staged file to server-generated originals/<uuid>.<ext>.
        5. Flush + commit immutable Artwork row:
           - Confirmed DB rejection/rollback -> delete newly promoted uncommitted file only.
           - Uncertain DB commit outcome -> preserve promoted file and log for reconciliation.
        """
        project = self._db.get(Project, project_id)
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
                message="Artwork cannot be uploaded to an archived project.",
            )

        staged_path, _byte_size = self._storage.stage_stream(file_stream)
        try:
            metadata = self._image_processor.validate_and_inspect(staged_path)
            storage_key = self._storage.allocate_storage_key("originals", metadata.extension)
            self._storage.promote_staged_file(staged_path, storage_key)
        except Exception:
            self._storage.delete_staged_file(staged_path)
            raise

        artwork = Artwork(
            project_id=project.id,
            parent_artwork_id=None,
            storage_key=storage_key,
            width_px=metadata.width_px,
            height_px=metadata.height_px,
            has_transparency=metadata.has_transparency,
            processing_type="original",
        )
        self._db.add(artwork)

        # Phase 1: Flush sends INSERT before COMMIT so constraint/data rejections are confirmed rollbacks.
        try:
            self._db.flush()
        except (IntegrityError, DataError, ProgrammingError) as exc:
            self._db.rollback()
            self._storage.compensate_uncommitted_file(storage_key)
            logger.warning(
                "Confirmed DB rejection before commit for project=%s (%s); cleaned uncommitted file.",
                project.id,
                type(exc).__name__,
            )
            raise AppError(
                status_code=409,
                code="CONFLICT",
                message="Artwork metadata violated database integrity constraints.",
            ) from exc
        except SQLAlchemyError as exc:
            self._db.rollback()
            self._storage.compensate_uncommitted_file(storage_key)
            logger.error(
                "Confirmed pre-commit DB error for project=%s (%s); cleaned uncommitted file.",
                project.id,
                type(exc).__name__,
            )
            raise AppError(
                status_code=500,
                code="INTERNAL_SERVER_ERROR",
                message="Unable to persist artwork metadata.",
            ) from exc

        # Phase 2: Commit. Connection drops/timeouts during COMMIT have an uncertain outcome;
        # preserve the promoted file per docs/DATABASE.md §6.4 step 4 for reconciliation.
        try:
            self._db.commit()
        except (IntegrityError, DataError, ProgrammingError) as exc:
            self._db.rollback()
            self._storage.compensate_uncommitted_file(storage_key)
            logger.warning(
                "Confirmed DB rejection during commit for project=%s (%s); cleaned uncommitted file.",
                project.id,
                type(exc).__name__,
            )
            raise AppError(
                status_code=409,
                code="CONFLICT",
                message="Artwork metadata could not be committed.",
            ) from exc
        except (OperationalError, TimeoutError, SQLAlchemyError) as exc:
            logger.error(
                "Uncertain DB commit outcome for artwork upload (project_id=%s, storage_key=%s, "
                "operation_id=%s, error=%s). Preserving promoted file for reconciliation.",
                project.id,
                storage_key,
                operation_id or "-",
                type(exc).__name__,
            )
            try:
                self._db.rollback()
            except Exception:
                pass
            raise AppError(
                status_code=500,
                code="INTERNAL_SERVER_ERROR",
                message="Artwork persistence status could not be confirmed.",
            ) from exc

        self._db.refresh(artwork)
        base_meta = serialize_artwork_metadata(artwork, artwork.id)
        return ArtworkUploadResponse(
            **base_meta.model_dump(),
            context=UploadContext(
                project_id=project.id,
                surface=surface,
                operation_id=operation_id,
            ),
        )

    def get_artwork_metadata(self, artwork_id: uuid.UUID) -> ArtworkMetadata:
        """Retrieve immutable metadata for an artwork or variant (never exposing storage_key)."""
        artwork = self._db.get(Artwork, artwork_id)
        if artwork is None:
            raise AppError(
                status_code=404,
                code="RESOURCE_NOT_FOUND",
                message="Requested artwork was not found.",
            )
        root_id = self._resolve_root_original_id(artwork)
        return serialize_artwork_metadata(artwork, root_id)

    def get_artwork_file(self, artwork_id: uuid.UUID) -> tuple[Path, str]:
        """Resolve stored binary path and server-verified MIME type for controlled streaming."""
        artwork = self._db.get(Artwork, artwork_id)
        if artwork is None:
            raise AppError(
                status_code=404,
                code="RESOURCE_NOT_FOUND",
                message="Requested artwork was not found.",
            )
        resolved_path = self._storage.resolve_existing_file(artwork.storage_key)
        mime_type = detect_mime_type_from_file(resolved_path)
        return resolved_path, mime_type

    def reject_permanent_deletion(self, artwork_id: uuid.UUID) -> None:
        """Enforce reserved disabled artwork deletion policy (docs/API.md §2.4)."""
        artwork = self._db.get(Artwork, artwork_id)
        if artwork is None:
            raise AppError(
                status_code=404,
                code="RESOURCE_NOT_FOUND",
                message="Requested artwork was not found.",
            )
        raise AppError(
            status_code=409,
            code="ARTWORK_DELETION_DISABLED",
            message=(
                "Permanent deletion of committed artwork records and files is disabled "
                "in the initial prototype to preserve original uploads, active undo/redo "
                "variants, and quotation-referenced assets."
            ),
        )
