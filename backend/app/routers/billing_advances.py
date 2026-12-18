"""Advances and payment-append helpers split out of billing.py (pure move, no logic change)."""
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from typing import Optional
import copy
import logging
import math
import re
import uuid

from pymongo import ReturnDocument

from app import database
from app.dependencies import require_billing_view, verify_firm_access
from app.models.billing import FinalizedInvoicePaymentAppend, InvoiceStatus
from app.permissions import user_has_permission
from app.utils.audit import create_audit_log
from app.utils.datetime_utils import get_ist_now_isoformat
from app.utils.doc_utils import sanitize_doc
from app.routers.billing_common import (
    InvoicePaymentDueDateUpdate,
    _VALID_INVOICE_FIRMS,
    _find_invoice_revision_replay_in_session,
    _insert_invoice_revision_in_session,
    _invoice_operation_fingerprint,
    _money,
    _round_money,
)
from app.routers.billing_cashfree import (
    _assert_no_forged_cashfree_payments,
    _has_verified_cashfree_payment,
    _net_invoice_payment_total,
)

router = APIRouter(tags=["Billing & POS"])

def _advance_restore_values(advance: dict, restore_amount: float) -> tuple[float, float]:
    """Validate an advance ledger and return its balances after one restoration."""
    try:
        original_amount = float(advance.get("amount"))
        used_amount = float(advance.get("used_amount", 0) or 0)
        raw_remaining = advance.get("remaining_amount")
        remaining_amount = (
            float(raw_remaining)
            if raw_remaining is not None
            else original_amount - used_amount
        )
    except (TypeError, ValueError, OverflowError) as exc:
        raise HTTPException(
            status_code=409,
            detail=f"Advance {advance.get('id', '')} has invalid balance data",
        ) from exc
    values = (original_amount, used_amount, remaining_amount, restore_amount)
    if not all(math.isfinite(value) for value in values):
        raise HTTPException(
            status_code=409,
            detail=f"Advance {advance.get('id', '')} has non-finite balance data",
        )
    if original_amount <= 0 or used_amount < 0 or remaining_amount < 0:
        raise HTTPException(
            status_code=409,
            detail=f"Advance {advance.get('id', '')} has inconsistent balance data",
        )
    if abs((used_amount + remaining_amount) - original_amount) > 0.01:
        raise HTTPException(
            status_code=409,
            detail=f"Advance {advance.get('id', '')} balances do not match its original amount",
        )
    if restore_amount <= 0 or restore_amount > used_amount + 0.005:
        raise HTTPException(
            status_code=409,
            detail=f"Advance {advance.get('id', '')} cannot restore the requested amount",
        )
    remaining_after = _round_money(remaining_amount + restore_amount)
    used_after = _round_money(used_amount - restore_amount)
    if remaining_after > original_amount + 0.005 or used_after < -0.005:
        raise HTTPException(
            status_code=409,
            detail=f"Advance {advance.get('id', '')} restoration would exceed its original amount",
        )
    return remaining_after, max(0, used_after)

