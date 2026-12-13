"""Trusted official AI model registry, integrity verification, and provisioning CLI.

Model weights live strictly inside the gitignored AI_MODELS_DIR (default: backend/ai_models/).
Every model file is verified against its expected byte size and SHA-256 digest before loading
so tampered or untrusted serialized weights are rejected.

Provision or verify models manually:
    PYTHONPATH=backend backend/.venv/bin/python -s -m app.services.ai_model_manager
"""

from __future__ import annotations

from dataclasses import dataclass
import hashlib
import logging
from pathlib import Path
import threading

import requests

from app.core.config import Settings, get_settings
from app.core.errors import AppError

logger = logging.getLogger(__name__)

HASH_CHUNK_BYTES = 1024 * 1024


@dataclass(frozen=True, slots=True)
class AIModelSpec:
    """Trusted official model artifact specification with cryptographic integrity metadata."""

    name: str
    relative_path: str
    download_url: str
    expected_bytes: int
    sha256: str
    license_name: str
    source_repo: str


TRUSTED_MODELS: dict[str, AIModelSpec] = {
    "u2net": AIModelSpec(
        name="u2net",
        relative_path="u2net/models/u2net/u2net.onnx",
        download_url="https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2net.onnx",
        expected_bytes=175_997_641,
        sha256="8d10d2f3bb75ae3b6d527c77944fc5e7dcd94b29809d47a739a7a728a912b491",
        license_name="Apache-2.0",
        source_repo="https://github.com/danielgatis/rembg",
    ),
    "realesr-general-x4v3": AIModelSpec(
        name="realesr-general-x4v3",
        relative_path="realesrgan/realesr-general-x4v3.pth",
        download_url="https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/realesr-general-x4v3.pth",
        expected_bytes=4_885_111,
        sha256="8dc7edb9ac80ccdc30c3a5dca6616509367f05fbc184ad95b731f05bece96292",
        license_name="BSD-3-Clause",
        source_repo="https://github.com/xinntao/Real-ESRGAN",
    ),
}


def compute_file_sha256(file_path: Path) -> str:
    """Stream-compute SHA-256 hex digest of a local file."""
    digest = hashlib.sha256()
    with file_path.open("rb") as fh:
        while True:
            chunk = fh.read(HASH_CHUNK_BYTES)
            if not chunk:
                break
            digest.update(chunk)
    return digest.hexdigest()


