"""Pydantic request and response schemas for Quotation Submission & Retrieval (API.md §2.9)."""

from __future__ import annotations

from datetime import datetime
import re
from typing import Any, Literal
import uuid

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.validation import SurfacesMapInput

HEX_COLOR_PATTERN = re.compile(r"^#[0-9A-Fa-f]{6}$")
EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

QuoteStatus = Literal["submitted", "reviewed", "quoted", "closed"]


class QuoteDesignInput(BaseModel):
    """Current design configuration submitted for immutable quotation snapshot generation."""

    model_config = ConfigDict(extra="forbid")

    garment_id: uuid.UUID | None = None
    garment_color: str
    surfaces: SurfacesMapInput

    @field_validator("garment_color")
    @classmethod
    def validate_garment_color(cls, value: str) -> str:
        if not HEX_COLOR_PATTERN.match(value):
            raise ValueError("Must be a valid 6-digit hexadecimal colour such as '#1E293B'.")
        return value.upper()


class QuoteCreateRequest(BaseModel):
    """Request payload for POST /api/v1/projects/{project_id}/quotes (API.md §2.9)."""

    model_config = ConfigDict(extra="forbid")

    customer_name: str
    email: str
    quantity: int = Field(ge=1, le=1_000_000)
    notes: str | None = None
    design: QuoteDesignInput

    @field_validator("customer_name")
    @classmethod
    def validate_customer_name(cls, value: str) -> str:
        trimmed = value.strip()
        if not trimmed or len(trimmed) > 160:
            raise ValueError("Customer name must be between 1 and 160 characters.")
        return trimmed

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        trimmed = value.strip()
        if not trimmed or len(trimmed) > 254 or not EMAIL_PATTERN.match(trimmed):
            raise ValueError("Must be a valid email address (at most 254 characters).")
        return trimmed

    @field_validator("notes")
    @classmethod
    def validate_notes(cls, value: str | None) -> str | None:
        if value is None:
            return None
        trimmed = value.strip()
        if not trimmed:
            return None
        if len(trimmed) > 4000:
            raise ValueError("Notes must not exceed 4000 characters.")
        return trimmed


class QuoteResponse(BaseModel):
    """Response payload for POST /projects/{project_id}/quotes and GET /quotes/{quote_id}."""

    id: uuid.UUID
    project_id: uuid.UUID | None
    customer_name: str
    email: str
    quantity: int
    notes: str | None
    status: QuoteStatus
    design_snapshot: dict[str, Any]
    created_at: datetime
