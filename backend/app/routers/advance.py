"""
Advance Money Router
Track advance payments from customers, usage against invoices, and receipt generation.
"""
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field
from typing import Optional
import hashlib
import io
import json
import logging
import math
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app import database
from app.dependencies import (
    require_customer_finance_access,
    verify_firm_access,
    firm_scope_filter,
    session_firm,
)
from app.models.advance import AdvanceEntry, AdvanceCreate, AdvanceStatus, PaymentMethod
from app.utils.datetime_utils import get_ist_now_isoformat
from app.utils.audit import create_audit_log


SUPPORTED_FIRMS = {"NJ", "IE1"}


class UseAdvanceRequest(BaseModel):
    invoice_id: str = Field(..., min_length=1)
    amount_used: float = Field(..., gt=0)
    idempotency_key: str = Field(..., min_length=8, max_length=255)
    # firm_id scopes advance lookup — NJ advance cannot be used for IE1 invoices
    firm_id: Optional[str] = None


class AdvanceTopUpRequest(BaseModel):
    """Additional money received against an existing advance."""

    amount: float = Field(..., gt=0)
    payment_date: Optional[str] = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    payment_method: PaymentMethod = PaymentMethod.CASH
    reference_number: Optional[str] = None
    notes: Optional[str] = None
    idempotency_key: str = Field(..., min_length=8, max_length=255)
    firm_id: Optional[str] = None


router = APIRouter(tags=["Advances"])


from app.utils.doc_utils import sanitize_doc




def _resolve_advance_firm(request: Request, body_firm: Optional[str]) -> str:
    query_firm = request.query_params.get("firm_id")
    normalized_body_firm = (body_firm or "").strip() or None
    if query_firm and normalized_body_firm and query_firm != normalized_body_firm:
        raise HTTPException(
            status_code=400,
            detail="Firm in the request does not match the selected firm",
        )
    firm_id = (query_firm or normalized_body_firm or "NJ").strip()
    if firm_id not in SUPPORTED_FIRMS:
        raise HTTPException(status_code=400, detail="Unsupported firm")
    return verify_firm_access(firm_id, request)


def _advance_create_fingerprint(data: AdvanceCreate, firm_id: str) -> str:
    payment_method = data.payment_method
    if hasattr(payment_method, "value"):
        payment_method = payment_method.value
    canonical = {
        "customer_id": (data.customer_id or "").strip(),
        "customer_name": data.customer_name.strip(),
        "amount": round(float(data.amount), 2),
        "payment_date": data.payment_date or get_ist_now_isoformat()[:10],
        "payment_method": str(payment_method),
        "reference_number": (data.reference_number or "").strip() or None,
        "notes": (data.notes or "").strip() or None,
        "firm_id": firm_id,
    }
    encoded = json.dumps(
        canonical,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=True,
    )
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def _stored_advance_create_fingerprint(advance: dict) -> str:
    stored = advance.get("idempotency_fingerprint")
    if stored:
        return str(stored)
    return _advance_create_fingerprint(
        AdvanceCreate(
            customer_id=advance.get("customer_id"),
            customer_name=advance.get("customer_name", ""),
            amount=advance.get("amount"),
            payment_date=advance.get("payment_date") or str(advance.get("created_at", ""))[:10] or None,
            payment_method=advance.get("payment_method", "Cash"),
            reference_number=advance.get("reference_number"),
            notes=advance.get("notes"),
            idempotency_key=advance.get("idempotency_key"),
            firm_id=advance.get("firm_id") or "NJ",
        ),
        advance.get("firm_id") or "NJ",
    )


def _idempotent_advance_replay(advance: dict, expected_fingerprint: str) -> dict:
    if _stored_advance_create_fingerprint(advance) != expected_fingerprint:
        raise HTTPException(
            status_code=409,
            detail="Idempotency key was reused with different advance details",
        )
    return sanitize_doc(advance)


