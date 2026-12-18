"""IE1 / HUID sale-approval and clearing helpers split out of billing.py (pure move, no logic change)."""
import logging
import re
import uuid

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from app import database
from app.dependencies import require_admin, require_billing_finalize, verify_firm_access
from app.models.billing import InvoiceStatus
from app.routers.billing_cashfree import _has_verified_cashfree_payment
from app.routers.billing_common import _invoice_operation_fingerprint, _invoice_stock_barcodes
from app.utils.audit import create_audit_log
from app.utils.datetime_utils import get_ist_now_isoformat
from app.utils.stock_purity import huid_touch_for_stock

router = APIRouter(tags=["Billing & POS"])


_IE1_HUID_APPROVAL_TYPE = "ie1_huid_sale"
_IE1_HUID_CUTOFF_DATE = "2026-07-01"


def _is_ie1_huid_policy_piece(piece: dict) -> bool:
    """Return whether the post-July HUID policy applies to a stock piece."""
    return bool(piece.get("bis_july2026")) or str(piece.get("issue_date") or "") >= _IE1_HUID_CUTOFF_DATE


def _is_ie1_restricted_huid(piece: dict) -> bool:
    """Return whether a post-July piece has a HUID requiring admin review."""
    return bool(str(piece.get("huid") or "").strip()) and _is_ie1_huid_policy_piece(piece)


async def _ie1_restricted_huid_sale_details(
    items: list[dict],
    *,
    session=None,
) -> list[dict]:
    """Get exact stock/HUID details that need explicit IE1 sale approval."""
    details = []
    for barcode in _invoice_stock_barcodes(items):
        stock = await database.db.stock_items.find_one(
            {"id": barcode, "deleted_at": None},
            session=session,
        )
        if not stock:
            continue
        restricted_huids = [
            {
                "huid": str(piece.get("huid") or "").strip().upper(),
                "issue_date": piece.get("issue_date") or None,
            }
            for piece in (stock.get("huids") or [])
            if _is_ie1_restricted_huid(piece)
        ]
        if restricted_huids:
            details.append({
                "barcode": barcode,
                "tag_number": str(stock.get("tag_number") or barcode),
                "description": str(stock.get("item_name") or stock.get("description") or "Stock item"),
                "restricted_huids": restricted_huids,
            })
    return details


def _ie1_huid_sale_approval_fingerprint(invoice: dict) -> str:
    """Bind approval to the bill contents that affect the requested IE1 sale."""
    fields = (
        "firm_id", "items", "subtotal", "discount_percent", "discount_amount",
        "tax_details", "grand_total", "round_off", "payments", "advance_amount",
        "udhar_amount", "balance_due", "customer_id", "customer_name",
    )
    return _invoice_operation_fingerprint({field: invoice.get(field) for field in fields})


async def _consume_ie1_huid_sale_approval_in_session(
    invoice: dict,
    current_user: dict,
    *,
    session,
) -> None:
    """Consume one matching admin approval before an IE1 restricted-HUID sale."""
    restricted = await _ie1_restricted_huid_sale_details(invoice.get("items") or [], session=session)
    if not restricted:
        return
    fingerprint = _ie1_huid_sale_approval_fingerprint(invoice)
    approval = await database.db.pending_approvals.find_one_and_update(
        {
            "type": _IE1_HUID_APPROVAL_TYPE,
            "status": "approved",
            "used_at": None,
            "data.invoice_id": invoice.get("id"),
            "data.invoice_fingerprint": fingerprint,
        },
        {"$set": {
            "used_at": get_ist_now_isoformat(),
            "used_by": current_user.get("username"),
        }},
        return_document=True,
        session=session,
    )
    if not approval:
        tag_list = ", ".join(item["tag_number"] for item in restricted)
        raise HTTPException(
            status_code=409,
            detail=(
                f"Admin approval is required before IE1 can sell restricted HUID stock tag(s): {tag_list}. "
                "Request approval from this bill, then finalize again after an admin has reviewed and approved it."
            ),
        )


