"""Task 23 system acceptance, edge-case recovery, export parity, and defensive security tests.

Strictly targets `tshirt_studio_test` and isolated temporary directories. Never touches
`tshirt_studio_dev` or user data.
"""

from __future__ import annotations

import asyncio
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
import hashlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from urllib.parse import urlsplit
import uuid
import zipfile

import numpy as np
from PIL import Image, ImageDraw
from sqlalchemy import delete, select, text
from sqlalchemy.exc import ProgrammingError
from sqlalchemy.orm import Session, sessionmaker

from app.api.dependencies import (
    get_background_removal_service,
    get_export_settings,
    get_image_enhancement_service,
    get_image_processing_service,
    get_storage_service,
)
from app.core.config import Settings, get_settings
from app.db.seed import seed_default_garment
from app.db.session import create_db_engine, get_db
from app.main import create_app
from app.models import (
    Artwork,
    Garment,
    IdempotencyKey,
    Project,
    QuoteRequest,
    SurfaceDesign,
)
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


def _assert_test_database_url(url: str) -> None:
    db_name = urlsplit(url).path.lstrip("/")
    if db_name == "tshirt_studio_dev" or not db_name.endswith("_test"):
        raise RuntimeError(
            f"Safety abort: automated tests must target a '*_test' database, got '{db_name}'."
        )


def _clean_test_tables(engine) -> None:
    with Session(engine) as session:
        session.execute(delete(IdempotencyKey))
        session.execute(delete(QuoteRequest))
        session.execute(delete(SurfaceDesign))
        session.execute(delete(Artwork).where(Artwork.processing_type == "enhanced"))
        session.execute(delete(Artwork).where(Artwork.processing_type == "background_removed"))
        session.execute(delete(Artwork).where(Artwork.processing_type == "original"))
        session.execute(delete(Project))
        session.execute(delete(Garment))
        session.commit()


