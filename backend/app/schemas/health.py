"""Pydantic schema for the full GET /api/v1/health readiness response (docs/API.md §2.1)."""

from typing import Literal

from pydantic import BaseModel


class HealthResponse(BaseModel):
    status: Literal["ok"]
    database: Literal["ok"]
    storage: Literal["ok"]
    timestamp: str
