"""Automated integration tests for the PostgreSQL, SQLAlchemy, and Alembic foundation.

Strictly targets the isolated `tshirt_studio_test` database using synthetic data only.
Never mutates or runs destructive migration tests against `tshirt_studio_dev`.
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
from decimal import Decimal
import json
from pathlib import Path
import subprocess
import unittest
from urllib.parse import urlsplit, urlunsplit
import uuid

from alembic import command as alembic_command
from alembic.autogenerate import compare_metadata
from alembic.config import Config as AlembicConfig
from alembic.migration import MigrationContext
from sqlalchemy import Engine, delete, inspect, select, text
from sqlalchemy.exc import DataError, IntegrityError, OperationalError, ProgrammingError
from sqlalchemy.orm import Session, sessionmaker

from app.api.dependencies import get_database_readiness_check, get_storage_service
from app.core.config import Settings, get_settings, redact_database_target
from app.db.base import Base
from app.db.health import check_database_connectivity
from app.db.session import create_db_engine, dispose_engine, get_db
from app.main import app as fastapi_app
from app.models import Artwork, Garment, Project, QuoteRequest, SurfaceDesign
from app.services.file_storage_service import FileStorageService
import tempfile

BACKEND_DIR = Path(__file__).resolve().parents[1]
ALEMBIC_INI = BACKEND_DIR / "alembic.ini"
PG_BIN = BACKEND_DIR / "runtime" / "pg-env" / "bin"
PGDATA = BACKEND_DIR / "pgdata"
PG_LOG = BACKEND_DIR / "runtime" / "postgres.log"

CORE_TABLES = frozenset(
    {"garments", "projects", "artworks", "surface_designs", "quote_requests"}
)


def _assert_test_database_url(url: str) -> str:
    """Hard safety guard preventing tests from ever targeting tshirt_studio_dev."""
    db_name = urlsplit(url).path.lstrip("/")
    if db_name == "tshirt_studio_dev" or not db_name.endswith("_test"):
        raise RuntimeError(
            f"Safety abort: automated tests must target a '*_test' database, got '{db_name}'."
        )
    return db_name


def _make_test_alembic_config() -> AlembicConfig:
    cfg = AlembicConfig(str(ALEMBIC_INI))
    cfg.attributes["migration_target"] = "test"
    return cfg


def _clean_test_tables(engine: Engine) -> None:
    """Remove synthetic test rows in FK-safe order using DML only (compatible with app role)."""
    with Session(engine) as session:
        session.execute(delete(QuoteRequest))
        session.execute(delete(SurfaceDesign))
        # Delete derived artworks before originals because of self-FK ON DELETE RESTRICT.
        session.execute(delete(Artwork).where(Artwork.processing_type == "enhanced"))
        session.execute(delete(Artwork).where(Artwork.processing_type == "background_removed"))
        session.execute(delete(Artwork).where(Artwork.processing_type == "original"))
        session.execute(delete(Project))
        session.execute(delete(Garment))
        session.commit()


def _replace_url_credentials(url: str, *, password: str | None = None, db_name: str | None = None) -> str:
    parsed = urlsplit(url)
    user = parsed.username or ""
    pw = password if password is not None else (parsed.password or "")
    host = parsed.hostname or "127.0.0.1"
    port = f":{parsed.port}" if parsed.port else ""
    netloc = f"{user}:{pw}@{host}{port}"
    path = f"/{db_name}" if db_name is not None else parsed.path
    return urlunsplit((parsed.scheme, netloc, path, parsed.query, parsed.fragment))


class TestConfigurationAndHealthRegression(unittest.TestCase):
    """Verify typed settings redaction, engine guards, and existing /api/v1/health behavior."""

    def test_settings_redact_database_credentials(self) -> None:
        settings = get_settings()
        rendered = repr(settings)
        self.assertNotIn(settings.get_database_url(), rendered)
        if settings.database_migration_url is not None:
            self.assertNotIn(settings.get_migration_database_url(), rendered)
        safe_target = redact_database_target(settings.database_url)
        self.assertEqual(safe_target, "postgresql+psycopg://127.0.0.1:5432/tshirt_studio_dev")

    def test_engine_rejects_non_psycopg3_dialect(self) -> None:
        with self.assertRaises(ValueError):
            create_db_engine("postgresql+psycopg2://user:pass@127.0.0.1:5432/tshirt_studio_test")
        with self.assertRaises(ValueError):
            create_db_engine("sqlite:///./invalid.db")

    def test_settings_reject_non_psycopg3_url(self) -> None:
        with self.assertRaises(ValueError):
            Settings(database_url="postgresql://user:pass@127.0.0.1:5432/tshirt_studio_test")  # type: ignore[arg-type]

    def test_fastapi_health_endpoint_regression_and_lifespan(self) -> None:
        async def _invoke_health_with_lifespan() -> tuple[int, dict[str, object]]:
            # Exercise FastAPI lifespan startup without creating schema tables.
            startup_done = asyncio.Event()
            shutdown_done = asyncio.Event()
            lifespan_queue: asyncio.Queue[dict[str, object]] = asyncio.Queue()

            async def lifespan_receive() -> dict[str, object]:
                return await lifespan_queue.get()

            async def lifespan_send(message: dict[str, object]) -> None:
                if message["type"] == "lifespan.startup.complete":
                    startup_done.set()
                elif message["type"] == "lifespan.shutdown.complete":
                    shutdown_done.set()

            lifespan_task = asyncio.create_task(
                fastapi_app({"type": "lifespan", "asgi": {"version": "3.0"}}, lifespan_receive, lifespan_send)
            )
            await lifespan_queue.put({"type": "lifespan.startup"})
            await asyncio.wait_for(startup_done.wait(), timeout=5.0)

            response_status = 0
            response_body = bytearray()

            async def http_receive() -> dict[str, object]:
                return {"type": "http.request", "body": b"", "more_body": False}

            async def http_send(message: dict[str, object]) -> None:
                nonlocal response_status
                if message["type"] == "http.response.start":
                    response_status = int(message["status"])
                elif message["type"] == "http.response.body":
                    response_body.extend(message.get("body", b""))

            http_scope = {
                "type": "http",
                "asgi": {"version": "3.0"},
                "http_version": "1.1",
                "method": "GET",
                "scheme": "http",
                "path": "/api/v1/health",
                "raw_path": b"/api/v1/health",
                "query_string": b"",
                "headers": [(b"host", b"127.0.0.1:8000")],
                "client": ("127.0.0.1", 50000),
                "server": ("127.0.0.1", 8000),
            }
            await fastapi_app(http_scope, http_receive, http_send)

            await lifespan_queue.put({"type": "lifespan.shutdown"})
            await asyncio.wait_for(shutdown_done.wait(), timeout=5.0)
            await lifespan_task
            return response_status, json.loads(response_body.decode("utf-8"))

        with tempfile.TemporaryDirectory() as tmp_storage:
            temp_storage_service = FileStorageService(Path(tmp_storage))
            temp_storage_service.ensure_storage_layout()
            test_engine = create_db_engine(
                get_settings().get_test_database_url(),
                settings=get_settings(),
                use_null_pool=True,
            )
            fastapi_app.dependency_overrides[get_database_readiness_check] = (
                lambda: lambda: check_database_connectivity(test_engine, timeout_ms=2000)
            )
            fastapi_app.dependency_overrides[get_storage_service] = (
                lambda: temp_storage_service
            )
            try:
                status_code, payload = asyncio.run(_invoke_health_with_lifespan())
            finally:
                fastapi_app.dependency_overrides.clear()
                test_engine.dispose()

        self.assertEqual(status_code, 200)
        self.assertEqual(payload["status"], "ok")
        self.assertEqual(payload["database"], "ok")
        self.assertEqual(payload["storage"], "ok")
        self.assertIsInstance(payload["timestamp"], str)
        self.assertTrue(str(payload["timestamp"]).endswith("Z"))


class TestPostgreSQLAuthenticationRolesAndMigrations(unittest.TestCase):
    """Verify PostgreSQL connectivity, least-privilege roles, and Alembic migrations on tshirt_studio_test."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.settings = get_settings()
        cls.test_app_url = cls.settings.get_test_database_url()
        cls.test_migrator_url = cls.settings.get_test_migration_database_url()
        _assert_test_database_url(cls.test_app_url)
        _assert_test_database_url(cls.test_migrator_url)
        cls.app_engine = create_db_engine(cls.test_app_url, settings=cls.settings, use_null_pool=True)
        cls.migrator_engine = create_db_engine(
            cls.test_migrator_url, settings=cls.settings, use_null_pool=True
        )

    @classmethod
    def tearDownClass(cls) -> None:
        cls.app_engine.dispose()
        cls.migrator_engine.dispose()

    def test_authenticated_connectivity_and_probe(self) -> None:
        self.assertTrue(check_database_connectivity(self.app_engine, timeout_ms=2000))
        with self.app_engine.connect() as conn:
            row = conn.execute(
                text("SELECT current_user, current_database(), current_setting('server_encoding')")
            ).one()
            self.assertEqual(row[0], "tshirt_studio_app")
            self.assertEqual(row[1], "tshirt_studio_test")
            self.assertEqual(row[2], "UTF8")

    def test_invalid_password_and_maintenance_db_rejected(self) -> None:
        bad_pw_url = _replace_url_credentials(self.test_app_url, password="definitely_wrong_password")
        bad_pw_engine = create_db_engine(bad_pw_url, connect_timeout=3, use_null_pool=True)
        try:
            self.assertFalse(check_database_connectivity(bad_pw_engine, timeout_ms=2000))
            with self.assertRaises(OperationalError):
                with bad_pw_engine.connect() as conn:
                    conn.execute(text("SELECT 1"))
        finally:
            bad_pw_engine.dispose()

        maint_db_url = _replace_url_credentials(self.test_app_url, db_name="postgres")
        maint_engine = create_db_engine(maint_db_url, connect_timeout=3, use_null_pool=True)
        try:
            with self.assertRaises(OperationalError):
                with maint_engine.connect() as conn:
                    conn.execute(text("SELECT 1"))
        finally:
            maint_engine.dispose()

    def test_role_separation_and_runtime_ddl_denial(self) -> None:
        with self.app_engine.connect() as conn:
            app_flags = conn.execute(
                text(
                    "SELECT rolsuper, rolcreatedb, rolcreaterole, rolreplication "
                    "FROM pg_roles WHERE rolname = 'tshirt_studio_app'"
                )
            ).one()
            self.assertEqual(app_flags, (False, False, False, False))

        with self.migrator_engine.connect() as conn:
            mig_flags = conn.execute(
                text(
                    "SELECT rolsuper, rolcreatedb, rolcreaterole, rolreplication "
                    "FROM pg_roles WHERE rolname = 'tshirt_studio_migrator'"
                )
            ).one()
            self.assertEqual(mig_flags, (False, False, False, False))

        # Runtime app role must be denied CREATE, ALTER, DROP, and TRUNCATE.
        for ddl in (
            "CREATE TABLE unauthorized_probe (id integer)",
            "ALTER TABLE garments ADD COLUMN unauthorized_col text",
            "DROP TABLE garments",
            "TRUNCATE TABLE garments",
        ):
            with self.subTest(ddl=ddl):
                with self.app_engine.connect() as conn:
                    with self.assertRaises(ProgrammingError):
                        conn.execute(text(ddl))
                    conn.rollback()

    def test_alembic_downgrade_reupgrade_and_zero_drift(self) -> None:
        alembic_cfg = _make_test_alembic_config()

        alembic_command.downgrade(alembic_cfg, "base")
        with self.migrator_engine.connect() as conn:
            tables_after_downgrade = set(inspect(conn).get_table_names(schema="public"))
            self.assertTrue(CORE_TABLES.isdisjoint(tables_after_downgrade))

        alembic_command.upgrade(alembic_cfg, "head")
        with self.migrator_engine.connect() as conn:
            tables_after_upgrade = set(inspect(conn).get_table_names(schema="public"))
            self.assertTrue(CORE_TABLES.issubset(tables_after_upgrade))

            mc = MigrationContext.configure(
                conn,
                opts={"compare_type": True, "compare_server_default": True},
            )
            diffs = compare_metadata(mc, Base.metadata)
            self.assertEqual(diffs, [], f"Unexpected Alembic schema drift: {diffs}")


