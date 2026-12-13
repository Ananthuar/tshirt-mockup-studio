"""AI image resolution enhancement orchestration service (FR09, API.md §2.5, DATABASE.md §6.4)."""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal
import io
import logging
from pathlib import Path
from typing import Literal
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
    DpiComparison,
    UPSCALE_QUALITY_NOTICE,
    UpscaleRequest,
    UpscaleResponse,
)
from app.schemas.artwork import ArtworkMetadata
from app.services.ai_runtime import AIConcurrencyLimiter, UpscaleEngineProtocol
from app.services.file_storage_service import FileStorageService
from app.services.image_processing_service import ImageProcessingService, ValidatedImageMetadata
from app.services.print_validation_service import CM_PER_INCH, round_half_up_2
from app.services.project_service import serialize_artwork_metadata

logger = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class PreparedUpscaleSource:
    """Validated source snapshot captured before offloading Real-ESRGAN CPU inference."""

    source_artwork_id: uuid.UUID
    project_id: uuid.UUID
    root_original_id: uuid.UUID
    source_file_path: Path
    source_metadata: ArtworkMetadata
    scale: Literal[2, 4]
    physical_width_cm: Decimal | None
    physical_height_cm: Decimal | None
    context: AIOperationContext


@dataclass(frozen=True, slots=True)
class StagedUpscaleResult:
    """Promoted enhanced output file metadata produced in worker thread prior to DB commit."""

    storage_key: str
    validated_meta: ValidatedImageMetadata


def _encode_png_bytes(image: Image.Image) -> bytes:
    buf = io.BytesIO()
    image.save(buf, format="PNG", optimize=False)
    return buf.getvalue()


def compute_dpi_comparison(
    *,
    before_width_px: int,
    before_height_px: int,
    after_width_px: int,
    after_height_px: int,
    physical_width_cm: Decimal,
    physical_height_cm: Decimal,
) -> DpiComparison:
    """Compute exact before/after conservative effective DPI at unchanged physical print cm."""
    before_h = (Decimal(before_width_px) * CM_PER_INCH) / physical_width_cm
    before_v = (Decimal(before_height_px) * CM_PER_INCH) / physical_height_cm
    before_eff = min(before_h, before_v)

    after_h = (Decimal(after_width_px) * CM_PER_INCH) / physical_width_cm
    after_v = (Decimal(after_height_px) * CM_PER_INCH) / physical_height_cm
    after_eff = min(after_h, after_v)

    return DpiComparison(
        before_horizontal_dpi=round_half_up_2(before_h),
        before_vertical_dpi=round_half_up_2(before_v),
        before_effective_dpi=round_half_up_2(before_eff),
        after_horizontal_dpi=round_half_up_2(after_h),
        after_vertical_dpi=round_half_up_2(after_v),
        after_effective_dpi=round_half_up_2(after_eff),
    )


