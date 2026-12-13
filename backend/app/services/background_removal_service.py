"""Background removal orchestration service (FR08, API.md §2.5, DATABASE.md §6.4)."""

from __future__ import annotations

from dataclasses import dataclass
import io
import logging
from pathlib import Path
import uuid

from PIL import Image
from sqlalchemy import select
from sqlalchemy.exc import (
    DataError,
    IntegrityError,
    OperationalError,
    ProgrammingError,
    SQLAlchemyError,
)
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.models import Artwork, Project
from app.schemas.ai import (
    AIOperationContext,
    RemoveBackgroundRequest,
    RemoveBackgroundResponse,
)
from app.schemas.artwork import ArtworkMetadata
from app.services.ai_runtime import AIConcurrencyLimiter, BackgroundRemovalEngineProtocol
from app.services.file_storage_service import FileStorageService
from app.services.image_processing_service import ImageProcessingService, ValidatedImageMetadata
from app.services.project_service import serialize_artwork_metadata

logger = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class PreparedBackgroundRemovalSource:
    """Validated source snapshot captured before offloading CPU inference off the event loop."""

    source_artwork_id: uuid.UUID
    project_id: uuid.UUID
    root_original_id: uuid.UUID
    source_file_path: Path
    source_metadata: ArtworkMetadata
    context: AIOperationContext


@dataclass(frozen=True, slots=True)
class StagedBackgroundRemovalResult:
    """Promoted output file metadata produced in worker thread prior to PostgreSQL commit."""

    storage_key: str
    validated_meta: ValidatedImageMetadata


def _encode_png_bytes(image: Image.Image) -> bytes:
    buf = io.BytesIO()
    image.save(buf, format="PNG", optimize=False)
    return buf.getvalue()