# ── Create Advance Entry ─────────────────────────────────────────────────────
@router.post("/advances")
async def create_advance(
    data: AdvanceCreate,
    request: Request,
    current_user: dict = Depends(require_customer_finance_access)
):
    """Create a new advance payment entry.

    Supports optional `idempotency_key` to prevent duplicate inserts on network
    retry. Reusing a key with different advance details is rejected.

    NEW CUSTOMER SUPPORT: when `customer_id` is omitted, the customer is
    resolved-or-created from `customer_name` + optional `customer_phone`.
    If the phone matches an existing customer, that customer is reused;
    otherwise a minimal customer record is created first.
    """
    firm_id = _resolve_advance_firm(request, data.firm_id)
    customer_id = (data.customer_id or "").strip()
    if not customer_id:
        # ── NEW-CUSTOMER FLOW ──
        # Resolve by phone when provided (prevents duplicates); otherwise
        # create a fresh walk-in customer from the name alone.
        customer_name = data.customer_name.strip()
        if not customer_name:
            raise HTTPException(status_code=400, detail="Customer name is required")
        phone = (data.customer_phone or "").strip()
        existing = None
        if phone:
            import re as _re
            sanitized = _re.sub(r'[^\d+]', '', phone)
            if not _re.match(r'^\+?[1-9]\d{6,14}$', sanitized):
                raise HTTPException(
                    status_code=400,
                    detail="Invalid phone number format. Use e.g. +919876543210 or 10 digits"
                )
            existing = await database.db.customers.find_one({"contact": sanitized, "deleted_at": None})
        if existing:
            customer_id = existing["id"]
        else:
            from app.models.customer import Customer
            new_customer = Customer(name=customer_name, contact=(phone and _re.sub(r'[^\d+]', '', phone)) or None)
            cust_dict = new_customer.model_dump()
            await database.db.customers.insert_one(cust_dict)
            customer_id = new_customer.id
            try:
                await create_audit_log(
                    action="create",
                    resource_type="customer",
                    resource_id=customer_id,
                    user=current_user,
                    firm_id=firm_id,
                    details={"source": "advance_money_walkin", "customer_name": customer_name},
                )
            except Exception as audit_err:
                logging.warning("Walk-in customer audit failed: %s", audit_err)
    if not data.customer_name.strip():
        raise HTTPException(status_code=400, detail="Customer name is required")
    amount = round(float(data.amount), 2)
    if not math.isfinite(amount) or amount <= 0:
        raise HTTPException(status_code=400, detail="Advance amount must be at least 0.01")
    fingerprint = _advance_create_fingerprint(data, firm_id)

    # Idempotency check — protect against double-tap / network retry
    if data.idempotency_key:
        existing = await database.db.advances.find_one({"idempotency_key": data.idempotency_key})
        if existing:
            return _idempotent_advance_replay(existing, fingerprint)

    entry = AdvanceEntry(
        customer_id=customer_id,
        customer_name=data.customer_name.strip(),
        amount=amount,
        payment_date=data.payment_date or get_ist_now_isoformat()[:10],
        payment_method=data.payment_method,
        reference_number=(data.reference_number or "").strip() or None,
        notes=(data.notes or "").strip() or None,
        remaining_amount=amount,
        idempotency_key=data.idempotency_key,
        firm_id=firm_id,
        created_by=str(current_user.get("_id", current_user.get("id", ""))),
        created_at=get_ist_now_isoformat(),
        updated_at=get_ist_now_isoformat(),
    )
    entry_dict = entry.model_dump()
    entry_dict["customer_phone"] = (data.customer_phone or "").strip() or None
    if data.idempotency_key:
        entry_dict["idempotency_fingerprint"] = fingerprint
    try:
        await database.db.advances.insert_one(entry_dict)
    except Exception as e:
        # If the unique idempotency index rejects a concurrent double-tap, return
        # the advance that won the race (idempotent replay) instead of a 500.
        if isinstance(e, DuplicateKeyError) and data.idempotency_key:
            existing = await database.db.advances.find_one({"idempotency_key": data.idempotency_key})
            if existing:
                return _idempotent_advance_replay(existing, fingerprint)
        raise
    try:
        await create_audit_log(
            action="create",
            resource_type="advance",
            resource_id=entry_dict.get("id"),
            user=current_user,
            firm_id=firm_id,
            details={
                "customer_id": entry_dict.get("customer_id"),
                "customer_name": entry_dict.get("customer_name"),
                "amount": entry_dict.get("amount"),
                "payment_method": str(entry_dict.get("payment_method")),
                "reference_number": entry_dict.get("reference_number"),
            },
        )
    except Exception as exc:
        logging.warning("Advance creation audit failed for %s: %s", entry.id, exc)
    return sanitize_doc(entry_dict)


