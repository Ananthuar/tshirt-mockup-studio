"""FastAPI dependency factories for storage, image processing, and health checks."""

from __future__ import annotations

from collections.abc import Callable

from app.core.config import get_settings
from app.db.health import check_database_connectivity
from app.services.file_storage_service import FileStorageService
from app.services.image_processing_service import ImageProcessingService


def get_storage_service() -> FileStorageService:
    """Return a FileStorageService configured from typed application settings."""
    return FileStorageService.from_settings(get_settings())


def get_image_processing_service() -> ImageProcessingService:
    """Return an ImageProcessingService configured from typed application settings."""
    return ImageProcessingService.from_settings(get_settings())


def get_database_readiness_check() -> Callable[[], bool]:
    """Return the bounded read-only PostgreSQL connectivity probe callable."""
    return check_database_connectivity