async def _restore_one_advance_in_session(
    advance_id: str,
    invoice_id: str,
    restore_amount: float,
    *,
    invoice: dict,
    session,
    firm_id: Optional[str] = None,
) -> None:
    advance = await database.db.advances.find_one({"id": advance_id}, session=session)
    if not advance or invoice_id not in list(advance.get("used_in_invoices") or []):
        # Owner policy: advances fully consumed by a finalized bill are purged.
        # When such a bill is cancelled, return the money by recreating the
        # advance (or topping up a previously recreated one) so cancellation
        # never breaks and no customer money is lost.
        from pymongo.errors import DuplicateKeyError as _DupKeyError
        if not advance:
            recreated = {
                "id": advance_id,
                "customer_id": invoice.get("customer_id") if invoice else None,
                "customer_name": (invoice or {}).get("customer_name"),
                # Prefer the firm recorded on the invoice's advance_breakdown (the
                # advance's ORIGINAL firm). Since advances may cross firms, falling
                # back to the invoice's firm alone would return the money to the
                # wrong firm whenever a cross-firm advance had been purged.
                "firm_id": firm_id or (invoice or {}).get("firm_id") or "NJ",
                "amount": restore_amount,
                "used_amount": 0.0,
                "remaining_amount": restore_amount,
                "status": "Active",
                "payment_method": "Unknown",
                "notes": "Auto-recreated during bill cancellation; original advance was purged after full use",
                "recreated_for_invoices": [invoice_id],
                "created_at": get_ist_now_isoformat(),
                "updated_at": get_ist_now_isoformat(),
                "used_in_invoices": [],
                "usage_records": [],
            }
            try:
                await database.db.advances.insert_one(recreated, session=session)
                return
            except _DupKeyError:
                advance = await database.db.advances.find_one({"id": advance_id}, session=session)
                if not advance:
                    raise
        # Advance exists (recreated earlier) but this invoice is not linked:
        # top it up with this bill's restore amount.
        topup = await database.db.advances.find_one_and_update(
            {"id": advance_id, "used_in_invoices": {"$ne": invoice_id}},
            {
                "$inc": {"amount": restore_amount, "remaining_amount": restore_amount},
                "$addToSet": {"recreated_for_invoices": invoice_id},
                "$set": {
                    "status": "Active",
                    "updated_at": get_ist_now_isoformat(),
                },
                "$unset": {"archived_at": ""},
            },
            return_document=ReturnDocument.AFTER,
            session=session,
        )
        if topup:
            return
        raise HTTPException(
            status_code=409,
            detail=f"Advance {advance_id} changed while restoring this invoice",
        )
    remaining_after, used_after = _advance_restore_values(advance, restore_amount)
    balance_match: dict = {
        "id": advance_id,
        "used_in_invoices": invoice_id,
        "amount": advance.get("amount"),
    }
    if "used_amount" in advance:
        balance_match["used_amount"] = advance.get("used_amount")
    else:
        balance_match["used_amount"] = {"$exists": False}
    if advance.get("remaining_amount") is None:
        balance_match["$or"] = [
            {"remaining_amount": {"$exists": False}},
            {"remaining_amount": None},
        ]
    else:
        balance_match["remaining_amount"] = advance.get("remaining_amount")
    result = await database.db.advances.update_one(
        balance_match,
        {
            "$pull": {
                "used_in_invoices": invoice_id,
                "usage_records": {"invoice_id": invoice_id},
            },
            "$set": {
                "remaining_amount": remaining_after,
                "used_amount": used_after,
                "status": "Active",
                "updated_at": get_ist_now_isoformat(),
            },
            "$unset": {"archived_at": ""},
        },
        session=session,
    )
    if result.modified_count != 1:
        raise HTTPException(
            status_code=409,
            detail=f"Advance {advance_id} changed while restoring this invoice",
        )

