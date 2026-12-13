"""Comprehensive automated tests for storage, image processing, health, CORS, project, and artwork APIs.

Strictly targets the isolated `tshirt_studio_test` database, temporary storage directories,
and synthetic in-memory image fixtures. Never touches `tshirt_studio_dev` or real user files.
"""

from __future__ import annotations

import asyncio
from collections.abc import Iterator
import io
import json
import os
from pathlib import Path
import socket
import tempfile
import threading
import time
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import Request as UrlRequest, urlopen
import uuid

from alembic import command as alembic_command
from alembic.config import Config as AlembicConfig
import cv2
import numpy as np
from PIL import Image
from sqlalchemy import delete
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.orm import Session, sessionmaker
import uvicorn

from app.api.dependencies import (
    get_database_readiness_check,
    get_image_processing_service,
    get_storage_service,
)
from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.db.health import check_database_connectivity
from app.db.session import create_db_engine, get_db
from app.main import create_app
from app.models import Artwork, Garment, Project, QuoteRequest, SurfaceDesign
from app.services.artwork_service import ArtworkService
from app.services.file_storage_service import FileStorageService, StorageError
from app.services.image_processing_service import ImageProcessingService

BACKEND_DIR = Path(__file__).resolve().parents[1]
ALEMBIC_INI = BACKEND_DIR / "alembic.ini"


def _assert_test_database_url(url: str) -> None:
    db_name = urlsplit(url).path.lstrip("/")
    if db_name == "tshirt_studio_dev" or not db_name.endswith("_test"):
        raise RuntimeError(
            f"Safety abort: automated tests must target a '*_test' database, got '{db_name}'."
        )


def _clean_test_tables(engine) -> None:
    with Session(engine) as session:
        session.execute(delete(QuoteRequest))
        session.execute(delete(SurfaceDesign))
        session.execute(delete(Artwork).where(Artwork.processing_type == "enhanced"))
        session.execute(delete(Artwork).where(Artwork.processing_type == "background_removed"))
        session.execute(delete(Artwork).where(Artwork.processing_type == "original"))
        session.execute(delete(Project))
        session.execute(delete(Garment))
        session.commit()


def _make_png_bytes(
    width: int = 64,
    height: int = 48,
    *,
    mode: str = "RGBA",
    transparent_pixel: bool = False,
) -> bytes:
    if mode == "RGBA":
        img = Image.new("RGBA", (width, height), (30, 60, 120, 255))
        if transparent_pixel:
            img.putpixel((0, 0), (30, 60, 120, 0))
    elif mode == "P":
        img = Image.new("RGBA", (width, height), (30, 60, 120, 255))
        if transparent_pixel:
            img.putpixel((0, 0), (0, 0, 0, 0))
        img = img.convert("P", palette=Image.Palette.ADAPTIVE)
    else:
        img = Image.new("RGB", (width, height), (30, 60, 120))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _make_jpeg_bytes(
    width: int = 80,
    height: int = 40,
    *,
    exif_orientation: int | None = None,
) -> bytes:
    img = Image.new("RGB", (width, height), (180, 90, 40))
    buf = io.BytesIO()
    save_kwargs: dict[str, object] = {"format": "JPEG", "quality": 90}
    if exif_orientation is not None:
        exif = img.getexif()
        exif[274] = exif_orientation  # EXIF Orientation tag
        save_kwargs["exif"] = exif.tobytes()
    img.save(buf, **save_kwargs)  # type: ignore[arg-type]
    return buf.getvalue()


def _make_webp_bytes(
    width: int = 50,
    height: int = 30,
    *,
    transparent_pixel: bool = False,
    animated: bool = False,
) -> bytes:
    buf = io.BytesIO()
    if animated:
        f1 = Image.new("RGBA", (width, height), (255, 0, 0, 255))
        f2 = Image.new("RGBA", (width, height), (0, 255, 0, 255))
        f1.save(buf, format="WEBP", save_all=True, append_images=[f2], duration=100, loop=0)
        return buf.getvalue()
    mode = "RGBA" if transparent_pixel else "RGB"
    color = (10, 200, 120, 255) if transparent_pixel else (10, 200, 120)
    img = Image.new(mode, (width, height), color)
    if transparent_pixel:
        img.putpixel((0, 0), (10, 200, 120, 128))
    img.save(buf, format="WEBP", lossless=True)
    return buf.getvalue()


