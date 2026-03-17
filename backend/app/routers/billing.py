from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import Response
from typing import List, Optional
from datetime import datetime
import re

from app import database
from app.dependencies import get_current_user, require_role
from app.models.user import UserRole
from app.models.billing import Invoice, InvoiceStatus
from app.utils.datetime_utils import get_ist_now

router = APIRouter(tags=["Billing & POS"])


@router.get("/customers/search")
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
            {"whatsapp": {"$regex": safe_q, "$options": "i"}},
        ]
    }
    cursor = database.db.customers.find(query).sort("name", 1).limit(10)
    results = []
    async for doc in cursor:
        results.append({
            "id": str(doc.get("id", doc.get("_id", ""))),
            "name": doc.get("name", ""),
            "contact": doc.get("contact", ""),
            "whatsapp": doc.get("whatsapp", ""),
            "address": doc.get("address", ""),
            "city": doc.get("city", ""),
            "state": doc.get("state", ""),
            "village": doc.get("village", ""),
            "pincode": doc.get("pincode", ""),
        })
    return results

@router.post("/invoices/draft", response_model=Invoice)
async def create_draft_invoice(
    invoice_data: Invoice,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Create a new draft invoice (POS session started)"""
    invoice_dict = invoice_data.dict(by_alias=True, exclude={"id"})
    invoice_dict["status"] = InvoiceStatus.DRAFT.value
    invoice_dict["created_by"] = str(current_user.get("_id", current_user.get("id", "")))
    invoice_dict["created_at"] = get_ist_now()
    invoice_dict["updated_at"] = get_ist_now()
    
    result = await database.db.invoices.insert_one(invoice_dict)
    created_invoice = await database.db.invoices.find_one({"_id": result.inserted_id})
    return created_invoice

@router.get("/invoices/{invoice_id}", response_model=Invoice)
async def get_invoice(
    invoice_id: str,
    current_user: dict = Depends(get_current_user)
):
    """Get a specific invoice by ID"""
    from bson import ObjectId
    try:
        obj_id = ObjectId(invoice_id)
    except:
        raise HTTPException(status_code=400, detail="Invalid Invoice ID")
        
    invoice = await database.db.invoices.find_one({"_id": obj_id})
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found")
    return invoice

@router.put("/invoices/{invoice_id}/finalize", response_model=Invoice)
async def finalize_invoice(
    invoice_id: str,
    invoice_update: Invoice,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Finalize an invoice and assign an invoice number"""
    from bson import ObjectId
    try:
        obj_id = ObjectId(invoice_id)
    except:
        raise HTTPException(status_code=400, detail="Invalid Invoice ID")
        
    existing = await database.db.invoices.find_one({"_id": obj_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Invoice not found")
        
    if existing.get("status") == InvoiceStatus.FINALIZED.value:
        raise HTTPException(status_code=400, detail="Invoice is already finalized")
        
    # Generate sequential invoice number NJ-INV-26-XXXXXX
    # Fetch counter from db
    counter = await database.db.counters.find_one_and_update(
        {"_id": "invoice_number"},
        {"$inc": {"sequence_value": 1}},
        upsert=True,
        return_document=True
    )
    seq = counter["sequence_value"]
    invoice_number = f"NJ/1/INV/{seq:06d}"
    
    update_data = invoice_update.dict(by_alias=True, exclude={"id", "created_at", "created_by"})
    update_data["status"] = InvoiceStatus.FINALIZED.value
    update_data["invoice_number"] = invoice_number
    update_data["updated_at"] = get_ist_now()
    
    await database.db.invoices.update_one({"_id": obj_id}, {"$set": update_data})
    
    # Optional: Mark stock items as sold if they exist in the DB
    for item in update_data.get("items", []):
        if item.get("barcode"):
            await database.db.stock.update_one(
                {"barcode": item["barcode"]},
                {"$set": {"status": "Sold", "sold_at": get_ist_now(), "invoice_id": str(obj_id)}}
            )
            
    updated_invoice = await database.db.invoices.find_one({"_id": obj_id})
    return updated_invoice


@router.get("/invoices/{invoice_id}/pdf")
async def download_invoice_pdf(
    invoice_id: str,
    current_user: dict = Depends(get_current_user)
):
    """Generate and download invoice PDF"""
    from bson import ObjectId
    from app.services.pdf_generator import generate_invoice_pdf

    try:
        obj_id = ObjectId(invoice_id)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid Invoice ID")

    invoice = await database.db.invoices.find_one({"_id": obj_id})
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found")

    # Build the data dict expected by generate_invoice_pdf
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
        "created_at": invoice.get("created_at", "").isoformat() if hasattr(invoice.get("created_at"), "isoformat") else str(invoice.get("created_at", "")),
        "customer_name": invoice.get("customer_name", ""),
        "customer_address": invoice.get("customer_address", ""),
        "customer_phone": invoice.get("customer_phone", ""),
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
                "net_weight": item.get("net_weight", 0.0),
                "metal_rate": item.get("metal_rate", 0.0),
                "metal_value": item.get("metal_value", 0.0),
                "making_charge_amount": item.get("making_charge_amount", 0.0),
                "making_charge_type": item.get("making_charge_type", "Fixed"),
                "stone_charge": item.get("stone_charge", 0.0),
                "other_charges": item.get("other_charges", 0.0),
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