async def _restore_invoice_advances_in_session(invoice: dict, *, session) -> None:
    """Restore each linked advance once and remove retry identities for this invoice."""
    invoice_id = invoice["id"]
    totals_by_advance: dict[str, float] = {}
    firms_by_advance: dict[str, str] = {}
    for entry in invoice.get("advance_breakdown", []):
        advance_id = str(entry.get("advance_id") or "").strip()
        try:
            amount = float(entry.get("amount"))
        except (TypeError, ValueError, OverflowError) as exc:
            raise HTTPException(status_code=409, detail="Invoice has an invalid advance breakdown") from exc
        if not advance_id or not math.isfinite(amount) or amount <= 0:
            raise HTTPException(status_code=409, detail="Invoice has an invalid advance breakdown")
        running_total = totals_by_advance.get(advance_id, 0) + amount
        if not math.isfinite(running_total):
            raise HTTPException(status_code=409, detail="Invoice has a non-finite advance breakdown")
        totals_by_advance[advance_id] = _round_money(running_total)
        # First recorded firm wins; entries are per advance and stable.
        entry_firm = str(entry.get("firm_id") or "").strip()
        if entry_firm and advance_id not in firms_by_advance:
            firms_by_advance[advance_id] = entry_firm

    if totals_by_advance:
        try:
            invoice_advance_amount = float(invoice.get("advance_amount"))
        except (TypeError, ValueError, OverflowError) as exc:
            raise HTTPException(status_code=409, detail="Invoice has an invalid advance total") from exc
        breakdown_total = _round_money(sum(totals_by_advance.values()))
        if (
            not math.isfinite(invoice_advance_amount)
            or invoice_advance_amount <= 0
            or abs(breakdown_total - invoice_advance_amount) > 0.01
        ):
            raise HTTPException(
                status_code=409,
                detail="Invoice advance breakdown does not match its advance total",
            )
        for advance_id, restore_amount in totals_by_advance.items():
            await _restore_one_advance_in_session(
                advance_id,
                invoice_id,
                restore_amount,
                invoice=invoice,
                session=session,
                firm_id=firms_by_advance.get(advance_id),
            )
        return

    try:
        legacy_amount = float(invoice.get("advance_amount", 0) or 0)
    except (TypeError, ValueError, OverflowError) as exc:
        raise HTTPException(status_code=409, detail="Invoice has an invalid legacy advance total") from exc
    if not math.isfinite(legacy_amount) or legacy_amount < 0:
        raise HTTPException(status_code=409, detail="Invoice has an invalid legacy advance total")
    if legacy_amount == 0:
        return
    linked_advances = await database.db.advances.find(
        {"used_in_invoices": invoice_id},
        session=session,
    ).to_list(None)
    if not linked_advances:
        return
    if len(linked_advances) != 1:
        raise HTTPException(
            status_code=409,
            detail="Legacy invoice uses multiple advances without a breakdown; admin review is required",
        )
    advance_id = linked_advances[0]["id"]
    await _restore_one_advance_in_session(
        advance_id,
        invoice_id,
        legacy_amount,
        invoice=invoice,
        session=session,
    )

async def _allocate_invoice_advances_in_session(
    *,
    invoice_id: str,
    invoice_number: str,
    customer_id: str,
    customer_name: str,
    customer_phone: str,
    firm_id: str,
    requested_amount: float,
    payment_method: Optional[str],
    reference_number: Optional[str],
    current_user: dict,
    session,
) -> list[dict]:
    """Deduct a requested advance amount and return its exact ledger breakdown."""
    requested_amount = _round_money(_money(requested_amount, "Advance amount"))
    if requested_amount <= 0:
        return []
    if not customer_id:
        raise HTTPException(status_code=422, detail="Select a customer before applying an advance")

    active_advances = await database.db.advances.find(
        {"customer_id": customer_id, "status": "Active"},
        session=session,
    ).sort("created_at", 1).to_list(None)
    active_advances = [
        await _normalize_active_advance_in_session(advance, session=session)
        for advance in active_advances
    ]
    available = sum(float(advance.get("remaining_amount", 0) or 0) for advance in active_advances)
    if not math.isfinite(available):
        raise HTTPException(status_code=409, detail="Customer advance balances require review")

    if available + 0.005 < requested_amount:
        if not payment_method:
            raise HTTPException(
                status_code=409,
                detail="The requested advance is not available. Enter how the additional advance was collected.",
            )
        shortfall = _round_money(requested_amount - available)
        new_advance = {
            "id": str(uuid.uuid4()),
            "customer_id": customer_id,
            "customer_name": customer_name,
            "customer_phone": customer_phone,
            "amount": shortfall,
            "remaining_amount": shortfall,
            "used_amount": 0,
            "payment_method": payment_method,
            "reference_number": reference_number,
            "status": "Active",
            "used_in_invoices": [],
            "usage_records": [],
            "notes": f"Auto-recorded during correction of {invoice_number}",
            "created_at": get_ist_now_isoformat(),
            "created_by": str(current_user.get("id", current_user.get("_id", ""))),
            "source": "invoice_correction",
            "source_invoice_id": invoice_id,
            "firm_id": firm_id,
        }
        await database.db.advances.insert_one(new_advance, session=session)
        active_advances.append(new_advance)

    remaining = requested_amount
    breakdown: list[dict] = []
    for advance in active_advances:
        if remaining <= 0.005:
            break
        available_here = _money(
            advance.get("remaining_amount", advance.get("amount", 0)),
            f"Advance {advance.get('id', '')} remaining amount",
        )
        deduct = _round_money(min(remaining, available_here))
        if deduct <= 0:
            continue
        updated = await database.db.advances.find_one_and_update(
            {
                "id": advance["id"],
                "status": "Active",
                "remaining_amount": {"$gte": deduct},
                "used_in_invoices": {"$ne": invoice_id},
            },
            {
                "$inc": {"remaining_amount": -deduct, "used_amount": deduct},
                "$addToSet": {
                    "used_in_invoices": invoice_id,
                    "usage_records": {
                        "invoice_id": invoice_id,
                        "invoice_number": invoice_number,
                        "amount": deduct,
                    },
                },
                "$set": {"updated_at": get_ist_now_isoformat()},
            },
            return_document=True,
            session=session,
        )
        if not updated:
            continue
        if float(updated.get("remaining_amount", 0) or 0) <= 0.005:
            # Owner policy: fully consumed advances are purged immediately.
            await database.db.advances.delete_one(
                {"id": advance["id"], "remaining_amount": {"$lte": 0.005}},
                session=session,
            )
        # Same as the finalize path: record the source firm so a cancellation
        # recreates the advance in the right firm.
        breakdown.append({
            "advance_id": advance["id"],
            "amount": deduct,
            "firm_id": advance.get("firm_id") or "NJ",
        })
        remaining = _round_money(remaining - deduct)

    if remaining > 0.005:
        raise HTTPException(
            status_code=409,
            detail="The requested customer advance changed while saving. Refresh and try again.",
        )
    return breakdown