def _make_apng_bytes(width: int = 32, height: int = 32) -> bytes:
    f1 = Image.new("RGBA", (width, height), (255, 0, 0, 255))
    f2 = Image.new("RGBA", (width, height), (0, 0, 255, 255))
    buf = io.BytesIO()
    f1.save(buf, format="PNG", save_all=True, append_images=[f2], duration=100, loop=0)
    return buf.getvalue()


def _make_gif_bytes(animated: bool = False) -> bytes:
    buf = io.BytesIO()
    f1 = Image.new("RGB", (24, 24), (255, 0, 0))
    if animated:
        f2 = Image.new("RGB", (24, 24), (0, 255, 0))
        f1.save(buf, format="GIF", save_all=True, append_images=[f2], duration=100, loop=0)
    else:
        f1.save(buf, format="GIF")
    return buf.getvalue()


def _encode_multipart(
    *,
    file_field: str = "file",
    filename: str = "sample.png",
    content_type: str = "image/png",
    file_bytes: bytes,
    fields: dict[str, str] | None = None,
) -> tuple[bytes, str]:
    boundary = f"----TestBoundary{uuid.uuid4().hex}"
    body = bytearray()
    for name, value in (fields or {}).items():
        body.extend(f"--{boundary}\r\n".encode("utf-8"))
        body.extend(f'Content-Disposition: form-data; name="{name}"\r\n\r\n'.encode("utf-8"))
        body.extend(f"{value}\r\n".encode("utf-8"))
    body.extend(f"--{boundary}\r\n".encode("utf-8"))
    body.extend(
        f'Content-Disposition: form-data; name="{file_field}"; filename="{filename}"\r\n'.encode(
            "utf-8"
        )
    )
    body.extend(f"Content-Type: {content_type}\r\n\r\n".encode("utf-8"))
    body.extend(file_bytes)
    body.extend(f"\r\n--{boundary}--\r\n".encode("utf-8"))
    return bytes(body), f"multipart/form-data; boundary={boundary}"


def _asgi_request(
    application,
    method: str,
    path: str,
    *,
    query_string: str = "",
    body: bytes = b"",
    headers: dict[str, str] | None = None,
) -> tuple[int, dict[str, str], bytes]:
    """Execute a synchronous ASGI HTTP request against FastAPI without external HTTP libs."""

    async def _run() -> tuple[int, dict[str, str], bytes]:
        raw_headers = [(b"host", b"127.0.0.1:8000")]
        for k, v in (headers or {}).items():
            raw_headers.append((k.lower().encode("latin-1"), v.encode("latin-1")))
        if body and not any(k == b"content-length" for k, _ in raw_headers):
            raw_headers.append((b"content-length", str(len(body)).encode("latin-1")))

        sent_body = False
        response_complete = asyncio.Event()
        status_code = 0
        resp_headers: dict[str, str] = {}
        resp_body = bytearray()

        async def receive() -> dict[str, object]:
            nonlocal sent_body
            if not sent_body:
                sent_body = True
                return {"type": "http.request", "body": body, "more_body": False}
            await response_complete.wait()
            return {"type": "http.disconnect"}

        async def send(message: dict[str, object]) -> None:
            nonlocal status_code
            if message["type"] == "http.response.start":
                status_code = int(message["status"])
                for hk, hv in message.get("headers", []):  # type: ignore[union-attr]
                    resp_headers[hk.decode("latin-1").lower()] = hv.decode("latin-1")
            elif message["type"] == "http.response.body":
                resp_body.extend(message.get("body", b""))
                if not message.get("more_body", False):
                    response_complete.set()

        scope = {
            "type": "http",
            "asgi": {"version": "3.0"},
            "http_version": "1.1",
            "method": method.upper(),
            "scheme": "http",
            "path": path,
            "raw_path": path.encode("ascii"),
            "query_string": query_string.encode("ascii"),
            "headers": raw_headers,
            "client": ("127.0.0.1", 51234),
            "server": ("127.0.0.1", 8000),
        }
        await application(scope, receive, send)
        return status_code, resp_headers, bytes(resp_body)

    return asyncio.run(_run())


