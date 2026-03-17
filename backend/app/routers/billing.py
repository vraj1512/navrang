"""
Billing & POS Router
Uses UUID string IDs consistent with the rest of the codebase.
Customer search on /billing/customer-search to avoid route conflict with customers router.
"""
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from typing import List, Optional
import re

from app import database
from app.dependencies import get_current_user, require_role
from app.models.user import UserRole
from app.models.billing import InvoiceCreate, Invoice, InvoiceStatus
from app.utils.datetime_utils import get_ist_now, get_ist_now_isoformat

router = APIRouter(tags=["Billing & POS"])


def sanitize_doc(doc):
    """Convert MongoDB doc to JSON-safe dict (stringify _id, remove None keys)"""
    if doc is None:
        return None
    d = dict(doc)
    if "_id" in d:
        d["_id"] = str(d["_id"])
    return d


# ── Customer Search (for POS lookup) ─────────────────────────────────────────
# Path is /billing/customer-search to avoid conflict with
# customers router's GET /customers/{customer_id} which would capture "search"

@router.get("/billing/customer-search")
async def search_customers_for_billing(
    q: str = Query(..., min_length=2, description="Search by name, phone, or WhatsApp"),
    current_user: dict = Depends(get_current_user)
):
    """Search customers for POS billing — returns top 10 matches"""
    safe_q = re.escape(q.strip())
    query = {
        "deleted_at": None,
        "$or": [
            {"name": {"$regex": safe_q, "$options": "i"}},
            {"contact": {"$regex": safe_q, "$options": "i"}},
        ]
    }
    cursor = database.db.customers.find(query).sort("name", 1).limit(10)
    results = []
    async for doc in cursor:
        results.append({
            "id": str(doc.get("id", doc.get("_id", ""))),
            "name": doc.get("name", ""),
            "contact": doc.get("contact", ""),
            "address": doc.get("address", ""),
            "city": doc.get("city", ""),
            "state": doc.get("state", ""),
            "village": doc.get("village", ""),
            "pincode": doc.get("pincode", ""),
        })
    return results


# ── Create Draft Invoice ──────────────────────────────────────────────────────

