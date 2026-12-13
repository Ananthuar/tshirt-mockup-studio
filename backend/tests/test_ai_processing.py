"""Automated integration and real CPU inference tests for AI background removal and upscaling.

Strictly targets `tshirt_studio_test` and isolated temporary storage directories.
Includes both deterministic mock-engine tests (validation, limits, failures, rollback safety)
and REAL CPU inference smoke tests using verified u2net and Real-ESRGAN v3 weights.
"""

from __future__ import annotations

import asyncio
from collections.abc import Iterator
import hashlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from urllib.parse import urlsplit
import uuid

from alembic import command as alembic_command
from alembic.config import Config as AlembicConfig
import numpy as np
from PIL import Image, ImageDraw
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.orm import Session, sessionmaker

from app.api.dependencies import (
    get_background_removal_service,
    get_database_readiness_check,
    get_image_enhancement_service,
    get_image_processing_service,
    get_storage_service,
)
from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.db.health import check_database_connectivity
from app.db.seed import seed_default_garment
from app.db.session import create_db_engine, get_db
from app.main import create_app
from app.models import Artwork, Garment, Project, QuoteRequest, SurfaceDesign
from app.services.ai_model_manager import AIModelManager
from app.services.ai_runtime import (
    AIConcurrencyLimiter,
    RealEsrganUpscaleEngine,
    RembgBackgroundRemovalEngine,
)
from app.services.background_removal_service import BackgroundRemovalService
from app.services.file_storage_service import FileStorageService
from app.services.image_enhancement_service import ImageEnhancementService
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