async def _replace_invoice_advance_in_session(
    invoice: dict,
    *,
    requested_amount: float,
    payment_method: Optional[str],
    reference_number: Optional[str],
    current_user: dict,
    session,
) -> list[dict]:
    current_amount = _money(invoice.get("advance_amount", 0), "Current invoice advance")
    if current_amount > 0:
        await _restore_invoice_advances_in_session(invoice, session=session)
    return await _allocate_invoice_advances_in_session(
        invoice_id=invoice["id"],
        invoice_number=invoice.get("invoice_number") or invoice["id"],
        customer_id=invoice.get("customer_id") or "",
        customer_name=invoice.get("customer_name") or "",
        customer_phone=invoice.get("customer_whatsapp") or invoice.get("customer_phone") or "",
        firm_id=invoice.get("firm_id") or "NJ",
        requested_amount=requested_amount,
        payment_method=payment_method,
        reference_number=reference_number,
        current_user=current_user,
        session=session,
    )

async def _append_finalized_invoice_payment_in_transaction(
    invoice_id: str,
    firm_id: str,
    payment_request: FinalizedInvoicePaymentAppend,
    idempotency_key: str,
    current_user: dict,
    *,
    session,
) -> tuple[dict, bool]:
    existing = await database.db.invoices.find_one(
        {"id": invoice_id, "deleted_at": None, "status": InvoiceStatus.FINALIZED.value},
        session=session,
    )
    if not existing:
        raise HTTPException(status_code=409, detail="Invoice is no longer finalized")
    invoice_firm = existing.get("firm_id") or "NJ"
    if invoice_firm != firm_id:
        raise HTTPException(status_code=404, detail="Invoice not found")

    request_fingerprint = _invoice_operation_fingerprint(payment_request.model_dump())

    replay_revision = await _find_invoice_revision_replay_in_session(
        idempotency_key=idempotency_key,
        operation="manual_payment_append",
        invoice_id=invoice_id,
        request_fingerprint=request_fingerprint,
        session=session,
    )
    if replay_revision:
        return existing, True

    if existing.get("updated_at") != payment_request.expected_updated_at:
        raise HTTPException(status_code=409, detail="Invoice changed after you opened it. Refresh and review again.")
    if existing.get("irn") or existing.get("e_invoice_status") == "Generated":
        raise HTTPException(status_code=409, detail="An IRN-issued invoice cannot be edited automatically")
    if _has_verified_cashfree_payment(existing):
        raise HTTPException(status_code=409, detail="Verified Cashfree payments lock manual invoice edits")
    blocking_cashfree = None
    if invoice_firm == "NJ":
        blocking_cashfree = await database.db.cashfree_payment_requests.find_one(
            {
                "invoice_id": invoice_id,
                "firm_id": "NJ",
                "status": {"$in": ["ACTIVE", "VERIFIED_PENDING_POST", "REVIEW_REQUIRED"]},
            },
            session=session,
        )
    if blocking_cashfree:
        raise HTTPException(status_code=409, detail="Resolve the Cashfree payment request before collecting manually")

    payment = payment_request.payment.model_dump()
    _assert_no_forged_cashfree_payments(existing.get("payments") or [], [payment])
    payment["amount"] = _round_money(_money(payment.get("amount"), "Payment amount", minimum=0.01))
    proposed_payments = copy.deepcopy(existing.get("payments") or [])
    proposed_payments.append(payment)
    paid_total = _net_invoice_payment_total(proposed_payments)
    if not math.isfinite(paid_total):
        raise HTTPException(status_code=409, detail="Existing invoice payments require review")
    grand_total = _money(existing.get("grand_total"), "Invoice total")
    advance_amount = _money(existing.get("advance_amount", 0), "Invoice advance")
    if paid_total + advance_amount > grand_total + 0.005:
        raise HTTPException(status_code=422, detail="Payment exceeds the remaining invoice balance")

    now = get_ist_now_isoformat()
    updated = await database.db.invoices.find_one_and_update(
        {
            "id": invoice_id,
            "deleted_at": None,
            "status": InvoiceStatus.FINALIZED.value,
            "updated_at": existing.get("updated_at"),
        },
        {"$set": {
            "payments": proposed_payments,
            "balance_due": _round_money(max(0.0, grand_total - paid_total - advance_amount)),
            "revision": int(existing.get("revision", 0) or 0) + 1,
            "updated_at": now,
            "last_corrected_by": str(current_user.get("id", current_user.get("_id", ""))),
        }},
        return_document=True,
        session=session,
    )
    if not updated:
        raise HTTPException(status_code=409, detail="Invoice changed while collecting payment. Refresh and try again.")
    await _insert_invoice_revision_in_session(
        operation="manual_payment_append",
        invoice_id=invoice_id,
        invoice_number=existing.get("invoice_number"),
        firm_id=firm_id,
        before=existing,
        after=updated,
        current_user=current_user,
        session=session,
        idempotency_key=idempotency_key,
        request_fingerprint=request_fingerprint,
    )
    return updated, False

