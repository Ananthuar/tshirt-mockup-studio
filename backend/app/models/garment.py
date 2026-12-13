"""SQLAlchemy ORM model for garments catalog and versioned physical calibrations."""

from __future__ import annotations

import uuid
from typing import TYPE_CHECKING, Any

from sqlalchemy import CheckConstraint, Integer, String, Text, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.project import Project


class Garment(Base):
    """Catalog and immutable versioned calibration record for a garment (docs/DATABASE.md §2.1, §3.1)."""

    __tablename__ = "garments"
    __table_args__ = (
        UniqueConstraint(
            "name",
            "size",
            "calibration_version",
            name="uq_garments_name_size_calibration_version",
        ),
        CheckConstraint("length(trim(name)) > 0", name="name_not_blank"),
        CheckConstraint("length(trim(size)) > 0", name="size_not_blank"),
        CheckConstraint("calibration_version >= 1", name="calibration_version_positive"),
        CheckConstraint("length(trim(model_url)) > 0", name="model_url_not_blank"),
        CheckConstraint(
            "jsonb_typeof(surface_config) = 'object'",
            name="surface_config_is_object",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True),
        primary_key=True,
        nullable=False,
        server_default=text("gen_random_uuid()"),
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    size: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default="M",
        server_default=text("'M'"),
    )
    calibration_version: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=1,
        server_default=text("1"),
    )
    model_url: Mapped[str] = mapped_column(Text, nullable=False)
    surface_config: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)

    projects: Mapped[list[Project]] = relationship(
        back_populates="garment",
        passive_deletes="all",
    )
