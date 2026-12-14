"""Automated integration tests for garments catalog, seed, print validation, and project persistence.

Strictly targets `tshirt_studio_test` and isolated temporary storage directories.
"""

from __future__ import annotations

import asyncio
from collections.abc import Iterator
from decimal import Decimal
import io
import json
from pathlib import Path
import tempfile
import unittest
from urllib.parse import urlsplit
import uuid
import zipfile

from alembic import command as alembic_command
from alembic.config import Config as AlembicConfig
from PIL import Image
from sqlalchemy import delete, select
from sqlalchemy.orm import Session, sessionmaker

from app.api.dependencies import (
    get_database_readiness_check,
    get_image_processing_service,
    get_storage_service,
)
from app.core.config import get_settings
from app.db.health import check_database_connectivity
from app.db.seed import (
    PROVISIONAL_SIZE_M_SURFACE_CONFIG,
    seed_default_garment,
    seed_default_garments,
)
from app.db.session import create_db_engine, get_db
from app.main import create_app
from app.models import Artwork, Garment, IdempotencyKey, Project, QuoteRequest, SurfaceDesign
from app.services.file_storage_service import FileStorageService
from app.services.image_processing_service import ImageProcessingService
from app.services.print_validation_service import (
    compute_rotated_out_of_bounds_percentage,
    evaluate_surface_placement,
)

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
        session.execute(delete(IdempotencyKey))
        session.execute(delete(QuoteRequest))
        session.execute(delete(SurfaceDesign))
        session.execute(delete(Artwork).where(Artwork.processing_type == "enhanced"))
        session.execute(delete(Artwork).where(Artwork.processing_type == "background_removed"))
        session.execute(delete(Artwork).where(Artwork.processing_type == "original"))
        session.execute(delete(Project))
        session.execute(delete(Garment))
        session.commit()


def _make_png(width: int, height: int, *, transparent: bool = True) -> bytes:
    img = Image.new("RGBA", (width, height), (40, 120, 220, 255))
    if transparent:
        img.putpixel((0, 0), (0, 0, 0, 0))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _encode_multipart(file_bytes: bytes, *, surface: str = "front") -> tuple[bytes, str]:
    boundary = f"----StudioBoundary{uuid.uuid4().hex}"
    body = bytearray()
    for name, value in (("surface", surface), ("operation_id", f"op-{uuid.uuid4().hex[:8]}")):
        body.extend(f"--{boundary}\r\n".encode("utf-8"))
        body.extend(f'Content-Disposition: form-data; name="{name}"\r\n\r\n'.encode("utf-8"))
        body.extend(f"{value}\r\n".encode("utf-8"))
    body.extend(f"--{boundary}\r\n".encode("utf-8"))
    body.extend(
        b'Content-Disposition: form-data; name="file"; filename="artwork.png"\r\n'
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
    query_string: str = "",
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
                status_code = int(message["status"])
                for hk, hv in message.get("headers", []):  # type: ignore[union-attr]
                    resp_headers[hk.decode("latin-1").lower()] = hv.decode("latin-1")
            elif message["type"] == "http.response.body":
                resp_body.extend(message.get("body", b""))
                if not message.get("more_body", False):
                    done.set()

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
            "client": ("127.0.0.1", 51500),
            "server": ("127.0.0.1", 8000),
        }
        await application(scope, receive, send)
        return status_code, resp_headers, bytes(resp_body)

    return asyncio.run(_run())


