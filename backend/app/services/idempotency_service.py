"""Durable PostgreSQL Idempotency-Key coordinator with advisory-lock concurrency serialization."""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime, timedelta, timezone
import hashlib
import json
import struct
from typing import Any

from sqlalchemy import delete, select, text
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.models.idempotency_key import IdempotencyKey

LOCAL_PROTOTYPE_CALLER_SCOPE = "local-prototype"


def normalize_idempotency_key(raw: str | None) -> str | None:
    """Validate and normalize an optional Idempotency-Key HTTP header."""
    if raw is None:
        return None
    trimmed = raw.strip()
    if not trimmed:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="Idempotency-Key header must not be blank.",
            details=[{"field": "Idempotency-Key", "message": "Must be a non-blank string up to 128 characters."}],
        )
    if len(trimmed) > 128 or any(ord(ch) < 32 or ord(ch) == 127 for ch in trimmed):
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="Idempotency-Key header is invalid.",
            details=[{"field": "Idempotency-Key", "message": "Must be printable ASCII/UTF-8 and at most 128 characters."}],
        )
    return trimmed


def build_scope_key(
    *,
    method: str,
    route_key: str,
    caller_id: str = LOCAL_PROTOTYPE_CALLER_SCOPE,
) -> str:
    """Build deterministic scope key combining caller identity and operation."""
    return f"{caller_id}:{method.upper()}:{route_key}"


def compute_request_hash(canonical_payload: Any) -> str:
    """Compute SHA-256 hex digest over canonical JSON representation of a request payload."""
    serialized = json.dumps(
        canonical_payload,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
        default=str,
    )
    return hashlib.sha256(serialized.encode("utf-8")).hexdigest()


def _advisory_lock_int64(scope_key: str, idempotency_key: str) -> int:
    digest = hashlib.sha256(f"{scope_key}\x1f{idempotency_key}".encode("utf-8")).digest()
    return struct.unpack(">q", digest[:8])[0]


class IdempotencyService:
    """Transactional server-side Idempotency-Key enforcement for retry-sensitive creation routes.

    Guarantees:
    1. Same key + equivalent payload within TTL -> replays original status & JSON response.
    2. Same key + different payload within TTL -> 409 IDEMPOTENCY_KEY_CONFLICT.
    3. Concurrent duplicate requests -> serialized via PostgreSQL pg_advisory_xact_lock.
    4. Business transaction failure/rollback -> idempotency record rolls back atomically too.
    """

    def __init__(self, db: Session, settings: Settings | None = None) -> None:
        self._db = db
        self._settings = settings if settings is not None else get_settings()

    def run(
        self,
        *,
        scope_key: str,
        raw_idempotency_key: str | None,
        canonical_payload: Any,
        status_code: int,
        execute_fn: Callable[[], dict[str, Any]],
    ) -> tuple[int, dict[str, Any], bool]:
        """Execute `execute_fn` idempotently within a single PostgreSQL transaction.

        Returns `(http_status_code, response_dict, was_replayed)`.
        `execute_fn` should flush DB mutations without calling `commit()` so the business
        write and idempotency record commit atomically together.
        """
        key = normalize_idempotency_key(raw_idempotency_key)
        if key is None:
            response_body = execute_fn()
            self._db.commit()
            return status_code, response_body, False

        request_hash = compute_request_hash(canonical_payload)
        lock_id = _advisory_lock_int64(scope_key, key)
        now = datetime.now(timezone.utc)

        try:
            # Serialize concurrent requests for the same (scope_key, idempotency_key) inside this txn.
            self._db.execute(
                text("SELECT pg_advisory_xact_lock(:lock_id)"),
                {"lock_id": lock_id},
            )

            existing = self._db.execute(
                select(IdempotencyKey).where(
                    IdempotencyKey.scope_key == scope_key,
                    IdempotencyKey.idempotency_key == key,
                )
            ).scalar_one_or_none()

            if existing is not None:
                if existing.expires_at > now:
                    if existing.request_hash != request_hash:
                        self._db.rollback()
                        raise AppError(
                            status_code=409,
                            code="IDEMPOTENCY_KEY_CONFLICT",
                            message=(
                                "Idempotency-Key was already used with a different request payload."
                            ),
                        )
                    replayed_status = existing.response_status_code
                    replayed_body = dict(existing.response_body)
                    self._db.rollback()
                    return replayed_status, replayed_body, True

                # Expired entry: remove so the key may be reused cleanly.
                self._db.execute(
                    delete(IdempotencyKey).where(IdempotencyKey.id == existing.id)
                )
                self._db.flush()

            response_body = execute_fn()
            expires_at = now + timedelta(hours=self._settings.idempotency_ttl_hours)
            record = IdempotencyKey(
                scope_key=scope_key,
                idempotency_key=key,
                request_hash=request_hash,
                response_status_code=status_code,
                response_body=response_body,
                expires_at=expires_at,
            )
            self._db.add(record)
            self._db.commit()
            return status_code, response_body, False
        except Exception:
            self._db.rollback()
            raise
