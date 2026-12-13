"""Alembic migration environment wired to typed Settings and SQLAlchemy Base.metadata."""

from __future__ import annotations

from logging.config import fileConfig
from pathlib import Path
import sys
from urllib.parse import urlsplit

from alembic import context

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import get_settings  # noqa: E402
from app.db.base import Base  # noqa: E402
from app.db.session import create_db_engine  # noqa: E402
import app.models  # noqa: E402, F401  # Registers all five core ORM models on Base.metadata

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata


def resolve_migration_url() -> str:
    """Resolve the migration database URL from typed settings without hardcoded credentials."""
    settings = get_settings()
    x_args = context.get_x_argument(as_dictionary=True)
    target = x_args.get("target") or config.attributes.get("migration_target") or "dev"

    if target == "test":
        url = settings.get_test_migration_database_url()
        db_name = urlsplit(url).path.lstrip("/")
        if not db_name.endswith("_test"):
            raise RuntimeError(
                f"Refusing test migration against non-test database '{db_name}'."
            )
        return url

    if target == "dev":
        return settings.get_migration_database_url()

    raise ValueError(f"Unsupported Alembic migration target '{target}'. Expected 'dev' or 'test'.")


def run_migrations_offline() -> None:
    """Run migrations in offline SQL-script mode."""
    url = resolve_migration_url()
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        compare_type=True,
        compare_server_default=True,
        dialect_opts={"paramstyle": "named"},
    )

    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    """Run migrations in online mode using an explicit NullPool psycopg3 engine."""
    settings = get_settings()
    connectable = create_db_engine(
        resolve_migration_url(),
        settings=settings,
        use_null_pool=True,
    )

    try:
        with connectable.connect() as connection:
            context.configure(
                connection=connection,
                target_metadata=target_metadata,
                compare_type=True,
                compare_server_default=True,
            )

            with context.begin_transaction():
                context.run_migrations()
    finally:
        connectable.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
