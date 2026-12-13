"""Core project lifecycle REST API endpoints (docs/API.md §2.3)."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Body, Depends, Query, Response, status
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.schemas.project import (
    ProjectCreateRequest,
    ProjectListFilterStatus,
    ProjectListResponse,
    ProjectResponse,
)
from app.services.project_service import ProjectManagementService

router = APIRouter(prefix="/projects", tags=["Projects"])


@router.post("", response_model=ProjectResponse, status_code=status.HTTP_201_CREATED)
def create_project(
    response: Response,
    payload: ProjectCreateRequest = Body(default_factory=ProjectCreateRequest),
    db: Session = Depends(get_db),
) -> ProjectResponse:
    """Create a new backend draft project."""
    response.headers["Cache-Control"] = "private, no-store"
    service = ProjectManagementService(db)
    return service.create_draft_project(payload)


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