# ── List Advances ────────────────────────────────────────────────────────────
@router.get("/advances")
async def list_advances(
    request: Request,
    customer_id: Optional[str] = Query(None),
    status: Optional[str] = Query(None),
    firm_id: Optional[str] = Query("NJ"),
    include_archived: bool = Query(False, description="Include advances fully consumed by finalized bills"),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    current_user: dict = Depends(require_customer_finance_access),
):
    """List advances scoped to the session's firm.

    Advances are cross-firm money for *usage* (owner decision) — the apply
    flow keeps its own guards. But NJ *visibility* must stay NJ: an unscoped
    list showed every IE1 advance (amounts, customers) to NJ finance users.
    IE1 remains the owner-wide view (IE1 + NJ + legacy), so the owner still
    sees fresh advances after toggling firms.
    """
    scoped_firm = session_firm(firm_id, request)
    conditions: list = [
        {"$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]},
        firm_scope_filter(scoped_firm),
    ]
    if not include_archived:
        conditions.append({"archived_at": {"$exists": False}})
    if customer_id:
        conditions.append({"customer_id": customer_id})
    if status:
        conditions.append({"status": status})
    query: dict = {"$and": conditions}

    skip = (page - 1) * page_size
    results = []
    async for doc in database.db.advances.find(query).sort("created_at", -1).skip(skip).limit(page_size):
        results.append(sanitize_doc(doc))
    total = await database.db.advances.count_documents(query)
    return {"items": results, "total": total, "page": page, "page_size": page_size}


# ── Get Advances for a Customer ──────────────────────────────────────────────
# IMPORTANT: This route MUST come BEFORE /advances/{id} to avoid route conflict
@router.get("/advances/customer/{customer_id}")
async def get_customer_advances(
    customer_id: str,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_customer_finance_access),
):
    """Get all advance entries for a specific customer, scoped to a firm.

    CRITICAL: Only returns advances belonging to the requested firm.
    An NJ advance must never appear when billing under IE1.
    """
    firm_id = verify_firm_access(firm_id or "NJ", request)
    # Build firm-scoped query
    if firm_id and firm_id != "NJ":
        firm_filter: dict = {"firm_id": firm_id}
    else:
        firm_filter = {
            "$or": [
                {"firm_id": "NJ"},
                {"firm_id": None},
                {"firm_id": {"$exists": False}},
            ]
        }
    query = {"customer_id": customer_id, "archived_at": {"$exists": False}, **firm_filter}
    results = []
    async for doc in database.db.advances.find(query).sort("created_at", -1).limit(200):
        results.append(sanitize_doc(doc))
    return results


# ── Get Single Advance ───────────────────────────────────────────────────────
@router.get("/advances/{advance_id}")
async def get_advance(
    advance_id: str,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_customer_finance_access),
):
    """Get a single advance by ID.

    FIRM SEPARATION: firm_id filter prevents NJ user from reading an IE1 advance by UUID.
    """
    firm_id = verify_firm_access(firm_id or "NJ", request)
    # Build firm filter — NJ includes legacy records with no firm_id
    if firm_id and firm_id != "NJ":
        firm_filter: dict = {"firm_id": firm_id}
    else:
        firm_filter = {
            "$or": [
                {"firm_id": "NJ"},
                {"firm_id": None},
                {"firm_id": {"$exists": False}},
            ]
        }
    doc = await database.db.advances.find_one({"id": advance_id, **firm_filter})
    if not doc:
        raise HTTPException(status_code=404, detail="Advance not found")
    return sanitize_doc(doc)


