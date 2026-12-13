from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.api.health import router as health_router
from app.db.session import dispose_engine


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Manage application lifecycle without running automatic schema DDL on startup."""
    try:
        yield
    finally:
        dispose_engine()


app = FastAPI(
    title="T-Shirt Mockup and Customization Studio",
    version="1.0.0",
    lifespan=lifespan,
)

app.include_router(health_router, prefix="/api/v1")
