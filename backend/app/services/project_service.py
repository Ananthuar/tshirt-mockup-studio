"""Project management service supporting draft creation, retrieval, and listing (docs/API.md §2.3)."""

from __future__ import annotations

from collections.abc import Iterable
import uuid

from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session, selectinload

from app.core.errors import AppError
from app.models import Artwork, Garment, Project, SurfaceDesign
from app.schemas.artwork import ArtworkMetadata, SurfaceName
from app.schemas.project import (
    ProjectCreateRequest,
    ProjectListFilterStatus,
    ProjectListResponse,
    ProjectResponse,
    ProjectSaveRequest,
    ProjectSummary,
    SurfacePlacementResponse,
    SurfacesMapResponse,
)

SURFACE_ORDER: tuple[SurfaceName, ...] = ("front", "back", "left_sleeve", "right_sleeve")


def resolve_original_artwork_ids(artworks: Iterable[Artwork]) -> dict[uuid.UUID, uuid.UUID]:
    """Walk parent_artwork_id pointers to resolve each artwork's root original ancestor ID."""
    by_id: dict[uuid.UUID, Artwork] = {art.id: art for art in artworks}
    resolved: dict[uuid.UUID, uuid.UUID] = {}

    for art_id, art in by_id.items():
        current = art
        visited: set[uuid.UUID] = {current.id}
        while current.parent_artwork_id is not None:
            parent = by_id.get(current.parent_artwork_id)
            if parent is None or parent.id in visited:
                break
            visited.add(parent.id)
            current = parent
        resolved[art_id] = current.id
    return resolved


def serialize_artwork_metadata(
    artwork: Artwork,
    original_artwork_id: uuid.UUID,
) -> ArtworkMetadata:
    """Convert an Artwork ORM row to the public API schema (never exposing storage_key)."""
    return ArtworkMetadata(
        id=artwork.id,
        project_id=artwork.project_id,
        parent_artwork_id=artwork.parent_artwork_id,
        original_artwork_id=original_artwork_id,
        processing_type=artwork.processing_type,  # type: ignore[arg-type]
        width_px=artwork.width_px,
        height_px=artwork.height_px,
        has_transparency=artwork.has_transparency,
        file_url=f"/api/v1/artworks/{artwork.id}/file",
        created_at=artwork.created_at,
    )


