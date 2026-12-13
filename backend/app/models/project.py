"""SQLAlchemy ORM model for garment customization projects."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, desc, func, text
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.artwork import Artwork
    from app.models.garment import Garment
    from app.models.quote_request import QuoteRequest
    from app.models.surface_design import SurfaceDesign


class Project(Base):
    """Customization project lifecycle and garment colour record (docs/DATABASE.md §2.2, §3.2)."""

    __tablename__ = "projects"
    __table_args__ = (
        CheckConstraint("length(trim(name)) > 0", name="name_not_blank"),
        CheckConstraint(
            "garment_color ~ '^#[0-9A-Fa-f]{6}$'",
            name="garment_color_hex",
        ),
        CheckConstraint(
            "status IN ('draft', 'saved', 'archived')",
            name="status_valid",
        ),
        CheckConstraint("updated_at >= created_at", name="updated_at_gte_created_at"),
        Index("idx_projects_garment_id", "garment_id"),
        Index("idx_projects_status_updated_at", "status", desc("updated_at")),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True),
        primary_key=True,
        nullable=False,
        server_default=text("gen_random_uuid()"),
    )
    garment_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey(
            "garments.id",
            ondelete="RESTRICT",
            name="fk_projects_garment_id_garments",
        ),
        nullable=False,
    )
    name: Mapped[str] = mapped_column(
        String(160),
        nullable=False,
        default="Untitled Project",
        server_default=text("'Untitled Project'"),
    )
    garment_color: Mapped[str] = mapped_column(
        String(7),
        nullable=False,
        default="#FFFFFF",
        server_default=text("'#FFFFFF'"),
    )
    status: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default="draft",
        server_default=text("'draft'"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

    garment: Mapped[Garment] = relationship(back_populates="projects")
    artworks: Mapped[list[Artwork]] = relationship(
        back_populates="project",
        foreign_keys="Artwork.project_id",
        passive_deletes="all",
    )
    surface_designs: Mapped[list[SurfaceDesign]] = relationship(
        back_populates="project",
        foreign_keys="SurfaceDesign.project_id",
        passive_deletes=True,
    )
    quote_requests: Mapped[list[QuoteRequest]] = relationship(
        back_populates="project",
        passive_deletes="all",
    )