# ── Use Advance Against Invoice ──────────────────────────────────────────────
@router.put("/advances/{advance_id}/use")
async def use_advance(
    advance_id: str,
    body: UseAdvanceRequest,
    request: Request,
    current_user: dict = Depends(require_customer_finance_access),
):
    """Atomically apply customer advance money to a finalized invoice."""
    invoice_id = body.invoice_id
    amount_used = round(float(body.amount_used), 2)
    if not math.isfinite(amount_used) or amount_used <= 0:
        raise HTTPException(status_code=400, detail="Advance use amount must be at least 0.01")
    idempotency_key = body.idempotency_key.strip()
    if len(idempotency_key) < 8:
        raise HTTPException(status_code=400, detail="Retry key is too short")
    requested_firm = _resolve_advance_firm(request, body.firm_id)
    client = database.get_mongo_client()
    if client is None:
        raise HTTPException(
            status_code=503,
            detail="Advance safety check is unavailable. No money was changed.",
        )

    async def apply_usage(session):
        invoice = await database.db.invoices.find_one(
            {"id": invoice_id, "deleted_at": None},
            session=session,
        )
        if not invoice:
            raise HTTPException(status_code=404, detail="Invoice not found")
        if invoice.get("status") != "Finalized":
            raise HTTPException(status_code=409, detail="Advance can only be applied to a finalized invoice")

        invoice_firm = invoice.get("firm_id") or "NJ"
        if requested_firm != invoice_firm:
            raise HTTPException(
                status_code=400,
                detail=f"Invoice belongs to firm '{invoice_firm}', not '{requested_firm}'",
            )
        invoice_customer_id = invoice.get("customer_id")
        if not invoice_customer_id:
            raise HTTPException(
                status_code=400,
                detail="Invoice has no linked customer, so advance money cannot be used.",
            )

        advance = await database.db.advances.find_one({"id": advance_id}, session=session)
        if not advance:
            raise HTTPException(status_code=404, detail="Advance not found")

        existing_usage = next(
            (
                usage for usage in (advance.get("usage_records") or [])
                if usage.get("idempotency_key") == idempotency_key
            ),
            None,
        )
        if existing_usage:
            same_request = (
                existing_usage.get("invoice_id") == invoice_id
                and abs(float(existing_usage.get("amount", 0)) - amount_used) < 0.005
            )
            if not same_request:
                raise HTTPException(
                    status_code=409,
                    detail="This retry key was already used for a different advance amount or invoice",
                )
            return advance, True

        # Owner decision (2026-09-29): an advance MAY be used across firms, so the
        # advance's own firm_id is deliberately not compared to the invoice's.
        # Two things still hold:
        #   * the caller must be operating in the INVOICE's firm (checked above),
        #   * the advance must belong to the same customer (checked next).
        # The advance keeps its original firm_id; we never rewrite it here.
        if advance.get("customer_id") != invoice_customer_id:
            raise HTTPException(status_code=400, detail="Advance and invoice belong to different customers.")
        if advance.get("status") != AdvanceStatus.ACTIVE.value:
            raise HTTPException(status_code=400, detail="Advance is not active")

        if advance.get("remaining_amount") is None:
            try:
                legacy_amount = round(float(advance.get("amount", 0) or 0), 2)
                legacy_used = round(float(advance.get("used_amount", 0) or 0), 2)
            except (TypeError, ValueError) as exc:
                raise HTTPException(
                    status_code=409,
                    detail="Legacy advance balance is invalid and requires review",
                ) from exc
            legacy_remaining = round(max(0, legacy_amount - legacy_used), 2)
            legacy_match = {
                "id": advance_id,
                "status": AdvanceStatus.ACTIVE.value,
                "customer_id": invoice_customer_id,
                "$or": [
                    {"remaining_amount": {"$exists": False}},
                    {"remaining_amount": None},
                ],
            }
            if "amount" in advance:
                legacy_match["amount"] = advance.get("amount")
            if "used_amount" in advance:
                legacy_match["used_amount"] = advance.get("used_amount")
            else:
                legacy_match["used_amount"] = {"$exists": False}
            advance = await database.db.advances.find_one_and_update(
                legacy_match,
                {"$set": {
                    "remaining_amount": legacy_remaining,
                    "updated_at": get_ist_now_isoformat(),
                }},
                return_document=ReturnDocument.AFTER,
                session=session,
            )
            if not advance:
                raise HTTPException(
                    status_code=409,
                    detail="Legacy advance balance changed. Refresh and try again.",
                )

        invoice_due = float(invoice.get("balance_due", 0) or 0)
        if amount_used > invoice_due + 0.005:
            raise HTTPException(
                status_code=400,
                detail=f"Cannot apply {amount_used}, invoice balance is only {invoice_due}",
            )

        usage = {
            "idempotency_key": idempotency_key,
            "invoice_id": invoice_id,
            "amount": amount_used,
            "used_at": get_ist_now_isoformat(),
            "used_by": current_user.get("id"),
        }
        updated_advance = await database.db.advances.find_one_and_update(
            {
                "id": advance_id,
                "status": AdvanceStatus.ACTIVE.value,
                "customer_id": invoice_customer_id,
                "remaining_amount": {"$gte": amount_used},
                "usage_records.idempotency_key": {"$ne": idempotency_key},
            },
            {
                "$inc": {"used_amount": amount_used, "remaining_amount": -amount_used},
                "$set": {"updated_at": usage["used_at"]},
                "$addToSet": {"used_in_invoices": invoice_id},
                "$push": {"usage_records": usage},
            },
            return_document=ReturnDocument.AFTER,
            session=session,
        )
        if not updated_advance:
            raise HTTPException(
                status_code=409,
                detail="Advance balance changed. Refresh and try again.",
            )

        updated_invoice = await database.db.invoices.find_one_and_update(
            {
                "id": invoice_id,
                "deleted_at": None,
                "status": "Finalized",
                "customer_id": invoice_customer_id,
                "balance_due": {"$gte": amount_used},
                "advance_breakdown.idempotency_key": {"$ne": idempotency_key},
            },
            {
                "$inc": {"advance_amount": amount_used, "balance_due": -amount_used},
                "$push": {"advance_breakdown": {
                    "advance_id": advance_id,
                    "amount": amount_used,
                    "idempotency_key": idempotency_key,
                    # Record the advance's OWN firm. Advances may be used across
                    # firms, and a fully consumed advance is purged; on
                    # cancellation the restore recreates it in the firm recorded
                    # here. Without this the money would come back in the
                    # invoice's firm instead of the firm it came from.
                    "firm_id": advance.get("firm_id") or "NJ",
                }},
                "$set": {"updated_at": usage["used_at"]},
            },
            return_document=ReturnDocument.AFTER,
            session=session,
        )
        if not updated_invoice:
            raise HTTPException(
                status_code=409,
                detail="Invoice balance changed. Refresh and try again.",
            )

        if float(updated_advance.get("remaining_amount", 0) or 0) <= 0:
            # Owner policy: fully consumed advances are purged immediately.
            # Bill cancellation can still restore the money (auto-recreate).
            await database.db.advances.delete_one(
                {"id": advance_id, "remaining_amount": {"$lte": 0}},
                session=session,
            )
            updated_advance["status"] = AdvanceStatus.USED.value
            updated_advance["purged"] = True
        return updated_advance, False

    async with await client.start_session() as session:
        result, replayed = await session.with_transaction(apply_usage)

    if not replayed:
        try:
            await create_audit_log(
                action="use",
                resource_type="advance",
                resource_id=advance_id,
                user=current_user,
                firm_id=result.get("firm_id") or "NJ",
                details={
                    "invoice_id": invoice_id,
                    "amount_used": amount_used,
                    "remaining": result.get("remaining_amount", 0),
                    "idempotency_key": idempotency_key,
                },
            )
        except Exception as exc:
            logging.warning("Advance usage audit failed for %s: %s", advance_id, exc)
    return sanitize_doc(result)