class TestFileStorageAndImageProcessing(unittest.TestCase):
    """Unit and security tests for FileStorageService and ImageProcessingService."""

    def setUp(self) -> None:
        self._tmpdir = tempfile.TemporaryDirectory()
        self.storage_root = Path(self._tmpdir.name) / "storage"
        self.storage = FileStorageService(self.storage_root, max_upload_bytes=2 * 1024 * 1024)
        self.storage.ensure_storage_layout()
        self.processor = ImageProcessingService(
            max_upload_bytes=2 * 1024 * 1024,
            max_image_width_px=2000,
            max_image_height_px=2000,
            max_image_pixels=500_000,
        )

    def tearDown(self) -> None:
        self._tmpdir.cleanup()

    def test_supported_formats_dimensions_and_transparency_detection(self) -> None:
        cases = [
            ("transparent_png", _make_png_bytes(64, 48, mode="RGBA", transparent_pixel=True), "PNG", 64, 48, True),
            ("opaque_rgba_png", _make_png_bytes(64, 48, mode="RGBA", transparent_pixel=False), "PNG", 64, 48, False),
            ("rgb_png", _make_png_bytes(32, 24, mode="RGB"), "PNG", 32, 24, False),
            ("jpeg_rgb", _make_jpeg_bytes(80, 40), "JPEG", 80, 40, False),
            ("webp_rgb", _make_webp_bytes(50, 30, transparent_pixel=False), "WEBP", 50, 30, False),
            ("webp_rgba_transparent", _make_webp_bytes(50, 30, transparent_pixel=True), "WEBP", 50, 30, True),
        ]
        for label, payload, fmt, exp_w, exp_h, exp_trans in cases:
            with self.subTest(case=label):
                staged, _ = self.storage.stage_bytes(payload)
                try:
                    meta = self.processor.validate_and_inspect(staged)
                    self.assertEqual(meta.image_format, fmt)
                    self.assertEqual((meta.width_px, meta.height_px), (exp_w, exp_h))
                    self.assertEqual(meta.has_transparency, exp_trans)
                finally:
                    self.storage.delete_staged_file(staged)

    def test_exif_orientation_and_normalized_png_conversion_preserve_original(self) -> None:
        raw_jpeg = _make_jpeg_bytes(80, 40, exif_orientation=6)  # 90 deg CW -> effective 40x80
        staged, _ = self.storage.stage_bytes(raw_jpeg)
        try:
            meta = self.processor.validate_and_inspect(staged)
            self.assertEqual(meta.image_format, "JPEG")
            self.assertEqual((meta.width_px, meta.height_px), (40, 80))
            self.assertFalse(meta.has_transparency)
            # Original staged file bytes must remain completely untouched.
            self.assertEqual(staged.read_bytes(), raw_jpeg)

            png_bytes = self.processor.normalize_to_png_bytes(staged)
            self.assertTrue(png_bytes.startswith(b"\x89PNG\r\n\x1a\n"))
            decoded = cv2.imdecode(np.frombuffer(png_bytes, dtype=np.uint8), cv2.IMREAD_UNCHANGED)
            self.assertIsNotNone(decoded)
            assert decoded is not None
            self.assertEqual((decoded.shape[1], decoded.shape[0]), (40, 80))
        finally:
            self.storage.delete_staged_file(staged)

    def test_invalid_corrupt_truncated_unsupported_and_animated_rejected(self) -> None:
        valid_png = _make_png_bytes(64, 48, mode="RGB")
        truncated_png = valid_png[: len(valid_png) // 2]

        bad_cases: list[tuple[str, bytes, int, str]] = [
            ("empty_file", b"", 400, "INVALID_IMAGE_FILE"),
            ("random_text", b"not an image payload", 400, "INVALID_IMAGE_FILE"),
            ("truncated_png", truncated_png, 400, "INVALID_IMAGE_FILE"),
            ("corrupt_jpeg_header", b"\xff\xd8\xff\xe0corrupt", 400, "INVALID_IMAGE_FILE"),
            ("static_gif", _make_gif_bytes(animated=False), 415, "UNSUPPORTED_MEDIA_TYPE"),
            ("animated_gif", _make_gif_bytes(animated=True), 415, "UNSUPPORTED_MEDIA_TYPE"),
            ("svg_xml", b'<svg xmlns="http://www.w3.org/2000/svg"></svg>', 415, "UNSUPPORTED_MEDIA_TYPE"),
            ("pdf_file", b"%PDF-1.7\nfake", 415, "UNSUPPORTED_MEDIA_TYPE"),
            ("animated_apng", _make_apng_bytes(), 415, "UNSUPPORTED_MEDIA_TYPE"),
            ("animated_webp", _make_webp_bytes(animated=True), 415, "UNSUPPORTED_MEDIA_TYPE"),
        ]
        for label, payload, expected_status, expected_code in bad_cases:
            with self.subTest(case=label):
                staged, _ = self.storage.stage_bytes(payload)
                try:
                    with self.assertRaises(AppError) as ctx:
                        self.processor.validate_and_inspect(staged)
                    self.assertEqual(ctx.exception.status_code, expected_status)
                    self.assertEqual(ctx.exception.code, expected_code)
                finally:
                    self.storage.delete_staged_file(staged)

    def test_file_size_and_decoded_pixel_limits_enforced(self) -> None:
        # Tight upload byte limit (1024 bytes)
        tiny_storage = FileStorageService(self.storage_root, max_upload_bytes=1024)
        with self.assertRaises(AppError) as size_ctx:
            tiny_storage.stage_stream(io.BytesIO(b"\x00" * 2048))
        self.assertEqual(size_ctx.exception.status_code, 413)
        self.assertEqual(size_ctx.exception.code, "FILE_TOO_LARGE")
        self.assertEqual(list((self.storage_root / "tmp").iterdir()), [])

        # Decoded pixel limit exceeded (200x200 = 40,000 > 10,000)
        strict_processor = ImageProcessingService(
            max_upload_bytes=2 * 1024 * 1024,
            max_image_width_px=500,
            max_image_height_px=500,
            max_image_pixels=10_000,
        )
        big_png = _make_png_bytes(200, 200, mode="RGB")
        staged, _ = self.storage.stage_bytes(big_png)
        try:
            with self.assertRaises(AppError) as px_ctx:
                strict_processor.validate_and_inspect(staged)
            self.assertEqual(px_ctx.exception.status_code, 413)
            self.assertEqual(px_ctx.exception.code, "IMAGE_PIXEL_LIMIT_EXCEEDED")
        finally:
            self.storage.delete_staged_file(staged)

    def test_storage_path_containment_symlink_escape_and_atomic_promotion(self) -> None:
        # Path traversal and invalid key rejection
        for bad_key in (
            "",
            "   ",
            "/etc/passwd",
            "../outside.png",
            "originals/../outside.png",
            r"originals\escape.png",
            "unknown_cat/file.png",
            "originals/nested/file.png",
            "originals/bad\x00.png",
        ):
            with self.subTest(bad_key=bad_key):
                with self.assertRaises(StorageError):
                    self.storage.resolve_existing_file(bad_key)

        # Symlink escape inside originals/ must be rejected
        outside_file = Path(self._tmpdir.name) / "outside_secret.png"
        outside_file.write_bytes(_make_png_bytes(16, 16, mode="RGB"))
        symlink_path = self.storage_root / "originals" / "escape_link.png"
        os.symlink(outside_file, symlink_path)
        with self.assertRaises(StorageError):
            self.storage.resolve_existing_file("originals/escape_link.png")
        symlink_path.unlink()

        # Atomic promotion removes temp file and writes exact bytes
        payload = _make_png_bytes(32, 32, mode="RGBA", transparent_pixel=True)
        staged, byte_size = self.storage.stage_bytes(payload)
        self.assertEqual(byte_size, len(payload))
        self.assertTrue(staged.exists())

        key = self.storage.allocate_storage_key("originals", ".png")
        promoted = self.storage.promote_staged_file(staged, key)
        self.assertFalse(staged.exists())
        self.assertTrue(promoted.exists())
        self.assertEqual(promoted.read_bytes(), payload)
        self.assertEqual(self.storage.resolve_existing_file(key), promoted)


class TestProjectsArtworksHealthAndCorsAPI(unittest.TestCase):
    """End-to-end API, transaction recovery, health readiness, CORS, and live HTTP upload tests."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.settings = get_settings()
        cls.test_app_url = cls.settings.get_test_database_url()
        _assert_test_database_url(cls.test_app_url)
        alembic_cfg = AlembicConfig(str(ALEMBIC_INI))
        alembic_cfg.attributes["migration_target"] = "test"
        alembic_command.upgrade(alembic_cfg, "head")

        cls.engine = create_db_engine(cls.test_app_url, settings=cls.settings)
        cls.SessionLocal = sessionmaker(
            bind=cls.engine,
            class_=Session,
            autoflush=False,
            expire_on_commit=False,
        )

    @classmethod
    def tearDownClass(cls) -> None:
        _clean_test_tables(cls.engine)
        cls.engine.dispose()

    def setUp(self) -> None:
        _clean_test_tables(self.engine)
        self._tmpdir = tempfile.TemporaryDirectory()
        self.storage_root = Path(self._tmpdir.name) / "storage"
        self.storage = FileStorageService(self.storage_root, max_upload_bytes=2 * 1024 * 1024)
        self.storage.ensure_storage_layout()
        self.processor = ImageProcessingService(
            max_upload_bytes=2 * 1024 * 1024,
            max_image_width_px=4000,
            max_image_height_px=4000,
            max_image_pixels=4_000_000,
        )

        self.app = create_app(self.settings)

        def _override_get_db() -> Iterator[Session]:
            session = self.SessionLocal()
            try:
                yield session
            except Exception:
                session.rollback()
                raise
            finally:
                session.close()

        self.app.dependency_overrides[get_db] = _override_get_db
        self.app.dependency_overrides[get_storage_service] = lambda: self.storage
        self.app.dependency_overrides[get_image_processing_service] = lambda: self.processor
        self.app.dependency_overrides[get_database_readiness_check] = (
            lambda: lambda: check_database_connectivity(self.engine, timeout_ms=2000)
        )

    def tearDown(self) -> None:
        self.app.dependency_overrides.clear()
        _clean_test_tables(self.engine)
        self._tmpdir.cleanup()

    def _seed_synthetic_garment(self, *, calibration_version: int = 1) -> uuid.UUID:
        with self.SessionLocal() as session:
            garment = Garment(
                name="Synthetic Test Classic Tee",
                size="M",
                calibration_version=calibration_version,
                model_url="/assets/models/synthetic-uncalibrated.glb",
                surface_config={
                    "calibration_status": "uncalibrated",
                    "surfaces": {
                        "front": None,
                        "back": None,
                        "left_sleeve": None,
                        "right_sleeve": None,
                    },
                },
            )
            session.add(garment)
            session.commit()
            return garment.id

    def test_full_health_readiness_success_and_dependency_failures(self) -> None:
        # Both DB and storage ready -> 200 OK
        status_code, _headers, raw = _asgi_request(self.app, "GET", "/api/v1/health")
        self.assertEqual(status_code, 200)
        payload = json.loads(raw)
        self.assertEqual(payload["status"], "ok")
        self.assertEqual(payload["database"], "ok")
        self.assertEqual(payload["storage"], "ok")
        self.assertTrue(payload["timestamp"].endswith("Z"))

        # Database unavailable -> 503 unified envelope
        self.app.dependency_overrides[get_database_readiness_check] = lambda: (lambda: False)
        status_code, _headers, raw = _asgi_request(self.app, "GET", "/api/v1/health")
        self.assertEqual(status_code, 503)
        err = json.loads(raw)["error"]
        self.assertEqual(err["code"], "SERVICE_UNHEALTHY")
        details_map = {item["field"]: item["message"] for item in err["details"]}
        self.assertEqual(details_map["database"], "unavailable")
        self.assertEqual(details_map["storage"], "ok")
        self.assertNotIn("postgresql", raw.decode("utf-8"))
        self.assertNotIn(str(self.storage_root), raw.decode("utf-8"))

        # Storage missing/inaccessible -> 503 unified envelope, strictly side-effect-free
        self.app.dependency_overrides[get_database_readiness_check] = lambda: (lambda: True)
        missing_root = Path(self._tmpdir.name) / "nonexistent_storage"
        self.app.dependency_overrides[get_storage_service] = lambda: FileStorageService(missing_root)
        status_code, _headers, raw = _asgi_request(self.app, "GET", "/api/v1/health")
        self.assertEqual(status_code, 503)
        err = json.loads(raw)["error"]
        self.assertEqual(err["code"], "SERVICE_UNHEALTHY")
        details_map = {item["field"]: item["message"] for item in err["details"]}
        self.assertEqual(details_map["database"], "ok")
        self.assertEqual(details_map["storage"], "unavailable")
        self.assertFalse(missing_root.exists())

    def test_cors_allowed_disallowed_and_wildcard_rejection(self) -> None:
        # Allowed local origin preflight and GET
        for origin in ("http://localhost:5173", "http://127.0.0.1:5173"):
            with self.subTest(allowed_origin=origin):
                status_code, headers, _ = _asgi_request(
                    self.app,
                    "OPTIONS",
                    "/api/v1/health",
                    headers={
                        "Origin": origin,
                        "Access-Control-Request-Method": "GET",
                    },
                )
                self.assertEqual(status_code, 200)
                self.assertEqual(headers.get("access-control-allow-origin"), origin)

        # Disallowed external origin receives no ACAO header
        status_code, headers, _ = _asgi_request(
            self.app,
            "GET",
            "/api/v1/health",
            headers={"Origin": "https://untrusted.example"},
        )
        self.assertEqual(status_code, 200)
        self.assertNotIn("access-control-allow-origin", headers)

        # Wildcard CORS rejected at configuration validation time
        with self.assertRaises(ValueError):
            Settings(
                database_url=self.settings.get_test_database_url(),  # type: ignore[arg-type]
                cors_allowed_origins="*",
            )

    def test_unified_error_responses_validation_not_found_and_internal_error(self) -> None:
        # Invalid UUID path -> 422 VALIDATION_ERROR
        status_code, _headers, raw = _asgi_request(self.app, "GET", "/api/v1/projects/not-a-uuid")
        self.assertEqual(status_code, 422)
        err = json.loads(raw)["error"]
        self.assertEqual(err["code"], "VALIDATION_ERROR")
        self.assertTrue(len(err["details"]) >= 1)

        # Unknown project -> 404 RESOURCE_NOT_FOUND
        status_code, _headers, raw = _asgi_request(
            self.app, "GET", f"/api/v1/projects/{uuid.uuid4()}"
        )
        self.assertEqual(status_code, 404)
        self.assertEqual(json.loads(raw)["error"]["code"], "RESOURCE_NOT_FOUND")

        # Invalid hex colour -> 422 VALIDATION_ERROR
        status_code, _headers, raw = _asgi_request(
            self.app,
            "POST",
            "/api/v1/projects",
            body=json.dumps({"garment_color": "not-hex"}).encode("utf-8"),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(status_code, 422)
        self.assertEqual(json.loads(raw)["error"]["code"], "VALIDATION_ERROR")

    def test_project_lifecycle_and_artwork_upload_retrieval_and_immutability(self) -> None:
        garment_id = self._seed_synthetic_garment(calibration_version=1)

        # Create draft project
        status_code, headers, raw = _asgi_request(
            self.app,
            "POST",
            "/api/v1/projects",
            body=json.dumps({"name": "Upload Test Tee", "garment_color": "#1E293B"}).encode("utf-8"),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(status_code, 201)
        self.assertEqual(headers.get("cache-control"), "private, no-store")
        project_data = json.loads(raw)
        project_id = project_data["id"]
        self.assertEqual(project_data["garment_id"], str(garment_id))
        self.assertEqual(project_data["status"], "draft")
        self.assertEqual(project_data["artworks"], [])

        # Listing defaults to saved (empty), ?status=draft returns our draft
        status_code, _h, raw = _asgi_request(self.app, "GET", "/api/v1/projects")
        self.assertEqual(status_code, 200)
        self.assertEqual(json.loads(raw)["total"], 0)

        status_code, _h, raw = _asgi_request(
            self.app, "GET", "/api/v1/projects", query_string="status=draft"
        )
        self.assertEqual(status_code, 200)
        draft_list = json.loads(raw)
        self.assertEqual(draft_list["total"], 1)
        self.assertEqual(draft_list["items"][0]["id"], project_id)

        # Upload transparent PNG with spoofed extension & content type (must trust server magic bytes)
        png_bytes = _make_png_bytes(64, 48, mode="RGBA", transparent_pixel=True)
        mp_body, mp_ct = _encode_multipart(
            filename="../../evil.exe",
            content_type="application/octet-stream",
            file_bytes=png_bytes,
            fields={"surface": "front", "operation_id": "op-upload-1"},
        )
        status_code, _h, raw = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{project_id}/artworks",
            body=mp_body,
            headers={"Content-Type": mp_ct},
        )
        self.assertEqual(status_code, 201)
        art_data = json.loads(raw)
        artwork_id = art_data["id"]
        self.assertEqual(art_data["project_id"], project_id)
        self.assertIsNone(art_data["parent_artwork_id"])
        self.assertEqual(art_data["original_artwork_id"], artwork_id)
        self.assertEqual(art_data["processing_type"], "original")
        self.assertEqual((art_data["width_px"], art_data["height_px"]), (64, 48))
        self.assertTrue(art_data["has_transparency"])
        self.assertEqual(art_data["file_url"], f"/api/v1/artworks/{artwork_id}/file")
        self.assertEqual(
            art_data["context"],
            {"project_id": project_id, "surface": "front", "operation_id": "op-upload-1"},
        )
        self.assertNotIn("storage_key", art_data)
        self.assertNotIn(str(self.storage_root), raw.decode("utf-8"))

        # Retrieve artwork metadata and binary file with security headers
        status_code, meta_headers, raw = _asgi_request(
            self.app, "GET", f"/api/v1/artworks/{artwork_id}"
        )
        self.assertEqual(status_code, 200)
        self.assertEqual(meta_headers.get("cache-control"), "private, no-store")
        self.assertNotIn("storage_key", json.loads(raw))

        status_code, file_headers, file_raw = _asgi_request(
            self.app, "GET", f"/api/v1/artworks/{artwork_id}/file"
        )
        self.assertEqual(status_code, 200)
        self.assertEqual(file_headers.get("content-type"), "image/png")
        self.assertEqual(file_headers.get("x-content-type-options"), "nosniff")
        self.assertEqual(file_headers.get("cache-control"), "private, no-store")
        self.assertEqual(file_raw, png_bytes)

        # GET /projects/{id} includes uploaded artwork
        status_code, _h, raw = _asgi_request(self.app, "GET", f"/api/v1/projects/{project_id}")
        self.assertEqual(status_code, 200)
        proj_with_art = json.loads(raw)
        self.assertEqual(len(proj_with_art["artworks"]), 1)
        self.assertEqual(proj_with_art["artworks"][0]["id"], artwork_id)

        # DELETE /artworks/{id} is disabled (409 ARTWORK_DELETION_DISABLED) and preserves file & DB row
        status_code, _h, raw = _asgi_request(self.app, "DELETE", f"/api/v1/artworks/{artwork_id}")
        self.assertEqual(status_code, 409)
        self.assertEqual(json.loads(raw)["error"]["code"], "ARTWORK_DELETION_DISABLED")

        status_code, _h, file_raw_after = _asgi_request(
            self.app, "GET", f"/api/v1/artworks/{artwork_id}/file"
        )
        self.assertEqual(status_code, 200)
        self.assertEqual(file_raw_after, png_bytes)

        # Spoofed GIF disguised as .png rejected with 415 and writes zero files to originals/
        existing_originals = set((self.storage_root / "originals").iterdir())
        gif_body, gif_ct = _encode_multipart(
            filename="fake.png",
            content_type="image/png",
            file_bytes=_make_gif_bytes(animated=False),
        )
        status_code, _h, raw = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{project_id}/artworks",
            body=gif_body,
            headers={"Content-Type": gif_ct},
        )
        self.assertEqual(status_code, 415)
        self.assertEqual(json.loads(raw)["error"]["code"], "UNSUPPORTED_MEDIA_TYPE")
        self.assertEqual(set((self.storage_root / "originals").iterdir()), existing_originals)
        self.assertEqual(list((self.storage_root / "tmp").iterdir()), [])

        # Missing project upload -> 404
        status_code, _h, raw = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{uuid.uuid4()}/artworks",
            body=mp_body,
            headers={"Content-Type": mp_ct},
        )
        self.assertEqual(status_code, 404)
        self.assertEqual(json.loads(raw)["error"]["code"], "RESOURCE_NOT_FOUND")

        # Archived project -> GET returns 404, upload returns 409 PROJECT_ARCHIVED, artwork file stays readable
        with self.SessionLocal() as session:
            proj_row = session.get(Project, uuid.UUID(project_id))
            assert proj_row is not None
            proj_row.status = "archived"
            session.commit()

        status_code, _h, _raw = _asgi_request(self.app, "GET", f"/api/v1/projects/{project_id}")
        self.assertEqual(status_code, 404)

        status_code, _h, raw = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{project_id}/artworks",
            body=mp_body,
            headers={"Content-Type": mp_ct},
        )
        self.assertEqual(status_code, 409)
        self.assertEqual(json.loads(raw)["error"]["code"], "PROJECT_ARCHIVED")
        self.assertEqual(set((self.storage_root / "originals").iterdir()), existing_originals)

        # Existing artwork remains accessible for archived project (e.g. quotation asset access)
        status_code, _h, _raw = _asgi_request(
            self.app, "GET", f"/api/v1/artworks/{artwork_id}/file"
        )
        self.assertEqual(status_code, 200)

    def test_confirmed_rollback_cleanup_vs_uncertain_commit_preservation(self) -> None:
        garment_id = self._seed_synthetic_garment(calibration_version=1)
        with self.SessionLocal() as session:
            project = Project(garment_id=garment_id, name="Tx Recovery Project", status="draft")
            session.add(project)
            session.commit()
            project_id = project.id

        # 1. Confirmed DB rollback (IntegrityError during flush) -> cleans newly promoted file
        with self.SessionLocal() as session:
            svc = ArtworkService(db=session, storage=self.storage, image_processor=self.processor)
            with patch.object(
                session,
                "flush",
                side_effect=IntegrityError("INSERT", {}, Exception("simulated constraint error")),
            ):
                with self.assertRaises(AppError) as ctx:
                    svc.upload_original_artwork(
                        project_id=project_id,
                        file_stream=io.BytesIO(_make_png_bytes(32, 32, mode="RGB")),
                        surface="front",
                        operation_id="op-rollback",
                    )
            self.assertEqual(ctx.exception.status_code, 409)
        self.assertEqual(list((self.storage_root / "originals").iterdir()), [])
        self.assertEqual(list((self.storage_root / "tmp").iterdir()), [])

        # 2. Uncertain DB commit outcome (OperationalError during commit) -> preserves promoted file
        with self.SessionLocal() as session:
            svc = ArtworkService(db=session, storage=self.storage, image_processor=self.processor)
            with patch.object(
                session,
                "commit",
                side_effect=OperationalError("COMMIT", {}, Exception("connection dropped")),
            ):
                with self.assertRaises(AppError) as ctx:
                    svc.upload_original_artwork(
                        project_id=project_id,
                        file_stream=io.BytesIO(_make_png_bytes(32, 32, mode="RGB")),
                        surface="front",
                        operation_id="op-uncertain",
                    )
            self.assertEqual(ctx.exception.status_code, 500)
        promoted_files = list((self.storage_root / "originals").iterdir())
        self.assertEqual(len(promoted_files), 1)

    def test_real_http_multipart_upload_and_retrieval_over_loopback(self) -> None:
        garment_id = self._seed_synthetic_garment(calibration_version=1)

        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
        sock.close()

        config = uvicorn.Config(
            self.app,
            host="127.0.0.1",
            port=port,
            log_level="error",
        )
        server = uvicorn.Server(config)
        thread = threading.Thread(target=server.run, daemon=True)
        thread.start()

        base_url = f"http://127.0.0.1:{port}/api/v1"
        try:
            # Wait for loopback server readiness
            deadline = time.monotonic() + 5.0
            while time.monotonic() < deadline:
                try:
                    with urlopen(f"{base_url}/health", timeout=1.0) as resp:
                        if resp.status == 200:
                            break
                except Exception:
                    time.sleep(0.05)

            # Create project via real HTTP
            create_req = UrlRequest(
                f"{base_url}/projects",
                data=json.dumps({"garment_id": str(garment_id), "name": "Live HTTP Tee"}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urlopen(create_req, timeout=3.0) as resp:
                self.assertEqual(resp.status, 201)
                project_id = json.loads(resp.read().decode("utf-8"))["id"]

            # Upload EXIF-rotated JPEG via real HTTP multipart
            jpeg_bytes = _make_jpeg_bytes(60, 30, exif_orientation=6)
            mp_body, mp_ct = _encode_multipart(
                filename="photo.jpg",
                content_type="image/jpeg",
                file_bytes=jpeg_bytes,
                fields={"surface": "back", "operation_id": "op-http-1"},
            )
            upload_req = UrlRequest(
                f"{base_url}/projects/{project_id}/artworks",
                data=mp_body,
                headers={"Content-Type": mp_ct},
                method="POST",
            )
            with urlopen(upload_req, timeout=3.0) as resp:
                self.assertEqual(resp.status, 201)
                uploaded = json.loads(resp.read().decode("utf-8"))
                self.assertEqual((uploaded["width_px"], uploaded["height_px"]), (30, 60))
                self.assertFalse(uploaded["has_transparency"])
                file_url = uploaded["file_url"]

            # Retrieve binary file via real HTTP and confirm exact byte preservation + headers
            with urlopen(f"http://127.0.0.1:{port}{file_url}", timeout=3.0) as resp:
                self.assertEqual(resp.status, 200)
                self.assertEqual(resp.headers.get("Content-Type"), "image/jpeg")
                self.assertEqual(resp.headers.get("X-Content-Type-Options"), "nosniff")
                self.assertEqual(resp.headers.get("Cache-Control"), "private, no-store")
                self.assertEqual(resp.read(), jpeg_bytes)

            # Confirm disabled DELETE via real HTTP returns 409
            del_req = UrlRequest(
                f"{base_url}/artworks/{uploaded['id']}",
                method="DELETE",
            )
            with self.assertRaises(HTTPError) as http_err:
                urlopen(del_req, timeout=3.0)
            self.assertEqual(http_err.exception.code, 409)
            err_body = http_err.exception.read().decode("utf-8")
            http_err.exception.close()
            self.assertEqual(
                json.loads(err_body)["error"]["code"],
                "ARTWORK_DELETION_DISABLED",
            )
        finally:
            server.should_exit = True
            thread.join(timeout=5.0)


if __name__ == "__main__":
    unittest.main()
