"""Complete readiness endpoint verifying PostgreSQL and storage root accessibility (API.md §2.1)."""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime, timezone

from fastapi import APIRouter, Depends

from app.api.dependencies import get_database_readiness_check, get_storage_service
from app.core.errors import AppError
from app.schemas.health import HealthResponse
from app.services.file_storage_service import FileStorageService

router = APIRouter(tags=["Health"])


def _utc_iso_timestamp() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


@router.get("/health", response_model=HealthResponse)
def health_check(
    db_probe: Callable[[], bool] = Depends(get_database_readiness_check),
    storage: FileStorageService = Depends(get_storage_service),
) -> HealthResponse:
    """Verify PostgreSQL connectivity and backend storage root accessibility without side effects.

    Returns 200 OK when both dependencies are healthy, or 503 Service Unavailable using the
    unified API error envelope (code='SERVICE_UNHEALTHY') with sanitized component statuses.
    """
    timestamp = _utc_iso_timestamp()
    db_ok = bool(db_probe())
    storage_ok = bool(storage.check_accessibility())

    if db_ok and storage_ok:
        return HealthResponse(
            status="ok",
            database="ok",
            storage="ok",
            timestamp=timestamp,
        )

    raise AppError(
        status_code=503,
        code="SERVICE_UNHEALTHY",
        message="One or more critical backend dependencies are unavailable.",
        details=[
            {"field": "database", "message": "ok" if db_ok else "unavailable"},
            {"field": "storage", "message": "ok" if storage_ok else "unavailable"},
            {"field": "timestamp", "message": timestamp},
        ],
    )
