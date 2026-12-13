"""Centralized typed settings loaded from environment variables and backend/.env."""

from functools import lru_cache
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]
DEFAULT_ENV_FILE = BACKEND_DIR / ".env"
REQUIRED_DB_SCHEME = "postgresql+psycopg"


def _validate_psycopg_url(value: SecretStr | None, *, field_name: str) -> SecretStr | None:
    if value is None:
        return None
    raw = value.get_secret_value().strip()
    if not raw:
        raise ValueError(f"{field_name} must not be empty.")
    parsed = urlsplit(raw)
    if parsed.scheme != REQUIRED_DB_SCHEME:
        raise ValueError(
            f"{field_name} must use the explicit '{REQUIRED_DB_SCHEME}://' dialect."
        )
    if not parsed.hostname or not parsed.path or parsed.path == "/":
        raise ValueError(f"{field_name} must include a host and database name.")
    return SecretStr(raw)


def redact_database_target(secret_url: SecretStr) -> str:
    """Return a log-safe host:port/database identifier without credentials."""
    parsed = urlsplit(secret_url.get_secret_value())
    host = parsed.hostname or "unknown-host"
    port = f":{parsed.port}" if parsed.port else ""
    database = parsed.path.lstrip("/") or "unknown-db"
    return f"{parsed.scheme}://{host}{port}/{database}"


class Settings(BaseSettings):
    """Application settings loaded from process environment and gitignored backend/.env."""

    model_config = SettingsConfigDict(
        env_file=DEFAULT_ENV_FILE,
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    app_env: Literal["development", "test"] = "development"
    api_host: str = "127.0.0.1"
    api_port: int = Field(default=8000, ge=1, le=65535)

    database_url: SecretStr
    database_migration_url: SecretStr | None = None
    test_database_url: SecretStr | None = None
    test_database_migration_url: SecretStr | None = None

    storage_root: str = "./storage"

    db_pool_size: int = Field(default=5, ge=1, le=20)
    db_max_overflow: int = Field(default=5, ge=0, le=20)
    db_pool_timeout: int = Field(default=30, ge=1, le=120)
    db_pool_recycle: int = Field(default=1800, ge=60, le=86400)
    db_connect_timeout: int = Field(default=5, ge=1, le=30)
    db_healthcheck_timeout_ms: int = Field(default=3000, ge=100, le=30000)
    db_echo: bool = False

    @field_validator(
        "database_url",
        "database_migration_url",
        "test_database_url",
        "test_database_migration_url",
    )
    @classmethod
    def validate_database_urls(
        cls, value: SecretStr | None, info
    ) -> SecretStr | None:
        return _validate_psycopg_url(value, field_name=info.field_name)

    def get_database_url(self) -> str:
        return self.database_url.get_secret_value()

    def get_migration_database_url(self) -> str:
        if self.database_migration_url is None:
            raise RuntimeError(
                "DATABASE_MIGRATION_URL must be configured to run Alembic migrations."
            )
        return self.database_migration_url.get_secret_value()

    def get_test_database_url(self) -> str:
        if self.test_database_url is None:
            raise RuntimeError("TEST_DATABASE_URL must be configured to run database tests.")
        return self.test_database_url.get_secret_value()

    def get_test_migration_database_url(self) -> str:
        if self.test_database_migration_url is None:
            raise RuntimeError(
                "TEST_DATABASE_MIGRATION_URL must be configured to run migration tests."
            )
        return self.test_database_migration_url.get_secret_value()


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached typed application settings."""
    return Settings()  # type: ignore[call-arg]