class TestPrintValidationParity(unittest.TestCase):
    """Pure math tests for DPI, ROUND_HALF_UP bounds, rotated out-of-bounds, and uncalibrated nulls."""

    def test_dpi_calculation_and_unrounded_threshold_boundary(self) -> None:
        # Matches docs/API.md §2.6: 600x462 px at 18.50 x 14.25 cm -> 82.38, 82.35, 82.35
        res = evaluate_surface_placement(
            artwork_id=uuid.uuid4(),
            width_px=600,
            height_px=462,
            position_x=0.5,
            position_y=0.5,
            width_cm=Decimal("18.50"),
            height_cm=Decimal("14.25"),
            rotation=0.0,
            surface="front",
            surface_config=PROVISIONAL_SIZE_M_SURFACE_CONFIG,
        )
        self.assertEqual(res.horizontal_dpi, 82.38)
        self.assertEqual(res.vertical_dpi, 82.35)
        self.assertEqual(res.effective_dpi, 82.35)
        self.assertTrue(res.low_resolution_warning)
        self.assertEqual(res.out_of_bounds_percentage, 0.0)
        self.assertIn("LOW_RESOLUTION", res.warnings)

        # Unrounded effective DPI boundary: 590.54 * 2.54 / 10.00 = 149.99716 -> displays 150.00,
        # YET unrounded < 150.0 MUST still trigger low_resolution_warning=True!
        boundary_res = evaluate_surface_placement(
            artwork_id=uuid.uuid4(),
            width_px=1181,
            height_px=1181,
            position_x=0.5,
            position_y=0.5,
            width_cm=Decimal("20.00"),
            height_cm=Decimal("20.00"),
            rotation=0.0,
            surface="front",
            surface_config=PROVISIONAL_SIZE_M_SURFACE_CONFIG,
        )
        # 1181 * 2.54 / 20.00 = 149.987 -> rounds to 149.99; try 5905 / 100.00 = 149.987;
        # exact rounding-up case: 17716 * 2.54 / 300.00 = 149.995466... -> rounds to 150.00!
        exact_boundary = evaluate_surface_placement(
            artwork_id=uuid.uuid4(),
            width_px=17716,
            height_px=17716,
            position_x=0.5,
            position_y=0.5,
            width_cm=Decimal("300.00"),
            height_cm=Decimal("300.00"),
            rotation=0.0,
            surface="front",
            surface_config=PROVISIONAL_SIZE_M_SURFACE_CONFIG,
        )
        self.assertEqual(exact_boundary.effective_dpi, 150.0)
        self.assertTrue(exact_boundary.low_resolution_warning)
        self.assertTrue(boundary_res.low_resolution_warning)

    def test_rotated_out_of_bounds_clipping_and_uncalibrated_nulls(self) -> None:
        # 30x10 cm rect centered in 30x40 cm printable area:
        # At 0 deg -> 0.0% outside; at 45 deg -> rotated corners protrude beyond x in [0, 30]!
        oob_zero, _ = compute_rotated_out_of_bounds_percentage(
            position_x=0.5,
            position_y=0.5,
            width_cm=30.0,
            height_cm=10.0,
            rotation_deg=0.0,
            printable_width_cm=30.0,
            printable_height_cm=40.0,
        )
        oob_rot, _ = compute_rotated_out_of_bounds_percentage(
            position_x=0.5,
            position_y=0.5,
            width_cm=30.0,
            height_cm=10.0,
            rotation_deg=35.0,
            printable_width_cm=30.0,
            printable_height_cm=40.0,
        )
        oob_outside, _ = compute_rotated_out_of_bounds_percentage(
            position_x=2.5,
            position_y=0.5,
            width_cm=10.0,
            height_cm=10.0,
            rotation_deg=0.0,
            printable_width_cm=30.0,
            printable_height_cm=40.0,
        )
        self.assertEqual(oob_zero, 0.0)
        self.assertGreater(oob_rot, 0.0)
        self.assertLess(oob_rot, 50.0)
        self.assertEqual(oob_outside, 100.0)

        # Uncalibrated garment returns honest nulls for calibration-dependent outputs
        uncal_res = evaluate_surface_placement(
            artwork_id=uuid.uuid4(),
            width_px=2400,
            height_px=1848,
            position_x=0.5,
            position_y=0.35,
            width_cm=Decimal("18.50"),
            height_cm=Decimal("14.25"),
            rotation=0.0,
            surface="front",
            surface_config={
                "calibration_status": "uncalibrated",
                "surfaces": {"front": None, "back": None, "left_sleeve": None, "right_sleeve": None},
            },
        )
        self.assertEqual(uncal_res.effective_dpi, 329.4)
        self.assertIsNone(uncal_res.low_resolution_warning)
        self.assertIsNone(uncal_res.out_of_bounds_percentage)
        self.assertIsNone(uncal_res.reference_offsets_cm)
        self.assertIn("CALIBRATION_UNAVAILABLE", uncal_res.warnings)
        self.assertIn("DPI_THRESHOLD_UNCONFIGURED", uncal_res.warnings)


