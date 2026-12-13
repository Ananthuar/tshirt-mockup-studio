"""FastAPI dependency factories for storage, image processing, AI runtimes, and health checks."""

from __future__ import annotations

from collections.abc import Callable

from fastapi import Depends

from app.core.config import get_settings
from app.db.health import check_database_connectivity
from app.services.ai_runtime import get_ai_runtime_registry
from app.services.background_removal_service import BackgroundRemovalService
from app.services.design_export_service import DesignExportService
from app.services.file_storage_service import FileStorageService
from app.services.image_enhancement_service import ImageEnhancementService
from app.services.image_processing_service import ImageProcessingService


def get_storage_service() -> FileStorageService:
    """Return a FileStorageService configured from typed application settings."""
    return FileStorageService.from_settings(get_settings())


def get_image_processing_service() -> ImageProcessingService:
    """Return an ImageProcessingService configured from typed application settings."""
    return ImageProcessingService.from_settings(get_settings())


def get_background_removal_service(
    storage: FileStorageService = Depends(get_storage_service),
    image_processor: ImageProcessingService = Depends(get_image_processing_service),
) -> BackgroundRemovalService:
    """Return BackgroundRemovalService backed by the process-wide reusable rembg runtime."""
    settings = get_settings()
    registry = get_ai_runtime_registry()
    return BackgroundRemovalService(
        storage=storage,
        image_processor=image_processor,
        engine=registry.bg_engine,
        concurrency_limiter=registry.concurrency_limiter,
        settings=settings,
    )


def get_image_enhancement_service(
    storage: FileStorageService = Depends(get_storage_service),
    image_processor: ImageProcessingService = Depends(get_image_processing_service),
) -> ImageEnhancementService:
    """Return ImageEnhancementService backed by the process-wide reusable Real-ESRGAN runtime."""
    settings = get_settings()
    registry = get_ai_runtime_registry()
    return ImageEnhancementService(
        storage=storage,
        image_processor=image_processor,
        engine=registry.upscale_engine,
        concurrency_limiter=registry.concurrency_limiter,
        settings=settings,
    )


def get_database_readiness_check() -> Callable[[], bool]:
    """Return the bounded read-only PostgreSQL connectivity probe callable."""
    return check_database_connectivity


def get_export_settings():
    """Return Settings for DesignExportService resource caps (overridable in tests)."""
    return get_settings()