@router.post("/invoices/{invoice_id}/ie1-huid-sale-approval")
async def request_ie1_huid_sale_approval(
    invoice_id: str,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_billing_finalize),
):
    """Request a four-eyes admin review before IE1 sells restricted HUID stock."""
    firm_id = verify_firm_access((firm_id or "NJ").strip(), request)
    if firm_id != "IE1":
        raise HTTPException(status_code=400, detail="This approval is only needed for IE1 sales")
    invoice = await database.db.invoices.find_one({"id": invoice_id, "deleted_at": None})
    if not invoice or (invoice.get("firm_id") or "NJ") != "IE1":
        raise HTTPException(status_code=404, detail="Invoice not found")
    if invoice.get("status") not in {InvoiceStatus.DRAFT.value, InvoiceStatus.ESTIMATE.value}:
        raise HTTPException(status_code=409, detail="Only an unfinalized bill can request HUID sale approval")

    restricted = await _ie1_restricted_huid_sale_details(invoice.get("items") or [])
    if not restricted:
        raise HTTPException(status_code=409, detail="This bill has no HUID that needs IE1 sale approval")
    fingerprint = _ie1_huid_sale_approval_fingerprint(invoice)
    existing = await database.db.pending_approvals.find_one({
        "type": _IE1_HUID_APPROVAL_TYPE,
        "data.invoice_id": invoice_id,
        "data.invoice_fingerprint": fingerprint,
        "status": {"$in": ["pending", "approved"]},
        "used_at": None,
    })
    if existing:
        return {
            "approval_id": existing.get("id"),
            "status": existing.get("status"),
            "message": "Admin approval is already pending" if existing.get("status") == "pending" else "Admin approval is ready. Finalize this unchanged bill.",
        }

    now = get_ist_now_isoformat()
    approval = {
        "id": str(uuid.uuid4()),
        "type": _IE1_HUID_APPROVAL_TYPE,
        "data": {
            "invoice_id": invoice_id,
            "invoice_fingerprint": fingerprint,
            "customer_name": invoice.get("customer_name") or "Walk-in customer",
            "grand_total": invoice.get("grand_total") or 0,
            "restricted_stock": restricted,
        },
        "submitted_by": current_user.get("username"),
        "submitted_by_name": current_user.get("full_name") or current_user.get("username"),
        "submitted_at": now,
        "status": "pending",
        "reviewed_by": None,
        "reviewed_at": None,
        "rejection_reason": None,
        "used_at": None,
        "used_by": None,
    }
    await database.db.pending_approvals.insert_one(approval)
    await create_audit_log(
        action="request_ie1_huid_sale_approval",
        resource_type="invoice",
        resource_id=invoice_id,
        user=current_user,
        firm_id="IE1",
        details={"restricted_stock": restricted, "approval_id": approval["id"]},
    )
    try:
        from app.utils.notify import notify_user
        admins = await database.db.users.find(
            {"role": "admin", "is_active": {"$ne": False}, "deleted_at": None}, {"id": 1}
        ).to_list(length=50)
        for admin in admins:
            await notify_user(
                admin.get("id"),
                title="Restricted HUID sale needs review",
                body=f"{approval['submitted_by_name']} requested approval for bill stock tag(s): "
                + ", ".join(item["tag_number"] for item in restricted),
                url="/notifications",
                ntype="approval",
                tag="ie1-huid-sale",
            )
    except Exception as notify_error:
        logging.warning("Restricted HUID sale approval notification failed: %s", notify_error)
    return {"approval_id": approval["id"], "status": "pending", "message": "Sent to an admin for HUID sale review"}


# ── Clear IE1 Bill (owner cleanup: permanent, no restores) ────────────────────

async def _clear_ie1_invoice_in_transaction(
    invoice_id: str,
    current_user: dict,
    request: Request,
    *,
    session,
) -> dict:
    """Atomically clear a finalized IE1 bill: audit log + permanent delete together.

    Issue 3 fix: previously the audit log write and the invoice delete were two
    separate operations. A crash between them left a half-cleared bill (or an
    audit trail referencing a delete that never happened). The transaction
    guarantees both happen or neither does.
    """
    existing = await database.db.invoices.find_one(
        {"id": invoice_id, "deleted_at": None}, session=session
    )
    if not existing:
        raise HTTPException(status_code=404, detail="Invoice not found")
    if (existing.get("firm_id") or "NJ") != "IE1":
        raise HTTPException(status_code=403, detail="Only IE1 bills can be cleared this way")
    if existing.get("status") != InvoiceStatus.FINALIZED.value:
        raise HTTPException(status_code=409, detail="Only finalized bills can be cleared")
    if _has_verified_cashfree_payment(existing):
        raise HTTPException(status_code=409, detail="A bill with a verified Cashfree payment cannot be cleared")

    # Audit INSIDE the transaction so the trace and the delete commit together.
    await create_audit_log(
        action="ie1_bill_cleared",
        resource_type="invoice",
        resource_id=invoice_id,
        user=current_user,
        details={
            "invoice_number": existing.get("invoice_number"),
            "grand_total": existing.get("grand_total"),
            "customer_name": existing.get("customer_name"),
            "advance_amount": existing.get("advance_amount") or 0,
            "advance_breakdown": existing.get("advance_breakdown") or [],
            "stock_kept_sold": True,
            "advances_kept_deducted": True,
        },
        firm_id="IE1",
        session=session,
        ip_address=request.client.host if request.client else "unknown",
    )

    result = await database.db.invoices.delete_one(
        {
            "id": invoice_id,
            "firm_id": "IE1",
            "status": InvoiceStatus.FINALIZED.value,
        },
        session=session,
    )
    if result.deleted_count != 1:
        raise HTTPException(status_code=409, detail="Bill changed while clearing — refresh and retry")
    return existing


