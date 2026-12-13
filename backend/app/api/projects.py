"""Core project lifecycle and authoritative print validation API endpoints (API.md §2.3, §2.7)."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Body, Depends, Header, Query, Response, status
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.schemas.project import (
    ProjectCreateRequest,
    ProjectListFilterStatus,
    ProjectListResponse,
    ProjectResponse,
    ProjectSaveRequest,
)
from app.schemas.validation import ProjectValidateRequest, ProjectValidationResponse
from app.services.idempotency_service import IdempotencyService, build_scope_key
from app.services.print_validation_service import PrintValidationService
from app.services.project_service import ProjectManagementService

router = APIRouter(prefix="/projects", tags=["Projects"])


@router.post("", response_model=ProjectResponse, status_code=status.HTTP_201_CREATED)
def create_project(
    payload: ProjectCreateRequest = Body(default_factory=ProjectCreateRequest),
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    db: Session = Depends(get_db),
) -> JSONResponse:
    """Create a new backend draft project (supporting optional durable Idempotency-Key)."""
    project_service = ProjectManagementService(db)
    idem_service = IdempotencyService(db)
    scope_key = build_scope_key(method="POST", route_key="/api/v1/projects")

    def _create() -> dict:
        created = project_service.create_draft_project(payload, commit=False)
        return created.model_dump(mode="json")

    status_code, body, _replayed = idem_service.run(
        scope_key=scope_key,
        raw_idempotency_key=idempotency_key,
        canonical_payload=payload.model_dump(mode="json"),
        status_code=status.HTTP_201_CREATED,
        execute_fn=_create,
    )
    return JSONResponse(
        content=body,
        status_code=status_code,
        headers={"Cache-Control": "private, no-store"},
    )


@router.get("", response_model=ProjectListResponse)
def list_projects(
    response: Response,
    project_status: ProjectListFilterStatus = Query(default="saved", alias="status"),
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
) -> ProjectListResponse:
    """List saved (default) or draft projects ordered by updated_at DESC, excluding archived."""
    response.headers["Cache-Control"] = "private, no-store"
    service = ProjectManagementService(db)
    return service.list_projects(status=project_status, limit=limit, offset=offset)


@router.get("/{project_id}", response_model=ProjectResponse)
def get_project(
    project_id: uuid.UUID,
    response: Response,
    db: Session = Depends(get_db),
) -> ProjectResponse:
    """Retrieve complete project metadata, surfaces, and artwork lineage."""
    response.headers["Cache-Control"] = "private, no-store"
    service = ProjectManagementService(db)
    return service.get_project(project_id)


@router.put("/{project_id}", response_model=ProjectResponse)
def save_project(
    project_id: uuid.UUID,
    payload: ProjectSaveRequest,
    response: Response,
    db: Session = Depends(get_db),
) -> ProjectResponse:
    """Atomically save project name, garment colour, and all four garment surfaces."""
    response.headers["Cache-Control"] = "private, no-store"
    service = ProjectManagementService(db)
    return service.save_project(project_id, payload)


@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
def archive_project(
    project_id: uuid.UUID,
    db: Session = Depends(get_db),
) -> Response:
    """Soft-archive a project (idempotent 204 No Content; preserves artworks and calibrations)."""
    service = ProjectManagementService(db)
    service.archive_project(project_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{project_id}/validate", response_model=ProjectValidationResponse)
def validate_project(
    project_id: uuid.UUID,
    response: Response,
    payload: ProjectValidateRequest | None = Body(default=None),
    db: Session = Depends(get_db),
) -> ProjectValidationResponse:
    """Authoritatively validate persisted or unsaved project placements without modifying DB."""
    response.headers["Cache-Control"] = "private, no-store"
    service = PrintValidationService(db)
    return service.validate_project(project_id, payload)