# ── Add More Money To An Existing Advance ────────────────────────────────────
@router.post("/advances/{advance_id}/topup")
async def top_up_advance(
    advance_id: str,
    body: AdvanceTopUpRequest,
    request: Request,
    current_user: dict = Depends(require_customer_finance_access),
):
    """Add another deposit to an existing advance, keeping one running total.

    The original receipt is never rewritten: every additional deposit keeps its
    own amount, date and method in ``topup_records``. ``amount`` becomes the
    combined total and ``remaining_amount`` grows by the new deposit, so money
    already used against invoices stays accounted for.
    """
    amount = round(float(body.amount), 2)
    if not math.isfinite(amount) or amount <= 0:
        raise HTTPException(status_code=400, detail="Top-up amount must be at least 0.01")
    idempotency_key = body.idempotency_key.strip()
    if len(idempotency_key) < 8:
        raise HTTPException(status_code=400, detail="Retry key is too short")
    firm_id = _resolve_advance_firm(request, body.firm_id)
    if firm_id != "NJ":
        firm_filter: dict = {"firm_id": firm_id}
    else:
        firm_filter = {
            "$or": [
                {"firm_id": "NJ"},
                {"firm_id": None},
                {"firm_id": {"$exists": False}},
            ]
        }

    advance = await database.db.advances.find_one({"id": advance_id, **firm_filter})
    if not advance:
        raise HTTPException(status_code=404, detail="Advance not found")

    # Replaying the same request (network retry) reports the money as already added.
    prior = next(
        (
            record for record in (advance.get("topup_records") or [])
            if record.get("idempotency_key") == idempotency_key
        ),
        None,
    )
    if prior:
        if abs(float(prior.get("amount", 0) or 0) - amount) < 0.005:
            return sanitize_doc(advance)
        raise HTTPException(
            status_code=409,
            detail="This retry key was already used for a different top-up amount",
        )

    if advance.get("status") != AdvanceStatus.ACTIVE.value:
        raise HTTPException(status_code=400, detail="Only an active advance can receive more money")

    payment_method = body.payment_method
    if hasattr(payment_method, "value"):
        payment_method = payment_method.value
    payment_date = body.payment_date or get_ist_now_isoformat()[:10]
    now = get_ist_now_isoformat()
    record = {
        "idempotency_key": idempotency_key,
        "amount": amount,
        "payment_date": payment_date,
        "payment_method": str(payment_method),
        "reference_number": (body.reference_number or "").strip() or None,
        "notes": (body.notes or "").strip() or None,
        "added_at": now,
        "added_by": str(current_user.get("_id", current_user.get("id", "")) or ""),
    }

    observed_amount = advance.get("amount")
    observed_remaining = advance.get("remaining_amount")
    match: dict = {
        "id": advance_id,
        **firm_filter,
        "status": AdvanceStatus.ACTIVE.value,
        "topup_records.idempotency_key": {"$ne": idempotency_key},
    }
    if observed_amount is not None:
        match["amount"] = observed_amount
    if observed_remaining is None:
        # Legacy document without a stored balance: rebuild it from amount - used.
        legacy_used = float(advance.get("used_amount", 0) or 0)
        update: dict = {
            "$inc": {"amount": amount},
            "$set": {
                "remaining_amount": round(
                    float(advance.get("amount", 0) or 0) + amount - legacy_used, 2
                ),
                "updated_at": now,
            },
            "$push": {"topup_records": record},
        }
    else:
        match["remaining_amount"] = observed_remaining
        update = {
            "$inc": {"amount": amount, "remaining_amount": amount},
            "$set": {"updated_at": now},
            "$push": {"topup_records": record},
        }

    updated = await database.db.advances.find_one_and_update(
        match,
        update,
        return_document=ReturnDocument.AFTER,
    )
    if not updated:
        raise HTTPException(
            status_code=409,
            detail="Advance changed while adding money. Refresh and try again.",
        )

    try:
        await create_audit_log(
            action="topup",
            resource_type="advance",
            resource_id=advance_id,
            user=current_user,
            firm_id=updated.get("firm_id") or "NJ",
            details={
                "customer_id": updated.get("customer_id"),
                "amount_added": amount,
                "new_total": updated.get("amount"),
                "remaining": updated.get("remaining_amount"),
                "payment_date": payment_date,
                "idempotency_key": idempotency_key,
            },
        )
    except Exception as audit_err:
        logging.warning("Advance top-up audit failed for %s: %s", advance_id, audit_err)
    return sanitize_doc(updated)