@router.post("/invoices/{invoice_id}/ie1-clear")
async def clear_ie1_invoice(
    invoice_id: str,
    request: Request,
    current_user: dict = Depends(require_admin),
):
    """Permanently clear a finalized IE1 bill (owner-only cleanup).

    The sale was real — jewellery delivered, advance money consumed — so unlike
    the regular delete, NOTHING is restored: stock items stay SOLD and advance
    balances stay deducted. The invoice document is removed permanently.

    NJ bills can never be cleared this way (GST requires keeping them).

    The audit log + delete run inside ONE MongoDB transaction (Issue 3 fix):
    either both happen or neither does.
    """
    client = database.get_mongo_client()
    if client is None:
        raise HTTPException(status_code=503, detail="IE1 clear transaction is unavailable")

    try:
        async with await client.start_session() as session:
            existing = await session.with_transaction(
                lambda active_session: _clear_ie1_invoice_in_transaction(
                    invoice_id,
                    current_user,
                    request,
                    session=active_session,
                )
            )
    except HTTPException:
        raise
    except Exception as exc:
        logging.exception("IE1 clear transaction failed for %s", invoice_id)
        raise HTTPException(status_code=500, detail="Bill clear failed — nothing was changed, safe to retry") from exc

    logging.warning(
        "IE1 bill %s (Rs %s) PERMANENTLY CLEARED by %s — stock kept sold, advances kept deducted",
        existing.get("invoice_number"), existing.get("grand_total"), current_user.get("username", "unknown"),
    )

    # Report the exact advance effect so the owner sees the balance go to 0.
    advance_status = []
    for b in (existing.get("advance_breakdown") or []):
        aid = str(b.get("advance_id") or "")
        if not aid:
            continue
        a = await database.db.advances.find_one({"id": aid}, {"remaining_amount": 1, "used_amount": 1})
        if a:
            advance_status.append({
                "advance_id": aid,
                "used_on_bill": float(b.get("amount") or 0),
                "remaining_after": a.get("remaining_amount"),
                "used_after": a.get("used_amount"),
            })

    adv_amt = float(existing.get("advance_amount") or 0)
    if adv_amt > 0:
        message = (
            f"Bill {existing.get('invoice_number')} cleared permanently. "
            f"The Rs {adv_amt:,.0f} advance used stays deducted — that balance becomes 0 and will NOT come back. "
            f"Stock stays sold."
        )
    else:
        message = f"Bill {existing.get('invoice_number')} cleared permanently. No advance was used. Stock stays sold."
    return {
        "message": message,
        "invoice_number": existing.get("invoice_number"),
        "advance_status": advance_status,
    }


_HUID_TOUCH_TO_PURITY = {"916": "916", "833": "833", "750": "750"}
_HUID_CODE_RE = re.compile(r"^[A-Z0-9]{6}$")


async def _clear_huid_codes_from_stock(stock: dict, codes: set, *, session=None) -> list:
    """Take already-released HUID codes off a stock item's pieces.

    Owner rule: a HUID lives in exactly one place. Once it is handed to the
    HUID Manager it must leave the piece, otherwise the same HUID sits on a sold
    product AND is offered for import - a duplicate. The codes are remembered in
    released_huids so a cancelled sale can pull them back.
    """
    if not codes or not stock:
        return []
    removed: list = []
    new_pieces: list = []
    for piece in (stock.get("huids") or []):
        code = str(piece.get("huid") or "").strip().upper()
        if code and code in codes:
            removed.append(code)
            new_pieces.append({**piece, "huid": "", "issue_date": None, "centre": None,
                               "category": None, "bis_july2026": False})
        else:
            new_pieces.append(piece)
    if not removed:
        return []
    summary = ",".join(p["huid"] for p in new_pieces if p.get("huid")) or None
    released = list(dict.fromkeys([*(stock.get("released_huids") or []), *removed]))
    await database.db.stock_items.update_one(
        {"id": stock.get("id")},
        {"$set": {"huids": new_pieces, "huid": summary, "released_huids": released}},
        session=session,
    )
    return removed