@router.post("/invoices/{invoice_id}/payments/manual")
async def append_finalized_invoice_payment(
    invoice_id: str,
    payment_request: FinalizedInvoicePaymentAppend,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_billing_view),
):
    """Append one manual payment and revision in the same MongoDB transaction."""
    if not user_has_permission(current_user, "billing.edit_finalized"):
        raise HTTPException(status_code=403, detail="Finalized invoice correction permission is required")
    firm_id = verify_firm_access((firm_id or "NJ").strip(), request)
    if firm_id not in _VALID_INVOICE_FIRMS:
        raise HTTPException(status_code=400, detail="Unsupported firm")
    idempotency_key = (request.headers.get("Idempotency-Key") or "").strip()
    if not idempotency_key:
        raise HTTPException(status_code=400, detail="Idempotency-Key is required for payment collection")
    if len(idempotency_key) > 200:
        raise HTTPException(status_code=400, detail="Idempotency-Key is too long")

    client = database.get_mongo_client()
    if client is None:
        raise HTTPException(status_code=503, detail="Invoice safety transaction is unavailable")
    try:
        async with await client.start_session() as session:
            updated, replayed = await session.with_transaction(
                lambda active: _append_finalized_invoice_payment_in_transaction(
                    invoice_id,
                    firm_id,
                    payment_request,
                    idempotency_key,
                    current_user,
                    session=active,
                )
            )
    except HTTPException:
        raise
    except Exception as exc:
        logging.exception("Manual payment append failed for invoice %s", invoice_id)
        raise HTTPException(
            status_code=500,
            detail="Payment collection failed safely; the invoice and payment history were not changed.",
        ) from exc

    if not replayed:
        try:
            await create_audit_log(
                action="append_payment",
                resource_type="invoice",
                resource_id=invoice_id,
                user=current_user,
                firm_id=firm_id,
                details={
                    "invoice_number": updated.get("invoice_number"),
                    "payment_amount": payment_request.payment.amount,
                    "payment_method": payment_request.payment.method,
                    "balance_due": updated.get("balance_due"),
                },
            )
        except Exception as audit_error:
            logging.warning("Post-commit payment audit failed for %s: %s", invoice_id, audit_error)
    return sanitize_doc(updated)

