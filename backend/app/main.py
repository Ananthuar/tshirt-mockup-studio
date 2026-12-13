"""FastAPI application factory with explicit loopback CORS, unified errors, and clean shutdown."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.ai import router as ai_router
from app.api.artworks import router as artworks_router
from app.api.exports import router as exports_router
from app.api.garments import router as garments_router
from app.api.health import router as health_router
from app.api.projects import router as projects_router
from app.api.quotes import router as quotes_router
from app.core.config import Settings, get_settings
from app.core.errors import register_exception_handlers
from app.db.session import dispose_engine


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Manage application lifecycle without running automatic schema DDL on startup."""
    try:
        yield
    finally:
        dispose_engine()


def create_app(settings: Settings | None = None) -> FastAPI:
    """Construct the FastAPI application with explicit CORS and unified exception handlers."""
    cfg = settings if settings is not None else get_settings()
    application = FastAPI(
        title="T-Shirt Mockup and Customization Studio",
        version="1.0.0",
        lifespan=lifespan,
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=cfg.get_cors_allowed_origins(),
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "Accept", "Idempotency-Key"],
        expose_headers=["Content-Disposition"],
    )

    register_exception_handlers(application)

    application.include_router(health_router, prefix="/api/v1")
    application.include_router(garments_router, prefix="/api/v1")
    application.include_router(projects_router, prefix="/api/v1")
    application.include_router(artworks_router, prefix="/api/v1")
    application.include_router(ai_router, prefix="/api/v1")
    application.include_router(exports_router, prefix="/api/v1")
    application.include_router(quotes_router, prefix="/api/v1")
    return application


app = create_app()
