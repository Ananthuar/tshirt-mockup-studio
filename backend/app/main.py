"""FastAPI application factory with explicit loopback CORS, unified errors, and clean shutdown."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from starlette.types import ASGIApp, Message, Receive, Scope, Send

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


class SecurityHeadersMiddleware:
    """Pure ASGI middleware adding X-Content-Type-Options: nosniff without buffering streams."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = list(message.get("headers", []))
                if not any(k.lower() == b"x-content-type-options" for k, _ in headers):
                    headers.append((b"x-content-type-options", b"nosniff"))
                message = {**message, "headers": headers}
            await send(message)

        await self.app(scope, receive, send_with_headers)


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
    application.add_middleware(SecurityHeadersMiddleware)

    application.include_router(health_router, prefix="/api/v1")
    application.include_router(garments_router, prefix="/api/v1")
    application.include_router(projects_router, prefix="/api/v1")
    application.include_router(artworks_router, prefix="/api/v1")
    application.include_router(ai_router, prefix="/api/v1")
    application.include_router(exports_router, prefix="/api/v1")
    application.include_router(quotes_router, prefix="/api/v1")
    return application


app = create_app()