def _split_payment_rows(payments: list[dict], allocations: list) -> tuple[list[dict], list[dict]]:
    by_index: dict[int, float] = {}
    for allocation in allocations:
        if allocation.payment_index in by_index:
            raise HTTPException(status_code=422, detail="Each payment can be allocated only once")
        by_index[allocation.payment_index] = _round_money(
            _money(allocation.amount, "Split payment amount")
        )

    source_rows: list[dict] = []
    new_rows: list[dict] = []
    for index, raw in enumerate(payments or []):
        payment = copy.deepcopy(raw)
        if _money(payment.get("refunded_amount", 0), "Refunded payment") > 0:
            raise HTTPException(status_code=409, detail="Invoices with refunded payments cannot be split automatically")
        original = _round_money(_money(payment.get("amount"), f"Payment {index + 1}", minimum=0.01))
        moved = by_index.pop(index, 0.0)
        if moved > original + 0.005:
            raise HTTPException(status_code=422, detail=f"Payment {index + 1} allocation exceeds its amount")
        remaining = _round_money(original - moved)
        if remaining > 0.005:
            source_payment = copy.deepcopy(payment)
            source_payment["amount"] = remaining
            source_rows.append(source_payment)
        if moved > 0.005:
            new_payment = copy.deepcopy(payment)
            new_payment["amount"] = moved
            new_rows.append(new_payment)
    if by_index:
        raise HTTPException(status_code=422, detail="A payment allocation refers to a missing payment row")
    return source_rows, new_rows

async def _normalize_active_advance_in_session(advance: dict, *, session) -> dict:
    """Validate one active credit and persist a missing legacy balance safely."""
    advance_id = str(advance.get("id") or "").strip()
    try:
        original_amount = float(advance.get("amount"))
        used_amount = float(advance.get("used_amount", 0) or 0)
    except (TypeError, ValueError, OverflowError) as exc:
        raise HTTPException(
            status_code=409,
            detail=f"Advance {advance_id} has invalid balance data and requires review",
        ) from exc
    if (
        not advance_id
        or not math.isfinite(original_amount)
        or not math.isfinite(used_amount)
        or original_amount <= 0
        or used_amount < 0
        or used_amount > original_amount + 0.005
    ):
        raise HTTPException(
            status_code=409,
            detail=f"Advance {advance_id} has inconsistent balance data and requires review",
        )

    raw_remaining = advance.get("remaining_amount")
    if raw_remaining is None:
        remaining_amount = _round_money(original_amount - used_amount)
        balance_match: dict = {
            "id": advance_id,
            "status": "Active",
            "amount": advance.get("amount"),
            "$or": [
                {"remaining_amount": {"$exists": False}},
                {"remaining_amount": None},
            ],
        }
        if "used_amount" in advance:
            balance_match["used_amount"] = advance.get("used_amount")
        else:
            balance_match["used_amount"] = {"$exists": False}
        normalized = await database.db.advances.find_one_and_update(
            balance_match,
            {"$set": {
                "remaining_amount": remaining_amount,
                "updated_at": get_ist_now_isoformat(),
            }},
            return_document=True,
            session=session,
        )
        if not normalized:
            raise HTTPException(
                status_code=409,
                detail=f"Advance {advance_id} changed while normalizing its legacy balance",
            )
        advance = normalized
        raw_remaining = normalized.get("remaining_amount")

    try:
        remaining_amount = float(raw_remaining)
    except (TypeError, ValueError, OverflowError) as exc:
        raise HTTPException(
            status_code=409,
            detail=f"Advance {advance_id} has invalid remaining balance and requires review",
        ) from exc
    if (
        not math.isfinite(remaining_amount)
        or remaining_amount < 0
        or remaining_amount > original_amount + 0.005
        or abs((remaining_amount + used_amount) - original_amount) > 0.01
    ):
        raise HTTPException(
            status_code=409,
            detail=f"Advance {advance_id} balances do not match its original amount",
        )
    return advance

