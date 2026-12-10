from fastapi import APIRouter

from app.schemas.health import HealthResponse

router = APIRouter(tags=["Health"])


# Temporary Phase 5 liveness-only implementation: verifies FastAPI/HTTP
# liveness only. The full readiness contract in docs/API.md §2.1 and §9.3
# (database, storage, timestamp, and HTTP 503 checks) remains pending until
# PostgreSQL and FileStorageService are implemented.
@router.get("/health", response_model=HealthResponse)
def health_check() -> HealthResponse:
    return HealthResponse(status="ok")
