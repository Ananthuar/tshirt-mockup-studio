"""Backend-managed local file storage service with strict root containment (NFR-S4, NFR-R1)."""

from __future__ import annotations

import logging
import os
from pathlib import Path, PurePosixPath
from typing import BinaryIO, Literal
import uuid

from app.core.config import Settings, get_settings
from app.core.errors import AppError

logger = logging.getLogger(__name__)

StorageCategory = Literal["originals", "background_removed", "enhanced"]
ALLOWED_CATEGORIES: frozenset[str] = frozenset(
    {"originals", "background_removed", "enhanced"}
)
ALLOWED_EXTENSIONS: frozenset[str] = frozenset({".png", ".jpg", ".webp"})
TMP_SUBDIR = "tmp"
READ_CHUNK_BYTES = 64 * 1024


class StorageError(AppError):
    """Safe storage-layer error that never exposes internal host paths."""

    def __init__(
        self,
        *,
        status_code: int = 500,
        code: str = "STORAGE_ERROR",
        message: str = "File storage operation failed.",
    ) -> None:
        super().__init__(status_code=status_code, code=code, message=message)


class FileStorageService:
    """Manages local binary asset staging, atomic promotion, and contained retrieval.

    Never trusts client-supplied filenames, never exposes absolute paths or storage keys
    to callers, and does not provide permanent deletion of committed artworks.
    """

    def __init__(
        self,
        storage_root: Path,
        *,
        max_upload_bytes: int = 15 * 1024 * 1024,
    ) -> None:
        self._raw_root = storage_root
        self._root = storage_root.resolve(strict=False)
        self._max_upload_bytes = max_upload_bytes

    @classmethod
    def from_settings(cls, settings: Settings | None = None) -> FileStorageService:
        cfg = settings if settings is not None else get_settings()
        return cls(
            storage_root=cfg.get_storage_root_path(),
            max_upload_bytes=cfg.max_upload_bytes,
        )

    @property
    def storage_root(self) -> Path:
        return self._root

    @property
    def max_upload_bytes(self) -> int:
        return self._max_upload_bytes

    def ensure_storage_layout(self) -> None:
        """Create the configured storage root and standard category subdirectories if absent."""
        if self._raw_root.is_symlink():
            raise StorageError(message="Configured storage root must not be a symlink.")
        try:
            self._root.mkdir(parents=True, exist_ok=True)
            for subdir in (TMP_SUBDIR, *sorted(ALLOWED_CATEGORIES)):
                target = self._root / subdir
                if target.is_symlink():
                    raise StorageError(message="Storage subdirectory must not be a symlink.")
                target.mkdir(exist_ok=True)
        except StorageError:
            raise
        except OSError as exc:
            logger.error("Failed to prepare storage layout (%s).", type(exc).__name__)
            raise StorageError(message="File storage root could not be prepared.") from exc

    def check_accessibility(self) -> bool:
        """Side-effect-free readiness check verifying storage root exists and is accessible."""
        try:
            if self._raw_root.is_symlink():
                return False
            if not self._root.exists() or not self._root.is_dir():
                return False
            if not os.access(self._root, os.R_OK | os.W_OK | os.X_OK):
                return False
            # Reject symlinked category directories if present.
            for subdir in (TMP_SUBDIR, *ALLOWED_CATEGORIES):
                candidate = self._root / subdir
                if candidate.is_symlink():
                    return False
                if candidate.exists() and (
                    not candidate.is_dir()
                    or not os.access(candidate, os.R_OK | os.W_OK | os.X_OK)
                ):
                    return False
            return True
        except OSError:
            return False

    def allocate_storage_key(self, category: StorageCategory, extension: str) -> str:
        """Generate an opaque server-owned relative storage key for a verified asset."""
        if category not in ALLOWED_CATEGORIES:
            raise StorageError(
                status_code=400,
                code="INVALID_STORAGE_KEY",
                message="Unsupported asset storage category.",
            )
        normalized_ext = extension.lower()
        if normalized_ext not in ALLOWED_EXTENSIONS:
            raise StorageError(
                status_code=400,
                code="INVALID_STORAGE_KEY",
                message="Unsupported asset file extension.",
            )
        return f"{category}/{uuid.uuid4()}{normalized_ext}"

    def validate_relative_key(self, storage_key: str) -> PurePosixPath:
        """Validate a relative storage key against traversal, absolute paths, and invalid categories."""
        if not storage_key or not storage_key.strip():
            raise StorageError(
                status_code=400,
                code="INVALID_STORAGE_KEY",
                message="Storage key must not be empty.",
            )
        if "\x00" in storage_key or "\\" in storage_key or storage_key.startswith("/"):
            raise StorageError(
                status_code=400,
                code="INVALID_STORAGE_KEY",
                message="Invalid relative storage key.",
            )
        if ".." in storage_key:
            raise StorageError(
                status_code=400,
                code="INVALID_STORAGE_KEY",
                message="Path traversal sequences are forbidden in storage keys.",
            )
        posix_path = PurePosixPath(storage_key)
        parts = posix_path.parts
        if len(parts) != 2 or parts[0] not in ALLOWED_CATEGORIES:
            raise StorageError(
                status_code=400,
                code="INVALID_STORAGE_KEY",
                message="Storage key must reference an allowed category and filename.",
            )
        filename = parts[1]
        if filename in {"", ".", ".."} or "/" in filename:
            raise StorageError(
                status_code=400,
                code="INVALID_STORAGE_KEY",
                message="Invalid filename component in storage key.",
            )
        return posix_path

    def _resolve_contained_path(self, storage_key: str) -> Path:
        """Resolve a validated relative key strictly inside storage_root with symlink checks."""
        posix_path = self.validate_relative_key(storage_key)
        if self._raw_root.is_symlink():
            raise StorageError(message="Storage root must not be a symlink.")

        current = self._root
        for part in posix_path.parts:
            current = current / part
            if current.is_symlink():
                raise StorageError(
                    status_code=400,
                    code="INVALID_STORAGE_KEY",
                    message="Symbolic links are forbidden inside storage.",
                )

        resolved = current.resolve(strict=False)
        if not resolved.is_relative_to(self._root) or resolved == self._root:
            raise StorageError(
                status_code=400,
                code="INVALID_STORAGE_KEY",
                message="Resolved storage path escaped configured storage root.",
            )
        return resolved

    def _assert_staged_path_contained(self, staged_path: Path) -> Path:
        tmp_root = (self._root / TMP_SUBDIR).resolve(strict=False)
        if staged_path.is_symlink():
            raise StorageError(message="Staged file must not be a symlink.")
        resolved = staged_path.resolve(strict=False)
        if not resolved.is_relative_to(tmp_root) or resolved == tmp_root:
            raise StorageError(message="Staged path is outside the temporary staging area.")
        return resolved

    def stage_stream(self, stream: BinaryIO) -> tuple[Path, int]:
        """Stream incoming upload bytes into isolated temp staging while enforcing size limits."""
        self.ensure_storage_layout()
        tmp_dir = self._root / TMP_SUBDIR
        staged_path = tmp_dir / f"{uuid.uuid4()}.part"
        total_bytes = 0

        try:
            fd = os.open(staged_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, "wb") as out_file:
                while True:
                    chunk = stream.read(READ_CHUNK_BYTES)
                    if not chunk:
                        break
                    total_bytes += len(chunk)
                    if total_bytes > self._max_upload_bytes:
                        raise AppError(
                            status_code=413,
                            code="FILE_TOO_LARGE",
                            message=(
                                f"Uploaded file exceeds maximum allowed size of "
                                f"{self._max_upload_bytes} bytes."
                            ),
                        )
                    out_file.write(chunk)
                out_file.flush()
                os.fsync(out_file.fileno())
        except AppError:
            self.delete_staged_file(staged_path)
            raise
        except OSError as exc:
            self.delete_staged_file(staged_path)
            logger.error("Failed staging upload file (%s).", type(exc).__name__)
            raise StorageError(message="Unable to stage uploaded file.") from exc

        return staged_path, total_bytes

    def stage_bytes(
        self, payload: bytes, *, max_bytes: int | None = None
    ) -> tuple[Path, int]:
        """Stage in-memory bytes into isolated temp staging while enforcing size limits."""
        limit = self._max_upload_bytes if max_bytes is None else max_bytes
        if len(payload) > limit:
            raise AppError(
                status_code=413,
                code="FILE_TOO_LARGE",
                message=(
                    f"File payload exceeds maximum allowed size of {limit} bytes."
                ),
            )
        self.ensure_storage_layout()
        staged_path = (self._root / TMP_SUBDIR) / f"{uuid.uuid4()}.part"
        try:
            fd = os.open(staged_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, "wb") as out_file:
                out_file.write(payload)
                out_file.flush()
                os.fsync(out_file.fileno())
        except OSError as exc:
            self.delete_staged_file(staged_path)
            logger.error("Failed staging binary payload (%s).", type(exc).__name__)
            raise StorageError(message="Unable to stage binary payload.") from exc
        return staged_path, len(payload)

    def promote_staged_file(self, staged_path: Path, target_storage_key: str) -> Path:
        """Atomically promote a validated staged file to its immutable final storage key."""
        resolved_staged = self._assert_staged_path_contained(staged_path)
        if not resolved_staged.exists() or not resolved_staged.is_file():
            raise StorageError(message="Staged file is missing prior to promotion.")

        target_path = self._resolve_contained_path(target_storage_key)
        target_path.parent.mkdir(parents=True, exist_ok=True)
        if target_path.exists():
            raise StorageError(
                status_code=409,
                code="STORAGE_KEY_COLLISION",
                message="Target storage key already exists and cannot be overwritten.",
            )

        try:
            os.replace(resolved_staged, target_path)
        except OSError as exc:
            logger.error("Atomic file promotion failed (%s).", type(exc).__name__)
            raise StorageError(message="Failed to promote staged file.") from exc
        return target_path

    def delete_staged_file(self, staged_path: Path) -> None:
        """Best-effort cleanup strictly restricted to files inside storage_root/tmp/."""
        try:
            resolved = self._assert_staged_path_contained(staged_path)
            if resolved.exists() and resolved.is_file():
                resolved.unlink()
        except Exception as exc:
            logger.warning("Best-effort staged file cleanup failed (%s).", type(exc).__name__)

    def compensate_uncommitted_file(self, storage_key: str) -> bool:
        """Best-effort compensating cleanup ONLY after a confirmed database rollback.

        Must NEVER be invoked when a database commit outcome is uncertain or for committed
        artworks (docs/DATABASE.md §6.4).
        """
        try:
            target_path = self._resolve_contained_path(storage_key)
            if target_path.exists() and target_path.is_file() and not target_path.is_symlink():
                target_path.unlink()
                return True
            return False
        except Exception as exc:
            logger.error(
                "Compensating cleanup failed for uncommitted asset (%s).",
                type(exc).__name__,
            )
            return False

    def resolve_existing_file(self, storage_key: str) -> Path:
        """Resolve an existing stored file strictly within storage_root for authorized streaming."""
        target_path = self._resolve_contained_path(storage_key)
        if not target_path.exists() or not target_path.is_file() or target_path.is_symlink():
            raise AppError(
                status_code=404,
                code="RESOURCE_NOT_FOUND",
                message="Requested artwork file could not be found.",
            )
        return target_path
