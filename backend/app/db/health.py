"""Internal read-only PostgreSQL connectivity probe for future readiness integration."""

import logging

from sqlalchemy import Engine, text
from sqlalchemy.exc import SQLAlchemyError

from app.core.config import get_settings, redact_database_target
from app.db.session import get_engine

logger = logging.getLogger(__name__)


def check_database_connectivity(
    engine: Engine | None = None,
    timeout_ms: int | None = None,
) -> bool:
    """Verify PostgreSQL connectivity using a bounded read-only SELECT 1 query.

    Never raises raw driver/SQL errors or logs database credentials. Returns True when
    PostgreSQL responds cleanly within the configured timeout, False otherwise.
    """
    settings = get_settings() if (engine is None or timeout_ms is None) else None
    resolved_timeout_ms = (
        timeout_ms
        if timeout_ms is not None
        else (settings.db_healthcheck_timeout_ms if settings else 3000)
    )
    target_engine = engine if engine is not None else get_engine()

    try:
        with target_engine.connect() as connection:
            connection.execute(
                text("SELECT set_config('statement_timeout', :timeout_ms, true)"),
                {"timeout_ms": str(resolved_timeout_ms)},
            )
            result = connection.execute(text("SELECT 1")).scalar_one()
            connection.rollback()
            return result == 1
    except SQLAlchemyError as exc:
        target_label = (
            redact_database_target(settings.database_url)
            if settings is not None
            else "configured-engine"
        )
        logger.warning(
            "PostgreSQL connectivity probe failed for %s (%s).",
            target_label,
            type(exc).__name__,
        )
        return False
