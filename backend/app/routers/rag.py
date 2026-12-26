"""
RAG Router — AI-powered natural language search for Navrang ERP

Endpoints:
  POST /api/rag/ask          — ask a question, get a grounded answer
  GET  /api/rag/status       — index status (admin only)
  POST /api/rag/reindex      — trigger full re-index (admin only)
  POST /api/rag/index-doc    — index a single document (internal, admin)

Rate limits:
  /rag/ask      → 20/min (model API calls are expensive)
  /rag/reindex  → 2/min  (full index is slow)

Auth: admin-only for all endpoints (RAG reads raw financial data).
"""

import asyncio
import logging
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from slowapi import Limiter
from slowapi.util import get_remote_address

from app.dependencies import get_current_user, require_role, verify_firm_access
from app.models.user import UserRole
from app.services import rag_service

logger = logging.getLogger(__name__)
def _safe_remote_address(request=None):
    """Return client IP when a Request is available, otherwise a safe fallback."""
    try:
        return get_remote_address(request)
    except Exception:
        return "no-request"


router = APIRouter(prefix="/rag", tags=["RAG Search"])


# ── Request / Response models ────────────────────────────────────────────────

class AskRequest(BaseModel):
    query: str = Field(..., min_length=3, max_length=500, description="Natural language question")
    firm_id: Optional[str] = Field("NJ", description="Firm scope: NJ or IE1")
    fast: bool = Field(True, description="True = Luna (fast); False = Terra (stronger)")


class AskResponse(BaseModel):
    answer: str
    sources: list[dict]
    chunk_count: int
    model: str


class IndexDocRequest(BaseModel):
    collection: str
    doc_id: str
    doc: dict
    firm_id: Optional[str] = "NJ"


# ── Endpoints ────────────────────────────────────────────────────────────────

@router.post("/ask", response_model=AskResponse)
async def ask_question(
    request: Request,
    body: AskRequest,
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """
    Answer a natural language question using your actual business data.
    Admin only. Read-only — never mutates any records.

    Example queries:
      - "Ramesh ne pichle mahine kya kharida?"
      - "Mehta Jewellers ka outstanding balance kya hai?"
      - "Missing HUID wali invoices kaun si hain?"
    """
    if not body.query.strip():
        raise HTTPException(400, "Query cannot be empty")

    # Middleware only gates ?firm_id=IE1 in the query string, so a body firm_id
    # would otherwise read IE1 data without the firm passcode.
    firm_id = verify_firm_access(body.firm_id or "NJ", request)

    try:
        result = await rag_service.ask(
            query=body.query.strip(),
            firm_id=firm_id,
            use_fast_model=body.fast,
        )
        return result
    except Exception as e:
        logger.error(f"RAG /ask error: {e}")
        raise HTTPException(500, "AI search failed. Please try again.")


@router.get("/status")
async def get_index_status(
    firm_id: str = "NJ",
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Check RAG index status — total docs, per-collection counts, cache age."""
    return await rag_service.get_status(firm_id=firm_id)


@router.get("/suggest")
async def suggest_questions(
    request: Request,
    firm_id: str = "NJ",
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Return AI-generated question suggestions based on today's live data."""
    suggestions = await rag_service.generate_suggestions(firm_id=firm_id)
    return {"suggestions": suggestions}


@router.post("/reindex")
async def trigger_reindex(
    request: Request,
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """
    Trigger a full force re-index — clears old embeddings and rebuilds from scratch.
    Runs in background — returns immediately. Check /rag/status to monitor.
    """
    asyncio.create_task(rag_service.run_initial_index(force=True))
    return {"message": "Force re-index started. Check /api/rag/status for progress."}


@router.post("/index-doc")
async def index_single_doc(
    body: IndexDocRequest,
    request: Request,
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """
    Index a single document. Used internally after finalize/update operations.
    Upserts — safe to call multiple times.
    """
    # Same rule as /ask: the middleware only sees the query string, so a body
    # firm_id must clear verify_firm_access itself before touching IE1 data.
    firm_id = verify_firm_access((body.firm_id or "NJ").strip(), request)
    ok = await rag_service.index_document(
        collection=body.collection,
        doc_id=body.doc_id,
        doc=body.doc,
        firm_id=firm_id,
    )
    if not ok:
        raise HTTPException(400, f"Could not index document from collection '{body.collection}'")
    return {"indexed": True, "collection": body.collection, "doc_id": body.doc_id}