class BackgroundRemovalService:
    """Coordinates validation, off-loop rembg inference, atomic storage promotion, and lineage DB commit."""

    def __init__(
        self,
        *,
        storage: FileStorageService,
        image_processor: ImageProcessingService,
        engine: BackgroundRemovalEngineProtocol,
        concurrency_limiter: AIConcurrencyLimiter,
        settings: Settings | None = None,
    ) -> None:
        self._storage = storage
        self._image_processor = image_processor
        self._engine = engine
        self._concurrency_limiter = concurrency_limiter
        self._settings = settings if settings is not None else get_settings()

    @staticmethod
    def _resolve_root_original_id(db: Session, artwork: Artwork) -> uuid.UUID:
        current = artwork
        visited: set[uuid.UUID] = {current.id}
        while current.parent_artwork_id is not None:
            if current.parent_artwork_id in visited:
                break
            parent = db.execute(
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

    def prepare_source(
        self,
        db: Session,
        *,
        artwork_id: uuid.UUID,
        request: RemoveBackgroundRequest,
    ) -> PreparedBackgroundRemovalSource:
        """Validate artwork eligibility, project lifecycle, ownership, and input pixel bounds."""
        artwork = db.get(Artwork, artwork_id)
        if artwork is None:
            raise AppError(
                status_code=404,
                code="RESOURCE_NOT_FOUND",
                message="Source artwork was not found.",
            )

        if request.project_id is not None and artwork.project_id != request.project_id:
            raise AppError(
                status_code=409,
                code="CROSS_PROJECT_ARTWORK",
                message="Source artwork does not belong to the specified project.",
            )

        project = db.get(Project, artwork.project_id)
        if project is None:
            raise AppError(
                status_code=404,
                code="RESOURCE_NOT_FOUND",
                message="Owning project was not found.",
            )
        if project.status == "archived":
            raise AppError(
                status_code=409,
                code="PROJECT_ARCHIVED",
                message="Background removal cannot be run on an archived project.",
            )

        if artwork.processing_type != "original":
            raise AppError(
                status_code=409,
                code="INVALID_SOURCE_PROCESSING_TYPE",
                message=(
                    "Background removal requires an 'original' source artwork "
                    f"(received '{artwork.processing_type}')."
                ),
            )

        source_pixels = artwork.width_px * artwork.height_px
        if source_pixels > self._settings.ai_max_bg_input_pixels:
            raise AppError(
                status_code=413,
                code="IMAGE_PIXEL_LIMIT_EXCEEDED",
                message=(
                    f"Source artwork ({artwork.width_px}x{artwork.height_px}) exceeds "
                    f"background removal pixel limit ({self._settings.ai_max_bg_input_pixels})."
                ),
            )

        source_path = self._storage.resolve_existing_file(artwork.storage_key)
        root_original_id = self._resolve_root_original_id(db, artwork)
        source_meta = serialize_artwork_metadata(artwork, root_original_id)

        return PreparedBackgroundRemovalSource(
            source_artwork_id=artwork.id,
            project_id=artwork.project_id,
            root_original_id=root_original_id,
            source_file_path=source_path,
            source_metadata=source_meta,
            context=AIOperationContext(
                project_id=artwork.project_id,
                surface=request.surface,
                source_artwork_id=artwork.id,
                operation_id=request.operation_id,
            ),
        )

    def execute_inference_and_promote(
        self, prepared: PreparedBackgroundRemovalSource
    ) -> StagedBackgroundRemovalResult:
        """Run bounded CPU background removal off the event loop and promote verified PNG."""
        oriented = self._image_processor.open_oriented_image(
            prepared.source_file_path,
            max_pixels=self._settings.ai_max_bg_input_pixels,
        )
        try:
            expected_size = oriented.size
            with self._concurrency_limiter.acquire():
                result_img = self._engine.remove_background(oriented)
        finally:
            oriented.close()

        try:
            if result_img.size != expected_size:
                raise AppError(
                    status_code=500,
                    code="AI_PROCESSING_FAILED",
                    message="Background removal output dimensions did not match source image.",
                )
            png_bytes = _encode_png_bytes(result_img)
        finally:
            result_img.close()

        staged_path, _byte_size = self._storage.stage_bytes(
            png_bytes,
            max_bytes=self._settings.ai_max_output_bytes,
        )
        try:
            validated = self._image_processor.validate_and_inspect(
                staged_path,
                max_bytes=self._settings.ai_max_output_bytes,
                max_width_px=self._settings.ai_max_output_width_px,
                max_height_px=self._settings.ai_max_output_height_px,
                max_pixels=self._settings.ai_max_output_pixels,
            )
            if validated.image_format != "PNG":
                raise AppError(
                    status_code=500,
                    code="AI_PROCESSING_FAILED",
                    message="Background removal output must be a valid PNG image.",
                )
            storage_key = self._storage.allocate_storage_key("background_removed", ".png")
            self._storage.promote_staged_file(staged_path, storage_key)
        except Exception:
            self._storage.delete_staged_file(staged_path)
            raise

        return StagedBackgroundRemovalResult(
            storage_key=storage_key,
            validated_meta=validated,
        )

    def commit_variant(
        self,
        db: Session,
        *,
        prepared: PreparedBackgroundRemovalSource,
        staged: StagedBackgroundRemovalResult,
    ) -> RemoveBackgroundResponse:
        """Commit immutable child Artwork row with rollback cleanup vs. uncertain-commit safety."""
        # Re-check project lifecycle in case project was archived while inference was running.
        project = db.get(Project, prepared.project_id)
        if project is None:
            self._storage.compensate_uncommitted_file(staged.storage_key)
            raise AppError(
                status_code=404,
                code="RESOURCE_NOT_FOUND",
                message="Owning project no longer exists.",
            )
        if project.status == "archived":
            self._storage.compensate_uncommitted_file(staged.storage_key)
            raise AppError(
                status_code=409,
                code="PROJECT_ARCHIVED",
                message="Project was archived while background removal was running.",
            )

        variant = Artwork(
            project_id=prepared.project_id,
            parent_artwork_id=prepared.source_artwork_id,
            storage_key=staged.storage_key,
            width_px=staged.validated_meta.width_px,
            height_px=staged.validated_meta.height_px,
            has_transparency=staged.validated_meta.has_transparency,
            processing_type="background_removed",
        )
        db.add(variant)

        try:
            db.flush()
        except (IntegrityError, DataError, ProgrammingError) as exc:
            db.rollback()
            self._storage.compensate_uncommitted_file(staged.storage_key)
            logger.warning(
                "Confirmed DB rejection before commit for background_removed variant (%s).",
                type(exc).__name__,
            )
            raise AppError(
                status_code=409,
                code="CONFLICT",
                message="Processed artwork metadata violated database integrity constraints.",
            ) from exc
        except SQLAlchemyError as exc:
            db.rollback()
            self._storage.compensate_uncommitted_file(staged.storage_key)
            logger.error(
                "Confirmed pre-commit DB error for background_removed variant (%s).",
                type(exc).__name__,
            )
            raise AppError(
                status_code=500,
                code="INTERNAL_SERVER_ERROR",
                message="Unable to persist processed artwork metadata.",
            ) from exc

        try:
            db.commit()
        except (IntegrityError, DataError, ProgrammingError) as exc:
            db.rollback()
            self._storage.compensate_uncommitted_file(staged.storage_key)
            raise AppError(
                status_code=409,
                code="CONFLICT",
                message="Processed artwork metadata could not be committed.",
            ) from exc
        except (OperationalError, TimeoutError, SQLAlchemyError) as exc:
            logger.error(
                "Uncertain DB commit outcome for background_removed variant "
                "(project_id=%s, storage_key=%s, operation_id=%s, error=%s). "
                "Preserving promoted file for reconciliation.",
                prepared.project_id,
                staged.storage_key,
                prepared.context.operation_id or "-",
                type(exc).__name__,
            )
            try:
                db.rollback()
            except Exception:
                pass
            raise AppError(
                status_code=500,
                code="INTERNAL_SERVER_ERROR",
                message="Processed artwork persistence status could not be confirmed.",
            ) from exc

        db.refresh(variant)
        result_meta = serialize_artwork_metadata(variant, prepared.root_original_id)
        return RemoveBackgroundResponse(
            source_artwork=prepared.source_metadata,
            result_artwork=result_meta,
            context=prepared.context,
        )