def _make_transparent_png(
    width: int = 360,
    height: int = 240,
    fill: tuple[int, int, int, int] = (24, 150, 110, 255),
) -> bytes:
    img = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    draw.rounded_rectangle(
        (width // 6, height // 6, width - width // 6, height - height // 6),
        radius=18,
        fill=fill,
        outline=(255, 255, 255, 255),
        width=6,
    )
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _encode_multipart(file_bytes: bytes, *, surface: str = "front") -> tuple[bytes, str]:
    boundary = f"----AcceptBoundary{uuid.uuid4().hex}"
    body = bytearray()
    for name, value in (("surface", surface), ("operation_id", f"op-{uuid.uuid4().hex[:8]}")):
        body.extend(f"--{boundary}\r\n".encode("utf-8"))
        body.extend(f'Content-Disposition: form-data; name="{name}"\r\n\r\n'.encode("utf-8"))
        body.extend(f"{value}\r\n".encode("utf-8"))
    body.extend(f"--{boundary}\r\n".encode("utf-8"))
    body.extend(
        b'Content-Disposition: form-data; name="file"; filename="fixture.png"\r\n'
        b"Content-Type: image/png\r\n\r\n"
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
        parsed = urlsplit(path)
        scope = {
            "type": "http",
            "asgi": {"version": "3.0"},
            "http_version": "1.1",
            "method": method.upper(),
            "scheme": "http",
            "path": parsed.path,
            "raw_path": parsed.path.encode("latin-1"),
            "query_string": parsed.query.encode("latin-1"),
            "headers": raw_headers,
            "client": ("127.0.0.1", 55444),
            "server": ("127.0.0.1", 8000),
        }
        sent = False
        done = asyncio.Event()

        async def receive():
            nonlocal sent
            if not sent:
                sent = True
                return {"type": "http.request", "body": body, "more_body": False}
            await done.wait()
            return {"type": "http.disconnect"}

        status_code = 500
        resp_headers: dict[str, str] = {}
        chunks: list[bytes] = []

        async def send(message):
            nonlocal status_code
            if message["type"] == "http.response.start":
                status_code = message["status"]
                for hk, hv in message.get("headers", []):
                    resp_headers[hk.decode("latin-1").lower()] = hv.decode("latin-1")
            elif message["type"] == "http.response.body":
                chunks.append(message.get("body", b""))
                if not message.get("more_body", False):
                    done.set()

        await application(scope, receive, send)
        return status_code, resp_headers, b"".join(chunks)

    return asyncio.run(_run())


class SystemAcceptanceAndSecurityTests(unittest.TestCase):
    """Comprehensive Task 23 acceptance, edge-case, and defensive security verification."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.settings = get_settings()
        cls.test_url = cls.settings.get_test_database_url()
        _assert_test_database_url(cls.test_url)
        cls.engine = create_db_engine(cls.test_url, settings=cls.settings, use_null_pool=True)
        cls.session_factory = sessionmaker(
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
        self.tmp_dir = tempfile.TemporaryDirectory(prefix="tshirt_accept_")
        self.storage_root = Path(self.tmp_dir.name) / "storage"
        self.storage = FileStorageService(storage_root=self.storage_root)
        self.storage.ensure_storage_layout()
        self.image_processor = ImageProcessingService.from_settings(self.settings)

        with self.session_factory() as db:
            garment, _ = seed_default_garment(db)
            self.garment_id = garment.id

        self.app = create_app(self.settings)

        def _override_db() -> Iterator[Session]:
            db = self.session_factory()
            try:
                yield db
            except Exception:
                db.rollback()
                raise
            finally:
                db.close()

        self.app.dependency_overrides[get_db] = _override_db
        self.app.dependency_overrides[get_storage_service] = lambda: self.storage
        self.app.dependency_overrides[get_image_processing_service] = lambda: self.image_processor
        self.app.dependency_overrides[get_export_settings] = lambda: self.settings

    def tearDown(self) -> None:
        self.app.dependency_overrides.clear()
        self.tmp_dir.cleanup()

    def _create_project(
        self,
        *,
        name: str = "Acceptance Project",
        garment_color: str = "#1D3557",
        garment_id: uuid.UUID | None = None,
    ) -> dict:
        payload: dict = {"name": name, "garment_color": garment_color}
        if garment_id is not None:
            payload["garment_id"] = str(garment_id)
        st, _, raw = _asgi_request(
            self.app,
            "POST",
            "/api/v1/projects",
            body=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st, 201, raw.decode("utf-8", errors="replace"))
        return json.loads(raw)

    def _upload_artwork(self, project_id: str, png_bytes: bytes, *, surface: str = "front") -> dict:
        body, ct = _encode_multipart(png_bytes, surface=surface)
        st, _, raw = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{project_id}/artworks",
            body=body,
            headers={"Content-Type": ct},
        )
        self.assertEqual(st, 201, raw.decode("utf-8", errors="replace"))
        return json.loads(raw)

    def test_export_both_150_and_300_dpi_zip_and_png_integrity_and_unicode_name(self) -> None:
        """Inspect actual generated ZIPs at 150 DPI & 300 DPI plus mockup PNG with non-ASCII name."""
        long_unicode_name = "Café Summer Edition 🎨 — " + ("LongTitle" * 12)
        project = self._create_project(name=long_unicode_name, garment_color="#1E293B")
        pid = project["id"]

        front_bytes = _make_transparent_png(360, 240, (220, 50, 70, 255))
        back_bytes = _make_transparent_png(320, 320, (40, 140, 220, 255))
        ls_bytes = _make_transparent_png(240, 240, (30, 180, 110, 255))
        rs_bytes = _make_transparent_png(240, 240, (235, 165, 30, 255))

        a_front = self._upload_artwork(pid, front_bytes, surface="front")
        a_back = self._upload_artwork(pid, back_bytes, surface="back")
        a_ls = self._upload_artwork(pid, ls_bytes, surface="left_sleeve")
        a_rs = self._upload_artwork(pid, rs_bytes, surface="right_sleeve")
        orig_sha = hashlib.sha256(front_bytes).hexdigest()

        design_override = {
            "garment_color": "#14532D",
            "surfaces": {
                # Partially out-of-bounds + rotated to verify safe clipping and rotation
                "front": {
                    "artwork_id": a_front["id"],
                    "position_x": 0.92,
                    "position_y": 0.35,
                    "width_cm": 18.0,
                    "height_cm": 12.0,
                    "rotation": 35.0,
                    "locked": False,
                },
                "back": {
                    "artwork_id": a_back["id"],
                    "position_x": 0.5,
                    "position_y": 0.45,
                    "width_cm": 20.0,
                    "height_cm": 20.0,
                    "rotation": 0.0,
                    "locked": False,
                },
                "left_sleeve": {
                    "artwork_id": a_ls["id"],
                    "position_x": 0.5,
                    "position_y": 0.5,
                    "width_cm": 6.5,
                    "height_cm": 6.5,
                    "rotation": 15.0,
                    "locked": True,
                },
                "right_sleeve": {
                    "artwork_id": a_rs["id"],
                    "position_x": 0.5,
                    "position_y": 0.5,
                    "width_cm": 6.5,
                    "height_cm": 6.5,
                    "rotation": 345.0,
                    "locked": False,
                },
            },
        }

        expected_dims = {
            150: {
                "front": (1772, 2362),
                "back": (1772, 2362),
                "left_sleeve": (591, 591),
                "right_sleeve": (591, 591),
            },
            300: {
                "front": (3543, 4724),
                "back": (3543, 4724),
                "left_sleeve": (1181, 1181),
                "right_sleeve": (1181, 1181),
            },
        }

        for dpi in (150, 300):
            st, headers, raw = _asgi_request(
                self.app,
                "POST",
                f"/api/v1/projects/{pid}/export",
                body=json.dumps(
                    {
                        "design": design_override,
                        "export_options": {"format": "print_bundle_zip", "dpi": dpi},
                    }
                ).encode("utf-8"),
                headers={"Content-Type": "application/json"},
            )
            self.assertEqual(st, 200, f"Export failed at {dpi} DPI")
            self.assertEqual(headers.get("content-type"), "application/zip")
            self.assertEqual(headers.get("x-content-type-options"), "nosniff")
            self.assertEqual(headers.get("cache-control"), "private, no-store")
            self.assertIn(f"-print-pack-{dpi}dpi.zip", headers.get("content-disposition", ""))

            with zipfile.ZipFile(io.BytesIO(raw), "r") as zf:
                names = set(zf.namelist())
                self.assertIn("manifest.json", names)
                self.assertIn("mockup_summary.png", names)

                manifest_text = zf.read("manifest.json").decode("utf-8")
                self.assertNotIn("storage_key", manifest_text)
                self.assertNotIn(str(self.storage_root), manifest_text)
                manifest = json.loads(manifest_text)
                self.assertEqual(manifest["export_dpi"], dpi)
                self.assertEqual(manifest["calibration_status"], "provisional")
                self.assertEqual(manifest["project"]["name"], long_unicode_name)
                self.assertGreater(
                    manifest["surfaces"]["front"]["validation"]["out_of_bounds_percentage"], 0.0
                )

                for surface, expected_size in expected_dims[dpi].items():
                    member = f"surfaces/{surface}_print_{dpi}dpi.png"
                    self.assertIn(member, names)
                    self.assertEqual(manifest["surfaces"][surface]["printable_area_source"], "calibrated")
                    with Image.open(io.BytesIO(zf.read(member))) as surf_img:
                        self.assertEqual(surf_img.mode, "RGBA")
                        self.assertEqual(surf_img.size, expected_size)
                        dpi_info = surf_img.info.get("dpi")
                        self.assertIsNotNone(dpi_info)
                        self.assertAlmostEqual(float(dpi_info[0]), float(dpi), delta=0.5)
                        alpha = np.asarray(surf_img)[:, :, 3]
                        self.assertEqual(int(alpha.min()), 0)
                        self.assertEqual(int(alpha.max()), 255)

                with Image.open(io.BytesIO(zf.read("mockup_summary.png"))) as mockup_img:
                    self.assertEqual(mockup_img.mode, "RGB")
                    self.assertEqual(mockup_img.size, (1600, 1200))

        # Standalone mockup_sheet_png check
        st_png, png_headers, png_raw = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{pid}/export",
            body=json.dumps(
                {
                    "design": design_override,
                    "export_options": {"format": "mockup_sheet_png", "dpi": 150},
                }
            ).encode("utf-8"),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st_png, 200)
        self.assertEqual(png_headers.get("content-type"), "image/png")
        self.assertEqual(png_headers.get("x-content-type-options"), "nosniff")
        with Image.open(io.BytesIO(png_raw)) as sheet_img:
            self.assertEqual(sheet_img.size, (1600, 1200))

        # Verify export never mutated project status, surface_designs, or original artwork bytes
        with self.session_factory() as db:
            proj_row = db.get(Project, uuid.UUID(pid))
            self.assertIsNotNone(proj_row)
            self.assertEqual(proj_row.status, "draft")
            self.assertEqual(proj_row.garment_color, "#1E293B")
            sd_count = db.execute(select(SurfaceDesign)).scalars().all()
            self.assertEqual(len(sd_count), 0)
            orig_row = db.get(Artwork, uuid.UUID(a_front["id"]))
            stored_bytes = self.storage.resolve_existing_file(orig_row.storage_key).read_bytes()
            self.assertEqual(hashlib.sha256(stored_bytes).hexdigest(), orig_sha)

    def test_uncalibrated_garment_validation_quote_and_export_honesty(self) -> None:
        """Uncalibrated garment reports null metrics honestly across validate, quote, and export."""
        with self.session_factory() as db:
            uncal_garment = Garment(
                name="Uncalibrated Prototype Tee",
                size="M",
                calibration_version=1,
                model_url="procedural://uncalibrated-v1",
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
            db.add(uncal_garment)
            db.commit()
            uncal_id = uncal_garment.id

        project = self._create_project(name="Uncalibrated Test", garment_id=uncal_id)
        pid = project["id"]
        art = self._upload_artwork(pid, _make_transparent_png(600, 462), surface="front")
        surfaces = {
            "front": {
                "artwork_id": art["id"],
                "position_x": 0.5,
                "position_y": 0.35,
                "width_cm": 18.5,
                "height_cm": 14.25,
                "rotation": 0.0,
                "locked": False,
            },
            "back": None,
            "left_sleeve": None,
            "right_sleeve": None,
        }

        # Validate returns honest nulls
        st_v, _, raw_v = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{pid}/validate",
            body=json.dumps({"surfaces": surfaces}).encode("utf-8"),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st_v, 200)
        val_data = json.loads(raw_v)
        self.assertFalse(val_data["calibration_available"])
        front_v = val_data["surfaces"]["front"]
        self.assertEqual(front_v["effective_dpi"], 82.35)
        self.assertIsNone(front_v["low_resolution_warning"])
        self.assertIsNone(front_v["out_of_bounds_percentage"])
        self.assertIsNone(front_v["reference_offsets_cm"])
        self.assertIn("CALIBRATION_UNAVAILABLE", front_v["warnings"])
        self.assertIn("DPI_THRESHOLD_UNCONFIGURED", front_v["warnings"])

        # Quote embeds uncalibrated calibration honestly
        st_q, _, raw_q = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{pid}/quotes",
            body=json.dumps(
                {
                    "customer_name": "Jordan Lee",
                    "email": "jordan@example.com",
                    "quantity": 10,
                    "notes": None,
                    "design": {"garment_color": "#FFFFFF", "surfaces": surfaces},
                }
            ).encode("utf-8"),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st_q, 201)
        q_data = json.loads(raw_q)
        snap_front = q_data["design_snapshot"]["surfaces"]["front"]["validation"]
        self.assertFalse(snap_front["calibration_available"])
        self.assertIsNone(snap_front["low_resolution_warning"])
        self.assertIsNone(snap_front["out_of_bounds_percentage"])

        # Export marks fallback box honestly in manifest.json
        st_e, _, raw_e = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{pid}/export",
            body=json.dumps(
                {
                    "design": {"garment_color": "#FFFFFF", "surfaces": surfaces},
                    "export_options": {"format": "print_bundle_zip", "dpi": 150},
                }
            ).encode("utf-8"),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st_e, 200)
        with zipfile.ZipFile(io.BytesIO(raw_e), "r") as zf:
            manifest = json.loads(zf.read("manifest.json").decode("utf-8"))
            self.assertEqual(manifest["calibration_status"], "uncalibrated")
            self.assertIn("uncalibrated", manifest["provisional_calibration_notice"].lower())
            self.assertEqual(
                manifest["surfaces"]["front"]["printable_area_source"],
                "uncalibrated_fallback",
            )

    def test_missing_vs_cross_project_artwork_consistency_across_all_endpoints(self) -> None:
        """Regression D-05: unknown artwork -> 404; another project's artwork -> 409 across all routes."""
        proj_a = self._create_project(name="Project A")
        proj_b = self._create_project(name="Project B")
        art_b = self._upload_artwork(proj_b["id"], _make_transparent_png(120, 120), surface="front")
        missing_art_id = str(uuid.uuid4())

        def _surfaces_with(art_id: str) -> dict:
            return {
                "front": {
                    "artwork_id": art_id,
                    "position_x": 0.5,
                    "position_y": 0.5,
                    "width_cm": 10.0,
                    "height_cm": 10.0,
                    "rotation": 0.0,
                    "locked": False,
                },
                "back": None,
                "left_sleeve": None,
                "right_sleeve": None,
            }

        for art_id, expected_status, expected_code in (
            (missing_art_id, 404, "RESOURCE_NOT_FOUND"),
            (art_b["id"], 409, "CROSS_PROJECT_ARTWORK"),
        ):
            surfaces = _surfaces_with(art_id)
            checks = [
                (
                    "PUT",
                    f"/api/v1/projects/{proj_a['id']}",
                    {"name": "Project A", "garment_color": "#FFFFFF", "surfaces": surfaces},
                ),
                (
                    "POST",
                    f"/api/v1/projects/{proj_a['id']}/validate",
                    {"surfaces": surfaces},
                ),
                (
                    "POST",
                    f"/api/v1/projects/{proj_a['id']}/quotes",
                    {
                        "customer_name": "Sam",
                        "email": "sam@example.com",
                        "quantity": 5,
                        "notes": None,
                        "design": {"garment_color": "#FFFFFF", "surfaces": surfaces},
                    },
                ),
                (
                    "POST",
                    f"/api/v1/projects/{proj_a['id']}/export",
                    {
                        "design": {"garment_color": "#FFFFFF", "surfaces": surfaces},
                        "export_options": {"format": "print_bundle_zip", "dpi": 150},
                    },
                ),
            ]
            for method, path, payload in checks:
                st, _, raw = _asgi_request(
                    self.app,
                    method,
                    path,
                    body=json.dumps(payload).encode("utf-8"),
                    headers={"Content-Type": "application/json"},
                )
                err = json.loads(raw)
                self.assertEqual(st, expected_status, f"{method} {path} returned {st}: {err}")
                self.assertEqual(err["error"]["code"], expected_code)

    def test_defensive_security_headers_cors_xss_extra_fields_and_db_privileges(self) -> None:
        """Verify security headers, strict CORS, extra-field rejection, XSS/SQL safety, and DB role caps."""
        # 1. Global X-Content-Type-Options: nosniff on JSON routes + strict CORS
        st_h, hdr_h, _ = _asgi_request(
            self.app,
            "GET",
            "/api/v1/health",
            headers={"Origin": "https://evil.example"},
        )
        self.assertEqual(st_h, 200)
        self.assertEqual(hdr_h.get("x-content-type-options"), "nosniff")
        self.assertNotIn("access-control-allow-origin", hdr_h)

        st_ok, hdr_ok, _ = _asgi_request(
            self.app,
            "GET",
            "/api/v1/garments",
            headers={"Origin": "http://127.0.0.1:5173"},
        )
        self.assertEqual(st_ok, 200)
        self.assertEqual(hdr_ok.get("access-control-allow-origin"), "http://127.0.0.1:5173")
        self.assertEqual(hdr_ok.get("x-content-type-options"), "nosniff")

        # 2. Extra fields rejected on POST /projects (regression D-09)
        st_extra, _, raw_extra = _asgi_request(
            self.app,
            "POST",
            "/api/v1/projects",
            body=json.dumps({"name": "Valid", "unexpected_admin_flag": True}).encode("utf-8"),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st_extra, 422)
        self.assertEqual(json.loads(raw_extra)["error"]["code"], "VALIDATION_ERROR")

        # 3. Customer XSS / SQLi strings stored safely via ORM and returned as JSON without corruption
        xss_name = "<script>alert('xss')</script> '; DROP TABLE projects; --"
        proj = self._create_project(name=xss_name)
        st_q, hdr_q, raw_q = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{proj['id']}/quotes",
            body=json.dumps(
                {
                    "customer_name": "<img src=x onerror=alert(1)>",
                    "email": "safe.user@example.com",
                    "quantity": 12,
                    "notes": "<b>Bold</b>'; DELETE FROM quote_requests;--",
                    "design": {
                        "garment_color": "#111827",
                        "surfaces": {
                            "front": None,
                            "back": None,
                            "left_sleeve": None,
                            "right_sleeve": None,
                        },
                    },
                }
            ).encode("utf-8"),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st_q, 201)
        self.assertIn("application/json", hdr_q.get("content-type", ""))
        self.assertEqual(hdr_q.get("x-content-type-options"), "nosniff")
        quote_obj = json.loads(raw_q)
        self.assertEqual(quote_obj["customer_name"], "<img src=x onerror=alert(1)>")

        # Verify projects & quote_requests tables intact
        with self.session_factory() as db:
            self.assertIsNotNone(db.get(Project, uuid.UUID(proj["id"])))
            self.assertIsNotNone(db.get(QuoteRequest, uuid.UUID(quote_obj["id"])))

        # 4. Runtime application role CANNOT ALTER, DROP, or TRUNCATE idempotency_keys
        for ddl in (
            "ALTER TABLE idempotency_keys ADD COLUMN hacked text",
            "DROP TABLE idempotency_keys",
            "TRUNCATE TABLE idempotency_keys",
        ):
            with self.session_factory() as db:
                with self.assertRaises(ProgrammingError):
                    db.execute(text(ddl))
                db.rollback()

    def test_concurrent_image_validation_thread_safety_missing_ai_models_and_export_cap(self) -> None:
        """Verify D-04 thread safety, missing AI models 503 handling, and D-06 export size cap."""
        # 1. Thread-safe PIL.Image.MAX_IMAGE_PIXELS restoration under concurrent validations
        original_pil_limit = Image.MAX_IMAGE_PIXELS
        img_paths: list[Path] = []
        for idx in range(4):
            p = Path(self.tmp_dir.name) / f"thread_{idx}.png"
            p.write_bytes(_make_transparent_png(120 + idx * 10, 90 + idx * 10))
            img_paths.append(p)

        def _worker(i: int) -> tuple[int, int]:
            meta = self.image_processor.validate_and_inspect(
                img_paths[i % len(img_paths)],
                max_pixels=500_000 + (i * 50_000),
            )
            return meta.width_px, meta.height_px

        with ThreadPoolExecutor(max_workers=8) as pool:
            results = list(pool.map(_worker, range(24)))
        self.assertEqual(len(results), 24)
        self.assertEqual(Image.MAX_IMAGE_PIXELS, original_pil_limit)

        # 2. Missing AI models directory -> clean 503 AI_SERVICE_UNAVAILABLE without leaking host path
        empty_models_dir = Path(self.tmp_dir.name) / "missing_models"
        empty_models_dir.mkdir(parents=True, exist_ok=True)
        missing_mgr = AIModelManager(models_dir=empty_models_dir)
        limiter = AIConcurrencyLimiter(max_concurrency=1, wait_timeout_seconds=5.0)
        bg_svc = BackgroundRemovalService(
            storage=self.storage,
            image_processor=self.image_processor,
            engine=RembgBackgroundRemovalEngine(model_manager=missing_mgr),
            concurrency_limiter=limiter,
            settings=self.settings,
        )
        enh_svc = ImageEnhancementService(
            storage=self.storage,
            image_processor=self.image_processor,
            engine=RealEsrganUpscaleEngine(model_manager=missing_mgr),
            concurrency_limiter=limiter,
            settings=self.settings,
        )
        self.app.dependency_overrides[get_background_removal_service] = lambda: bg_svc
        self.app.dependency_overrides[get_image_enhancement_service] = lambda: enh_svc

        proj = self._create_project(name="Missing Models Test")
        art = self._upload_artwork(proj["id"], _make_transparent_png(120, 120), surface="front")

        for endpoint, body_obj in (
            (f"/api/v1/artworks/{art['id']}/remove-background", {"project_id": proj["id"]}),
            (f"/api/v1/artworks/{art['id']}/upscale", {"project_id": proj["id"], "scale": 2}),
        ):
            st, _, raw = _asgi_request(
                self.app,
                "POST",
                endpoint,
                body=json.dumps(body_obj).encode("utf-8"),
                headers={"Content-Type": "application/json"},
            )
            self.assertEqual(st, 503)
            text_body = raw.decode("utf-8")
            self.assertNotIn(str(empty_models_dir), text_body)
            self.assertEqual(json.loads(text_body)["error"]["code"], "AI_SERVICE_UNAVAILABLE")

        # 3. Export mockup_sheet_png byte limit rejection cleans up temp file & closes FD cleanly (D-06)
        tight_settings = Settings(
            database_url=self.settings.get_database_url(),
            export_max_total_bytes=65_536,  # Minimum valid setting; 1600x1200 noisy sheet or capped below
        )
        # Use a custom override with an even smaller threshold on a fresh settings copy via model_copy
        tiny_settings = tight_settings.model_copy(update={"export_max_total_bytes": 100})
        self.app.dependency_overrides[get_export_settings] = lambda: tiny_settings

        before_tmp = set(Path(tempfile.gettempdir()).glob("tshirt_export_*"))
        st_cap, _, raw_cap = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{proj['id']}/export",
            body=json.dumps({"export_options": {"format": "mockup_sheet_png", "dpi": 150}}).encode(
                "utf-8"
            ),
            headers={"Content-Type": "application/json"},
        )
        after_tmp = set(Path(tempfile.gettempdir()).glob("tshirt_export_*"))
        self.assertEqual(st_cap, 413)
        self.assertEqual(json.loads(raw_cap)["error"]["code"], "EXPORT_RESOURCE_LIMIT_EXCEEDED")
        self.assertEqual(after_tmp - before_tmp, set(), "Export failure must leave zero temp files")


if __name__ == "__main__":
    unittest.main()
