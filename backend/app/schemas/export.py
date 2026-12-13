"""Pydantic request schemas for Design Export (FR12, API.md §2.8)."""

from __future__ import annotations

import re
from typing import Literal

from pydantic import BaseModel, ConfigDict

from app.schemas.quote import QuoteDesignInput

ExportFormat = Literal["print_bundle_zip", "mockup_sheet_png"]
ExportDpi = Literal[150, 300]

SAFE_FILENAME_RE = re.compile(r"[^a-z0-9]+")


class ExportOptionsInput(BaseModel):
    """Explicit export options distinguishing transparent print surface pack vs visual mockup."""

    model_config = ConfigDict(extra="forbid")

    format: ExportFormat = "print_bundle_zip"
    dpi: ExportDpi = 150


class ProjectExportRequest(BaseModel):
    """Request payload for POST /api/v1/projects/{project_id}/export (API.md §2.8)."""

    model_config = ConfigDict(extra="forbid")

    design: QuoteDesignInput | None = None
    export_options: ExportOptionsInput = ExportOptionsInput()