class ProjectManagementService:
    """Handles core project lifecycle operations required for uploads and studio foundation."""

    def __init__(self, db: Session) -> None:
        self._db = db

    def _serialize_project(self, project: Project) -> ProjectResponse:
        ordered_artworks = sorted(project.artworks, key=lambda item: item.created_at)
        root_ids = resolve_original_artwork_ids(ordered_artworks)

        surfaces_payload: dict[str, SurfacePlacementResponse | None] = {
            surface: None for surface in SURFACE_ORDER
        }
        for placement in project.surface_designs:
            surfaces_payload[placement.surface] = SurfacePlacementResponse(
                id=placement.id,
                artwork_id=placement.artwork_id,
                original_artwork_id=root_ids.get(placement.artwork_id, placement.artwork_id),
                position_x=placement.position_x,
                position_y=placement.position_y,
                width_cm=placement.width_cm,
                height_cm=placement.height_cm,
                rotation=placement.rotation,
                locked=placement.locked,
            )

        return ProjectResponse(
            id=project.id,
            garment_id=project.garment_id,
            calibration_version=project.garment.calibration_version,
            name=project.name,
            garment_color=project.garment_color,
            status=project.status,  # type: ignore[arg-type]
            surfaces=SurfacesMapResponse(**surfaces_payload),
            artworks=[
                serialize_artwork_metadata(art, root_ids.get(art.id, art.id))
                for art in ordered_artworks
            ],
            created_at=project.created_at,
            updated_at=project.updated_at,
        )

    def create_draft_project(
        self,
        payload: ProjectCreateRequest,
        *,
        commit: bool = True,
    ) -> ProjectResponse:
        """Create a new project initialized with status='draft' referencing an existing garment."""
        if payload.garment_id is not None:
            garment = self._db.get(Garment, payload.garment_id)
            if garment is None:
                raise AppError(
                    status_code=404,
                    code="RESOURCE_NOT_FOUND",
                    message="Specified garment calibration record was not found.",
                )
        else:
            garment = self._db.execute(
                select(Garment)
                .where(Garment.size == "M")
                .order_by(desc(Garment.calibration_version), Garment.name.asc())
                .limit(1)
            ).scalar_one_or_none()
            if garment is None:
                raise AppError(
                    status_code=404,
                    code="RESOURCE_NOT_FOUND",
                    message=(
                        "No default size M garment calibration record is currently available."
                    ),
                )

        project = Project(
            garment_id=garment.id,
            name=payload.name,
            garment_color=payload.garment_color,
            status="draft",
        )
        self._db.add(project)
        if commit:
            self._db.commit()
        else:
            self._db.flush()
        self._db.refresh(project)

        loaded = self._db.execute(
            select(Project)
            .where(Project.id == project.id)
            .options(
                selectinload(Project.garment),
                selectinload(Project.surface_designs),
                selectinload(Project.artworks),
            )
        ).scalar_one()
        return self._serialize_project(loaded)

    def get_project(self, project_id: uuid.UUID) -> ProjectResponse:
        """Retrieve an active (draft or saved) project; archived projects return 404 Not Found."""
        project = self._db.execute(
            select(Project)
            .where(Project.id == project_id)
            .options(
                selectinload(Project.garment),
                selectinload(Project.surface_designs),
                selectinload(Project.artworks),
            )
        ).scalar_one_or_none()

        if project is None or project.status == "archived":
            raise AppError(
                status_code=404,
                code="RESOURCE_NOT_FOUND",
                message="Requested project was not found.",
            )
        return self._serialize_project(project)

    def list_projects(
        self,
        *,
        status: ProjectListFilterStatus = "saved",
        limit: int = 20,
        offset: int = 0,
    ) -> ProjectListResponse:
        """List non-archived projects (saved by default) ordered by updated_at DESC."""
        total = self._db.execute(
            select(func.count(Project.id)).where(Project.status == status)
        ).scalar_one()

        rows = (
            self._db.execute(
                select(Project)
                .where(Project.status == status)
                .options(selectinload(Project.surface_designs))
                .order_by(desc(Project.updated_at))
                .limit(limit)
                .offset(offset)
            )
            .scalars()
            .all()
        )

        items: list[ProjectSummary] = []
        for project in rows:
            present = {sd.surface for sd in project.surface_designs}
            ordered_surfaces: list[SurfaceName] = [
                s for s in SURFACE_ORDER if s in present
            ]
            items.append(
                ProjectSummary(
                    id=project.id,
                    garment_id=project.garment_id,
                    name=project.name,
                    garment_color=project.garment_color,
                    status=project.status,  # type: ignore[arg-type]
                    configured_surfaces=ordered_surfaces,
                    created_at=project.created_at,
                    updated_at=project.updated_at,
                )
            )

        return ProjectListResponse(
            items=items,
            total=int(total),
            limit=limit,
            offset=offset,
        )

    def save_project(
        self,
        project_id: uuid.UUID,
        payload: ProjectSaveRequest,
    ) -> ProjectResponse:
        """Atomically save project fields and all four surfaces, transitioning draft -> saved."""
        project = self._db.execute(
            select(Project)
            .where(Project.id == project_id)
            .options(
                selectinload(Project.garment),
                selectinload(Project.surface_designs),
                selectinload(Project.artworks),
            )
        ).scalar_one_or_none()

        if project is None:
            raise AppError(
                status_code=404,
                code="RESOURCE_NOT_FOUND",
                message="Requested project was not found.",
            )
        if project.status == "archived":
            raise AppError(
                status_code=409,
                code="PROJECT_ARCHIVED",
                message="Archived projects cannot be modified.",
            )

        if payload.garment_id is not None and payload.garment_id != project.garment_id:
            target_garment = self._db.get(Garment, payload.garment_id)
            if target_garment is None:
                raise AppError(
                    status_code=404,
                    code="RESOURCE_NOT_FOUND",
                    message="Specified garment calibration record was not found.",
                )
            project.garment_id = target_garment.id

        surfaces_input = payload.surfaces.as_dict()
        project_artwork_ids = {art.id for art in project.artworks}

        # Validate every referenced artwork belongs strictly to this project before mutating.
        for surface in SURFACE_ORDER:
            placement = surfaces_input[surface]
            if placement is None:
                continue
            if placement.artwork_id not in project_artwork_ids:
                other = self._db.get(Artwork, placement.artwork_id)
                if other is not None:
                    raise AppError(
                        status_code=409,
                        code="CROSS_PROJECT_ARTWORK",
                        message="Surface placement cannot reference artwork from another project.",
                    )
                raise AppError(
                    status_code=404,
                    code="RESOURCE_NOT_FOUND",
                    message="Referenced artwork was not found.",
                )

        existing_by_surface: dict[str, SurfaceDesign] = {
            sd.surface: sd for sd in project.surface_designs
        }

        project.name = payload.name
        project.garment_color = payload.garment_color
        project.status = "saved"
        project.updated_at = func.now()  # type: ignore[assignment]

        for surface in SURFACE_ORDER:
            placement = surfaces_input[surface]
            existing_sd = existing_by_surface.get(surface)
            if placement is None:
                if existing_sd is not None:
                    self._db.delete(existing_sd)
            elif existing_sd is not None:
                existing_sd.artwork_id = placement.artwork_id
                existing_sd.position_x = placement.position_x
                existing_sd.position_y = placement.position_y
                existing_sd.width_cm = placement.width_cm
                existing_sd.height_cm = placement.height_cm
                existing_sd.rotation = placement.rotation
                existing_sd.locked = placement.locked
            else:
                self._db.add(
                    SurfaceDesign(
                        project_id=project.id,
                        artwork_id=placement.artwork_id,
                        surface=surface,
                        position_x=placement.position_x,
                        position_y=placement.position_y,
                        width_cm=placement.width_cm,
                        height_cm=placement.height_cm,
                        rotation=placement.rotation,
                        locked=placement.locked,
                    )
                )

        self._db.commit()
        self._db.expire_all()
        return self.get_project(project_id)

    def archive_project(self, project_id: uuid.UUID) -> None:
        """Soft-archive a project (status='archived'), preserving artworks and calibrations."""
        project = self._db.get(Project, project_id)
        if project is None:
            raise AppError(
                status_code=404,
                code="RESOURCE_NOT_FOUND",
                message="Requested project was not found.",
            )
        if project.status != "archived":
            project.status = "archived"
            project.updated_at = func.now()  # type: ignore[assignment]
            self._db.commit()
