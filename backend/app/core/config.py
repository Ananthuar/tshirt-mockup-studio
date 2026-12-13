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

    # Backend-managed local storage and configurable upload/image limits
    storage_root: str = "./storage"
    max_upload_bytes: int = Field(default=15 * 1024 * 1024, ge=1024, le=100 * 1024 * 1024)
    max_image_width_px: int = Field(default=10_000, ge=64, le=50_000)
    max_image_height_px: int = Field(default=10_000, ge=64, le=50_000)
    max_image_pixels: int = Field(default=40_000_000, ge=4096, le=200_000_000)

    # AI model cache, bounded CPU inference concurrency, timeouts, and output caps
    ai_models_dir: str = "./ai_models"
    ai_bg_model_name: str = "u2net"
    ai_upscale_model_name: str = "realesr-general-x4v3"
    ai_max_concurrency: int = Field(default=1, ge=1, le=2)
    ai_concurrency_wait_timeout_seconds: float = Field(default=60.0, ge=0.1, le=300.0)
    ai_inference_timeout_seconds: float = Field(default=120.0, ge=1.0, le=600.0)
    ai_cpu_threads: int = Field(default=4, ge=1, le=16)
    ai_upscale_tile_size: int = Field(default=256, ge=64, le=1024)
    ai_upscale_tile_pad: int = Field(default=16, ge=4, le=64)
    ai_max_bg_input_pixels: int = Field(default=16_000_000, ge=4096, le=40_000_000)
    ai_max_upscale_input_pixels: int = Field(default=4_000_000, ge=4096, le=16_000_000)
    ai_max_output_width_px: int = Field(default=8_192, ge=64, le=16_384)
    ai_max_output_height_px: int = Field(default=8_192, ge=64, le=16_384)
    ai_max_output_pixels: int = Field(default=25_000_000, ge=4096, le=64_000_000)
    ai_max_output_bytes: int = Field(default=30 * 1024 * 1024, ge=4096, le=100 * 1024 * 1024)

    # Durable idempotency retention and bounded design export resource caps
    idempotency_ttl_hours: int = Field(default=24, ge=1, le=720)
    export_max_surface_pixels: int = Field(default=25_000_000, ge=65_536, le=64_000_000)
    export_max_total_bytes: int = Field(default=50 * 1024 * 1024, ge=65_536, le=200 * 1024 * 1024)

    # Explicit loopback frontend CORS origins (comma-separated; wildcard '*' is rejected)
    cors_allowed_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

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

    @field_validator("cors_allowed_origins")
    @classmethod
    def validate_cors_origins(cls, value: str) -> str:
        origins = [item.strip() for item in value.split(",") if item.strip()]
        if not origins:
            raise ValueError("cors_allowed_origins must specify at least one explicit origin.")
        for origin in origins:
            if "*" in origin:
                raise ValueError("Wildcard CORS origins are not permitted.")
            parsed = urlsplit(origin)
            if parsed.scheme not in {"http", "https"} or not parsed.netloc:
                raise ValueError(f"Invalid CORS origin: '{origin}'.")
        return ",".join(origins)

    def get_cors_allowed_origins(self) -> list[str]:
        return [item.strip() for item in self.cors_allowed_origins.split(",") if item.strip()]

    def get_storage_root_path(self) -> Path:
        raw = Path(self.storage_root)
        if not raw.is_absolute():
            raw = BACKEND_DIR / raw
        return raw.resolve(strict=False)

    def get_ai_models_dir_path(self) -> Path:
        raw = Path(self.ai_models_dir)
        if not raw.is_absolute():
            raw = BACKEND_DIR / raw
        return raw.resolve(strict=False)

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
