"""SQLAlchemy ORM model for uploaded original artworks and AI-processed variants."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.project import Project
    from app.models.surface_design import SurfaceDesign


class Artwork(Base):
    """Unified immutable artwork and variant lineage record (docs/DATABASE.md §2.3, §3.3, §4.2)."""

    __tablename__ = "artworks"
    __table_args__ = (
        UniqueConstraint("project_id", "id", name="uq_artworks_project_id_id"),
        UniqueConstraint("storage_key", name="uq_artworks_storage_key"),
        ForeignKeyConstraint(
            ["project_id", "parent_artwork_id"],
            ["artworks.project_id", "artworks.id"],
            ondelete="RESTRICT",
            name="fk_artworks_project_parent_artworks",
        ),
        CheckConstraint("parent_artwork_id IS DISTINCT FROM id", name="parent_not_self"),
        CheckConstraint(
            r"length(trim(storage_key)) > 0 "
            r"AND storage_key NOT LIKE '/%' "
            r"AND storage_key NOT LIKE '%..%' "
            r"AND storage_key NOT LIKE '%\\%'",
            name="storage_key_relative",
        ),
        CheckConstraint("width_px > 0", name="width_px_positive"),
        CheckConstraint("height_px > 0", name="height_px_positive"),
        CheckConstraint(
            "processing_type IN ('original', 'background_removed', 'enhanced')",
            name="processing_type_valid",
        ),
        CheckConstraint(
            "(processing_type = 'original' AND parent_artwork_id IS NULL) "
            "OR (processing_type IN ('background_removed', 'enhanced') "
            "AND parent_artwork_id IS NOT NULL)",
            name="lineage_consistency",
        ),
        Index(
            "idx_artworks_parent_project",
            "parent_artwork_id",
            "project_id",
            postgresql_where=text("parent_artwork_id IS NOT NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True),
        primary_key=True,
        nullable=False,
        server_default=text("gen_random_uuid()"),
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey(
            "projects.id",
            ondelete="RESTRICT",
            name="fk_artworks_project_id_projects",
        ),
        nullable=False,
    )
    parent_artwork_id: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        nullable=True,
        default=None,
    )
    storage_key: Mapped[str] = mapped_column(Text, nullable=False)
    width_px: Mapped[int] = mapped_column(Integer, nullable=False)
    height_px: Mapped[int] = mapped_column(Integer, nullable=False)
    has_transparency: Mapped[bool] = mapped_column(Boolean, nullable=False)
    processing_type: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="original",
        server_default=text("'original'"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    project: Mapped[Project] = relationship(
        back_populates="artworks",
        foreign_keys=[project_id],
    )
    parent_artwork: Mapped[Artwork | None] = relationship(
        remote_side=[project_id, id],
        foreign_keys=[project_id, parent_artwork_id],
        overlaps="project,artworks",
        back_populates="derived_artworks",
    )
    derived_artworks: Mapped[list[Artwork]] = relationship(
        foreign_keys=[project_id, parent_artwork_id],
        overlaps="project,artworks",
        back_populates="parent_artwork",
        passive_deletes="all",
    )
    surface_designs: Mapped[list[SurfaceDesign]] = relationship(
        back_populates="artwork",
        foreign_keys="[SurfaceDesign.project_id, SurfaceDesign.artwork_id]",
        overlaps="project,surface_designs",
        passive_deletes="all",
    )