@router.post("/invoices/draft")
async def create_draft_invoice(
    invoice_data: InvoiceCreate,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Create a new draft invoice"""
    # Build the full invoice from the create payload
    # Exclude 'status' from input — we force it to DRAFT server-side
    data = invoice_data.model_dump(exclude_none=False)
    data.pop("status", None)
    invoice = Invoice(
        **data,
        status=InvoiceStatus.DRAFT.value,
        created_by=str(current_user.get("_id", current_user.get("id", ""))),
        created_at=get_ist_now_isoformat(),
        updated_at=get_ist_now_isoformat(),
    )
    invoice_dict = invoice.model_dump()

    result = await database.db.invoices.insert_one(invoice_dict)

    # Save/update customer in customers collection for future lookup
    if invoice_dict.get("customer_whatsapp") or invoice_dict.get("customer_name"):
        import uuid as _uuid
        contact = invoice_dict.get("customer_whatsapp") or ""
        customer_doc = {
            "name": invoice_dict.get("customer_name", ""),
            "contact": contact,
            "address": invoice_dict.get("customer_address", ""),
            "city": invoice_dict.get("customer_city", ""),
            "state": invoice_dict.get("customer_state", ""),
            "village": invoice_dict.get("customer_village", ""),
            "pincode": invoice_dict.get("customer_pincode", ""),
        }
        if contact:
            # Upsert: update if phone exists, create if not
            existing_cust = await database.db.customers.find_one(
                {"contact": contact, "deleted_at": None}
            )
            if existing_cust:
                # Update address fields (customer may have moved)
                await database.db.customers.update_one(
                    {"_id": existing_cust["_id"]},
                    {"$set": customer_doc}
                )
                # Link customer id to invoice
                await database.db.invoices.update_one(
                    {"_id": result.inserted_id},
                    {"$set": {"customer_id": str(existing_cust.get("id", existing_cust.get("_id", "")))}}
                )
            else:
                customer_doc["id"] = str(_uuid.uuid4())
                customer_doc["created_at"] = get_ist_now_isoformat()
                customer_doc["deleted_at"] = None
                await database.db.customers.insert_one(customer_doc)
                await database.db.invoices.update_one(
                    {"_id": result.inserted_id},
                    {"$set": {"customer_id": customer_doc["id"]}}
                )

    created = await database.db.invoices.find_one({"_id": result.inserted_id})
    return sanitize_doc(created)


# ── Get Invoice ───────────────────────────────────────────────────────────────

@router.get("/invoices/{invoice_id}")
async def get_invoice(
    invoice_id: str,
    current_user: dict = Depends(get_current_user)
):
    """Get a specific invoice by UUID"""
    invoice = await database.db.invoices.find_one({"id": invoice_id})
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found")
    return sanitize_doc(invoice)


# ── Finalize Invoice ──────────────────────────────────────────────────────────

@router.put("/invoices/{invoice_id}/finalize")
async def finalize_invoice(
    invoice_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Finalize an invoice and assign sequential invoice number"""
    existing = await database.db.invoices.find_one({"id": invoice_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Invoice not found")

    if existing.get("status") == InvoiceStatus.FINALIZED.value:
        raise HTTPException(status_code=400, detail="Invoice is already finalized")

    # Generate sequential invoice number NJ/1/INV/XXXXXX
    counter = await database.db.counters.find_one_and_update(
        {"_id": "invoice_number"},
        {"$inc": {"sequence_value": 1}},
        upsert=True,
        return_document=True
    )
    seq = counter["sequence_value"]
    invoice_number = f"NJ/1/INV/{seq:06d}"

    update_data = {
        "status": InvoiceStatus.FINALIZED.value,
        "invoice_number": invoice_number,
        "updated_at": get_ist_now_isoformat(),
    }

    await database.db.invoices.update_one({"id": invoice_id}, {"$set": update_data})

    # Mark stock items as sold if they have barcodes
    for item in existing.get("items", []):
        if item.get("barcode"):
            await database.db.stock.update_one(
                {"barcode": item["barcode"]},
                {"$set": {"status": "Sold", "sold_at": get_ist_now_isoformat(), "invoice_id": invoice_id}}
            )

    updated = await database.db.invoices.find_one({"id": invoice_id})
    return sanitize_doc(updated)


# ── Invoice PDF ───────────────────────────────────────────────────────────────

@router.get("/invoices/{invoice_id}/pdf")
async def download_invoice_pdf(
    invoice_id: str,
    current_user: dict = Depends(get_current_user)
):
    """Generate and download invoice PDF"""
    from app.services.pdf_generator import generate_invoice_pdf

    invoice = await database.db.invoices.find_one({"id": invoice_id})
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found")

    tax = invoice.get("tax_details", {})
    cgst_total = tax.get("cgst_amount", 0.0)
    sgst_total = tax.get("sgst_amount", 0.0)
    grand_total = invoice.get("grand_total", 0.0)
    paid_amount = sum(p.get("amount", 0) for p in invoice.get("payments", []))
    balance_due = paid_amount - grand_total

    def num_to_words(n: float) -> str:
        return f"Rs. {n:,.2f} Only/-"

    invoice_data = {
        "invoice_number": invoice.get("invoice_number", "DRAFT"),
        "created_at": str(invoice.get("created_at", "")),
        "customer_name": invoice.get("customer_name", ""),
        "customer_address": invoice.get("customer_address", ""),
        "customer_phone": invoice.get("customer_whatsapp") or invoice.get("customer_phone", ""),
        "customer_aadhar": invoice.get("customer_aadhar"),
        "customer_pan": invoice.get("customer_pan"),
        "items": [
            {
                "description": item.get("description", ""),
                "sub_description": item.get("sub_description", ""),
                "huid": item.get("huid", ""),
                "qty": item.get("qty", 1),
                "hsn": item.get("hsn", "7113"),
                "purity": item.get("purity", ""),
                "gross_weight": item.get("gross_weight", 0.0),
                "less_weight": item.get("less_weight", 0.0),
                "net_weight": item.get("net_weight", 0.0),
                "metal_rate": item.get("metal_rate", 0.0),
                "metal_value": item.get("metal_value", 0.0),
                "making_charge_amount": item.get("making_charge_amount", 0.0),
                "making_charge_type": item.get("making_charge_type", "Fixed"),
                "stone_charge": item.get("stone_charge", 0.0),
                "other_charges": item.get("other_charges", 0.0),
                "addons": item.get("addons", []),
                "addons_total": item.get("addons_total", 0.0),
                "cgst_amount": item.get("cgst_amount", 0.0),
                "sgst_amount": item.get("sgst_amount", 0.0),
                "total_value": item.get("total_value_before_tax", 0.0) + item.get("cgst_amount", 0.0) + item.get("sgst_amount", 0.0),
            }
            for item in invoice.get("items", [])
        ],
        "subtotal": invoice.get("subtotal", 0.0),
        "cgst_total": cgst_total,
        "sgst_total": sgst_total,
        "grand_total": grand_total,
        "round_off": round(grand_total) - grand_total,
        "paid_amount": paid_amount,
        "balance_due": balance_due,
        "payments": [
            {
                "mode": p.get("method", ""),
                "reference": p.get("reference_number", ""),
                "amount": p.get("amount", 0.0),
                "date": "",
            }
            for p in invoice.get("payments", [])
        ],
        "amount_in_words": num_to_words(paid_amount or grand_total),
    }

    pdf_bytes = generate_invoice_pdf(invoice_data)
    inv_num = str(invoice_data.get("invoice_number", "invoice")).replace("/", "_")
    filename = f"{inv_num}.pdf"

    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f"inline; filename={filename}"}
    )
