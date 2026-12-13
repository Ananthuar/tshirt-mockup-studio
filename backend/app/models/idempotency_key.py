"""SQLAlchemy ORM model for durable HTTP Idempotency-Key deduplication (API.md §10)."""

from __future__ import annotations

from datetime import datetime
from typing import Any
import uuid

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    Index,
    Integer,
    String,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class IdempotencyKey(Base):
    """Durable server-side Idempotency-Key record scoped by caller and operation."""

    __tablename__ = "idempotency_keys"
    __table_args__ = (
        CheckConstraint("length(trim(scope_key)) > 0", name="scope_key_not_blank"),
        CheckConstraint(
            "length(trim(idempotency_key)) > 0",
            name="idempotency_key_not_blank",
        ),
        CheckConstraint("length(request_hash) = 64", name="request_hash_sha256_len"),
        CheckConstraint(
            "response_status_code BETWEEN 100 AND 599",
            name="response_status_code_valid",
        ),
        CheckConstraint(
            "jsonb_typeof(response_body) = 'object'",
            name="response_body_is_object",
        ),
        UniqueConstraint(
            "scope_key",
            "idempotency_key",
            name="uq_idempotency_keys_scope_key",
        ),
        Index("idx_idempotency_keys_expires_at", "expires_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True),
        primary_key=True,
        nullable=False,
        server_default=text("gen_random_uuid()"),
    )
    scope_key: Mapped[str] = mapped_column(String(200), nullable=False)
    idempotency_key: Mapped[str] = mapped_column(String(128), nullable=False)
    request_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    response_status_code: Mapped[int] = mapped_column(Integer, nullable=False)
    response_body: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
    )