@router.patch("/invoices/{invoice_id}/payment-due-date")
async def update_invoice_payment_due_date(
    invoice_id: str,
    body: InvoicePaymentDueDateUpdate,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_billing_view),
):
    """Update only payment_due_date on a finalized invoice, atomically.

    Permission is billing.edit_finalized because this rewrites a finalized
    document (a revision is recorded). Money fields are untouched by design:
    this is a reminder-scheduling field, not a payment.
    """
    if not user_has_permission(current_user, "billing.edit_finalized"):
        raise HTTPException(status_code=403, detail="Finalized invoice correction permission is required")
    firm_id = verify_firm_access((firm_id or "NJ").strip(), request)
    if firm_id not in _VALID_INVOICE_FIRMS:
        raise HTTPException(status_code=400, detail="Unsupported firm")

    date_value = (body.payment_due_date or "").strip() or None
    if date_value is not None:
        from datetime import date as _date
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date_value):
            raise HTTPException(status_code=422, detail="Date must be in YYYY-MM-DD format")
        try:
            _date.fromisoformat(date_value)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail="Date is not a valid calendar date") from exc

    client = database.get_mongo_client()
    if client is None:
        raise HTTPException(status_code=503, detail="Invoice safety transaction is unavailable")
    idempotency_key = (request.headers.get("Idempotency-Key") or "").strip()
    try:
        async with await client.start_session() as session:
            async def apply(active):
                existing = await database.db.invoices.find_one(
                    {"id": invoice_id, "deleted_at": None, "status": InvoiceStatus.FINALIZED.value},
                    session=active,
                )
                if not existing:
                    raise HTTPException(status_code=404, detail="Finalized invoice not found")
                if (existing.get("firm_id") or "NJ") != firm_id:
                    raise HTTPException(status_code=404, detail="Invoice not found")
                if existing.get("updated_at") != body.expected_updated_at:
                    raise HTTPException(status_code=409, detail="Invoice changed after you opened it. Refresh and try again.")
                now = get_ist_now_isoformat()
                updated = await database.db.invoices.find_one_and_update(
                    {
                        "id": invoice_id,
                        "deleted_at": None,
                        "status": InvoiceStatus.FINALIZED.value,
                        "updated_at": existing.get("updated_at"),
                    },
                    {"$set": {
                        "payment_due_date": date_value,
                        "revision": int(existing.get("revision", 0) or 0) + 1,
                        "updated_at": now,
                    }},
                    return_document=True,
                    session=active,
                )
                if not updated:
                    raise HTTPException(status_code=409, detail="Invoice changed while saving. Try again.")
                if idempotency_key:
                    from pymongo.errors import DuplicateKeyError as _DupKeyError
                    try:
                        await database.db.invoice_revisions.insert_one({
                            "id": str(uuid.uuid4()),
                            "invoice_id": invoice_id,
                            "operation": "payment_due_date_update",
                            "idempotency_key": idempotency_key,
                            "request_fingerprint": _invoice_operation_fingerprint({
                                "payment_due_date": date_value,
                            }),
                            "before": {"payment_due_date": existing.get("payment_due_date")},
                            "after": {"payment_due_date": date_value},
                            "performed_by": str(current_user.get("id", current_user.get("_id", ""))),
                            "created_at": now,
                        }, session=active)
                    except _DupKeyError:
                        pass
                return updated

            updated = await session.with_transaction(apply)
    except HTTPException:
        raise
    except Exception as exc:
        logging.exception("Payment due date update failed for invoice %s", invoice_id)
        raise HTTPException(status_code=500, detail="Date update failed safely; nothing was changed") from exc

    try:
        await create_audit_log(
            action="update_payment_due_date",
            resource_type="invoice",
            resource_id=invoice_id,
            user=current_user,
            firm_id=firm_id,
            details={
                "invoice_number": updated.get("invoice_number"),
                "payment_due_date": date_value,
            },
        )
    except Exception as audit_error:
        logging.warning("Post-commit due-date audit failed for %s: %s", invoice_id, audit_error)

    return sanitize_doc(updated)
