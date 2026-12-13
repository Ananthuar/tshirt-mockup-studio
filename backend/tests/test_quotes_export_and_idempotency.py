"""Automated integration tests for Quotation Submission, Idempotency-Key, and Design Export.

Strictly targets `tshirt_studio_test` and isolated temporary storage directories.
"""

from __future__ import annotations

import asyncio
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import hashlib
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
import numpy as np
from PIL import Image, ImageDraw
from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session, sessionmaker

from app.api.dependencies import (
    get_export_settings,
    get_image_processing_service,
    get_storage_service,
)
from app.core.config import get_settings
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
from app.services.file_storage_service import FileStorageService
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
        session.execute(delete(IdempotencyKey))
        session.execute(delete(QuoteRequest))
        session.execute(delete(SurfaceDesign))
        session.execute(delete(Artwork).where(Artwork.processing_type == "enhanced"))
        session.execute(delete(Artwork).where(Artwork.processing_type == "background_removed"))
        session.execute(delete(Artwork).where(Artwork.processing_type == "original"))
        session.execute(delete(Project))
        session.execute(delete(Garment))
        session.commit()


def _make_transparent_badge_png(
    width: int = 400,
    height: int = 300,
    fill: tuple[int, int, int, int] = (20, 140, 90, 255),
) -> bytes:
    img = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    draw.rounded_rectangle(
        (width // 6, height // 6, width - width // 6, height - height // 6),
        radius=20,
        fill=fill,
        outline=(255, 255, 255, 255),
        width=6,
    )
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _encode_multipart(file_bytes: bytes, *, surface: str = "front") -> tuple[bytes, str]:
    boundary = f"----QuoteExportBoundary{uuid.uuid4().hex}"
    body = bytearray()
    for name, value in (("surface", surface), ("operation_id", f"op-{uuid.uuid4().hex[:8]}")):
        body.extend(f"--{boundary}\r\n".encode("utf-8"))
        body.extend(f'Content-Disposition: form-data; name="{name}"\r\n\r\n'.encode("utf-8"))
        body.extend(f"{value}\r\n".encode("utf-8"))
    body.extend(f"--{boundary}\r\n".encode("utf-8"))
    body.extend(
        b'Content-Disposition: form-data; name="file"; filename="badge.png"\r\n'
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


class TestQuotationsIdempotencyAndDesignExport(unittest.TestCase):
    """End-to-end tests for FR12 (Export), FR13 (Quotations), and durable Idempotency-Key."""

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
        self.temp_dir = tempfile.TemporaryDirectory(prefix="tshirt_qe_test_")
        self.storage_root = Path(self.temp_dir.name) / "storage"
        self.storage = FileStorageService(self.storage_root)
        self.storage.ensure_storage_layout()
        self.image_processor = ImageProcessingService()
        self.export_settings = self.settings

        with self.SessionLocal() as db:
            self.garment, _ = seed_default_garment(db)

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
        self.app.dependency_overrides[get_export_settings] = lambda: self.export_settings

    def tearDown(self) -> None:
        self.temp_dir.cleanup()

    def _create_project(
        self,
        *,
        name: str = "Studio Business Test",
        color: str = "#1D3557",
        idempotency_key: str | None = None,
    ) -> tuple[int, dict]:
        headers = {"Content-Type": "application/json"}
        if idempotency_key is not None:
            headers["Idempotency-Key"] = idempotency_key
        st, _, raw = _asgi_request(
            self.app,
            "POST",
            "/api/v1/projects",
            body=json.dumps({"name": name, "garment_color": color}).encode(),
            headers=headers,
        )
        return st, json.loads(raw)

    def _upload_artwork(
        self,
        project_id: str,
        *,
        png_bytes: bytes | None = None,
        surface: str = "front",
    ) -> dict:
        data = png_bytes if png_bytes is not None else _make_transparent_badge_png()
        mp_body, mp_ct = _encode_multipart(data, surface=surface)
        st, _, raw = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{project_id}/artworks",
            body=mp_body,
            headers={"Content-Type": mp_ct},
        )
        self.assertEqual(st, 201)
        return json.loads(raw)

    def _insert_derived_variant(
        self,
        *,
        project_id: str,
        parent_id: str,
        processing_type: str,
        width: int,
        height: int,
    ) -> str:
        png_bytes = _make_transparent_badge_png(width=width, height=height, fill=(14, 116, 144, 255))
        staged, _ = self.storage.stage_bytes(png_bytes)
        cat = "enhanced" if processing_type == "enhanced" else "background_removed"
        key = self.storage.allocate_storage_key(cat, ".png")
        self.storage.promote_staged_file(staged, key)
        with self.SessionLocal() as db:
            row = Artwork(
                project_id=uuid.UUID(project_id),
                parent_artwork_id=uuid.UUID(parent_id),
                storage_key=key,
                width_px=width,
                height_px=height,
                has_transparency=True,
                processing_type=processing_type,
            )
            db.add(row)
            db.commit()
            db.refresh(row)
            return str(row.id)

    def test_quotation_validation_unsaved_snapshot_immutability_blank_and_archival(self) -> None:
        st_p, proj = self._create_project(name="Saved Tee", color="#F8FAFC")
        self.assertEqual(st_p, 201)
        project_id = proj["id"]

        _, other_proj = self._create_project(name="Other Project", color="#111827")
        other_art = self._upload_artwork(other_proj["id"])

        orig_front = self._upload_artwork(project_id, surface="front")
        bg_front_id = self._insert_derived_variant(
            project_id=project_id,
            parent_id=orig_front["id"],
            processing_type="background_removed",
            width=400,
            height=300,
        )
        enh_front_id = self._insert_derived_variant(
            project_id=project_id,
            parent_id=bg_front_id,
            processing_type="enhanced",
            width=1600,
            height=1200,
        )
        back_art = self._upload_artwork(project_id, surface="back")

        # Persist initial saved state with ONLY original front artwork and #F8FAFC color
        st_save, _, _ = _asgi_request(
            self.app,
            "PUT",
            f"/api/v1/projects/{project_id}",
            body=json.dumps(
                {
                    "name": "Saved Tee",
                    "garment_color": "#F8FAFC",
                    "surfaces": {
                        "front": {
                            "artwork_id": orig_front["id"],
                            "position_x": 0.5,
                            "position_y": 0.45,
                            "width_cm": 20.0,
                            "height_cm": 15.0,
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
        self.assertEqual(st_save, 200)

        # 1. Invalid customer fields & cross-project artwork rejected
        bad_payloads = [
            {"customer_name": "   ", "email": "ok@example.com", "quantity": 10},
            {"customer_name": "Alex", "email": "not-an-email", "quantity": 10},
            {"customer_name": "Alex", "email": "ok@example.com", "quantity": 0},
        ]
        blank_design = {
            "garment_color": "#1D3557",
            "surfaces": {"front": None, "back": None, "left_sleeve": None, "right_sleeve": None},
        }
        for bad in bad_payloads:
            st_bad, _, raw_bad = _asgi_request(
                self.app,
                "POST",
                f"/api/v1/projects/{project_id}/quotes",
                body=json.dumps({**bad, "design": blank_design}).encode(),
                headers={"Content-Type": "application/json"},
            )
            self.assertEqual(st_bad, 422)
            self.assertEqual(json.loads(raw_bad)["error"]["code"], "VALIDATION_ERROR")

        st_cross, _, raw_cross = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{project_id}/quotes",
            body=json.dumps(
                {
                    "customer_name": "Alex",
                    "email": "alex@example.com",
                    "quantity": 15,
                    "design": {
                        "garment_color": "#1D3557",
                        "surfaces": {
                            "front": {
                                "artwork_id": other_art["id"],
                                "position_x": 0.5,
                                "position_y": 0.5,
                                "width_cm": 15.0,
                                "height_cm": 11.25,
                                "rotation": 0.0,
                                "locked": False,
                            },
                            "back": None,
                            "left_sleeve": None,
                            "right_sleeve": None,
                        },
                    },
                }
            ).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st_cross, 409)
        self.assertEqual(json.loads(raw_cross)["error"]["code"], "CROSS_PROJECT_ARTWORK")

        # 2. Provisional blank-garment quotation succeeds without inventing DPI
        st_blank, hdr_blank, raw_blank = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{project_id}/quotes",
            body=json.dumps(
                {
                    "customer_name": "Taylor Blank",
                    "email": "taylor@example.com",
                    "quantity": 100,
                    "notes": "Plain navy tees",
                    "design": blank_design,
                }
            ).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st_blank, 201)
        self.assertEqual(hdr_blank.get("cache-control"), "private, no-store")
        blank_quote = json.loads(raw_blank)
        self.assertEqual(blank_quote["status"], "submitted")
        self.assertEqual(
            blank_quote["design_snapshot"]["surfaces"],
            {"front": None, "back": None, "left_sleeve": None, "right_sleeve": None},
        )

        # 3. Unsaved-design quotation using enhanced AI artwork + unsaved back artwork + new color
        st_q, _, raw_q = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{project_id}/quotes",
            body=json.dumps(
                {
                    "customer_name": "Alex Rivera",
                    "email": "alex@example.com",
                    "quantity": 50,
                    "notes": "Soft-hand water-based ink",
                    "design": {
                        "garment_color": "#1D3557",
                        "surfaces": {
                            "front": {
                                "artwork_id": enh_front_id,
                                "position_x": 0.5,
                                "position_y": 0.42,
                                "width_cm": 18.5,
                                "height_cm": 13.88,
                                "rotation": 25.0,
                                "locked": False,
                            },
                            "back": {
                                "artwork_id": back_art["id"],
                                "position_x": 0.5,
                                "position_y": 0.5,
                                "width_cm": 15.0,
                                "height_cm": 11.25,
                                "rotation": 0.0,
                                "locked": True,
                            },
                            "left_sleeve": None,
                            "right_sleeve": None,
                        },
                    },
                }
            ).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st_q, 201)
        quote = json.loads(raw_q)
        quote_id = quote["id"]
        snap = quote["design_snapshot"]
        self.assertEqual(snap["garment"]["garment_id"], str(self.garment.id))
        self.assertEqual(snap["garment"]["calibration_version"], 1)
        self.assertEqual(snap["garment_color"], "#1D3557")
        self.assertEqual(snap["surfaces"]["front"]["artwork_id"], enh_front_id)
        self.assertEqual(snap["surfaces"]["front"]["original_artwork_id"], orig_front["id"])
        self.assertEqual(snap["surfaces"]["front"]["processing_type"], "enhanced")
        self.assertEqual(snap["surfaces"]["front"]["width_px"], 1600)
        self.assertEqual(snap["surfaces"]["front"]["validation"]["effective_dpi"], 219.6)
        self.assertFalse(snap["surfaces"]["front"]["validation"]["low_resolution_warning"])
        self.assertEqual(snap["surfaces"]["back"]["artwork_id"], back_art["id"])
        self.assertTrue(snap["surfaces"]["back"]["validation"]["low_resolution_warning"])

        # Verify saved project in DB was NOT mutated by quoting unsaved edits!
        st_proj_get, _, raw_proj_get = _asgi_request(self.app, "GET", f"/api/v1/projects/{project_id}")
        self.assertEqual(st_proj_get, 200)
        persisted_proj = json.loads(raw_proj_get)
        self.assertEqual(persisted_proj["garment_color"], "#F8FAFC")
        self.assertEqual(persisted_proj["surfaces"]["front"]["artwork_id"], orig_front["id"])
        self.assertIsNone(persisted_proj["surfaces"]["back"])

        # 4. Mutate project color & clear front, then soft-archive project -> quote snapshot unchanged & readable!
        st_mut, _, _ = _asgi_request(
            self.app,
            "PUT",
            f"/api/v1/projects/{project_id}",
            body=json.dumps(
                {
                    "name": "Mutated Later",
                    "garment_color": "#991B1B",
                    "surfaces": {
                        "front": None,
                        "back": None,
                        "left_sleeve": None,
                        "right_sleeve": None,
                    },
                }
            ).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st_mut, 200)
        st_del, _, _ = _asgi_request(self.app, "DELETE", f"/api/v1/projects/{project_id}")
        self.assertEqual(st_del, 204)

        # Archived project rejects new quotes (409 PROJECT_ARCHIVED)
        st_arc_q, _, raw_arc_q = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{project_id}/quotes",
            body=json.dumps(
                {
                    "customer_name": "Alex",
                    "email": "alex@example.com",
                    "quantity": 10,
                    "design": blank_design,
                }
            ).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st_arc_q, 409)
        self.assertEqual(json.loads(raw_arc_q)["error"]["code"], "PROJECT_ARCHIVED")

        # Existing quote remains retrievable via GET /quotes/{id} with untouched immutable snapshot
        st_get_q, hdr_get_q, raw_get_q = _asgi_request(self.app, "GET", f"/api/v1/quotes/{quote_id}")
        self.assertEqual(st_get_q, 200)
        self.assertEqual(hdr_get_q.get("cache-control"), "private, no-store")
        fetched = json.loads(raw_get_q)
        self.assertEqual(fetched["design_snapshot"], snap)

    def test_durable_idempotency_replay_conflict_concurrency_rollback_and_expiry(self) -> None:
        # 1. POST /projects idempotency replay & conflict
        st1, p1 = self._create_project(name="Idem Project", color="#1E293B", idempotency_key="proj-key-1")
        st2, p2 = self._create_project(name="Idem Project", color="#1E293B", idempotency_key="proj-key-1")
        self.assertEqual(st1, 201)
        self.assertEqual(st2, 201)
        self.assertEqual(p1["id"], p2["id"])

        st_conf, conf_body = self._create_project(
            name="Different Name", color="#1E293B", idempotency_key="proj-key-1"
        )
        self.assertEqual(st_conf, 409)
        self.assertEqual(conf_body["error"]["code"], "IDEMPOTENCY_KEY_CONFLICT")

        project_id = p1["id"]
        quote_payload = {
            "customer_name": "Jordan Lee",
            "email": "jordan@example.com",
            "quantity": 40,
            "notes": "Rush delivery",
            "design": {
                "garment_color": "#1E293B",
                "surfaces": {"front": None, "back": None, "left_sleeve": None, "right_sleeve": None},
            },
        }

        # 2. Failed request does NOT poison the idempotency key (rollback safety)
        st_fail, _, _ = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{project_id}/quotes",
            body=json.dumps({**quote_payload, "quantity": 0}).encode(),
            headers={"Content-Type": "application/json", "Idempotency-Key": "quote-key-1"},
        )
        self.assertEqual(st_fail, 422)

        # 3. Concurrent duplicate POST /quotes with same Idempotency-Key serialized cleanly
        def _send_concurrent_quote() -> tuple[int, dict]:
            st, _, raw = _asgi_request(
                self.app,
                "POST",
                f"/api/v1/projects/{project_id}/quotes",
                body=json.dumps(quote_payload).encode(),
                headers={"Content-Type": "application/json", "Idempotency-Key": "quote-key-1"},
            )
            return st, json.loads(raw)

        with ThreadPoolExecutor(max_workers=3) as pool:
            results = list(pool.map(lambda _: _send_concurrent_quote(), range(3)))

        for st, _ in results:
            self.assertEqual(st, 201)
        returned_ids = {body["id"] for _, body in results}
        self.assertEqual(len(returned_ids), 1, "Concurrent duplicate requests must return one quote ID")

        with self.SessionLocal() as db:
            quote_count = db.execute(select(func.count(QuoteRequest.id))).scalar_one()
            self.assertEqual(quote_count, 1)

        # 4. Reusing same key with modified payload returns 409 IDEMPOTENCY_KEY_CONFLICT
        st_q_conf, _, raw_q_conf = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{project_id}/quotes",
            body=json.dumps({**quote_payload, "quantity": 99}).encode(),
            headers={"Content-Type": "application/json", "Idempotency-Key": "quote-key-1"},
        )
        self.assertEqual(st_q_conf, 409)
        self.assertEqual(json.loads(raw_q_conf)["error"]["code"], "IDEMPOTENCY_KEY_CONFLICT")

        # 5. Blank idempotency key rejected with 422
        st_blank_k, _, raw_blank_k = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{project_id}/quotes",
            body=json.dumps(quote_payload).encode(),
            headers={"Content-Type": "application/json", "Idempotency-Key": "   "},
        )
        self.assertEqual(st_blank_k, 422)
        self.assertEqual(json.loads(raw_blank_k)["error"]["code"], "VALIDATION_ERROR")

        # 6. Expired idempotency record allows clean key reuse
        with self.SessionLocal() as db:
            db.execute(
                update(IdempotencyKey)
                .where(IdempotencyKey.idempotency_key == "quote-key-1")
                .values(expires_at=datetime.now(timezone.utc) - timedelta(minutes=5))
            )
            db.commit()

        st_exp, _, raw_exp = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{project_id}/quotes",
            body=json.dumps(quote_payload).encode(),
            headers={"Content-Type": "application/json", "Idempotency-Key": "quote-key-1"},
        )
        self.assertEqual(st_exp, 201)
        new_quote_id = json.loads(raw_exp)["id"]
        self.assertNotIn(new_quote_id, returned_ids)

    def test_design_export_four_surfaces_zip_mockup_limits_and_temp_cleanup(self) -> None:
        _, proj = self._create_project(name="Summer Drop 2026!", color="#1D3557")
        project_id = proj["id"]
        _, other_proj = self._create_project(name="Other", color="#FFFFFF")
        other_art = self._upload_artwork(other_proj["id"])

        # Upload 4 independent transparent artworks & create one AI-enhanced variant
        front_bytes = _make_transparent_badge_png(400, 300, fill=(16, 122, 87, 255))
        front_sha = hashlib.sha256(front_bytes).hexdigest()
        front_orig = self._upload_artwork(project_id, png_bytes=front_bytes, surface="front")
        front_enh_id = self._insert_derived_variant(
            project_id=project_id,
            parent_id=front_orig["id"],
            processing_type="enhanced",
            width=800,
            height=600,
        )
        back_art = self._upload_artwork(project_id, surface="back")
        left_art = self._upload_artwork(project_id, surface="left_sleeve")
        right_art = self._upload_artwork(project_id, surface="right_sleeve")

        four_surface_design = {
            "garment_color": "#1D3557",
            "surfaces": {
                "front": {
                    "artwork_id": front_enh_id,
                    "position_x": 0.5,
                    "position_y": 0.45,
                    "width_cm": 20.0,
                    "height_cm": 15.0,
                    "rotation": 30.0,
                    "locked": False,
                },
                "back": {
                    "artwork_id": back_art["id"],
                    "position_x": 0.5,
                    "position_y": 0.5,
                    "width_cm": 18.0,
                    "height_cm": 13.5,
                    "rotation": 0.0,
                    "locked": False,
                },
                "left_sleeve": {
                    "artwork_id": left_art["id"],
                    "position_x": 0.5,
                    "position_y": 0.5,
                    "width_cm": 7.5,
                    "height_cm": 5.63,
                    "rotation": 15.0,
                    "locked": False,
                },
                "right_sleeve": {
                    "artwork_id": right_art["id"],
                    "position_x": 0.5,
                    "position_y": 0.5,
                    "width_cm": 7.5,
                    "height_cm": 5.63,
                    "rotation": 345.0,
                    "locked": True,
                },
            },
        }

        before_tmp_exports = set(Path(tempfile.gettempdir()).glob("tshirt_export_*"))

        # 1. Print Surface Pack ZIP export (150 DPI) using unsaved live 4-surface design
        st_zip, hdr_zip, zip_bytes = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{project_id}/export",
            body=json.dumps(
                {
                    "design": four_surface_design,
                    "export_options": {"format": "print_bundle_zip", "dpi": 150},
                }
            ).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st_zip, 200)
        self.assertEqual(hdr_zip.get("content-type"), "application/zip")
        self.assertEqual(hdr_zip.get("x-content-type-options"), "nosniff")
        self.assertEqual(hdr_zip.get("cache-control"), "private, no-store")
        disp = hdr_zip.get("content-disposition", "")
        self.assertIn(f"summer-drop-2026-{project_id[:8]}-print-pack-150dpi.zip", disp)

        # Verify temp file cleaned up after response
        after_tmp_exports = set(Path(tempfile.gettempdir()).glob("tshirt_export_*"))
        self.assertEqual(after_tmp_exports - before_tmp_exports, set())

        # Inspect ZIP contents thoroughly
        with zipfile.ZipFile(io.BytesIO(zip_bytes), "r") as zf:
            names = set(zf.namelist())
            expected_members = {
                "manifest.json",
                "mockup_summary.png",
                "surfaces/front_print_150dpi.png",
                "surfaces/back_print_150dpi.png",
                "surfaces/left_sleeve_print_150dpi.png",
                "surfaces/right_sleeve_print_150dpi.png",
            }
            self.assertEqual(names, expected_members)

            manifest_raw = zf.read("manifest.json").decode("utf-8")
            self.assertNotIn("storage_key", manifest_raw)
            self.assertNotIn(str(self.storage_root), manifest_raw)
            manifest = json.loads(manifest_raw)
            self.assertEqual(manifest["export_kind"], "provisional_print_surface_pack")
            self.assertEqual(manifest["calibration_status"], "provisional")
            self.assertEqual(manifest["export_dpi"], 150)
            self.assertEqual(manifest["surfaces"]["front"]["artwork_id"], front_enh_id)
            self.assertEqual(manifest["surfaces"]["front"]["original_artwork_id"], front_orig["id"])
            self.assertEqual(manifest["surfaces"]["front"]["rotation"], 30.0)

            # Check front transparent print canvas dimensions (30x40cm @ 150 DPI -> 1772x2362) & alpha
            with Image.open(io.BytesIO(zf.read("surfaces/front_print_150dpi.png"))) as front_out:
                self.assertEqual(front_out.mode, "RGBA")
                self.assertEqual(front_out.size, (1772, 2362))
                dpi_meta = front_out.info.get("dpi")
                self.assertIsNotNone(dpi_meta)
                self.assertAlmostEqual(dpi_meta[0], 150.0, delta=1.0)
                alpha = np.asarray(front_out)[:, :, 3]
                self.assertEqual(int(alpha.min()), 0, "Background around artwork must remain transparent")
                self.assertEqual(int(alpha.max()), 255, "Artwork pixels must be present")

            # Check left sleeve canvas dimensions (10x10cm @ 150 DPI -> 591x591)
            with Image.open(io.BytesIO(zf.read("surfaces/left_sleeve_print_150dpi.png"))) as ls_out:
                self.assertEqual(ls_out.mode, "RGBA")
                self.assertEqual(ls_out.size, (591, 591))

            with Image.open(io.BytesIO(zf.read("mockup_summary.png"))) as summary_img:
                self.assertEqual(summary_img.size, (1600, 1200))

        # 2. Visual Mockup Sheet PNG export
        st_png, hdr_png, png_bytes = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{project_id}/export",
            body=json.dumps(
                {
                    "design": four_surface_design,
                    "export_options": {"format": "mockup_sheet_png", "dpi": 150},
                }
            ).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st_png, 200)
        self.assertEqual(hdr_png.get("content-type"), "image/png")
        self.assertIn(f"summer-drop-2026-{project_id[:8]}-visual-mockup.png", hdr_png.get("content-disposition", ""))
        with Image.open(io.BytesIO(png_bytes)) as mockup_img:
            self.assertEqual(mockup_img.size, (1600, 1200))

        # Verify original upload remained untouched and project remained draft/unsaved
        st_f, _, orig_streamed = _asgi_request(self.app, "GET", front_orig["file_url"])
        self.assertEqual(st_f, 200)
        self.assertEqual(hashlib.sha256(orig_streamed).hexdigest(), front_sha)
        st_pg, _, raw_pg = _asgi_request(self.app, "GET", f"/api/v1/projects/{project_id}")
        self.assertEqual(st_pg, 200)
        self.assertEqual(json.loads(raw_pg)["status"], "draft")
        self.assertIsNone(json.loads(raw_pg)["surfaces"]["front"])

        # 3. Resource cap enforcement (413 EXPORT_RESOURCE_LIMIT_EXCEEDED) + zero temp leaks
        self.export_settings = self.settings.model_copy(update={"export_max_surface_pixels": 100_000})
        st_lim, _, raw_lim = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{project_id}/export",
            body=json.dumps(
                {
                    "design": four_surface_design,
                    "export_options": {"format": "print_bundle_zip", "dpi": 150},
                }
            ).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st_lim, 413)
        self.assertEqual(json.loads(raw_lim)["error"]["code"], "EXPORT_RESOURCE_LIMIT_EXCEEDED")
        self.export_settings = self.settings

        # 4. Cross-project artwork & archived project export rejection
        st_cx, _, raw_cx = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{project_id}/export",
            body=json.dumps(
                {
                    "design": {
                        "garment_color": "#1D3557",
                        "surfaces": {
                            "front": {
                                "artwork_id": other_art["id"],
                                "position_x": 0.5,
                                "position_y": 0.5,
                                "width_cm": 15.0,
                                "height_cm": 11.25,
                                "rotation": 0.0,
                                "locked": False,
                            },
                            "back": None,
                            "left_sleeve": None,
                            "right_sleeve": None,
                        },
                    }
                }
            ).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st_cx, 409)
        self.assertEqual(json.loads(raw_cx)["error"]["code"], "CROSS_PROJECT_ARTWORK")

        st_del, _, _ = _asgi_request(self.app, "DELETE", f"/api/v1/projects/{project_id}")
        self.assertEqual(st_del, 204)
        st_arc, _, raw_arc = _asgi_request(
            self.app,
            "POST",
            f"/api/v1/projects/{project_id}/export",
            body=json.dumps({}).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st_arc, 409)
        self.assertEqual(json.loads(raw_arc)["error"]["code"], "PROJECT_ARCHIVED")


if __name__ == "__main__":
    unittest.main()
