"""Jewellery cards sent to hallmarking centres from an invoice.

A card is not a document: it is a pre-filled WhatsApp message per invoice line,
plus a record of which lines were sent so staff can see what is left. Cards are
only tracked for invoices created from CARD_TRACKING_START onward, because the
420 historical invoices were never tracked and back-filling them is pointless.
"""

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.concurrency import run_in_threadpool

from app import database
from app.dependencies import require_billing_view, verify_firm_access
from app.utils.audit import create_audit_log
from app.utils.datetime_utils import get_ist_now_isoformat

router = APIRouter(prefix="/invoices", tags=["Jewellery Cards"])

CARD_TRACKING_START = "2026-10-22"
# Mirrors hallmark_dispatch.DEFAULT_CENTRES; the card only ever goes to these two.
CENTRE_PHONES = {"SHREEJI": "917435019019", "VAB": "917016348099"}
DEFAULT_CENTRE = "SHREEJI"
# These two products are the only ones whose weights the centres need.
WEIGHT_PRODUCTS = ("RUDRAKSH MARA", "COPPER BANGLE")


def include_weights(description: str) -> bool:
    name = (description or "").upper()
    return any(product in name for product in WEIGHT_PRODUCTS)


def build_card_message(customer_name: str, item: dict) -> str:
    """The message the centres already receive. Weights only for the two products."""
    lines = [
        f"NAME: {customer_name or ''}".rstrip(),
        f"PURITY: {item.get('purity') or ''}".rstrip(),
        f"ITEM NAME: {item.get('description') or ''}".rstrip(),
    ]
    if include_weights(item.get("description")):
        gw = float(item.get("gross_weight") or 0)
        lw = float(item.get("less_weight") or 0)
        nw = float(item.get("net_weight") or 0)
        lines.append(f"GW: {gw}GM LW: {lw}GM NW: {nw}GM")
    huid = str(item.get("huid") or "").strip().upper()
    if huid:
        lines.append(f"HUID: {huid}")
    return "\n".join(lines)


def resolve_centre(stock_item: Optional[dict]) -> str:
    """HUID's own centre decides the recipient; unknown falls back to Shreeji."""
    if not stock_item:
        return DEFAULT_CENTRE
    for entry in reversed(stock_item.get("huids") or []):
        centre = str(entry.get("centre") or "").upper()
        if centre in CENTRE_PHONES:
            return centre
        if centre:
            return DEFAULT_CENTRE
    return DEFAULT_CENTRE


def _trackable(invoice: dict) -> bool:
    created = str(invoice.get("created_at") or "")
    return created[:10] >= CARD_TRACKING_START


async def _stock_for_item(item: dict) -> Optional[dict]:
    lookup = []
    if item.get("item_id"):
        lookup.append({"id": item["item_id"]})
    if item.get("barcode"):
        lookup.append({"barcode": item["barcode"]})
        lookup.append({"tag_number": item["barcode"]})
    for query in lookup:
        doc = await database.db.stock_items.find_one(query, {"huids": 1, "barcode": 1})
        if doc:
            return doc
    return None


@router.get("/{invoice_id}/cards")
async def invoice_cards(
    invoice_id: str,
    request: Request,
    current_user: dict = Depends(require_billing_view),
):
    invoice = await database.db.invoices.find_one({"id": invoice_id})
    if not invoice or invoice.get("deleted_at"):
        raise HTTPException(status_code=404, detail="Invoice not found")
    firm_id = verify_firm_access(invoice.get("firm_id") or "NJ", request)

    sends = {}
    async for row in database.db.jewellery_card_sends.find({"invoice_id": invoice_id}):
        sends[row.get("item_id")] = row

    items = []
    for index, item in enumerate(invoice.get("items") or []):
        stock_item = await _stock_for_item(item)
        centre = resolve_centre(stock_item)
        send = sends.get(item.get("item_id")) or sends.get(f"#{index}")
        image = item.get("item_image") or next(iter(item.get("item_images") or []), None)
        items.append({
            "item_id": item.get("item_id") or f"#{index}",
            "description": item.get("description"),
            "purity": item.get("purity"),
            "huid": item.get("huid"),
            "image_url": image,
            "centre": centre,
            "phone": CENTRE_PHONES[centre],
            "message": build_card_message(invoice.get("customer_name") or "", item),
            "sent_at": (send or {}).get("sent_at"),
            "sent_by": (send or {}).get("sent_by"),
        })

    return {
        "invoice_id": invoice_id,
        "invoice_number": invoice.get("invoice_number"),
        "firm_id": firm_id,
        "customer_name": invoice.get("customer_name"),
        "trackable": _trackable(invoice),
        "missing_images": sum(1 for row in items if not row["image_url"]),
        "pending": sum(1 for row in items if not row["sent_at"]),
        "items": items,
    }


@router.post("/{invoice_id}/cards/{item_id}/sent")
async def mark_card_sent(
    invoice_id: str,
    item_id: str,
    request: Request,
    centre: str = Query(...),
    image_source: str = Query("invoice"),
    current_user: dict = Depends(require_billing_view),
):
    invoice = await database.db.invoices.find_one({"id": invoice_id})
    if not invoice or invoice.get("deleted_at"):
        raise HTTPException(status_code=404, detail="Invoice not found")
    verify_firm_access(invoice.get("firm_id") or "NJ", request)

    centre = centre.upper()
    if centre not in CENTRE_PHONES:
        raise HTTPException(status_code=400, detail="Unknown centre.")

    sent_at = get_ist_now_isoformat()
    row = {
        "invoice_id": invoice_id,
        "invoice_number": invoice.get("invoice_number"),
        "item_id": item_id,
        "firm_id": invoice.get("firm_id") or "NJ",
        "centre": centre,
        "phone": CENTRE_PHONES[centre],
        "image_source": "replaced" if image_source == "replaced" else "invoice",
        "sent_at": sent_at,
        "sent_by": current_user.get("username") or current_user.get("id"),
    }
    await database.db.jewellery_card_sends.replace_one(
        {"invoice_id": invoice_id, "item_id": item_id}, row, upsert=True
    )
    await run_in_threadpool(
        create_audit_log,
        action="jewellery_card_sent",
        resource_type="invoice",
        resource_id=invoice_id,
        user=current_user,
        details={"item_id": item_id, "centre": centre, "invoice_number": invoice.get("invoice_number")},
    )
    return {"item_id": item_id, "centre": centre, "sent_at": sent_at}