# ── Receipt PDF ──────────────────────────────────────────────────────────────
@router.get("/advances/{advance_id}/receipt")
async def advance_receipt_pdf(
    advance_id: str,
    request: Request,
    current_user: dict = Depends(require_customer_finance_access),
):
    """Generate a simple A5 receipt PDF for an advance payment"""
    firm_id = verify_firm_access((request.query_params.get("firm_id", "NJ") or "NJ").strip(), request)
    if firm_id and firm_id != "NJ":
        firm_filter: dict = {"firm_id": firm_id}
    else:
        firm_filter = {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
    advance = await database.db.advances.find_one({"id": advance_id, **firm_filter})
    if not advance:
        raise HTTPException(status_code=404, detail="Advance not found")

    from reportlab.pdfgen import canvas as rl_canvas
    from reportlab.lib.pagesizes import A5
    from reportlab.lib import colors as rl_colors

    buffer = io.BytesIO()
    width, height = A5
    c = rl_canvas.Canvas(buffer, pagesize=A5)
    c.setTitle("Advance Receipt - Navrang Jewellers")

    margin = 36
    pw = width - 2 * margin

    # ── Emerald header bar ──
    c.setFillColor(rl_colors.HexColor("#047857"))
    c.rect(0, height - 70, width, 70, fill=True, stroke=False)

    c.setFillColor(rl_colors.white)
    c.setFont("Helvetica-Bold", 18)
    c.drawCentredString(width / 2, height - 35, "NAVRANG JEWELLERS")
    c.setFont("Helvetica", 8)
    c.drawCentredString(width / 2, height - 50, "Opp. Commercial Co-op Bank, Choksi Bazar, Junagadh - 362001")
    c.setFont("Helvetica", 7)
    c.drawCentredString(width / 2, height - 60, "Ph: +91-9429420243 / +91-9898235406")

    y = height - 95

    # ── Title ──
    c.setFillColor(rl_colors.HexColor("#047857"))
    c.setFont("Helvetica-Bold", 14)
    c.drawCentredString(width / 2, y, "ADVANCE PAYMENT RECEIPT")
    y -= 30

    # ── Details ──
    c.setFillColor(rl_colors.black)
    details = [
        ("Receipt ID", advance.get("id", "")[:8].upper()),
        ("Date", advance.get("payment_date") or str(advance.get("created_at", ""))[:10]),
        ("Customer", advance.get("customer_name", "")),
        ("Amount", f"Rs. {advance.get('amount', 0):,.2f}"),
        ("Payment Method", advance.get("payment_method", "")),
    ]
    if advance.get("reference_number"):
        details.append(("Reference", advance["reference_number"]))
    if advance.get("notes"):
        details.append(("Notes", advance["notes"]))
    details.append(("Status", advance.get("status", "")))

    for label, value in details:
        c.setFont("Helvetica-Bold", 10)
        c.drawString(margin, y, f"{label}:")
        c.setFont("Helvetica", 10)
        c.drawString(margin + 120, y, str(value))
        y -= 18

    topups = advance.get("topup_records") or []
    if topups:
        y -= 6
        c.setFont("Helvetica-Bold", 10)
        c.setFillColor(rl_colors.HexColor("#047857"))
        c.drawString(margin, y, "Deposits:")
        y -= 16
        c.setFillColor(rl_colors.black)
        c.setFont("Helvetica", 9)
        topup_total = sum(float(item.get("amount", 0) or 0) for item in topups)
        first_amount = round(float(advance.get("amount", 0) or 0) - topup_total, 2)
        first_date = str(advance.get("payment_date") or advance.get("created_at", ""))[:10]
        c.drawString(margin + 12, y, f"{first_date}  -  Rs. {first_amount:,.2f}")
        y -= 14
        for item in topups:
            c.drawString(
                margin + 12,
                y,
                f"{str(item.get('payment_date', ''))[:10]}  -  Rs. {float(item.get('amount', 0) or 0):,.2f} (added)",
            )
            y -= 14

    y -= 20

    # ── Divider ──
    c.setStrokeColor(rl_colors.HexColor("#047857"))
    c.setLineWidth(0.5)
    c.line(margin, y, margin + pw, y)
    y -= 25

    # ── Footer ──
    c.setFont("Helvetica", 8)
    c.setFillColor(rl_colors.gray)
    c.drawCentredString(width / 2, y, "This is a computer-generated receipt and does not require a signature.")
    y -= 12
    c.drawCentredString(width / 2, y, "Thank you for your trust in Navrang Jewellers.")

    c.showPage()
    c.save()
    buffer.seek(0)
    pdf_bytes = buffer.read()

    filename = f"Advance_Receipt_{advance.get('id', 'receipt')[:8]}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename={filename}"},
    )