class ImageEnhancementService:
    """Coordinates validation, Real-ESRGAN CPU upscaling, atomic storage promotion, and lineage commit."""

    def __init__(
        self,
        *,
        storage: FileStorageService,
        image_processor: ImageProcessingService,
        engine: UpscaleEngineProtocol,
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

    def _check_pixel_bounds(self, width_px: int, height_px: int, scale: Literal[2, 4]) -> None:
        input_pixels = width_px * height_px
        if input_pixels > self._settings.ai_max_upscale_input_pixels:
            raise AppError(
                status_code=413,
                code="IMAGE_PIXEL_LIMIT_EXCEEDED",
                message=(
                    f"Source artwork ({width_px}x{height_px}) exceeds AI enhancement "
                    f"input pixel limit ({self._settings.ai_max_upscale_input_pixels})."
                ),
            )

        out_w = width_px * scale
        out_h = height_px * scale
        out_pixels = out_w * out_h
        if (
            out_w > self._settings.ai_max_output_width_px
            or out_h > self._settings.ai_max_output_height_px
            or out_pixels > self._settings.ai_max_output_pixels
        ):
            raise AppError(
                status_code=413,
                code="IMAGE_PIXEL_LIMIT_EXCEEDED",
                message=(
                    f"Requested {scale}x enhancement would produce {out_w}x{out_h} px "
                    f"({out_pixels} pixels), exceeding configured output limits "
                    f"(max {self._settings.ai_max_output_width_px}x"
                    f"{self._settings.ai_max_output_height_px}, "
                    f"{self._settings.ai_max_output_pixels} pixels). Try 2x scale instead."
                ),
            )

    def prepare_source(
        self,
        db: Session,
        *,
        artwork_id: uuid.UUID,
        request: UpscaleRequest,
    ) -> PreparedUpscaleSource:
        """Validate artwork eligibility (original or background_removed), project lifecycle, and output caps."""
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
                message="Image enhancement cannot be run on an archived project.",
            )

        if artwork.processing_type not in {"original", "background_removed"}:
            raise AppError(
                status_code=409,
                code="INVALID_SOURCE_PROCESSING_TYPE",
                message=(
                    "Image enhancement requires an 'original' or 'background_removed' source artwork "
                    f"(received '{artwork.processing_type}')."
                ),
            )

        self._check_pixel_bounds(artwork.width_px, artwork.height_px, request.scale)

        source_path = self._storage.resolve_existing_file(artwork.storage_key)
        root_original_id = self._resolve_root_original_id(db, artwork)
        source_meta = serialize_artwork_metadata(artwork, root_original_id)

        return PreparedUpscaleSource(
            source_artwork_id=artwork.id,
            project_id=artwork.project_id,
            root_original_id=root_original_id,
            source_file_path=source_path,
            source_metadata=source_meta,
            scale=request.scale,
            physical_width_cm=request.physical_width_cm,
            physical_height_cm=request.physical_height_cm,
            context=AIOperationContext(
                project_id=artwork.project_id,
                surface=request.surface,
                source_artwork_id=artwork.id,
                operation_id=request.operation_id,
            ),
        )

    def execute_inference_and_promote(
        self, prepared: PreparedUpscaleSource
    ) -> StagedUpscaleResult:
        """Run bounded tiled Real-ESRGAN CPU inference off the event loop and promote verified PNG."""
        oriented = self._image_processor.open_oriented_image(
            prepared.source_file_path,
            max_pixels=self._settings.ai_max_upscale_input_pixels,
        )
        try:
            self._check_pixel_bounds(oriented.width, oriented.height, prepared.scale)
            expected_size = (oriented.width * prepared.scale, oriented.height * prepared.scale)
            with self._concurrency_limiter.acquire():
                result_img = self._engine.upscale(oriented, scale=prepared.scale)
        finally:
            oriented.close()

        try:
            if result_img.size != expected_size:
                raise AppError(
                    status_code=500,
                    code="AI_PROCESSING_FAILED",
                    message=(
                        f"Enhanced output dimensions {result_img.size[0]}x{result_img.size[1]} "
                        f"did not match expected {expected_size[0]}x{expected_size[1]}."
                    ),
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
                    message="Enhanced output must be a valid PNG image.",
                )
            storage_key = self._storage.allocate_storage_key("enhanced", ".png")
            self._storage.promote_staged_file(staged_path, storage_key)
        except Exception:
            self._storage.delete_staged_file(staged_path)
            raise

        return StagedUpscaleResult(
            storage_key=storage_key,
            validated_meta=validated,
        )

    def commit_variant(
        self,
        db: Session,
        *,
        prepared: PreparedUpscaleSource,
        staged: StagedUpscaleResult,
    ) -> UpscaleResponse:
        """Commit immutable enhanced Artwork row with rollback cleanup vs. uncertain-commit safety."""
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
                message="Project was archived while image enhancement was running.",
            )

        variant = Artwork(
            project_id=prepared.project_id,
            parent_artwork_id=prepared.source_artwork_id,
            storage_key=staged.storage_key,
            width_px=staged.validated_meta.width_px,
            height_px=staged.validated_meta.height_px,
            has_transparency=staged.validated_meta.has_transparency,
            processing_type="enhanced",
        )
        db.add(variant)

        try:
            db.flush()
        except (IntegrityError, DataError, ProgrammingError) as exc:
            db.rollback()
            self._storage.compensate_uncommitted_file(staged.storage_key)
            logger.warning(
                "Confirmed DB rejection before commit for enhanced variant (%s).",
                type(exc).__name__,
            )
            raise AppError(
                status_code=409,
                code="CONFLICT",
                message="Enhanced artwork metadata violated database integrity constraints.",
            ) from exc
        except SQLAlchemyError as exc:
            db.rollback()
            self._storage.compensate_uncommitted_file(staged.storage_key)
            logger.error(
                "Confirmed pre-commit DB error for enhanced variant (%s).",
                type(exc).__name__,
            )
            raise AppError(
                status_code=500,
                code="INTERNAL_SERVER_ERROR",
                message="Unable to persist enhanced artwork metadata.",
            ) from exc

        try:
            db.commit()
        except (IntegrityError, DataError, ProgrammingError) as exc:
            db.rollback()
            self._storage.compensate_uncommitted_file(staged.storage_key)
            raise AppError(
                status_code=409,
                code="CONFLICT",
                message="Enhanced artwork metadata could not be committed.",
            ) from exc
        except (OperationalError, TimeoutError, SQLAlchemyError) as exc:
            logger.error(
                "Uncertain DB commit outcome for enhanced variant "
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
                message="Enhanced artwork persistence status could not be confirmed.",
            ) from exc

        db.refresh(variant)
        result_meta = serialize_artwork_metadata(variant, prepared.root_original_id)

        dpi_comparison: DpiComparison | None = None
        if prepared.physical_width_cm is not None and prepared.physical_height_cm is not None:
            dpi_comparison = compute_dpi_comparison(
                before_width_px=prepared.source_metadata.width_px,
                before_height_px=prepared.source_metadata.height_px,
                after_width_px=result_meta.width_px,
                after_height_px=result_meta.height_px,
                physical_width_cm=prepared.physical_width_cm,
                physical_height_cm=prepared.physical_height_cm,
            )

        return UpscaleResponse(
            source_artwork=prepared.source_metadata,
            result_artwork=result_meta,
            scale=prepared.scale,
            dpi_comparison=dpi_comparison,
            quality_notice=UPSCALE_QUALITY_NOTICE,
            context=prepared.context,
        )
