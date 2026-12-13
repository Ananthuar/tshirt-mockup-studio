"""Create durable idempotency_keys infrastructure table for API Idempotency-Key support.

Revision ID: c4e8a91f2b30
Revises: 92dfcc045fd4
Create Date: 2026-12-13 22:12:00.000000+00:00
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "c4e8a91f2b30"
down_revision: str | Sequence[str] | None = "92dfcc045fd4"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add idempotency_keys table for durable deduplication on POST /projects and POST /quotes."""
    op.create_table(
        "idempotency_keys",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("scope_key", sa.String(length=200), nullable=False),
        sa.Column("idempotency_key", sa.String(length=128), nullable=False),
        sa.Column("request_hash", sa.String(length=64), nullable=False),
        sa.Column("response_status_code", sa.Integer(), nullable=False),
        sa.Column(
            "response_body",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "length(trim(scope_key)) > 0",
            name=op.f("ck_idempotency_keys_scope_key_not_blank"),
        ),
        sa.CheckConstraint(
            "length(trim(idempotency_key)) > 0",
            name=op.f("ck_idempotency_keys_idempotency_key_not_blank"),
        ),
        sa.CheckConstraint(
            "length(request_hash) = 64",
            name=op.f("ck_idempotency_keys_request_hash_sha256_len"),
        ),
        sa.CheckConstraint(
            "response_status_code BETWEEN 100 AND 599",
            name=op.f("ck_idempotency_keys_response_status_code_valid"),
        ),
        sa.CheckConstraint(
            "jsonb_typeof(response_body) = 'object'",
            name=op.f("ck_idempotency_keys_response_body_is_object"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_idempotency_keys")),
        sa.UniqueConstraint(
            "scope_key",
            "idempotency_key",
            name="uq_idempotency_keys_scope_key",
        ),
    )
    op.create_index(
        "idx_idempotency_keys_expires_at",
        "idempotency_keys",
        ["expires_at"],
        unique=False,
    )


def downgrade() -> None:
    """Drop idempotency_keys infrastructure table."""
    op.drop_index("idx_idempotency_keys_expires_at", table_name="idempotency_keys")
    op.drop_table("idempotency_keys")
