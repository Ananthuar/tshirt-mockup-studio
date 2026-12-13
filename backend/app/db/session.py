"""Synchronous SQLAlchemy engine, connection pool, and request-scoped session dependency."""

from collections.abc import Iterator
from urllib.parse import urlsplit

from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import NullPool, QueuePool

from app.core.config import REQUIRED_DB_SCHEME, Settings, get_settings

_engine: Engine | None = None
_session_factory: sessionmaker[Session] | None = None


def create_db_engine(
    database_url: str,
    *,
    settings: Settings | None = None,
    pool_size: int | None = None,
    max_overflow: int | None = None,
    pool_timeout: int | None = None,
    pool_recycle: int | None = None,
    connect_timeout: int | None = None,
    echo: bool | None = None,
    use_null_pool: bool = False,
) -> Engine:
    """Create a synchronous SQLAlchemy Engine enforcing explicit postgresql+psycopg dialect."""
    parsed = urlsplit(database_url)
    if parsed.scheme != REQUIRED_DB_SCHEME:
        raise ValueError(
            f"Database engine requires the explicit '{REQUIRED_DB_SCHEME}://' dialect."
        )

    cfg = settings
    resolved_connect_timeout = (
        connect_timeout
        if connect_timeout is not None
        else (cfg.db_connect_timeout if cfg else 5)
    )
    resolved_echo = echo if echo is not None else (cfg.db_echo if cfg else False)

    if use_null_pool:
        return create_engine(
            database_url,
            poolclass=NullPool,
            connect_args={"connect_timeout": resolved_connect_timeout},
            echo=resolved_echo,
        )

    resolved_pool_size = (
        pool_size if pool_size is not None else (cfg.db_pool_size if cfg else 5)
    )
    resolved_max_overflow = (
        max_overflow if max_overflow is not None else (cfg.db_max_overflow if cfg else 5)
    )
    resolved_pool_timeout = (
        pool_timeout if pool_timeout is not None else (cfg.db_pool_timeout if cfg else 30)
    )
    resolved_pool_recycle = (
        pool_recycle if pool_recycle is not None else (cfg.db_pool_recycle if cfg else 1800)
    )

    return create_engine(
        database_url,
        poolclass=QueuePool,
        pool_size=resolved_pool_size,
        max_overflow=resolved_max_overflow,
        pool_timeout=resolved_pool_timeout,
        pool_recycle=resolved_pool_recycle,
        pool_pre_ping=True,
        connect_args={"connect_timeout": resolved_connect_timeout},
        echo=resolved_echo,
    )


def get_engine() -> Engine:
    """Return the lazily initialized singleton SQLAlchemy Engine for runtime requests."""
    global _engine
    if _engine is None:
        settings = get_settings()
        _engine = create_db_engine(settings.get_database_url(), settings=settings)
    return _engine


def get_session_factory() -> sessionmaker[Session]:
    """Return the lazily initialized sessionmaker bound to the runtime Engine."""
    global _session_factory
    if _session_factory is None:
        _session_factory = sessionmaker(
            bind=get_engine(),
            class_=Session,
            autoflush=False,
            expire_on_commit=False,
        )
    return _session_factory


def dispose_engine() -> None:
    """Dispose the runtime SQLAlchemy Engine and clear cached session factory on shutdown."""
    global _engine, _session_factory
    if _engine is not None:
        _engine.dispose()
        _engine = None
    _session_factory = None


def get_db() -> Iterator[Session]:
    """FastAPI dependency providing a request-scoped Session with rollback and cleanup."""
    session = get_session_factory()()
    try:
        yield session
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()