async def _pull_released_huids_back(stock: dict, *, session=None) -> list:
    """On a cancelled sale, bring a piece's released HUIDs back from the Manager.

    A code that is no longer in the Manager has already been used by another
    product; it is deliberately left there so one HUID never ends up on two
    pieces.
    """
    codes = [str(c).strip().upper() for c in (stock.get("released_huids") or []) if c]
    if not codes:
        return []
    restored: list = []
    for code in codes:
        entry = await database.db.huid_entries.find_one(
            {"huid": code, "deleted_at": None}, {"id": 1}, session=session
        )
        if not entry:
            continue
        await database.db.huid_entries.delete_one({"id": entry["id"]}, session=session)
        restored.append(code)
    pieces = list(stock.get("huids") or [])
    pool = list(restored)
    for index, piece in enumerate(pieces):
        if pool and not str(piece.get("huid") or "").strip():
            pieces[index] = {**piece, "huid": pool.pop(0)}
    summary = ",".join(p["huid"] for p in pieces if p.get("huid")) or None
    if restored:
        await database.db.stock_items.update_one(
            {"id": stock.get("id")},
            {"$set": {"huids": pieces, "huid": summary}, "$unset": {"released_huids": ""}},
            session=session,
        )
    else:
        await database.db.stock_items.update_one(
            {"id": stock.get("id")}, {"$unset": {"released_huids": ""}}, session=session
        )
    return restored


async def _push_sold_huids_to_manager(invoice: dict, current_user: dict) -> None:
    """Move each sold piece's HUID into the HUID Manager library on an IE1 sale.

    Owner rule: on an IE1 sale the piece's HUID goes to the HUID Manager so
    another product can use it, and it leaves the piece - never in two places.
    Fully additive and error-swallowed: never touches financial fields, never
    raises, and is idempotent (a HUID already in the library is left untouched).
    NJ sales are skipped because the HUID already prints on the NJ invoice.
    """
    try:
        if (invoice.get("firm_id") or "NJ") != "IE1":
            return
        barcodes = _invoice_stock_barcodes(invoice.get("items", []))
        if not barcodes:
            return
        now = get_ist_now_isoformat()
        for barcode in barcodes:
            stock = await database.db.stock_items.find_one({"id": barcode})
            if not stock:
                continue
            pushed_for_stock: list = []
            touch = str(stock.get("touch") or "").strip()
            purity = _HUID_TOUCH_TO_PURITY.get(huid_touch_for_stock(touch))
            category = str(stock.get("category") or "Uncategorised").strip() or "Uncategorised"
            for piece in (stock.get("huids") or []):
                code = str(piece.get("huid") or "").strip().upper()
                if not code or not _HUID_CODE_RE.match(code):
                    continue
                if piece.get("bis_july2026"):
                    continue
                if purity is None:
                    continue
                existing = await database.db.huid_entries.find_one(
                    {"huid": code, "deleted_at": None}
                )
                if existing:
                    continue
                weight = float(piece.get("weight_grams") or 0) or float(stock.get("net_weight_grams") or 0)
                piece_category = str(piece.get("category") or "").strip() or category
                doc = {
                    "id": str(__import__("uuid").uuid4()),
                    "huid": code,
                    "weight_grams": round(weight, 3),
                    "purity": purity,
                    "category": piece_category[:100],
                    "centre": piece.get("centre") or None,
                    "issue_date": piece.get("issue_date") or now.split("T")[0],
                    "notes": f"Auto-added from sale {invoice.get('invoice_number') or invoice.get('id')}",
                    "created_by": current_user.get("username"),
                    "created_by_name": current_user.get("full_name"),
                    "created_at": now,
                    "updated_at": None,
                    "updated_by": None,
                    "deleted_at": None,
                    "deleted_by": None,
                }
                try:
                    await database.db.huid_entries.insert_one(doc)
                    pushed_for_stock.append(code)
                except Exception:
                    continue
            # The HUID now lives in the Manager, so take it off the piece.
            if pushed_for_stock:
                await _clear_huid_codes_from_stock(stock, set(pushed_for_stock))
    except Exception as huid_error:
        logging.warning(
            "HUID Manager push after sale of invoice %s failed: %s",
            invoice.get("id"),
            huid_error,
        )
