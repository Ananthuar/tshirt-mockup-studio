"""SQLAlchemy ORM model for customer quotation requests and immutable design snapshots."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import TYPE_CHECKING, Any

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, Integer, String, Text, desc, func, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.project import Project


class QuoteRequest(Base):
    """Submitted customer quotation request with immutable JSONB snapshot (docs/DATABASE.md §2.5, §3.5)."""

    __tablename__ = "quote_requests"
    __table_args__ = (
        CheckConstraint("length(trim(customer_name)) > 0", name="customer_name_not_blank"),
        CheckConstraint(
            "length(trim(email)) > 3 AND position('@' in email) > 1",
            name="email_basic_format",
        ),
        CheckConstraint("quantity > 0", name="quantity_positive"),
        CheckConstraint(
            "jsonb_typeof(design_snapshot) = 'object'",
            name="design_snapshot_is_object",
        ),
        CheckConstraint(
            "status IN ('submitted', 'reviewed', 'quoted', 'closed')",
            name="status_valid",
        ),
        Index(
            "idx_quote_requests_project_id",
            "project_id",
            postgresql_where=text("project_id IS NOT NULL"),
        ),
        Index("idx_quote_requests_status_created_at", "status", desc("created_at")),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True),
        primary_key=True,
        nullable=False,
        server_default=text("gen_random_uuid()"),
    )
    project_id: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey(
            "projects.id",
            ondelete="SET NULL",
            name="fk_quote_requests_project_id_projects",
        ),
        nullable=True,
        default=None,
    )
    customer_name: Mapped[str] = mapped_column(String(160), nullable=False)
    email: Mapped[str] = mapped_column(String(254), nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    notes: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
        default=None,
    )
    design_snapshot: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="submitted",
        server_default=text("'submitted'"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    project: Mapped[Project | None] = relationship(back_populates="quote_requests")