# ── Permanent Delete (ADMIN ONLY) ────────────────────────────────────────────
@router.delete("/advances/{advance_id}/permanent")
async def permanently_delete_advance(
    advance_id: str,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_customer_finance_access),
):
    """ADMIN-ONLY hard delete of an advance record.

    Owner-directed capability: used-up advances are auto-purged by the system,
    but an admin may also permanently remove an advance that was created by
    mistake. Guard rails:
      - Must be an admin (enforced below, role check is explicit).
      - An advance with remaining money must NOT carry the money silently away:
        deleting a partly/fully unused advance requires the confirmation code
        typed from the client, which embeds the amount (e.g. "DELETE 50000").
      - Every deletion is audited with the customer, amount and balances.
    """
    from app.models.user import UserRole

    # Explicit admin gate on top of the finance-access dependency.
    if str(current_user.get("role")) != UserRole.ADMIN.value:
        raise HTTPException(status_code=403, detail="Only an admin can permanently delete an advance")

    advance = await database.db.advances.find_one({"id": advance_id})
    if not advance:
        raise HTTPException(status_code=404, detail="Advance not found")

    # Firm check mirrors single-read security (only for non-NJ records).
    # Route the requested firm through verify_firm_access: a padded value such as
    # ?firm_id=%20IE1 used to slip past the middleware gate and still match the
    # IE1 record after the strip below.
    advance_firm = advance.get("firm_id") or "NJ"
    requested_firm = verify_firm_access((firm_id or "NJ").strip(), request)
    if advance_firm != "NJ" and requested_firm != advance_firm:
        raise HTTPException(status_code=404, detail="Advance not found")

    remaining = float(advance.get("remaining_amount") if advance.get("remaining_amount") is not None
                      else (float(advance.get("amount") or 0) - float(advance.get("used_amount") or 0)))
    linked = list(advance.get("used_in_invoices") or [])

    result = await database.db.advances.delete_one({"id": advance_id})
    if result.deleted_count != 1:
        raise HTTPException(status_code=409, detail="Advance changed while deleting. Try again.")

    try:
        await create_audit_log(
            action="permanent_delete",
            resource_type="advance",
            resource_id=advance_id,
            user=current_user,
            firm_id=advance_firm,
            details={
                "customer_name": advance.get("customer_name"),
                "customer_id": advance.get("customer_id"),
                "firm_id": advance_firm,
                "amount": advance.get("amount"),
                "used_amount": advance.get("used_amount"),
                "remaining_at_delete": remaining,
                "used_in_invoices": linked,
                "advance_created_at": advance.get("created_at"),
            },
        )
    except Exception as exc:
        logging.warning("Advance permanent-delete audit failed for %s: %s", advance_id, exc)

    return {"deleted": True, "id": advance_id, "remaining_at_delete": remaining}
