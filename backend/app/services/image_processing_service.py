"""Server-side image validation, EXIF normalization, and pixel transparency inspection (NFR-S1)."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
import threading
from typing import Literal
import warnings

import cv2
import numpy as np
from PIL import Image, ImageFile, ImageOps, UnidentifiedImageError

from app.core.config import Settings, get_settings
from app.core.errors import AppError

ImageFile.LOAD_TRUNCATED_IMAGES = False
# Serializes temporary adjustments to Pillow's module-global MAX_IMAGE_PIXELS across worker threads.
_PIL_LIMIT_LOCK = threading.Lock()

SupportedFormat = Literal["PNG", "JPEG", "WEBP"]

FORMAT_TO_EXTENSION: dict[SupportedFormat, str] = {
    "PNG": ".png",
    "JPEG": ".jpg",
    "WEBP": ".webp",
}

FORMAT_TO_MIME: dict[SupportedFormat, str] = {
    "PNG": "image/png",
    "JPEG": "image/jpeg",
    "WEBP": "image/webp",
}


@dataclass(frozen=True, slots=True)
class ValidatedImageMetadata:
    """Authoritative server-verified image metadata derived after decode and EXIF orientation."""

    image_format: SupportedFormat
    mime_type: str
    extension: str
    width_px: int
    height_px: int
    has_transparency: bool
    byte_size: int


def detect_signature_format(header: bytes) -> SupportedFormat | Literal["UNSUPPORTED", "INVALID"]:
    """Classify image format strictly from leading magic bytes, ignoring client headers/names."""
    if not header:
        return "INVALID"
    if header.startswith(b"\x89PNG\r\n\x1a\n"):
        return "PNG"
    if header.startswith(b"\xff\xd8\xff"):
        return "JPEG"
    if len(header) >= 12 and header[:4] == b"RIFF" and header[8:12] == b"WEBP":
        return "WEBP"

    # Explicitly distinguish known unsupported formats (415) from corrupt/arbitrary bytes (400).
    stripped = header.lstrip()
    if (
        header.startswith((b"GIF87a", b"GIF89a", b"BM", b"II*\x00", b"MM\x00*", b"\x00\x00\x01\x00"))
        or header.startswith(b"%PDF")
        or (len(header) >= 12 and header[4:8] == b"ftyp")
        or stripped.startswith((b"<svg", b"<?xml"))
    ):
        return "UNSUPPORTED"
    return "INVALID"


def detect_mime_type_from_file(file_path: Path) -> str:
    """Return the server-verified MIME type for a stored artwork file from its magic bytes."""
    with file_path.open("rb") as fh:
        header = fh.read(32)
    detected = detect_signature_format(header)
    if detected in FORMAT_TO_MIME:
        return FORMAT_TO_MIME[detected]
    raise AppError(
        status_code=500,
        code="INTERNAL_SERVER_ERROR",
        message="Stored artwork format could not be verified.",
    )


class ImageProcessingService:
    """Validates static PNG/JPEG/WebP uploads and provides normalized processing helpers.

    Original uploaded files are inspected non-destructively so raw original bytes remain
    immutable in storage (C3, NFR-R1).
    """

    def __init__(
        self,
        *,
        max_upload_bytes: int = 15 * 1024 * 1024,
        max_image_width_px: int = 10_000,
        max_image_height_px: int = 10_000,
        max_image_pixels: int = 40_000_000,
    ) -> None:
        self._max_upload_bytes = max_upload_bytes
        self._max_image_width_px = max_image_width_px
        self._max_image_height_px = max_image_height_px
        self._max_image_pixels = max_image_pixels

    @classmethod
    def from_settings(cls, settings: Settings | None = None) -> ImageProcessingService:
        cfg = settings if settings is not None else get_settings()
        return cls(
            max_upload_bytes=cfg.max_upload_bytes,
            max_image_width_px=cfg.max_image_width_px,
            max_image_height_px=cfg.max_image_height_px,
            max_image_pixels=cfg.max_image_pixels,
        )

    def _validate_dimensions(
        self,
        width: int,
        height: int,
        *,
        max_width_px: int | None = None,
        max_height_px: int | None = None,
        max_pixels: int | None = None,
    ) -> None:
        w_limit = self._max_image_width_px if max_width_px is None else max_width_px
        h_limit = self._max_image_height_px if max_height_px is None else max_height_px
        p_limit = self._max_image_pixels if max_pixels is None else max_pixels
        if width <= 0 or height <= 0:
            raise AppError(
                status_code=400,
                code="INVALID_IMAGE_FILE",
                message="Image must have positive pixel dimensions.",
            )
        if width > w_limit or height > h_limit or (width * height) > p_limit:
            raise AppError(
                status_code=413,
                code="IMAGE_PIXEL_LIMIT_EXCEEDED",
                message=(
                    f"Image dimensions ({width}x{height}) exceed configured limits "
                    f"(max {w_limit}x{h_limit}, {p_limit} pixels)."
                ),
            )

    @staticmethod
    def normalize_mode(image: Image.Image) -> Image.Image:
        """Normalize decoded image to RGBA when alpha/transparency info exists, otherwise RGB."""
        if image.mode in {"RGBA", "LA", "PA"} or "transparency" in image.info:
            return image.convert("RGBA")
        return image.convert("RGB")

    @staticmethod
    def detect_pixel_transparency(normalized: Image.Image) -> bool:
        """Return True strictly when at least one pixel has alpha < 255 (docs/DATABASE.md §2.3)."""
        if normalized.mode != "RGBA":
            return False
        pixels = np.asarray(normalized, dtype=np.uint8)
        if pixels.ndim != 3 or pixels.shape[2] != 4:
            return False
        return bool(np.any(pixels[:, :, 3] < 255))

    def _open_and_decode_oriented(
        self,
        file_path: Path,
        *,
        max_bytes: int | None = None,
        max_width_px: int | None = None,
        max_height_px: int | None = None,
        max_pixels: int | None = None,
    ) -> tuple[SupportedFormat, Image.Image, int]:
        byte_limit = self._max_upload_bytes if max_bytes is None else max_bytes
        pixel_limit = self._max_image_pixels if max_pixels is None else max_pixels
        try:
            byte_size = file_path.stat().st_size
        except OSError as exc:
            raise AppError(
                status_code=400,
                code="INVALID_IMAGE_FILE",
                message="Uploaded image file could not be read.",
            ) from exc

        if byte_size <= 0:
            raise AppError(
                status_code=400,
                code="INVALID_IMAGE_FILE",
                message="Uploaded image file is empty.",
            )
        if byte_size > byte_limit:
            raise AppError(
                status_code=413,
                code="FILE_TOO_LARGE",
                message=(
                    f"Image file exceeds maximum allowed size of {byte_limit} bytes."
                ),
            )

        with file_path.open("rb") as fh:
            header = fh.read(64)

        sig_format = detect_signature_format(header)
        if sig_format == "UNSUPPORTED":
            raise AppError(
                status_code=415,
                code="UNSUPPORTED_MEDIA_TYPE",
                message="Only static PNG, JPEG, and WebP images are supported.",
            )
        if sig_format == "INVALID":
            raise AppError(
                status_code=400,
                code="INVALID_IMAGE_FILE",
                message="Uploaded file is not a valid PNG, JPEG, or WebP image.",
            )

        try:
            with _PIL_LIMIT_LOCK:
                previous_limit = Image.MAX_IMAGE_PIXELS
                # Enforce our exact pixel limit before full decode while keeping Pillow's bomb guard active.
                Image.MAX_IMAGE_PIXELS = max(pixel_limit * 2, 1)
                try:
                    with warnings.catch_warnings():
                        warnings.simplefilter("ignore", Image.DecompressionBombWarning)
                        with Image.open(file_path) as img:
                            decoded_format = (img.format or "").upper()
                            if (
                                decoded_format != sig_format
                                or decoded_format not in FORMAT_TO_EXTENSION
                            ):
                                raise AppError(
                                    status_code=415,
                                    code="UNSUPPORTED_MEDIA_TYPE",
                                    message="Only static PNG, JPEG, and WebP images are supported.",
                                )

                            is_animated = bool(getattr(img, "is_animated", False))
                            n_frames = int(getattr(img, "n_frames", 1))
                            if is_animated or n_frames > 1:
                                raise AppError(
                                    status_code=415,
                                    code="UNSUPPORTED_MEDIA_TYPE",
                                    message="Animated or multi-frame images are not supported.",
                                )

                            raw_width, raw_height = img.size
                            self._validate_dimensions(
                                raw_width,
                                raw_height,
                                max_width_px=max_width_px,
                                max_height_px=max_height_px,
                                max_pixels=max_pixels,
                            )

                            # Force full decode to reject truncated or corrupted image streams.
                            img.load()
                            oriented = ImageOps.exif_transpose(img)
                            oriented_width, oriented_height = oriented.size
                            self._validate_dimensions(
                                oriented_width,
                                oriented_height,
                                max_width_px=max_width_px,
                                max_height_px=max_height_px,
                                max_pixels=max_pixels,
                            )
                            normalized = self.normalize_mode(oriented)
                            if oriented is not img and oriented is not normalized:
                                oriented.close()
                            return sig_format, normalized, byte_size
                finally:
                    Image.MAX_IMAGE_PIXELS = previous_limit
        except AppError:
            raise
        except Image.DecompressionBombError as exc:
            raise AppError(
                status_code=400,
                code="INVALID_IMAGE_FILE",
                message="Uploaded image triggered decompression-bomb protection.",
            ) from exc
        except (UnidentifiedImageError, OSError, SyntaxError, ValueError) as exc:
            raise AppError(
                status_code=400,
                code="INVALID_IMAGE_FILE",
                message="Uploaded image is corrupt, truncated, or unreadable.",
            ) from exc

    def open_oriented_image(
        self,
        file_path: Path,
        *,
        max_bytes: int | None = None,
        max_width_px: int | None = None,
        max_height_px: int | None = None,
        max_pixels: int | None = None,
    ) -> Image.Image:
        """Decode, EXIF-transpose, and normalize a stored image to RGB or RGBA for processing."""
        _fmt, normalized, _byte_size = self._open_and_decode_oriented(
            file_path,
            max_bytes=max_bytes,
            max_width_px=max_width_px,
            max_height_px=max_height_px,
            max_pixels=max_pixels,
        )
        return normalized

    def validate_and_inspect(
        self,
        file_path: Path,
        *,
        max_bytes: int | None = None,
        max_width_px: int | None = None,
        max_height_px: int | None = None,
        max_pixels: int | None = None,
    ) -> ValidatedImageMetadata:
        """Validate a staged image file and return authoritative metadata without mutating it."""
        image_format, normalized, byte_size = self._open_and_decode_oriented(
            file_path,
            max_bytes=max_bytes,
            max_width_px=max_width_px,
            max_height_px=max_height_px,
            max_pixels=max_pixels,
        )
        try:
            width_px, height_px = normalized.size
            has_transparency = self.detect_pixel_transparency(normalized)
            return ValidatedImageMetadata(
                image_format=image_format,
                mime_type=FORMAT_TO_MIME[image_format],
                extension=FORMAT_TO_EXTENSION[image_format],
                width_px=width_px,
                height_px=height_px,
                has_transparency=has_transparency,
                byte_size=byte_size,
            )
        finally:
            normalized.close()

    def normalize_to_png_bytes(self, file_path: Path) -> bytes:
        """Decode, EXIF-orient, normalize RGB/RGBA, and encode a lossless PNG for processing."""
        _fmt, normalized, _byte_size = self._open_and_decode_oriented(file_path)
        try:
            array = np.asarray(normalized, dtype=np.uint8)
            if normalized.mode == "RGBA":
                cv_image = cv2.cvtColor(array, cv2.COLOR_RGBA2BGRA)
            else:
                cv_image = cv2.cvtColor(array, cv2.COLOR_RGB2BGR)
            success, encoded = cv2.imencode(".png", cv_image)
            if not success:
                raise AppError(
                    status_code=500,
                    code="INTERNAL_SERVER_ERROR",
                    message="Failed to encode normalized PNG image.",
                )
            return encoded.tobytes()
        finally:
            normalized.close()