class TestGarmentsProjectPersistenceAndValidateAPI(unittest.TestCase):
    """End-to-end tests for garment catalog/seed, atomic project save/archive, and validate API."""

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
        self.storage = FileStorageService(Path(self._tmpdir.name) / "storage")
        self.storage.ensure_storage_layout()
        self.processor = ImageProcessingService()
        self.app = create_app(self.settings)

        def _override_db() -> Iterator[Session]:
            session = self.SessionLocal()
            try:
                yield session
            except Exception:
                session.rollback()
                raise
            finally:
                session.close()

        self.app.dependency_overrides[get_db] = _override_db
        self.app.dependency_overrides[get_storage_service] = lambda: self.storage
        self.app.dependency_overrides[get_image_processing_service] = lambda: self.processor
        self.app.dependency_overrides[get_database_readiness_check] = (
            lambda: lambda: check_database_connectivity(self.engine, timeout_ms=2000)
        )

    def tearDown(self) -> None:
        self.app.dependency_overrides.clear()
        _clean_test_tables(self.engine)
        self._tmpdir.cleanup()

    def test_repeatable_garment_seed_and_catalog_endpoints(self) -> None:
        with self.SessionLocal() as session:
            g1, created1 = seed_default_garment(session)
            g2, created2 = seed_default_garment(session)
            self.assertTrue(created1)
            self.assertFalse(created2)
            self.assertEqual(g1.id, g2.id)

            # Add v2 calibration to verify latest_only filtering
            v2 = Garment(
                name=g1.name,
                size="M",
                calibration_version=2,
                model_url="procedural://classic-crewneck-tshirt-m-v2",
                surface_config=PROVISIONAL_SIZE_M_SURFACE_CONFIG,
            )
            session.add(v2)
            session.commit()
            g1_id, v2_id = g1.id, v2.id

        # latest_only=true returns only v2
        status_code, _h, raw = _asgi_request(
            self.app, "GET", "/api/v1/garments", query_string="size=M&latest_only=true"
        )
        self.assertEqual(status_code, 200)
        items = json.loads(raw)["items"]
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["id"], str(v2_id))
        self.assertEqual(items[0]["calibration_version"], 2)

        # latest_only=false returns both v2 and v1
        status_code, _h, raw = _asgi_request(
            self.app, "GET", "/api/v1/garments", query_string="latest_only=false"
        )
        self.assertEqual(status_code, 200)
        self.assertEqual(len(json.loads(raw)["items"]), 2)

        # Historical calibration version remains retrievable by ID
        status_code, _h, raw = _asgi_request(self.app, "GET", f"/api/v1/garments/{g1_id}")
        self.assertEqual(status_code, 200)
        self.assertEqual(json.loads(raw)["calibration_version"], 1)

        # Missing garment returns 404
        status_code, _h, _raw = _asgi_request(
            self.app, "GET", f"/api/v1/garments/{uuid.uuid4()}"
        )
        self.assertEqual(status_code, 404)

    def test_atomic_four_surface_save_reload_validate_cross_project_and_archive(self) -> None:
        with self.SessionLocal() as session:
            garment, _ = seed_default_garment(session)
            garment_id = garment.id

        # Create Project A & Project B
        st, _, raw = _asgi_request(
            self.app,
            "POST",
            "/api/v1/projects",
            body=json.dumps({"garment_id": str(garment_id), "name": "Studio Tee A"}).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st, 201)
        proj_a_id = json.loads(raw)["id"]

        st, _, raw = _asgi_request(
            self.app,
            "POST",
            "/api/v1/projects",
            body=json.dumps({"garment_id": str(garment_id), "name": "Studio Tee B"}).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st, 201)
        proj_b_id = json.loads(raw)["id"]

        # Upload distinct artworks onto Project A (front, left_sleeve) and Project B
        art_front_body, art_front_ct = _encode_multipart(_make_png(1200, 900), surface="front")
        st, _, raw = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{proj_a_id}/artworks",
            body=art_front_body,
            headers={"Content-Type": art_front_ct},
        )
        self.assertEqual(st, 201)
        art_front_id = json.loads(raw)["id"]

        art_sleeve_body, art_sleeve_ct = _encode_multipart(_make_png(600, 600), surface="left_sleeve")
        st, _, raw = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{proj_a_id}/artworks",
            body=art_sleeve_body,
            headers={"Content-Type": art_sleeve_ct},
        )
        self.assertEqual(st, 201)
        art_sleeve_id = json.loads(raw)["id"]

        art_b_body, art_b_ct = _encode_multipart(_make_png(500, 500), surface="front")
        st, _, raw = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{proj_b_id}/artworks",
            body=art_b_body,
            headers={"Content-Type": art_b_ct},
        )
        self.assertEqual(st, 201)
        art_b_id = json.loads(raw)["id"]

        # Missing a surface key in PUT must fail with 422 VALIDATION_ERROR
        st, _, raw = _asgi_request(
            self.app,
            "PUT",
            f"/api/v1/projects/{proj_a_id}",
            body=json.dumps(
                {"name": "Incomplete", "garment_color": "#1E293B", "surfaces": {"front": None}}
            ).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st, 422)
        self.assertEqual(json.loads(raw)["error"]["code"], "VALIDATION_ERROR")

        # Post-rounding physical dimension bounds rejected (0.004 -> 0.00 -> 422)
        st, _, raw = _asgi_request(
            self.app,
            "PUT",
            f"/api/v1/projects/{proj_a_id}",
            body=json.dumps(
                {
                    "name": "Bad Width",
                    "garment_color": "#1E293B",
                    "surfaces": {
                        "front": {
                            "artwork_id": art_front_id,
                            "position_x": 0.5,
                            "position_y": 0.5,
                            "width_cm": 0.004,
                            "height_cm": 10.0,
                            "rotation": 0.0,
                            "locked": False,
                        },
                        "back": None,
                        "left_sleeve": None,
                        "right_sleeve": None,
                    },
                }
            ).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st, 422)

        # Cross-project artwork reference rejected on PUT and POST /validate (409 CROSS_PROJECT_ARTWORK)
        cross_payload = {
            "name": "Cross Attempt",
            "garment_color": "#1E293B",
            "surfaces": {
                "front": {
                    "artwork_id": art_b_id,
                    "position_x": 0.5,
                    "position_y": 0.5,
                    "width_cm": 15.0,
                    "height_cm": 15.0,
                    "rotation": 0.0,
                    "locked": False,
                },
                "back": None,
                "left_sleeve": None,
                "right_sleeve": None,
            },
        }
        st, _, raw = _asgi_request(
            self.app,
            "PUT",
            f"/api/v1/projects/{proj_a_id}",
            body=json.dumps(cross_payload).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st, 409)
        self.assertEqual(json.loads(raw)["error"]["code"], "CROSS_PROJECT_ARTWORK")

        st, _, raw = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{proj_a_id}/validate",
            body=json.dumps({"surfaces": cross_payload["surfaces"]}).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st, 409)
        self.assertEqual(json.loads(raw)["error"]["code"], "CROSS_PROJECT_ARTWORK")

        # Valid atomic four-surface save (normalizing -45 deg -> 315.0, 18.505 -> 18.51)
        save_payload = {
            "name": "Summer Studio Tee",
            "garment_color": "#1E293B",
            "surfaces": {
                "front": {
                    "artwork_id": art_front_id,
                    "position_x": 0.5,
                    "position_y": 0.4,
                    "width_cm": 18.505,
                    "height_cm": 14.0,
                    "rotation": -45.0,
                    "locked": True,
                },
                "back": None,
                "left_sleeve": {
                    "artwork_id": art_sleeve_id,
                    "position_x": 0.5,
                    "position_y": 0.5,
                    "width_cm": 7.5,
                    "height_cm": 7.5,
                    "rotation": 360.0,
                    "locked": False,
                },
                "right_sleeve": None,
            },
        }
        st, _, raw = _asgi_request(
            self.app,
            "PUT",
            f"/api/v1/projects/{proj_a_id}",
            body=json.dumps(save_payload).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st, 200)
        saved = json.loads(raw)
        self.assertEqual(saved["status"], "saved")
        self.assertEqual(saved["name"], "Summer Studio Tee")
        self.assertEqual(saved["garment_color"], "#1E293B")
        self.assertEqual(Decimal(str(saved["surfaces"]["front"]["width_cm"])), Decimal("18.51"))
        self.assertEqual(saved["surfaces"]["front"]["rotation"], 315.0)
        self.assertTrue(saved["surfaces"]["front"]["locked"])
        self.assertEqual(saved["surfaces"]["left_sleeve"]["rotation"], 0.0)
        self.assertIsNone(saved["surfaces"]["back"])
        self.assertIsNone(saved["surfaces"]["right_sleeve"])

        # GET /projects lists our saved project with configured_surfaces
        st, _, raw = _asgi_request(self.app, "GET", "/api/v1/projects")
        self.assertEqual(st, 200)
        listed = json.loads(raw)
        self.assertEqual(listed["total"], 1)
        self.assertEqual(listed["items"][0]["configured_surfaces"], ["front", "left_sleeve"])

        # POST /projects/{id}/validate on persisted state
        st, _, raw = _asgi_request(self.app, "POST", f"/api/v1/projects/{proj_a_id}/validate")
        self.assertEqual(st, 200)
        val = json.loads(raw)
        self.assertTrue(val["calibration_available"])
        self.assertIsNotNone(val["surfaces"]["front"])
        self.assertIsNotNone(val["surfaces"]["left_sleeve"])
        self.assertIsNone(val["surfaces"]["back"])

        # Saving again with left_sleeve: null clears surface_designs row WITHOUT deleting artwork
        save_payload["surfaces"]["left_sleeve"] = None
        st, _, raw = _asgi_request(
            self.app,
            "PUT",
            f"/api/v1/projects/{proj_a_id}",
            body=json.dumps(save_payload).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st, 200)
        resaved = json.loads(raw)
        self.assertIsNone(resaved["surfaces"]["left_sleeve"])
        self.assertEqual(len(resaved["artworks"]), 2)

        # Soft archival (DELETE /projects/{id}) -> 204, idempotent, hidden from GET, 409 on PUT/validate
        st, _, _ = _asgi_request(self.app, "DELETE", f"/api/v1/projects/{proj_a_id}")
        self.assertEqual(st, 204)
        st, _, _ = _asgi_request(self.app, "DELETE", f"/api/v1/projects/{proj_a_id}")
        self.assertEqual(st, 204)

        st, _, _ = _asgi_request(self.app, "GET", f"/api/v1/projects/{proj_a_id}")
        self.assertEqual(st, 404)

        st, _, raw = _asgi_request(self.app, "GET", "/api/v1/projects")
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(raw)["total"], 0)

        st, _, raw = _asgi_request(
            self.app,
            "PUT",
            f"/api/v1/projects/{proj_a_id}",
            body=json.dumps(save_payload).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st, 409)
        self.assertEqual(json.loads(raw)["error"]["code"], "PROJECT_ARCHIVED")

        st, _, raw = _asgi_request(self.app, "POST", f"/api/v1/projects/{proj_a_id}/validate")
        self.assertEqual(st, 409)
        self.assertEqual(json.loads(raw)["error"]["code"], "PROJECT_ARCHIVED")

        # Artworks & stored files remain intact after soft archival
        with self.SessionLocal() as session:
            art_count = len(
                session.execute(
                    select(Artwork).where(Artwork.project_id == uuid.UUID(proj_a_id))
                )
                .scalars()
                .all()
            )
            self.assertEqual(art_count, 2)

    def test_multi_size_catalog_switching_validation_quotes_and_exports(self) -> None:
        # 1. Idempotent multi-size seeding preserves Size M and inserts S, L, XL, XXL
        with self.SessionLocal() as session:
            orig_m, created_m = seed_default_garment(session)
            self.assertTrue(created_m)
            first_pass = seed_default_garments(session)
            second_pass = seed_default_garments(session)
            self.assertEqual([g.size for g, _ in first_pass], ["S", "M", "L", "XL", "XXL"])
            self.assertEqual(
                [created for _, created in first_pass],
                [True, False, True, True, True],
            )
            self.assertEqual(
                [created for _, created in second_pass],
                [False, False, False, False, False],
            )
            by_size = {g.size: str(g.id) for g, _ in second_pass}
            self.assertEqual(by_size["M"], str(orig_m.id))

        # 2. GET /api/v1/garments returns S, M, L, XL, XXL in apparel order
        st, _, raw = _asgi_request(self.app, "GET", "/api/v1/garments", query_string="latest_only=true")
        self.assertEqual(st, 200)
        catalog_items = json.loads(raw)["items"]
        self.assertEqual([item["size"] for item in catalog_items], ["S", "M", "L", "XL", "XXL"])

        # 3. Create draft on Size M and upload a 2400x1800 PNG artwork
        st, _, raw = _asgi_request(
            self.app,
            "POST",
            "/api/v1/projects",
            body=json.dumps({"name": "Multi-Size Tee", "garment_color": "#FFFFFF"}).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st, 201)
        proj = json.loads(raw)
        proj_id = proj["id"]
        self.assertEqual(proj["garment_id"], by_size["M"])

        png_bytes = _make_png(2400, 1800)
        mp_body, mp_ct = _encode_multipart(png_bytes, surface="front")
        st, _, raw = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{proj_id}/artworks",
            body=mp_body,
            headers={"Content-Type": mp_ct},
        )
        self.assertEqual(st, 201)
        art_id = json.loads(raw)["id"]

        # 4. Validate a 30x22.5cm centered artwork against Size S (28cm box -> OOB!) vs Size XXL (36cm box -> 0% OOB)
        #    without mutating persisted project.garment_id.
        surfaces_30cm = {
            "front": {
                "artwork_id": art_id,
                "position_x": 0.5,
                "position_y": 0.5,
                "width_cm": 30.0,
                "height_cm": 22.5,
                "rotation": 0.0,
                "locked": False,
            },
            "back": None,
            "left_sleeve": None,
            "right_sleeve": None,
        }
        st, _, raw = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{proj_id}/validate",
            body=json.dumps({"garment_id": by_size["S"], "surfaces": surfaces_30cm}).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st, 200)
        val_s = json.loads(raw)
        self.assertEqual(val_s["garment_id"], by_size["S"])
        self.assertGreater(val_s["surfaces"]["front"]["out_of_bounds_percentage"], 0.0)
        self.assertIn("OUT_OF_BOUNDS", val_s["surfaces"]["front"]["warnings"])

        st, _, raw = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{proj_id}/validate",
            body=json.dumps({"garment_id": by_size["XXL"], "surfaces": surfaces_30cm}).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st, 200)
        val_xxl = json.loads(raw)
        self.assertEqual(val_xxl["garment_id"], by_size["XXL"])
        self.assertEqual(val_xxl["surfaces"]["front"]["out_of_bounds_percentage"], 0.0)
        self.assertNotIn("OUT_OF_BOUNDS", val_xxl["surfaces"]["front"]["warnings"])

        # Persisted project garment_id must still be Size M after stateless validation
        st, _, raw = _asgi_request(self.app, "GET", f"/api/v1/projects/{proj_id}")
        self.assertEqual(json.loads(raw)["garment_id"], by_size["M"])

        # 5. Explicitly save project with Size XXL garment_id and verify reload preserves XXL
        st, _, raw = _asgi_request(
            self.app,
            "PUT",
            f"/api/v1/projects/{proj_id}",
            body=json.dumps(
                {
                    "garment_id": by_size["XXL"],
                    "name": "Multi-Size Tee XXL",
                    "garment_color": "#111827",
                    "surfaces": surfaces_30cm,
                }
            ).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st, 200)
        saved_xxl = json.loads(raw)
        self.assertEqual(saved_xxl["garment_id"], by_size["XXL"])

        st, _, raw = _asgi_request(self.app, "GET", f"/api/v1/projects/{proj_id}")
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(raw)["garment_id"], by_size["XXL"])

        # 6. Submit quotation with Size S live override -> immutable snapshot records Size S without changing saved XXL project
        st, _, raw = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{proj_id}/quotes",
            body=json.dumps(
                {
                    "customer_name": "Jordan Lee",
                    "email": "jordan@example.com",
                    "quantity": 40,
                    "notes": "Size S test run",
                    "design": {
                        "garment_id": by_size["S"],
                        "garment_color": "#111827",
                        "surfaces": surfaces_30cm,
                    },
                }
            ).encode(),
            headers={"Content-Type": "application/json", "Idempotency-Key": "ms-quote-s-1"},
        )
        self.assertEqual(st, 201)
        quote = json.loads(raw)
        self.assertEqual(quote["design_snapshot"]["garment"]["size"], "S")
        self.assertEqual(quote["design_snapshot"]["garment"]["garment_id"], by_size["S"])
        self.assertGreater(
            quote["design_snapshot"]["surfaces"]["front"]["validation"]["out_of_bounds_percentage"],
            0.0,
        )

        # Saved project remains XXL
        st, _, raw = _asgi_request(self.app, "GET", f"/api/v1/projects/{proj_id}")
        self.assertEqual(json.loads(raw)["garment_id"], by_size["XXL"])

        # 7. Export Size XXL 150 DPI print pack ZIP -> verifies 36x46cm canvas pixels (2126x2717 px) & XXL manifest
        st, _, raw = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{proj_id}/export",
            body=json.dumps(
                {
                    "design": {
                        "garment_id": by_size["XXL"],
                        "garment_color": "#111827",
                        "surfaces": surfaces_30cm,
                    },
                    "export_options": {"format": "print_bundle_zip", "dpi": 150},
                }
            ).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st, 200)
        with zipfile.ZipFile(io.BytesIO(raw), "r") as zf:
            manifest = json.loads(zf.read("manifest.json").decode("utf-8"))
            self.assertEqual(manifest["garment"]["size"], "XXL")
            self.assertEqual(manifest["garment"]["garment_id"], by_size["XXL"])
            self.assertIn("size XXL", manifest["provisional_calibration_notice"])
            self.assertEqual(
                manifest["surfaces"]["front"]["printable_area_cm"],
                {"width_cm": 36.0, "height_cm": 46.0},
            )
            with Image.open(io.BytesIO(zf.read("surfaces/front_print_150dpi.png"))) as img:
                self.assertEqual(img.size, (round((36.0 / 2.54) * 150), round((46.0 / 2.54) * 150)))

        # 8. Oversized artwork (44x48cm on Size M 30x40cm box) exports both an extended garment-shaped
        #    mockup_sheet_png AND a calibrated clipped print_bundle_zip (1772x2362 px at 150 DPI).
        oversized_surfaces = {
            "front": {
                "artwork_id": art_id,
                "position_x": 0.5,
                "position_y": 0.45,
                "width_cm": 44.0,
                "height_cm": 48.0,
                "rotation": 15.0,
                "locked": False,
            },
            "back": None,
            "left_sleeve": {
                "artwork_id": art_id,
                "position_x": 0.9,
                "position_y": 0.5,
                "width_cm": 36.0,
                "height_cm": 20.0,
                "rotation": 12.0,
                "locked": False,
            },
            "right_sleeve": None,
        }
        st, _, raw_mockup = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{proj_id}/export",
            body=json.dumps(
                {
                    "design": {
                        "garment_id": by_size["M"],
                        "garment_color": "#F8FAFC",
                        "surfaces": oversized_surfaces,
                    },
                    "export_options": {"format": "mockup_sheet_png", "dpi": 150},
                }
            ).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st, 200)
        with Image.open(io.BytesIO(raw_mockup)) as mockup_img:
            self.assertEqual(mockup_img.size, (1600, 1200))

        st, _, raw_zip_m = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{proj_id}/export",
            body=json.dumps(
                {
                    "design": {
                        "garment_id": by_size["M"],
                        "garment_color": "#F8FAFC",
                        "surfaces": oversized_surfaces,
                    },
                    "export_options": {"format": "print_bundle_zip", "dpi": 150},
                }
            ).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st, 200)
        with zipfile.ZipFile(io.BytesIO(raw_zip_m), "r") as zf:
            manifest_m = json.loads(zf.read("manifest.json").decode("utf-8"))
            self.assertGreater(
                manifest_m["surfaces"]["front"]["validation"]["out_of_bounds_percentage"], 0.0
            )
            self.assertGreater(
                manifest_m["surfaces"]["left_sleeve"]["validation"]["out_of_bounds_percentage"], 0.0
            )
            self.assertIn("clip strictly", manifest_m["provisional_calibration_notice"])
            with Image.open(io.BytesIO(zf.read("surfaces/front_print_150dpi.png"))) as img:
                self.assertEqual(img.size, (round((30.0 / 2.54) * 150), round((40.0 / 2.54) * 150)))
            with Image.open(io.BytesIO(zf.read("surfaces/left_sleeve_print_150dpi.png"))) as img:
                self.assertEqual(img.size, (round((10.0 / 2.54) * 150), round((10.0 / 2.54) * 150)))


if __name__ == "__main__":
    unittest.main()