def _make_subject_on_background_rgb(width: int = 320, height: int = 240) -> bytes:
    """Create a synthetic high-contrast emblem on a light studio background (opaque RGB PNG)."""
    img = Image.new("RGB", (width, height), (242, 246, 250))
    draw = ImageDraw.Draw(img)
    pad_x = width // 4
    pad_y = height // 6
    draw.ellipse(
        (pad_x, pad_y, width - pad_x, height - pad_y),
        fill=(22, 101, 52),
        outline=(15, 23, 42),
        width=max(4, width // 40),
    )
    draw.polygon(
        [
            (width // 2, pad_y + height // 8),
            (width - pad_x - width // 10, height - pad_y - height // 8),
            (pad_x + width // 10, height - pad_y - height // 8),
        ],
        fill=(250, 204, 21),
    )
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _make_exif_rotated_jpeg(width: int = 180, height: int = 120) -> bytes:
    """Create a JPEG with EXIF orientation=6 (90 deg CW), so effective dimensions swap to 120x180."""
    img = Image.new("RGB", (width, height), (245, 245, 245))
    draw = ImageDraw.Draw(img)
    draw.ellipse((45, 20, 135, 100), fill=(180, 30, 45))
    exif = Image.Exif()
    exif[0x0112] = 6  # Rotate 90 CW
    buf = io.BytesIO()
    img.save(buf, format="JPEG", exif=exif, quality=92)
    return buf.getvalue()


def _encode_multipart(
    file_bytes: bytes,
    *,
    filename: str = "artwork.png",
    content_type: str = "image/png",
    surface: str = "front",
) -> tuple[bytes, str]:
    boundary = f"----AIBoundary{uuid.uuid4().hex}"
    body = bytearray()
    for name, value in (("surface", surface), ("operation_id", f"op-{uuid.uuid4().hex[:8]}")):
        body.extend(f"--{boundary}\r\n".encode("utf-8"))
        body.extend(f'Content-Disposition: form-data; name="{name}"\r\n\r\n'.encode("utf-8"))
        body.extend(f"{value}\r\n".encode("utf-8"))
    body.extend(f"--{boundary}\r\n".encode("utf-8"))
    body.extend(
        (
            f'Content-Disposition: form-data; name="file"; filename="{filename}"\r\n'
            f"Content-Type: {content_type}\r\n\r\n"
        ).encode("utf-8")
    )
    body.extend(file_bytes)
    body.extend(f"\r\n--{boundary}--\r\n".encode("utf-8"))
    return bytes(body), f"multipart/form-data; boundary={boundary}"


def _asgi_request(
    application,
    method: str,
    path: str,
    *,
    body: bytes = b"",
    headers: dict[str, str] | None = None,
) -> tuple[int, dict[str, str], bytes]:
    async def _run() -> tuple[int, dict[str, str], bytes]:
        raw_headers = [(b"host", b"127.0.0.1:8000")]
        for k, v in (headers or {}).items():
            raw_headers.append((k.lower().encode("latin-1"), v.encode("latin-1")))
        if body and not any(k == b"content-length" for k, _ in raw_headers):
            raw_headers.append((b"content-length", str(len(body)).encode("latin-1")))

        sent_body = False
        done = asyncio.Event()
        status_code = 0
        resp_headers: dict[str, str] = {}
        resp_body = bytearray()

        async def receive() -> dict[str, object]:
            nonlocal sent_body
            if not sent_body:
                sent_body = True
                return {"type": "http.request", "body": body, "more_body": False}
            await done.wait()
            return {"type": "http.disconnect"}

        async def send(message: dict[str, object]) -> None:
            nonlocal status_code
            if message["type"] == "http.response.start":
                status_code = int(message["status"])  # type: ignore[arg-type]
                for hk, hv in message.get("headers", []):  # type: ignore[union-attr]
                    resp_headers[hk.decode("latin-1").lower()] = hv.decode("latin-1")
            elif message["type"] == "http.response.body":
                chunk = message.get("body", b"")
                if isinstance(chunk, (bytes, bytearray)):
                    resp_body.extend(chunk)
                if not message.get("more_body", False):
                    done.set()

        scope = {
            "type": "http",
            "asgi": {"version": "3.0"},
            "http_version": "1.1",
            "method": method,
            "scheme": "http",
            "path": path,
            "raw_path": path.encode("ascii"),
            "query_string": b"",
            "headers": raw_headers,
            "client": ("127.0.0.1", 50000),
            "server": ("127.0.0.1", 8000),
        }
        await application(scope, receive, send)
        return status_code, resp_headers, bytes(resp_body)

    return asyncio.run(_run())


class FakeBgEngine:
    """Fast deterministic background removal double for error/lifecycle/limit tests."""

    def __init__(self, *, fail_exc: Exception | None = None, bad_size: bool = False) -> None:
        self._fail_exc = fail_exc
        self._bad_size = bad_size

    def remove_background(self, image: Image.Image) -> Image.Image:
        if self._fail_exc is not None:
            raise self._fail_exc
        w, h = (image.width + 5, image.height) if self._bad_size else image.size
        out = image.convert("RGBA").resize((w, h))
        arr = np.array(out, dtype=np.uint8)
        arr[: max(1, h // 4), :, 3] = 0
        return Image.fromarray(arr, mode="RGBA")


class FakeUpscaleEngine:
    """Fast deterministic upscaler double for error/lifecycle/limit tests."""

    def __init__(self, *, fail_exc: Exception | None = None) -> None:
        self._fail_exc = fail_exc

    def upscale(self, image: Image.Image, *, scale: int) -> Image.Image:
        if self._fail_exc is not None:
            raise self._fail_exc
        return image.resize((image.width * scale, image.height * scale), Image.Resampling.NEAREST)


class TestAIProcessingValidationAndSafety(unittest.TestCase):
    """Deterministic API validation, limits, failure, and file/DB rollback tests."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.settings = get_settings()
        cls.test_app_url = cls.settings.get_test_database_url()
        _assert_test_database_url(cls.test_app_url)
        alembic_cfg = AlembicConfig(str(ALEMBIC_INI))
        alembic_cfg.set_main_option("x", "target=test")
        alembic_command.upgrade(alembic_cfg, "head")
        cls.engine = create_db_engine(cls.test_app_url)
        cls.SessionLocal = sessionmaker(
            bind=cls.engine,
            autoflush=False,
            autocommit=False,
            expire_on_commit=False,
        )

    @classmethod
    def tearDownClass(cls) -> None:
        _clean_test_tables(cls.engine)
        cls.engine.dispose()

    def setUp(self) -> None:
        _clean_test_tables(self.engine)
        self.temp_dir = tempfile.TemporaryDirectory(prefix="tshirt_ai_test_")
        self.storage_root = Path(self.temp_dir.name) / "storage"
        self.storage = FileStorageService(self.storage_root)
        self.storage.ensure_storage_layout()
        self.image_processor = ImageProcessingService()

        with self.SessionLocal() as db:
            self.garment = seed_default_garment(db)

        self.bg_engine: FakeBgEngine = FakeBgEngine()
        self.upscale_engine: FakeUpscaleEngine = FakeUpscaleEngine()
        self.limiter = AIConcurrencyLimiter(max_concurrency=1, wait_timeout_seconds=0.2)
        self.test_settings = self.settings.model_copy(
            update={
                "ai_max_bg_input_pixels": 500_000,
                "ai_max_upscale_input_pixels": 250_000,
                "ai_max_output_width_px": 1_200,
                "ai_max_output_height_px": 1_200,
                "ai_max_output_pixels": 1_000_000,
            }
        )

        self.app = create_app(self.test_settings)

        def override_db() -> Iterator[Session]:
            db = self.SessionLocal()
            try:
                yield db
            except Exception:
                db.rollback()
                raise
            finally:
                db.close()

        self.app.dependency_overrides[get_db] = override_db
        self.app.dependency_overrides[get_storage_service] = lambda: self.storage
        self.app.dependency_overrides[get_image_processing_service] = lambda: self.image_processor
        self.app.dependency_overrides[get_database_readiness_check] = (
            lambda: lambda: check_database_connectivity(self.engine)
        )
        self.app.dependency_overrides[get_background_removal_service] = (
            lambda: BackgroundRemovalService(
                storage=self.storage,
                image_processor=self.image_processor,
                engine=self.bg_engine,
                concurrency_limiter=self.limiter,
                settings=self.test_settings,
            )
        )
        self.app.dependency_overrides[get_image_enhancement_service] = (
            lambda: ImageEnhancementService(
                storage=self.storage,
                image_processor=self.image_processor,
                engine=self.upscale_engine,
                concurrency_limiter=self.limiter,
                settings=self.test_settings,
            )
        )

    def tearDown(self) -> None:
        self.temp_dir.cleanup()

    def _create_project_and_upload(
        self,
        *,
        img_bytes: bytes | None = None,
        filename: str = "art.png",
        content_type: str = "image/png",
    ) -> tuple[str, dict]:
        status_p, _, body_p = _asgi_request(
            self.app,
            "POST",
            "/api/v1/projects",
            body=json.dumps({"name": "AI Test Project", "garment_color": "#1D3557"}).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(status_p, 201)
        project_id = json.loads(body_p)["id"]

        payload_bytes = img_bytes or _make_subject_on_background_rgb(200, 150)
        mp_body, mp_ct = _encode_multipart(
            payload_bytes, filename=filename, content_type=content_type
        )
        status_u, _, body_u = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{project_id}/artworks",
            body=mp_body,
            headers={"Content-Type": mp_ct},
        )
        self.assertEqual(status_u, 201)
        return project_id, json.loads(body_u)

    def test_validation_lineage_archived_cross_project_and_output_limits(self) -> None:
        project_id, orig = self._create_project_and_upload()
        other_project_id, _ = self._create_project_and_upload()
        orig_id = orig["id"]

        # 1. Cross-project mismatch rejected (409 CROSS_PROJECT_ARTWORK)
        st, _, raw = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/artworks/{orig_id}/remove-background",
            body=json.dumps({"project_id": other_project_id, "surface": "front"}).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st, 409)
        self.assertEqual(json.loads(raw)["error"]["code"], "CROSS_PROJECT_ARTWORK")

        # 2. Missing artwork rejected (404 RESOURCE_NOT_FOUND)
        st_404, _, raw_404 = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/artworks/{uuid.uuid4()}/upscale",
            body=json.dumps({"scale": 2}).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st_404, 404)
        self.assertEqual(json.loads(raw_404)["error"]["code"], "RESOURCE_NOT_FOUND")

        # 3. Unpaired physical_width_cm / unsupported scale rejected (422 VALIDATION_ERROR)
        st_pair, _, raw_pair = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/artworks/{orig_id}/upscale",
            body=json.dumps({"scale": 2, "physical_width_cm": 15.0}).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st_pair, 422)
        self.assertEqual(json.loads(raw_pair)["error"]["code"], "VALIDATION_ERROR")

        st_scale, _, _ = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/artworks/{orig_id}/upscale",
            body=json.dumps({"scale": 8}).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st_scale, 422)

        # 4. Run BG removal -> succeeds; running BG removal again on bg_removed rejected (409)
        st_bg, hdr_bg, raw_bg = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/artworks/{orig_id}/remove-background",
            body=json.dumps(
                {"project_id": project_id, "surface": "front", "operation_id": "op-bg-1"}
            ).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st_bg, 201)
        self.assertEqual(hdr_bg.get("cache-control"), "private, no-store")
        bg_resp = json.loads(raw_bg)
        bg_id = bg_resp["result_artwork"]["id"]
        self.assertEqual(bg_resp["result_artwork"]["processing_type"], "background_removed")
        self.assertEqual(bg_resp["result_artwork"]["parent_artwork_id"], orig_id)
        self.assertEqual(bg_resp["result_artwork"]["original_artwork_id"], orig_id)
        self.assertTrue(bg_resp["result_artwork"]["has_transparency"])

        st_bg2, _, raw_bg2 = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/artworks/{bg_id}/remove-background",
            body=json.dumps({"project_id": project_id}).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st_bg2, 409)
        self.assertEqual(json.loads(raw_bg2)["error"]["code"], "INVALID_SOURCE_PROCESSING_TYPE")

        # 5. Upscale bg_removed (unsaved in surface_designs!) -> succeeds; upscaling enhanced rejected (409)
        st_up, _, raw_up = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/artworks/{bg_id}/upscale",
            body=json.dumps(
                {
                    "project_id": project_id,
                    "surface": "front",
                    "operation_id": "op-up-1",
                    "scale": 2,
                    "physical_width_cm": 10.0,
                    "physical_height_cm": 7.5,
                }
            ).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st_up, 201)
        up_resp = json.loads(raw_up)
        enh_id = up_resp["result_artwork"]["id"]
        self.assertEqual(up_resp["result_artwork"]["processing_type"], "enhanced")
        self.assertEqual(up_resp["result_artwork"]["parent_artwork_id"], bg_id)
        self.assertEqual(up_resp["result_artwork"]["original_artwork_id"], orig_id)
        self.assertEqual(up_resp["result_artwork"]["width_px"], 400)
        self.assertEqual(up_resp["result_artwork"]["height_px"], 300)
        self.assertTrue(up_resp["result_artwork"]["has_transparency"])
        self.assertEqual(up_resp["dpi_comparison"]["before_effective_dpi"], 50.8)
        self.assertEqual(up_resp["dpi_comparison"]["after_effective_dpi"], 101.6)

        st_up2, _, raw_up2 = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/artworks/{enh_id}/upscale",
            body=json.dumps({"project_id": project_id, "scale": 2}).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st_up2, 409)
        self.assertEqual(json.loads(raw_up2)["error"]["code"], "INVALID_SOURCE_PROCESSING_TYPE")

        # 6. Output pixel cap enforcement (400x300 * 4 = 1600x1200 > 1200 max width -> 413)
        big_proj, big_orig = self._create_project_and_upload(
            img_bytes=_make_subject_on_background_rgb(400, 300)
        )
        st_cap, _, raw_cap = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/artworks/{big_orig['id']}/upscale",
            body=json.dumps({"project_id": big_proj, "scale": 4}).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st_cap, 413)
        self.assertEqual(json.loads(raw_cap)["error"]["code"], "IMAGE_PIXEL_LIMIT_EXCEEDED")

        # 7. Archived project rejection (409 PROJECT_ARCHIVED)
        st_del, _, _ = _asgi_request(self.app, "DELETE", f"/api/v1/projects/{project_id}")
        self.assertEqual(st_del, 204)
        for endpoint in ("remove-background", "upscale"):
            st_arc, _, raw_arc = _asgi_request(
                self.app,
                "POST",
                f"/api/v1/artworks/{orig_id}/{endpoint}",
                body=json.dumps({"project_id": project_id}).encode(),
                headers={"Content-Type": "application/json"},
            )
            self.assertEqual(st_arc, 409)
            self.assertEqual(json.loads(raw_arc)["error"]["code"], "PROJECT_ARCHIVED")

    def test_processing_failure_missing_model_and_rollback_vs_uncertain_commit_safety(self) -> None:
        project_id, orig = self._create_project_and_upload()
        orig_id = orig["id"]

        # 1. Missing model verification fails cleanly with 503 AI_SERVICE_UNAVAILABLE
        empty_models = AIModelManager(Path(self.temp_dir.name) / "empty_models")
        with self.assertRaises(AppError) as ctx_missing:
            empty_models.verify_model_ready("u2net")
        self.assertEqual(ctx_missing.exception.status_code, 503)
        self.assertEqual(ctx_missing.exception.code, "AI_SERVICE_UNAVAILABLE")

        # 2. Engine runtime failure returns 503 without leaving orphaned files
        self.bg_engine = FakeBgEngine(
            fail_exc=AppError(
                status_code=503,
                code="AI_SERVICE_UNAVAILABLE",
                message="Simulated unavailable model.",
            )
        )
        st_fail, _, raw_fail = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/artworks/{orig_id}/remove-background",
            body=json.dumps({"project_id": project_id}).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st_fail, 503)
        self.assertEqual(json.loads(raw_fail)["error"]["code"], "AI_SERVICE_UNAVAILABLE")
        self.assertEqual(list((self.storage_root / "background_removed").iterdir()), [])

        # 3. Confirmed pre-commit DB rejection cleans up newly promoted file (DATABASE.md §6.4)
        self.bg_engine = FakeBgEngine()
        service = BackgroundRemovalService(
            storage=self.storage,
            image_processor=self.image_processor,
            engine=self.bg_engine,
            concurrency_limiter=self.limiter,
            settings=self.test_settings,
        )
        from app.schemas.ai import RemoveBackgroundRequest

        with self.SessionLocal() as db:
            prepared = service.prepare_source(
                db, artwork_id=uuid.UUID(orig_id), request=RemoveBackgroundRequest()
            )
            staged = service.execute_inference_and_promote(prepared)
            promoted_path = self.storage.resolve_existing_file(staged.storage_key)
            self.assertTrue(promoted_path.exists())

            def fail_flush(*_args, **_kwargs):
                raise IntegrityError("INSERT", {}, Exception("simulated constraint"))

            db.flush = fail_flush  # type: ignore[method-assign]
            with self.assertRaises(AppError) as ctx_rb:
                service.commit_variant(db, prepared=prepared, staged=staged)
            self.assertEqual(ctx_rb.exception.status_code, 409)
            self.assertFalse(
                promoted_path.exists(),
                "Confirmed pre-commit DB rejection must clean up newly promoted file",
            )

        # 4. Uncertain commit failure preserves promoted file for reconciliation
        with self.SessionLocal() as db:
            prepared2 = service.prepare_source(
                db, artwork_id=uuid.UUID(orig_id), request=RemoveBackgroundRequest()
            )
            staged2 = service.execute_inference_and_promote(prepared2)
            promoted_path2 = self.storage.resolve_existing_file(staged2.storage_key)

            def fail_commit(*_args, **_kwargs):
                raise OperationalError("COMMIT", {}, Exception("simulated lost connection"))

            db.commit = fail_commit  # type: ignore[method-assign]
            with self.assertRaises(AppError) as ctx_unc:
                service.commit_variant(db, prepared=prepared2, staged=staged2)
            self.assertEqual(ctx_unc.exception.status_code, 500)
            self.assertTrue(
                promoted_path2.exists(),
                "Uncertain commit failure must preserve promoted file for reconciliation",
            )


class TestRealCPUInferenceEndToEnd(unittest.TestCase):
    """Real CPU inference smoke tests using actual u2net.onnx and realesr-general-x4v3.pth weights."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.settings = get_settings()
        cls.test_app_url = cls.settings.get_test_database_url()
        _assert_test_database_url(cls.test_app_url)
        alembic_cfg = AlembicConfig(str(ALEMBIC_INI))
        alembic_cfg.set_main_option("x", "target=test")
        alembic_command.upgrade(alembic_cfg, "head")
        cls.engine = create_db_engine(cls.test_app_url)
        cls.SessionLocal = sessionmaker(
            bind=cls.engine,
            autoflush=False,
            autocommit=False,
            expire_on_commit=False,
        )
        cls.model_manager = AIModelManager.from_settings(cls.settings)
        cls.limiter = AIConcurrencyLimiter(max_concurrency=1, wait_timeout_seconds=60.0)
        cls.bg_engine = RembgBackgroundRemovalEngine(
            model_manager=cls.model_manager,
            model_name=cls.settings.ai_bg_model_name,
            cpu_threads=cls.settings.ai_cpu_threads,
        )
        cls.upscale_engine = RealEsrganUpscaleEngine(
            model_manager=cls.model_manager,
            model_name=cls.settings.ai_upscale_model_name,
            cpu_threads=cls.settings.ai_cpu_threads,
            tile_size=cls.settings.ai_upscale_tile_size,
            tile_pad=cls.settings.ai_upscale_tile_pad,
        )

    @classmethod
    def tearDownClass(cls) -> None:
        _clean_test_tables(cls.engine)
        cls.engine.dispose()

    def setUp(self) -> None:
        _clean_test_tables(self.engine)
        self.temp_dir = tempfile.TemporaryDirectory(prefix="tshirt_real_ai_")
        self.storage_root = Path(self.temp_dir.name) / "storage"
        self.storage = FileStorageService(self.storage_root)
        self.storage.ensure_storage_layout()
        self.image_processor = ImageProcessingService()

        with self.SessionLocal() as db:
            seed_default_garment(db)

        self.app = create_app(self.settings)

        def override_db() -> Iterator[Session]:
            db = self.SessionLocal()
            try:
                yield db
            except Exception:
                db.rollback()
                raise
            finally:
                db.close()

        self.app.dependency_overrides[get_db] = override_db
        self.app.dependency_overrides[get_storage_service] = lambda: self.storage
        self.app.dependency_overrides[get_image_processing_service] = lambda: self.image_processor
        self.app.dependency_overrides[get_background_removal_service] = (
            lambda: BackgroundRemovalService(
                storage=self.storage,
                image_processor=self.image_processor,
                engine=self.bg_engine,
                concurrency_limiter=self.limiter,
                settings=self.settings,
            )
        )
        self.app.dependency_overrides[get_image_enhancement_service] = (
            lambda: ImageEnhancementService(
                storage=self.storage,
                image_processor=self.image_processor,
                engine=self.upscale_engine,
                concurrency_limiter=self.limiter,
                settings=self.settings,
            )
        )

    def tearDown(self) -> None:
        self.temp_dir.cleanup()

    def test_real_rembg_and_realesrgan_2x_alpha_chain_plus_4x_and_exif(self) -> None:
        # 1. Create draft project and upload opaque 320x240 RGB emblem
        st_p, _, raw_p = _asgi_request(
            self.app,
            "POST",
            "/api/v1/projects",
            body=json.dumps({"name": "Real AI Smoke", "garment_color": "#111827"}).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st_p, 201)
        project_id = json.loads(raw_p)["id"]

        orig_bytes = _make_subject_on_background_rgb(320, 240)
        orig_sha256 = hashlib.sha256(orig_bytes).hexdigest()
        mp_body, mp_ct = _encode_multipart(orig_bytes, filename="emblem.png")
        st_u, _, raw_u = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{project_id}/artworks",
            body=mp_body,
            headers={"Content-Type": mp_ct},
        )
        self.assertEqual(st_u, 201)
        orig = json.loads(raw_u)
        self.assertEqual(orig["width_px"], 320)
        self.assertEqual(orig["height_px"], 240)
        self.assertFalse(orig["has_transparency"])

        # 2. REAL rembg u2net background removal
        st_bg, _, raw_bg = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/artworks/{orig['id']}/remove-background",
            body=json.dumps(
                {"project_id": project_id, "surface": "front", "operation_id": "real-bg-1"}
            ).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st_bg, 201)
        bg_data = json.loads(raw_bg)
        bg_art = bg_data["result_artwork"]
        self.assertEqual(bg_art["processing_type"], "background_removed")
        self.assertEqual(bg_art["parent_artwork_id"], orig["id"])
        self.assertEqual(bg_art["original_artwork_id"], orig["id"])
        self.assertEqual(bg_art["width_px"], 320)
        self.assertEqual(bg_art["height_px"], 240)
        self.assertTrue(bg_art["has_transparency"])

        # Verify actual streamed PNG bytes have genuine transparent + opaque pixels
        st_bg_f, hdr_bg_f, bg_file_bytes = _asgi_request(self.app, "GET", bg_art["file_url"])
        self.assertEqual(st_bg_f, 200)
        self.assertEqual(hdr_bg_f.get("content-type"), "image/png")
        with Image.open(io.BytesIO(bg_file_bytes)) as bg_img:
            self.assertEqual(bg_img.mode, "RGBA")
            self.assertEqual(bg_img.size, (320, 240))
            bg_alpha = np.asarray(bg_img)[:, :, 3]
            self.assertEqual(int(bg_alpha.min()), 0)
            self.assertEqual(int(bg_alpha.max()), 255)

        # 3. REAL Real-ESRGAN v3 2x enhancement on unsaved background_removed variant (preserving alpha)
        st_up2, _, raw_up2 = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/artworks/{bg_art['id']}/upscale",
            body=json.dumps(
                {
                    "project_id": project_id,
                    "surface": "front",
                    "operation_id": "real-up-2x",
                    "scale": 2,
                    "physical_width_cm": 15.0,
                    "physical_height_cm": 11.25,
                }
            ).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st_up2, 201)
        up2_data = json.loads(raw_up2)
        up2_art = up2_data["result_artwork"]
        self.assertEqual(up2_art["processing_type"], "enhanced")
        self.assertEqual(up2_art["parent_artwork_id"], bg_art["id"])
        self.assertEqual(up2_art["original_artwork_id"], orig["id"])
        self.assertEqual(up2_art["width_px"], 640)
        self.assertEqual(up2_art["height_px"], 480)
        self.assertTrue(up2_art["has_transparency"])
        self.assertEqual(up2_data["scale"], 2)
        self.assertEqual(up2_data["dpi_comparison"]["before_effective_dpi"], 54.19)
        self.assertEqual(up2_data["dpi_comparison"]["after_effective_dpi"], 108.37)

        st_up2_f, _, up2_file_bytes = _asgi_request(self.app, "GET", up2_art["file_url"])
        self.assertEqual(st_up2_f, 200)
        with Image.open(io.BytesIO(up2_file_bytes)) as up2_img:
            self.assertEqual(up2_img.mode, "RGBA")
            self.assertEqual(up2_img.size, (640, 480))
            up2_alpha = np.asarray(up2_img)[:, :, 3]
            self.assertEqual(int(up2_alpha.min()), 0)
            self.assertEqual(int(up2_alpha.max()), 255)

        # 4. REAL Real-ESRGAN v3 4x enhancement on opaque EXIF-rotated JPEG (120x180 -> 480x720)
        exif_bytes = _make_exif_rotated_jpeg(180, 120)
        mp_exif, ct_exif = _encode_multipart(
            exif_bytes, filename="rotated.jpg", content_type="image/jpeg", surface="back"
        )
        st_eu, _, raw_eu = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{project_id}/artworks",
            body=mp_exif,
            headers={"Content-Type": ct_exif},
        )
        self.assertEqual(st_eu, 201)
        exif_orig = json.loads(raw_eu)
        self.assertEqual((exif_orig["width_px"], exif_orig["height_px"]), (120, 180))

        st_up4, _, raw_up4 = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/artworks/{exif_orig['id']}/upscale",
            body=json.dumps(
                {
                    "project_id": project_id,
                    "surface": "back",
                    "operation_id": "real-up-4x",
                    "scale": 4,
                }
            ).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st_up4, 201)
        up4_art = json.loads(raw_up4)["result_artwork"]
        self.assertEqual((up4_art["width_px"], up4_art["height_px"]), (480, 720))
        self.assertFalse(up4_art["has_transparency"])

        # 5. Verify original file bytes were preserved bit-for-bit untouched
        st_orig_f, _, orig_streamed = _asgi_request(self.app, "GET", orig["file_url"])
        self.assertEqual(st_orig_f, 200)
        self.assertEqual(hashlib.sha256(orig_streamed).hexdigest(), orig_sha256)

        # Verify DB artwork lineage count (2 originals + 1 bg_removed + 2 enhanced = 5 rows)
        with self.SessionLocal() as db:
            rows = db.execute(
                select(Artwork).where(Artwork.project_id == uuid.UUID(project_id))
            ).scalars().all()
            self.assertEqual(len(rows), 5)


if __name__ == "__main__":
    unittest.main()
