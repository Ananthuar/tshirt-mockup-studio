"""SQLAlchemy ORM model for independent per-surface artwork placements."""

from __future__ import annotations

import uuid
from decimal import Decimal
from typing import TYPE_CHECKING

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Numeric,
    String,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import DOUBLE_PRECISION
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.artwork import Artwork
    from app.models.project import Project


class SurfaceDesign(Base):
    """Per-surface placement and physical print transform record (docs/DATABASE.md §2.4, §3.4)."""

    __tablename__ = "surface_designs"
    __table_args__ = (
        UniqueConstraint(
            "project_id",
            "surface",
            name="uq_surface_designs_project_surface",
        ),
        ForeignKeyConstraint(
            ["project_id", "artwork_id"],
            ["artworks.project_id", "artworks.id"],
            ondelete="RESTRICT",
            name="fk_surface_designs_project_artwork_artworks",
        ),
        CheckConstraint(
            "surface IN ('front', 'back', 'left_sleeve', 'right_sleeve')",
            name="surface_valid",
        ),
        CheckConstraint(
            "position_x <> 'NaN'::double precision "
            "AND position_x > '-Infinity'::double precision "
            "AND position_x < 'Infinity'::double precision",
            name="position_x_finite",
        ),
        CheckConstraint(
            "position_y <> 'NaN'::double precision "
            "AND position_y > '-Infinity'::double precision "
            "AND position_y < 'Infinity'::double precision",
            name="position_y_finite",
        ),
        CheckConstraint(
            "width_cm <> 'NaN'::numeric "
            "AND width_cm > 0 "
            "AND width_cm < 'Infinity'::numeric",
            name="width_cm_valid",
        ),
        CheckConstraint(
            "height_cm <> 'NaN'::numeric "
            "AND height_cm > 0 "
            "AND height_cm < 'Infinity'::numeric",
            name="height_cm_valid",
        ),
        CheckConstraint(
            "rotation <> 'NaN'::double precision "
            "AND rotation >= 0.0 "
            "AND rotation < 360.0",
            name="rotation_valid",
        ),
        Index("idx_surface_designs_artwork_project", "artwork_id", "project_id"),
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
            ondelete="CASCADE",
            name="fk_surface_designs_project_id_projects",
        ),
        nullable=False,
    )
    artwork_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True),
        nullable=False,
    )
    surface: Mapped[str] = mapped_column(String(16), nullable=False)
    position_x: Mapped[float] = mapped_column(
        DOUBLE_PRECISION,
        nullable=False,
        default=0.5,
        server_default=text("0.5"),
    )
    position_y: Mapped[float] = mapped_column(
        DOUBLE_PRECISION,
        nullable=False,
        default=0.5,
        server_default=text("0.5"),
    )
    width_cm: Mapped[Decimal] = mapped_column(Numeric(8, 2), nullable=False)
    height_cm: Mapped[Decimal] = mapped_column(Numeric(8, 2), nullable=False)
    rotation: Mapped[float] = mapped_column(
        DOUBLE_PRECISION,
        nullable=False,
        default=0.0,
        server_default=text("0.0"),
    )
    locked: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("false"),
    )

    project: Mapped[Project] = relationship(
        back_populates="surface_designs",
        foreign_keys=[project_id],
    )
    artwork: Mapped[Artwork] = relationship(
        back_populates="surface_designs",
        foreign_keys=[project_id, artwork_id],
        overlaps="project,surface_designs",
    )