class AIModelManager:
    """Resolves and cryptographically verifies local official AI model weights."""

    def __init__(self, models_dir: Path) -> None:
        self._models_dir = models_dir.resolve(strict=False)
        self._lock = threading.Lock()
        # Cache verified (path, mtime_ns, size) tuples so repeated inference calls do not re-hash 176 MB.
        self._verified_cache: dict[str, tuple[Path, int, int]] = {}

    @classmethod
    def from_settings(cls, settings: Settings | None = None) -> AIModelManager:
        cfg = settings if settings is not None else get_settings()
        return cls(models_dir=cfg.get_ai_models_dir_path())

    @property
    def models_dir(self) -> Path:
        return self._models_dir

    def get_u2net_home(self) -> Path:
        """Return the project-local U2NET_HOME directory inside AI_MODELS_DIR."""
        return self._models_dir / "u2net"

    def get_model_spec(self, model_name: str) -> AIModelSpec:
        spec = TRUSTED_MODELS.get(model_name)
        if spec is None:
            raise AppError(
                status_code=503,
                code="AI_SERVICE_UNAVAILABLE",
                message=f"Configured AI model '{model_name}' is not in the trusted model registry.",
            )
        return spec

    def resolve_model_path(self, model_name: str) -> Path:
        """Return the contained local path for a trusted model artifact."""
        spec = self.get_model_spec(model_name)
        target = (self._models_dir / spec.relative_path).resolve(strict=False)
        if not target.is_relative_to(self._models_dir):
            raise AppError(
                status_code=503,
                code="AI_SERVICE_UNAVAILABLE",
                message="Resolved AI model path escaped configured models directory.",
            )
        return target

    def verify_model_ready(self, model_name: str) -> Path:
        """Verify model file exists, is not a symlink, and matches trusted size and SHA-256."""
        spec = self.get_model_spec(model_name)
        target = self.resolve_model_path(model_name)

        if target.is_symlink() or not target.exists() or not target.is_file():
            raise AppError(
                status_code=503,
                code="AI_SERVICE_UNAVAILABLE",
                message=(
                    f"Required AI model '{spec.name}' is not installed locally. "
                    "Provision models with 'python -s -m app.services.ai_model_manager'."
                ),
            )

        stat = target.stat()
        with self._lock:
            cached = self._verified_cache.get(model_name)
            if cached == (target, stat.st_mtime_ns, stat.st_size):
                return target

        if stat.st_size != spec.expected_bytes:
            logger.error(
                "AI model '%s' byte size mismatch (expected=%d, actual=%d).",
                spec.name,
                spec.expected_bytes,
                stat.st_size,
            )
            raise AppError(
                status_code=503,
                code="AI_SERVICE_UNAVAILABLE",
                message=f"Local AI model '{spec.name}' failed integrity verification.",
            )

        actual_sha256 = compute_file_sha256(target)
        if actual_sha256 != spec.sha256:
            logger.error(
                "AI model '%s' SHA-256 mismatch (expected=%s, actual=%s).",
                spec.name,
                spec.sha256,
                actual_sha256,
            )
            raise AppError(
                status_code=503,
                code="AI_SERVICE_UNAVAILABLE",
                message=f"Local AI model '{spec.name}' failed SHA-256 checksum verification.",
            )

        with self._lock:
            self._verified_cache[model_name] = (target, stat.st_mtime_ns, stat.st_size)
        return target

    def download_and_verify_model(self, model_name: str, *, timeout: int = 180) -> Path:
        """Download an official model atomically if missing and verify its SHA-256 checksum."""
        spec = self.get_model_spec(model_name)
        target = self.resolve_model_path(model_name)

        try:
            return self.verify_model_ready(model_name)
        except AppError:
            pass

        target.parent.mkdir(parents=True, exist_ok=True)
        tmp_path = target.with_name(f".{target.name}.download.tmp")
        try:
            with requests.get(spec.download_url, stream=True, timeout=timeout) as resp:
                resp.raise_for_status()
                digest = hashlib.sha256()
                total = 0
                with tmp_path.open("wb") as out_fh:
                    for chunk in resp.iter_content(chunk_size=65536):
                        if chunk:
                            out_fh.write(chunk)
                            digest.update(chunk)
                            total += len(chunk)

            actual_sha256 = digest.hexdigest()
            if total != spec.expected_bytes or actual_sha256 != spec.sha256:
                tmp_path.unlink(missing_ok=True)
                raise AppError(
                    status_code=503,
                    code="AI_SERVICE_UNAVAILABLE",
                    message=(
                        f"Downloaded model '{spec.name}' failed checksum/size verification "
                        f"(bytes={total}, sha256={actual_sha256})."
                    ),
                )
            tmp_path.replace(target)
        except AppError:
            raise
        except Exception as exc:
            tmp_path.unlink(missing_ok=True)
            raise AppError(
                status_code=503,
                code="AI_SERVICE_UNAVAILABLE",
                message=f"Failed to download trusted AI model '{spec.name}'.",
            ) from exc

        return self.verify_model_ready(model_name)


def main() -> None:
    """CLI entry point to provision and verify both official AI models."""
    manager = AIModelManager.from_settings()
    for name in ("u2net", "realesr-general-x4v3"):
        spec = manager.get_model_spec(name)
        path = manager.download_and_verify_model(name)
        print(
            f"Verified {spec.name} ({spec.license_name}, {spec.expected_bytes} bytes, "
            f"sha256={spec.sha256[:16]}...) -> {path}"
        )


if __name__ == "__main__":
    main()