class TestSchemaModelsConstraintsAndSessions(unittest.TestCase):
    """Verify ORM models, sessions, transactions, FKs, constraints, and indexes on tshirt_studio_test."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.settings = get_settings()
        cls.test_app_url = cls.settings.get_test_database_url()
        _assert_test_database_url(cls.test_app_url)
        alembic_command.upgrade(_make_test_alembic_config(), "head")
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

    def tearDown(self) -> None:
        _clean_test_tables(self.engine)

    def _create_garment(
        self,
        session: Session,
        *,
        name: str = "Synthetic Test Tee",
        size: str = "M",
        calibration_version: int = 1,
    ) -> Garment:
        garment = Garment(
            name=name,
            size=size,
            calibration_version=calibration_version,
            model_url="/assets/models/test-tshirt-uncalibrated.glb",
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
        session.flush()
        return garment

    def _create_project(
        self,
        session: Session,
        garment: Garment,
        *,
        name: str = "Synthetic Studio Project",
        garment_color: str = "#1E293B",
        status: str = "draft",
    ) -> Project:
        project = Project(
            garment_id=garment.id,
            name=name,
            garment_color=garment_color,
            status=status,
        )
        session.add(project)
        session.flush()
        return project

    def _create_artwork(
        self,
        session: Session,
        project: Project,
        *,
        parent_artwork_id: uuid.UUID | None = None,
        processing_type: str = "original",
        storage_key: str | None = None,
        width_px: int = 600,
        height_px: int = 462,
        has_transparency: bool = False,
    ) -> Artwork:
        key = storage_key or f"{processing_type}/{uuid.uuid4()}.png"
        artwork = Artwork(
            project_id=project.id,
            parent_artwork_id=parent_artwork_id,
            storage_key=key,
            width_px=width_px,
            height_px=height_px,
            has_transparency=has_transparency,
            processing_type=processing_type,
        )
        session.add(artwork)
        session.flush()
        return artwork

    def test_transaction_commit_rollback_and_session_lifecycle(self) -> None:
        # Commit persists across sessions.
        with self.SessionLocal() as session:
            garment = self._create_garment(session, name="Committed Tee")
            garment_id = garment.id
            session.commit()

        with self.SessionLocal() as session:
            loaded = session.get(Garment, garment_id)
            self.assertIsNotNone(loaded)
            assert loaded is not None
            self.assertEqual(loaded.name, "Committed Tee")
            self.assertEqual(loaded.size, "M")
            self.assertEqual(loaded.calibration_version, 1)

        # Rollback discards uncommitted writes cleanly.
        with self.SessionLocal() as session:
            rolled_back = self._create_garment(session, name="Rolled Back Tee")
            rolled_back_id = rolled_back.id
            session.rollback()

        with self.SessionLocal() as session:
            self.assertIsNone(session.get(Garment, rolled_back_id))

        # Request-scoped dependency pattern rolls back on error and closes cleanly.
        import app.db.session as db_session_module

        original_factory = db_session_module._session_factory
        db_session_module._session_factory = self.SessionLocal
        try:
            gen = get_db()
            req_session = next(gen)
            temp_garment = self._create_garment(req_session, name="Dependency Rollback Tee")
            temp_id = temp_garment.id
            with self.assertRaises(RuntimeError):
                gen.throw(RuntimeError("Simulated endpoint failure"))
            with self.SessionLocal() as verify_session:
                self.assertIsNone(verify_session.get(Garment, temp_id))
        finally:
            db_session_module._session_factory = original_factory

    def test_all_five_tables_synthetic_roundtrip_and_lineage(self) -> None:
        with self.SessionLocal() as session:
            garment_v1 = self._create_garment(session, calibration_version=1)
            garment_v2 = self._create_garment(session, calibration_version=2)
            project = self._create_project(session, garment_v1, status="saved")

            original = self._create_artwork(
                session,
                project,
                processing_type="original",
                width_px=600,
                height_px=462,
                has_transparency=False,
            )
            bg_removed = self._create_artwork(
                session,
                project,
                parent_artwork_id=original.id,
                processing_type="background_removed",
                width_px=600,
                height_px=462,
                has_transparency=True,
            )
            enhanced = self._create_artwork(
                session,
                project,
                parent_artwork_id=bg_removed.id,
                processing_type="enhanced",
                width_px=2400,
                height_px=1848,
                has_transparency=True,
            )

            # Front surface placement with exact 2-decimal cm and unclamped out-of-bounds coords.
            front = SurfaceDesign(
                project_id=project.id,
                artwork_id=enhanced.id,
                surface="front",
                position_x=-0.15,
                position_y=1.25,
                width_cm=Decimal("18.50"),
                height_cm=Decimal("14.25"),
                rotation=359.75,
                locked=True,
            )
            back = SurfaceDesign(
                project_id=project.id,
                artwork_id=original.id,
                surface="back",
                position_x=0.5,
                position_y=0.4,
                width_cm=Decimal("20.00"),
                height_cm=Decimal("15.00"),
                rotation=0.0,
                locked=False,
            )
            session.add_all([front, back])

            quote = QuoteRequest(
                project_id=project.id,
                customer_name="Synthetic Customer",
                email="synthetic@example.test",
                quantity=25,
                notes="Synthetic blank/placed quote verification.",
                design_snapshot={
                    "garment": {"garment_id": str(garment_v1.id), "calibration_version": 1},
                    "garment_color": "#1E293B",
                    "surfaces": {
                        "front": {"artwork_id": str(enhanced.id)},
                        "back": None,
                        "left_sleeve": None,
                        "right_sleeve": None,
                    },
                },
                status="submitted",
            )
            session.add(quote)
            session.commit()

            project_id = project.id
            enhanced_id = enhanced.id
            quote_id = quote.id
            self.assertNotEqual(garment_v1.id, garment_v2.id)

        with self.SessionLocal() as session:
            loaded_project = session.get(Project, project_id)
            assert loaded_project is not None
            self.assertIsNotNone(loaded_project.created_at.tzinfo)
            self.assertIsNotNone(loaded_project.updated_at.tzinfo)
            self.assertEqual(len(loaded_project.surface_designs), 2)

            loaded_enhanced = session.get(Artwork, enhanced_id)
            assert loaded_enhanced is not None
            self.assertIsNotNone(loaded_enhanced.parent_artwork)
            assert loaded_enhanced.parent_artwork is not None
            self.assertEqual(loaded_enhanced.parent_artwork.processing_type, "background_removed")
            self.assertIsNotNone(loaded_enhanced.parent_artwork.parent_artwork)
            assert loaded_enhanced.parent_artwork.parent_artwork is not None
            self.assertEqual(
                loaded_enhanced.parent_artwork.parent_artwork.processing_type, "original"
            )

            loaded_front = session.execute(
                select(SurfaceDesign).where(
                    SurfaceDesign.project_id == project_id,
                    SurfaceDesign.surface == "front",
                )
            ).scalar_one()
            self.assertEqual(loaded_front.width_cm, Decimal("18.50"))
            self.assertEqual(loaded_front.height_cm, Decimal("14.25"))
            self.assertAlmostEqual(loaded_front.position_x, -0.15)
            self.assertAlmostEqual(loaded_front.position_y, 1.25)

            loaded_quote = session.get(QuoteRequest, quote_id)
            assert loaded_quote is not None
            self.assertEqual(loaded_quote.quantity, 25)
            self.assertEqual(loaded_quote.design_snapshot["garment_color"], "#1E293B")

    def test_cross_project_artwork_isolation_rejected(self) -> None:
        with self.SessionLocal() as session:
            garment = self._create_garment(session)
            project_a = self._create_project(session, garment, name="Project A")
            project_b = self._create_project(session, garment, name="Project B")
            artwork_b = self._create_artwork(session, project_b)
            session.commit()

            # Cross-project surface_designs reference must fail composite FK.
            with self.assertRaises(IntegrityError):
                session.add(
                    SurfaceDesign(
                        project_id=project_a.id,
                        artwork_id=artwork_b.id,
                        surface="front",
                        width_cm=Decimal("10.00"),
                        height_cm=Decimal("10.00"),
                    )
                )
                session.flush()
            session.rollback()

            # Cross-project artwork lineage parent must fail composite self-FK.
            with self.assertRaises(IntegrityError):
                session.add(
                    Artwork(
                        project_id=project_a.id,
                        parent_artwork_id=artwork_b.id,
                        storage_key=f"background_removed/{uuid.uuid4()}.png",
                        width_px=600,
                        height_px=462,
                        has_transparency=True,
                        processing_type="background_removed",
                    )
                )
                session.flush()
            session.rollback()

    def test_invalid_physical_measurements_and_nonfinite_numbers_rejected(self) -> None:
        with self.SessionLocal() as session:
            garment = self._create_garment(session)
            project = self._create_project(session, garment)
            artwork = self._create_artwork(session, project)
            project_id = project.id
            artwork_id = artwork.id
            session.commit()

            # Valid boundary check: 0.01 cm and 999999.99 cm fit NUMERIC(8, 2).
            session.add(
                SurfaceDesign(
                    project_id=project_id,
                    artwork_id=artwork_id,
                    surface="left_sleeve",
                    width_cm=Decimal("0.01"),
                    height_cm=Decimal("999999.99"),
                    rotation=0.0,
                )
            )
            session.flush()
            session.rollback()

            invalid_cases: list[tuple[str, type[Exception], dict[str, object]]] = [
                ("zero_width", IntegrityError, dict(width_cm=Decimal("0.00"), height_cm=Decimal("10.00"))),
                ("negative_height", IntegrityError, dict(width_cm=Decimal("10.00"), height_cm=Decimal("-1.00"))),
                ("nan_width", IntegrityError, dict(width_cm=Decimal("NaN"), height_cm=Decimal("10.00"))),
                ("inf_height", DataError, dict(width_cm=Decimal("10.00"), height_cm=Decimal("Infinity"))),
                ("overflow_width", DataError, dict(width_cm=Decimal("1000000.00"), height_cm=Decimal("10.00"))),
                ("nan_pos_x", IntegrityError, dict(width_cm=Decimal("10.00"), height_cm=Decimal("10.00"), position_x=float("nan"))),
                ("inf_pos_y", IntegrityError, dict(width_cm=Decimal("10.00"), height_cm=Decimal("10.00"), position_y=float("inf"))),
                ("neg_inf_pos_x", IntegrityError, dict(width_cm=Decimal("10.00"), height_cm=Decimal("10.00"), position_x=float("-inf"))),
                ("rotation_360", IntegrityError, dict(width_cm=Decimal("10.00"), height_cm=Decimal("10.00"), rotation=360.0)),
                ("rotation_negative", IntegrityError, dict(width_cm=Decimal("10.00"), height_cm=Decimal("10.00"), rotation=-0.01)),
                ("rotation_nan", IntegrityError, dict(width_cm=Decimal("10.00"), height_cm=Decimal("10.00"), rotation=float("nan"))),
            ]
            for label, expected_exc, kwargs in invalid_cases:
                with self.subTest(case=label):
                    try:
                        with self.assertRaises(expected_exc):
                            session.add(
                                SurfaceDesign(
                                    project_id=project_id,
                                    artwork_id=artwork_id,
                                    surface="front",
                                    **kwargs,  # type: ignore[arg-type]
                                )
                            )
                            session.flush()
                    finally:
                        session.rollback()

    def test_invalid_lifecycle_surface_storage_key_jsonb_and_uniqueness_rejected(self) -> None:
        with self.SessionLocal() as session:
            garment = self._create_garment(session)
            project = self._create_project(session, garment)
            artwork = self._create_artwork(session, project)
            session.commit()

            # Duplicate (name, size, calibration_version) on garments
            with self.assertRaises(IntegrityError):
                self._create_garment(
                    session,
                    name=garment.name,
                    size=garment.size,
                    calibration_version=garment.calibration_version,
                )
            session.rollback()

            # Non-object JSONB on garments
            with self.assertRaises(IntegrityError):
                session.add(
                    Garment(
                        name="Bad JSONB Tee",
                        size="M",
                        calibration_version=1,
                        model_url="/assets/models/bad.glb",
                        surface_config=["not", "an", "object"],  # type: ignore[arg-type]
                    )
                )
                session.flush()
            session.rollback()

            # Invalid project status, invalid hex colour, updated_at < created_at
            for label, overrides in (
                ("invalid_status", {"status": "deleted"}),
                ("invalid_hex", {"garment_color": "blue"}),
                (
                    "updated_before_created",
                    {
                        "created_at": datetime.now(timezone.utc),
                        "updated_at": datetime.now(timezone.utc) - timedelta(minutes=5),
                    },
                ),
            ):
                with self.subTest(project_case=label):
                    with self.assertRaises(IntegrityError):
                        session.add(
                            Project(
                                garment_id=garment.id,
                                name="Invalid Project",
                                **overrides,
                            )
                        )
                        session.flush()
                    session.rollback()

            # Invalid surface name & duplicate (project_id, surface)
            with self.assertRaises(IntegrityError):
                session.add(
                    SurfaceDesign(
                        project_id=project.id,
                        artwork_id=artwork.id,
                        surface="collar",
                        width_cm=Decimal("10.00"),
                        height_cm=Decimal("10.00"),
                    )
                )
                session.flush()
            session.rollback()

            session.add(
                SurfaceDesign(
                    project_id=project.id,
                    artwork_id=artwork.id,
                    surface="front",
                    width_cm=Decimal("10.00"),
                    height_cm=Decimal("10.00"),
                )
            )
            session.commit()
            with self.assertRaises(IntegrityError):
                session.add(
                    SurfaceDesign(
                        project_id=project.id,
                        artwork_id=artwork.id,
                        surface="front",
                        width_cm=Decimal("12.00"),
                        height_cm=Decimal("12.00"),
                    )
                )
                session.flush()
            session.rollback()

            # Artwork lineage violations & storage_key path traversal / backslash checks
            for bad_key in ("/etc/passwd", "originals/../escape.png", r"originals\backslash.png", "   "):
                with self.subTest(bad_storage_key=bad_key):
                    with self.assertRaises(IntegrityError):
                        self._create_artwork(session, project, storage_key=bad_key)
                    session.rollback()

            with self.assertRaises(IntegrityError):
                self._create_artwork(
                    session,
                    project,
                    parent_artwork_id=artwork.id,
                    processing_type="original",
                )
            session.rollback()

            with self.assertRaises(IntegrityError):
                self._create_artwork(
                    session,
                    project,
                    parent_artwork_id=None,
                    processing_type="enhanced",
                )
            session.rollback()

            # Quote request invalid quantity, email, status, non-object snapshot
            for label, overrides in (
                ("zero_qty", {"quantity": 0}),
                ("bad_email", {"email": "invalid-email"}),
                ("bad_status", {"status": "approved"}),
                ("non_object_snapshot", {"design_snapshot": ["bad"]}),
            ):
                with self.subTest(quote_case=label):
                    params = {
                        "project_id": project.id,
                        "customer_name": "Test Buyer",
                        "email": "buyer@example.test",
                        "quantity": 10,
                        "design_snapshot": {"garment_color": "#FFFFFF"},
                        "status": "submitted",
                    }
                    params.update(overrides)
                    with self.assertRaises(IntegrityError):
                        session.add(QuoteRequest(**params))  # type: ignore[arg-type]
                        session.flush()
                    session.rollback()

    def test_foreign_key_deletion_policies(self) -> None:
        with self.SessionLocal() as session:
            garment = self._create_garment(session)
            project_with_art = self._create_project(session, garment, name="Project With Art")
            original = self._create_artwork(session, project_with_art)
            child = self._create_artwork(
                session,
                project_with_art,
                parent_artwork_id=original.id,
                processing_type="background_removed",
                has_transparency=True,
            )
            session.add(
                SurfaceDesign(
                    project_id=project_with_art.id,
                    artwork_id=child.id,
                    surface="front",
                    width_cm=Decimal("10.00"),
                    height_cm=Decimal("10.00"),
                )
            )

            project_blank = self._create_project(session, garment, name="Blank Quoted Project")
            quote = QuoteRequest(
                project_id=project_blank.id,
                customer_name="Blank Quote Buyer",
                email="blank@example.test",
                quantity=5,
                design_snapshot={"surfaces": {"front": None, "back": None, "left_sleeve": None, "right_sleeve": None}},
            )
            session.add(quote)
            session.commit()

            # Deleting referenced garment -> RESTRICT
            with self.assertRaises(IntegrityError):
                session.execute(delete(Garment).where(Garment.id == garment.id))
            session.rollback()

            # Deleting project with artworks -> RESTRICT
            with self.assertRaises(IntegrityError):
                session.execute(delete(Project).where(Project.id == project_with_art.id))
            session.rollback()

            # Deleting placed artwork -> RESTRICT
            with self.assertRaises(IntegrityError):
                session.execute(delete(Artwork).where(Artwork.id == child.id))
            session.rollback()

            # Deleting parent artwork with derived child -> RESTRICT
            with self.assertRaises(IntegrityError):
                session.execute(delete(Artwork).where(Artwork.id == original.id))
            session.rollback()

            # Deleting blank project referenced by quote -> ON DELETE SET NULL preserves quote
            session.execute(delete(Project).where(Project.id == project_blank.id))
            session.commit()

            preserved_quote = session.get(QuoteRequest, quote.id)
            assert preserved_quote is not None
            self.assertIsNone(preserved_quote.project_id)


class TestPostgreSQLServerLifecycle(unittest.TestCase):
    """Verify graceful pg_ctl shutdown and restart lifecycle against isolated local cluster."""

    def test_postgresql_graceful_stop_and_start_lifecycle(self) -> None:
        settings = get_settings()
        test_app_url = settings.get_test_database_url()
        _assert_test_database_url(test_app_url)
        probe_engine = create_db_engine(
            test_app_url, settings=settings, connect_timeout=2, use_null_pool=True
        )
        try:
            self.assertTrue(check_database_connectivity(probe_engine, timeout_ms=2000))

            stop_proc = subprocess.run(
                [str(PG_BIN / "pg_ctl"), "-D", str(PGDATA), "-m", "fast", "-w", "stop"],
                text=True,
                capture_output=True,
                check=False,
            )
            self.assertEqual(stop_proc.returncode, 0, stop_proc.stderr)
            self.assertFalse(check_database_connectivity(probe_engine, timeout_ms=1000))

            start_proc = subprocess.run(
                [str(PG_BIN / "pg_ctl"), "-D", str(PGDATA), "-l", str(PG_LOG), "-w", "start"],
                text=True,
                capture_output=True,
                check=False,
            )
            self.assertEqual(start_proc.returncode, 0, start_proc.stderr)

            ready_proc = subprocess.run(
                [str(PG_BIN / "pg_isready"), "-h", "127.0.0.1", "-p", "5432"],
                text=True,
                capture_output=True,
                check=False,
            )
            self.assertEqual(ready_proc.returncode, 0, ready_proc.stdout + ready_proc.stderr)
            self.assertTrue(check_database_connectivity(probe_engine, timeout_ms=2000))
        finally:
            # Ensure cluster is running cleanly before exiting test method if an assertion failed mid-stop.
            status_proc = subprocess.run(
                [str(PG_BIN / "pg_ctl"), "-D", str(PGDATA), "status"],
                text=True,
                capture_output=True,
                check=False,
            )
            if status_proc.returncode != 0:
                subprocess.run(
                    [str(PG_BIN / "pg_ctl"), "-D", str(PGDATA), "-l", str(PG_LOG), "-w", "start"],
                    text=True,
                    capture_output=True,
                    check=False,
                )
            probe_engine.dispose()
            dispose_engine()


if __name__ == "__main__":
    unittest.main()
