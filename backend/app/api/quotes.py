"""Quotation request submission and retrieval API endpoints (API.md §2.9, §10)."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Header, Response, status
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.schemas.quote import QuoteCreateRequest, QuoteResponse
from app.services.idempotency_service import IdempotencyService, build_scope_key
from app.services.quotation_service import QuotationService

router = APIRouter(tags=["Quotations"])


@router.post(
    "/projects/{project_id}/quotes",
    response_model=QuoteResponse,
    status_code=status.HTTP_201_CREATED,
)
def submit_quote_request(
    project_id: uuid.UUID,
    payload: QuoteCreateRequest,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    db: Session = Depends(get_db),
) -> JSONResponse:
    """Submit a customer quotation request with an immutable backend design snapshot."""
    quote_service = QuotationService(db)
    idem_service = IdempotencyService(db)
    scope_key = build_scope_key(method="POST", route_key=f"/api/v1/projects/{project_id}/quotes")

    def _create() -> dict:
        created = quote_service.create_quote_request(project_id, payload, commit=False)
        return created.model_dump(mode="json")

    status_code, body, _replayed = idem_service.run(
        scope_key=scope_key,
        raw_idempotency_key=idempotency_key,
        canonical_payload=payload.model_dump(mode="json"),
        status_code=status.HTTP_201_CREATED,
        execute_fn=_create,
    )
    return JSONResponse(
        content=body,
        status_code=status_code,
        headers={"Cache-Control": "private, no-store"},
    )


@router.get("/quotes/{quote_id}", response_model=QuoteResponse)
def get_quote_request(
    quote_id: uuid.UUID,
    response: Response,
    db: Session = Depends(get_db),
) -> QuoteResponse:
    """Retrieve a submitted quotation request and its immutable design snapshot."""
    response.headers["Cache-Control"] = "private, no-store"
    service = QuotationService(db)
    return service.get_quote_request(quote_id)
