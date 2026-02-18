# Navrang ERP - Billing & Stock Management System
## "Retail POS & Inventory with Barcode Tracking"

**Date:** 2026-02-19
**Target Go-Live:** April 1st, 2026 (New Financial Year + New "NJ" Invoice Series)
**Status:** Implementation Plan Ready

---

## Executive Summary

Transform Navrang ERP into a complete retail jewellery management system by adding:

1. **Stock Management** - Individual jewellery pieces with barcode tracking (like Online Munim)
2. **POS/Billing System** - Scan-to-bill with Estimate, GST Invoice, E-GST Invoice, Quotation
3. **Stock Tally** - Monthly reconciliation with theft detection
4. **Online Munim Migration** - Import 10kg gold stock data

**Current Order Module:** Keep for custom wedding orders (separate workflow)

**Key Insight:** Current Order module = CUSTOM PRODUCTION (wedding orders, karigar assignment)
**New Billing Module =** RETAIL POS (scan existing stock, instant billing)

---

## System Architecture Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                    NAVRANG ERP - FULL SYSTEM                     │
├─────────────────────────────────────────────────────────────────┤
│                                                                   │
│  ┌──────────────────┐      ┌──────────────────┐                 │
│  │  CUSTOM ORDERS   │      │   RETAIL POS     │                 │
│  │  (Existing)      │      │   (NEW MODULE)   │                 │
│  │  - Wedding       │      │   - Scan Stock   │                 │
│  │  - Production    │      │   - GST Invoice  │                 │
│  │  - Karigar       │      │   - E-GST        │                 │
│  └────────┬─────────┘      └────────┬─────────┘                 │
│           │                          │                            │
│           └──────────┬────────────────┘                            │
│                      ▼                                             │
│           ┌────────────────────┐                                  │
│           │   STOCK MANAGER    │                                  │
│           │   (NEW - Unified)  │                                  │
│           │   - By Purity      │ ← Existing (raw gold)           │
│           │   - By Barcode     │ ← NEW (individual pieces)       │
│           └────────────────────┘                                  │
│                      │                                             │
│                      ▼                                             │
│           ┌────────────────────┐                                  │
│           │   BILLING ENGINE   │                                  │
│           │   - Estimate       │                                  │
│           │   - Quotation      │                                  │
│           │   - Invoice        │                                  │
│           │   - GST Invoice    │                                  │
│           │   - E-GST Invoice  │                                  │
│           └────────────────────┘                                  │
└─────────────────────────────────────────────────────────────────┘
```

---

## Phase 1: Stock Management (Foundation)

### 1.1 Database Schema Design

#### New Collection: `stock_items`

```python
{
  "_id": ObjectId("..."),
  "id": "STK-2026-001234",  # Unique stock ID
  "barcode": "8901234567890",  # Barcode/QR number

  # Item Details
  "item_name": "22K Gold Necklace Set",
  "category": "necklace_set",  # necklace, ring, bangles, etc.
  "subcategory": "wedding_collection",

  # Gold Specifications
  "purity": "22K",
  "gross_weight_grams": 15.550,
  "net_weight_grams": 15.450,  # After stone deduction
  "stone_weight_grams": 0.100,
  "touch": "916",  # Purity touch

  # Pricing (at entry time)
  "gold_rate_per_gram": 7200.0,  # Locked rate at stock entry
  "gold_value": 111240.0,  # net_weight × rate
  "making_charges": 8000.0,
  "stone_charges": 15000.0,  # If has stones
  "hallmark_charges": 350.0,
  "other_charges": 500.0,
  "total_amount": 135090.0,  # Sum of all

  # Stone Details (if applicable)
  "has_stones": false,
  "stone_type": null,  # "Diamond", "Ruby", "CZ", etc.
  "stone_details": null,

  # Images
  "image_url": "https://r2.flarelabs.org/stock/STK-2026-001234.jpg",
  "thumbnail_url": "https://r2.flarelabs.org/stock/thumb/STK-2026-001234.jpg",

  # GST & HSN
  "hsn_code": "71131900",  # Jewellery HSN
  "gst_rate": 3,  # Jewellery GST rate (3%)

  # Status
  "status": "in_stock",  # in_stock, sold, reserved, returned, damaged
  "location": "showroom_1",  # showroom, vault, karigar

  # Billing Link
  "last_invoice_id": null,  # When sold
  "last_invoice_date": null,
  "last_invoice_number": null,

  # Audit
  "entry_date": "2026-04-01T10:30:00Z",
  "entered_by": "vraj",
  "supplier_batch": "BATCH-2026-04-01",  # For OM migration tracking
  "notes": "Wedding collection piece"
}
```

#### Modified Collection: `inventory_balances` (Enhanced)

Add barcode-based tracking alongside purity-based:

```python
{
  "purity": "22K",
  "current_stock_grams": 5000.0,  # Existing: Raw gold weight
  "allocated_stock_grams": 500.0,  # Existing: Reserved for orders
  "available_stock_grams": 4500.0,  # Existing: Available raw gold

  # NEW: Barcode-based counts
  "total_items_count": 245,  # Total individual pieces
  "in_stock_items": 230,     # Available for sale
  "sold_items": 12,          # Sold this month
  "reserved_items": 3,       # Customer reserved

  # NEW: Total value (sum of all item.total_amount)
  "total_items_value": 18500000.0,  # ₹1.85 crore

  "last_updated": "2026-02-19T11:00:00Z"
}
```

### 1.2 Barcode Generation System

**Library:** `python-barcode` + `qrcode` + `reportlab` (for PDF labels)

```python
# backend/app/services/barcode_service.py (NEW FILE)

from barcode import Code128
from barcode.writer import ImageWriter
import qrcode
from reportlab.lib.pagesizes import mm
from reportlab.pdfgen import canvas

def generate_barcode_image(code: str) -> bytes:
    """Generate Code128 barcode image"""
    rv = BytesIO()
    Code128(code, writer=ImageWriter()).write(rv)
    return rv.getvalue()

def generate_qr_code(stock_id: str) -> bytes:
    """Generate QR code containing stock ID"""
    qr = qrcode.QRCode(version=1, box_size=10, border=5)
    qr.add_data(f"https://nj.zexus.co/stock/{stock_id}")
    qr.make(fit=True)
    img = qr.make_image()
    rv = BytesIO()
    img.save(rv, format='PNG')
    return rv.getvalue()

def generate_label_pdf(stock_item: dict) -> bytes:
    """Generate 2.5" x 1.5" barcode label PDF"""
    buffer = BytesIO()
    p = canvas.Canvas(buffer, pagesizes=(63.5*mm, 38.1*mm))

    # Item name (top)
    p.setFont("Helvetica-Bold", 8)
    p.drawString(5*mm, 35*mm, stock_item['item_name'][:30])

    # Barcode (middle)
    barcode_img = generate_barcode_image(stock_item['barcode'])
    p.drawImage(barcode_img, 5*mm, 20*mm, width=50*mm, height=10*mm)

    # Details (bottom)
    p.setFont("Helvetica", 6)
    p.drawString(5*mm, 15*mm, f"{stock_item['purity']} | {stock_item['net_weight_grams']}g")
    p.drawString(5*mm, 12*mm, f"₹{stock_item['total_amount']:,.0f}")
    p.drawString(5*mm, 9*mm, f"ID: {stock_item['id']}")

    p.save()
    return buffer.getvalue()
```

### 1.3 Stock Entry Workflow

**New Frontend Page:** `/stock-entry` (mobile-optimized)

```
┌─────────────────────────────────────────┐
│     ADD STOCK ITEM                       │
├─────────────────────────────────────────┤
│                                          │
│  [📷 CAMERA] - Take jewellery photo      │
│                                          │
│  Item Name: [________________]           │
│  Category:  [Necklace ▼]                 │
│                                          │
│  Purity:    [22K ▼]                      │
│  Weight:    [____.___] g (gross)         │
│  Weight:    [____.___] g (net/stoneless) │
│  Stone:     [____.___] g                 │
│                                          │
│  Gold Rate: [₹7,200/gm] (today's rate)  │
│  Making:    [₹_______] (per gm/fixed)   │
│  Stones:    [₹_______]                   │
│  Other:     [₹_______]                   │
│                                          │
│  TOTAL: ₹1,35,090                        │
│                                          │
│  [GENERATE BARCODE] [SAVE TO STOCK]      │
│                                          │
└─────────────────────────────────────────┘
```

**Backend Endpoint:**

```python
# backend/app/routers/stock_items.py (NEW FILE)

@router.post("/stock-items", status_code=201)
async def create_stock_item(
    item: StockItemCreate,
    current_user: dict = Depends(require_stock_access)
):
    """Create new stock item with auto-generated barcode"""

    # 1. Generate unique IDs
    stock_id = f"STK-{datetime.now().year}-{str(uuid.uuid4())[:6]}"
    barcode = generate_unique_barcode()  # EAN-13 format

    # 2. Upload image to R2 (if provided)
    image_url = upload_to_r2(item.image) if item.image else None

    # 3. Calculate totals
    stock_item = StockItem(
        id=stock_id,
        barcode=barcode,
        image_url=image_url,
        **item.dict()
    )

    # 4. Save to database
    await db.stock_items.insert_one(stock_item.dict())

    # 5. Update inventory_balances (add count)
    await db.inventory_balances.update_one(
        {"purity": stock_item.purity},
        {"$inc": {"total_items_count": 1, "in_stock_items": 1}}
    )

    # 6. Generate barcode label PDF
    label_pdf = generate_label_pdf(stock_item.dict())

    return {
        "success": True,
        "stock_item": stock_item.dict(),
        "label_pdf_base64": base64.b64encode(label_pdf).decode()
    }
```

---

## Phase 2: Billing/POS System

### 2.1 Invoice Types

| Type | Prefix | Use Case | GST Required |
|------|--------|----------|--------------|
| **Quotation** | NJ-QT-2026-XXXXX | Price quote, no tax | No |
| **Estimate** | NJ-EST-2026-XXXXX | Proforma, tentative | No |
| **Invoice** | NJ-INV-2026-XXXXX | Final bill, B2C | No (composite) |
| **GST Invoice** | NJ-GST-2026-XXXXX | B2B with tax breakup | Yes |
| **E-GST Invoice** | NJ-EINV-2026-XXXXX | GST portal upload | Yes (JSON) |

### 2.2 Database Schema: `invoices`

```python
{
  "_id": ObjectId("..."),
  "id": "INV-2026-000456",

  # Invoice Type & Numbering
  "invoice_type": "gst_invoice",  # quotation, estimate, invoice, gst_invoice, egst_invoice
  "invoice_number": "NJ-GST-2026-000456",  # Full invoice number
  "invoice_series": "NJ",  # For April 1st reset
  "financial_year": "2026-27",  # April 2026 to March 2027

  # Dates
  "invoice_date": "2026-05-15",
  "due_date": "2026-05-15",  # Same day for retail
  "created_at": "2026-05-15T14:30:00Z",

  # Customer Details
  "customer_id": "CUST-001",
  "customer_name": "Rajesh Kumar",
  "customer_phone": "9876543210",
  "customer_address": {
    "street": "123 Main Road",
    "city": "Mumbai",
    "state": "Maharashtra",
    "pincode": "400001",
    "gstin": null  # For B2C: null, for B2B: "27ABCDE1234F1Z5"
  },

  # Items (Line Items)
  "items": [
    {
      "stock_item_id": "STK-2026-001234",
      "barcode": "8901234567890",
      "item_name": "22K Gold Necklace Set",
      "hsn_code": "71131900",
      "purity": "22K",
      "gross_weight": 15.550,
      "net_weight": 15.450,
      "stone_weight": 0.100,

      # Pricing (from stock, but can override)
      "gold_rate_per_gram": 7200.0,
      "gold_value": 111240.0,
      "making_charges": 8000.0,
      "stone_charges": 15000.0,
      "hallmark_charges": 350.0,
      "other_charges": 500.0,

      # GST Breakup (per item)
      "cgst_rate": 1.5,
      "cgst_amount": 2026.35,
      "sgst_rate": 1.5,
      "sgst_amount": 2026.35,
      "igst_rate": 0,  # For inter-state
      "igst_amount": 0,

      "item_total": 135090.0,
      "item_total_with_gst": 139142.70
    }
  ],

  # Totals
  "subtotal": 135090.0,  # Sum of item totals
  "total_gross_weight": 15.550,
  "total_net_weight": 15.450,
  "total_stone_weight": 0.100,

  # GST Totals
  "total_cgst": 2026.35,
  "total_sgst": 2026.35,
  "total_igst": 0,
  "total_gst": 4052.70,

  # Grand Total
  "grand_total": 139142.70,  # subtotal + gst

  # Payment
  "payment_status": "paid",  # paid, partial, unpaid
  "payment_method": "card",  # cash, upi, card, bank_transfer
  "paid_amount": 139142.70,
  "balance_amount": 0,

  # Old Gold Exchange (if applicable)
  "old_gold_accepted": false,
  "old_gold_details": null,

  # References
  "quotation_id": null,  # If converted from quotation
  "order_id": null,  # If linked to custom order

  # GST Portal Sync (for E-GST)
  "gst_portal_synced": false,
  "gst_irn": null,  # Invoice Reference Number
  "gst_ack_number": null,
  "gst_ack_date": null,

  # PDF & Print
  "pdf_url": "https://r2.flarelabs.org/invoices/INV-2026-000456.pdf",
  "print_count": 1,

  # Audit
  "created_by": "vraj",
  "created_at": "2026-05-15T14:30:00Z",
  "modified_by": null,
  "modified_at": null,

  # Soft Delete
  "deleted_at": null
}
```

### 2.3 Scan-to-Bill POS Workflow

**New Frontend Page:** `/pos` (mobile-optimized PWA)

```
┌─────────────────────────────────────────┐
│         NAVRANG POS - SCAN TO BILL       │
├─────────────────────────────────────────┤
│                                          │
│  [📷 SCAN BARCODE]                       │
│  ┌──────────────────────────────────┐   │
│  │  Camera View...                 │   │
│  │  (Auto-focus on barcode)        │   │
│  └──────────────────────────────────┘   │
│                                          │
│  OR                                      │
│  [🔍 SEARCH BY STOCK ID]                 │
│  ┌──────────────────────────────────┐   │
│  │ Enter Barcode/Stock ID:          │   │
│  │ [8901234567890            ]      │   │
│  └──────────────────────────────────┘   │
│                                          │
└─────────────────────────────────────────┘
```

**After Scan:**

```
┌─────────────────────────────────────────┐
│         ITEM FOUND                       │
├─────────────────────────────────────────┤
│                                          │
│  [📷 THUMBNAIL]                          │
│  22K Gold Necklace Set                   │
│  ID: STK-2026-001234                     │
│                                          │
│  Gross:  15.550 g                        │
│  Net:    15.450 g                        │
│  Stone:  0.100 g                         │
│  Purity: 22K                             │
│                                          │
│  Gold Value:  ₹1,11,240                  │
│  Making:       ₹8,000                    │
│  Stones:       ₹15,000                   │
│  Hallmark:     ₹350                      │
│  Other:        ₹500                      │
│  ─────────────────────                  │
│  Item Total:   ₹1,35,090                 │
│  + GST (3%):    ₹4,053                   │
│  = ₹1,39,143                             │
│                                          │
│  [ADD TO INVOICE] [CANCEL]               │
│                                          │
└─────────────────────────────────────────┘
```

**Invoice Summary (Multiple Items):**

```
┌─────────────────────────────────────────┐
│         INVOICE DRAFT                    │
├─────────────────────────────────────────┤
│                                          │
│  Customer: Rajesh Kumar                  │
│  Phone:    9876543210                    │
│                                          │
│  Items (3):                              │
│  1. 22K Necklace    ₹1,39,143            │
│  2. 22K Bangles    ₹85,000               │
│  3. 18K Pendant    ₹45,000               │
│                                          │
│  ─────────────────────────────           │
│  Subtotal:  ₹2,65,090                    │
│  GST (3%):  ₹7,953                       │
│  GRAND:     ₹2,73,043                    │
│                                          │
│  Payment: [💵 Cash] [📱 UPI] [💳 Card]    │
│                                          │
│  [CREATE QUOTE] [CREATE INVOICE]         │
│  [CREATE GST INVOICE] [SAVE AS DRAFT]    │
│                                          │
└─────────────────────────────────────────┘
```

### 2.4 Backend Endpoints

```python
# backend/app/routers/billing.py (NEW FILE)

@router.post("/billing/scan")
async def scan_barcode(
    barcode: str,
    current_user: dict = Depends(require_billing_access)
):
    """Lookup stock item by barcode for POS"""
    item = await db.stock_items.find_one({
        "barcode": barcode,
        "status": "in_stock"
    })

    if not item:
        raise HTTPException(404, "Item not found or not in stock")

    return {"success": True, "item": item}

@router.post("/billing/invoices", status_code=201)
async def create_invoice(
    invoice: InvoiceCreate,
    current_user: dict = Depends(require_billing_access)
):
    """Create new invoice (quotation/estimate/invoice/gst_invoice)"""

    # 1. Generate invoice number (NJ-XXX-2026-XXXXX)
    invoice_number = await generate_invoice_number(invoice.invoice_type)

    # 2. Validate all items are in stock
    for item in invoice.items:
        stock_item = await db.stock_items.find_one({"id": item.stock_item_id})
        if stock_item['status'] != 'in_stock':
            raise HTTPException(400, f"Item {item.stock_item_id} not in stock")

    # 3. Create invoice
    invoice_obj = Invoice(
        invoice_number=invoice_number,
        **invoice.dict()
    )

    # 4. Update stock items status → 'sold'
    for item in invoice.items:
        await db.stock_items.update_one(
            {"id": item.stock_item_id},
            {
                "$set": {
                    "status": "sold",
                    "last_invoice_id": invoice_obj.id,
                    "last_invoice_number": invoice_number,
                    "last_invoice_date": invoice_obj.invoice_date
                }
            }
        )

    # 5. Update inventory_balances counts
    for item in invoice.items:
        await db.inventory_balances.update_one(
            {"purity": item.purity},
            {
                "$inc": {
                    "in_stock_items": -1,
                    "sold_items": 1
                }
            }
        )

    # 6. Save invoice
    await db.invoices.insert_one(invoice_obj.dict())

    # 7. Generate PDF
    pdf_bytes = generate_invoice_pdf(invoice_obj.dict())
    pdf_url = upload_to_r2(pdf_bytes, f"invoices/{invoice_number}.pdf")
    await db.invoices.update_one(
        {"id": invoice_obj.id},
        {"$set": {"pdf_url": pdf_url}}
    )

    return {
        "success": True,
        "invoice": invoice_obj.dict(),
        "pdf_url": pdf_url
    }

@router.post("/billing/egst-sync/{invoice_id}")
async def sync_gst_portal(
    invoice_id: str,
    current_user: dict = Depends(require_admin)
):
    """Generate E-GST JSON for GST portal upload"""

    invoice = await db.invoices.find_one({"id": invoice_id})

    # Generate GST-compliant JSON
    egst_json = generate_egst_json(invoice)  # GST portal format

    # Mark as synced
    await db.invoices.update_one(
        {"id": invoice_id},
        {"$set": {"gst_portal_synced": True}}
    )

    return {
        "success": True,
        "egst_json": egst_json,
        "download_url": f"/api/billing/egst-download/{invoice_id}"
    }
```

---

## Phase 3: Stock Tally & Theft Detection

### 3.1 Monthly Stock Reconciliation

**New Frontend Page:** `/stock-tally`

```
┌─────────────────────────────────────────┐
│         STOCK TALLY - FEBRUARY 2026      │
├─────────────────────────────────────────┤
│                                          │
│  Select Month: [February 2026 ▼]         │
│                                          │
│  [START TALLY] - Scan all stock items    │
│                                          │
│  ┌──────────────────────────────────┐   │
│  │ TALLY PROGRESS                   │   │
│  │ ━━━━━━━━━━━━━━━━━━━━━━━━━━━ 85%  │   │
│  │ Scanned: 208 / 245 items         │   │
│  └──────────────────────────────────┘   │
│                                          │
│  SUMMARY:                                │
│  ┌──────────────────────────────────┐   │
│  │ 22K: Expected 150, Found 148 ✅  │   │
│  │ 18K: Expected 80, Found 80 ✅   │   │
│  │ 24K: Expected 15, Found 15 ✅   │   │
│  │                                  │   │
│  │ ⚠️ MISSING ITEMS: 2              │   │
│  │ • STK-2026-001234 (22K Ring)    │   │
│  │ • STK-2026-005678 (18K Pendant)  │   │
│  └──────────────────────────────────┘   │
│                                          │
│  [COMPLETE TALLY] [PRINT REPORT]         │
│                                          │
└─────────────────────────────────────────┘
```

### 3.2 Backend: Tally System

```python
# backend/app/routers/stock_tally.py (NEW FILE)

@router.post("/stock-tally/start", status_code=201)
async def start_tally(
    month: str,  # "2026-02"
    current_user: dict = Depends(require_admin)
):
    """Start new monthly stock tally"""

    # Get current expected stock
    current_stock = await db.stock_items.find({"status": "in_stock"}).to_list(None)

    tally = StockTally(
        id=f"TALLY-{month}",
        month=month,
        expected_items=len(current_stock),
        expected_by_purity=group_by_purity(current_stock),
        scanned_items=[],
        status="in_progress",
        started_by=current_user["username"],
        started_at=get_ist_now_isoformat()
    )

    await db.stock_tallies.insert_one(tally.dict())

    return {"success": True, "tally_id": tally.id}

@router.post("/stock-tally/{tally_id}/scan")
async def scan_item_tally(
    tally_id: str,
    barcode: str,
    current_user: dict = Depends(require_admin)
):
    """Scan item during tally process"""

    # Find item
    item = await db.stock_items.find_one({"barcode": barcode})

    # Add to tally
    await db.stock_tallies.update_one(
        {"id": tally_id},
        {
            "$push": {"scanned_items": {
                "stock_item_id": item["id"],
                "barcode": item["barcode"],
                "purity": item["purity"],
                "scanned_at": get_ist_now_isoformat()
            }}
        }
    )

    return {"success": True, "item": item}

@router.post("/stock-tally/{tally_id}/complete")
async def complete_tally(
    tally_id: str,
    current_user: dict = Depends(require_admin)
):
    """Complete tally and generate variance report"""

    tally = await db.stock_tallies.find_one({"id": tally_id})

    # Find missing items
    scanned_ids = [s["stock_item_id"] for s in tally["scanned_items"]]
    expected_items = await db.stock_items.find({"status": "in_stock"}).to_list(None)
    missing_items = [i for i in expected_items if i["id"] not in scanned_ids]

    # Generate variance report
    variance_report = {
        "tally_id": tally_id,
        "month": tally["month"],
        "expected_count": tally["expected_items"],
        "scanned_count": len(tally["scanned_items"]),
        "variance_count": len(missing_items),
        "variance_value": sum(i["total_amount"] for i in missing_items),
        "missing_items": missing_items,
        "variance_by_purity": group_by_purity(missing_items)
    }

    # Update tally
    await db.stock_tallies.update_one(
        {"id": tally_id},
        {
            "$set": {
                "status": "completed",
                "completed_at": get_ist_now_isoformat(),
                "variance_report": variance_report
            }
        }
    )

    # 🔔 ALERT: If variance > 0, send notification
    if len(missing_items) > 0:
        send_theft_alert(variance_report)

    return {
        "success": True,
        "variance_report": variance_report
    }
```

---

## Phase 4: Online Munim Migration

### 4.1 Export from Online Munim

**OM Export Format (Typical):**

```csv
ItemID,ItemName,Category,Purity,GrossWeight,NetWeight,StoneWeight,GoldRate,MakingCharges,StoneCharges,OtherCharges,TotalAmount,Barcode,ImageURL
OM001,22K Gold Necklace,Necklace,22K,15.550,15.450,0.100,7200,8000,15000,500,135090,8901234567890,https://om.com/img/OM001.jpg
```

### 4.2 Migration Script

```python
# backend/scripts/migrate_from_om.py (NEW SCRIPT)

async def migrate_online_munim(csv_file_path: str):
    """Import stock data from Online Munim CSV export"""

    # Read CSV
    import pandas as pd
    df = pd.read_csv(csv_file_path)

    migrated_count = 0
    errors = []

    for _, row in df.iterrows():
        try:
            # 1. Generate new Navrang IDs
            stock_id = f"STK-2026-{uuid.uuid4().hex[:6].upper()}"
            barcode = row["Barcode"] if row["Barcode"] else generate_barcode()

            # 2. Download image from OM (optional)
            image_url = None
            if row["ImageURL"]:
                image_url = download_and_migrate_image(row["ImageURL"], stock_id)

            # 3. Create stock item
            stock_item = {
                "id": stock_id,
                "barcode": barcode,
                "item_name": row["ItemName"],
                "category": map_category(row["Category"]),
                "purity": normalize_purity(row["Purity"]),
                "gross_weight_grams": float(row["GrossWeight"]),
                "net_weight_grams": float(row["NetWeight"]),
                "stone_weight_grams": float(row["StoneWeight"]),
                "gold_rate_per_gram": float(row["GoldRate"]),
                "gold_value": float(row["NetWeight"]) * float(row["GoldRate"]),
                "making_charges": float(row["MakingCharges"]),
                "stone_charges": float(row["StoneCharges"]),
                "other_charges": float(row["OtherCharges"]),
                "total_amount": float(row["TotalAmount"]),
                "image_url": image_url,
                "status": "in_stock",
                "supplier_batch": f"OM-MIGRATION-{datetime.now().date()}",
                "entry_date": get_ist_now_isoformat(),
                "entered_by": "system_migration"
            }

            # 4. Save to database
            await db.stock_items.insert_one(stock_item)
            migrated_count += 1

        except Exception as e:
            errors.append({
                "item_id": row.get("ItemID"),
                "error": str(e)
            })

    # Update inventory_balances
    await recalculate_inventory_balances()

    return {
        "migrated_count": migrated_count,
        "errors": errors,
        "status": "completed"
    }
```

---

## Phase 5: Implementation Timeline

| Week | Phase | Tasks | Deliverable |
|------|-------|-------|-------------|
| **Week 1-2** | **Stock Management** | - Database schema<br>- Barcode generation<br>- Stock entry UI | Stock items can be added with barcode labels |
| **Week 3-4** | **Migration** | - OM export format<br>- Migration script<br>- Import 10kg data | All OM stock in Navrang ERP |
| **Week 5-6** | **POS/Billing** | - Scan-to-bill UI<br>- Invoice generation<br>- GST invoice PDF | Retail billing functional |
| **Week 7** | **Testing** | - Test all invoice types<br>- Test barcode scanning<br>- Test stock deduction | System tested and verified |
| **Week 8** | **Stock Tally** | - Tally workflow<br>- Variance reporting<br>- Theft alerts | Monthly reconciliation ready |
| **April 1st** | **GO LIVE** | - New invoice series "NJ"<br>- Switch from OM to Navrang | Full production rollout |

---

## Module Map (What Gets Built)

### New Modules (Build Fresh):
```
backend/app/
├── models/
│   ├── stock_item.py (NEW)
│   ├── invoice.py (NEW)
│   ├── quotation.py (NEW)
│   └── stock_tally.py (NEW)
├── routers/
│   ├── stock_items.py (NEW)
│   ├── billing.py (NEW)
│   ├── stock_tally.py (NEW)
│   └── barcode.py (NEW)
└── services/
    ├── barcode_service.py (NEW)
    ├── invoice_pdf_generator.py (NEW)
    └── om_migration.py (NEW)

frontend/src/pages/
├── StockEntry.js (NEW)
├── StockList.js (NEW)
├── POS.js (NEW) - Scan to bill
├── InvoiceCreate.js (NEW)
├── InvoiceList.js (NEW)
└── StockTally.js (NEW)
```

### Existing Modules (Keep Unchanged):
```
✅ jewellery.py (Jewellery entry from suppliers)
✅ settlements.py (Supplier settlements)
✅ ledger.py (Supplier ledger)
✅ installments.py (Customer installments)
✅ approvals.py (Staff approval workflow)
✅ orders.py (Custom wedding orders - SEPARATE)
```

---

## API Endpoints Summary

### Stock Management
```
POST   /api/stock-items                    - Create stock item
GET    /api/stock-items                    - List all stock
GET    /api/stock-items/{id}               - Get single item
PUT    /api/stock-items/{id}               - Update item
GET    /api/stock/barcode/{barcode}        - Lookup by barcode
GET    /api/stock/barcode/generate/{id}    - Generate barcode label PDF
```

### Billing/POS
```
POST   /api/billing/scan                   - Scan barcode for POS
POST   /api/billing/invoices               - Create invoice
GET    /api/billing/invoices               - List invoices
GET    /api/billing/invoices/{id}          - Get invoice
PUT    /api/billing/invoices/{id}          - Update (draft only)
GET    /api/billing/invoices/{id}/pdf      - Download PDF
POST   /api/billing/egst-sync/{id}         - Generate E-GST JSON
```

### Stock Tally
```
POST   /api/stock-tally/start              - Start monthly tally
POST   /api/stock-tally/{id}/scan          - Scan item during tally
POST   /api/stock-tally/{id}/complete      - Complete tally & report
GET    /api/stock-tally/{id}/report        - Get variance report
```

---

## Security & Theft Prevention

### 1. Barcode-Based Tracking
- Every piece has unique barcode
- Scan → Sell → Deduct from stock
- No manual weight entry (prevents manipulation)

### 2. Monthly Tally
- Physical count vs system count
- Missing items flagged immediately
- Variance report with item details

### 3. Audit Trail
- Every stock change logged
- Every invoice linked to stock items
- User tracking on all transactions

### 4. Access Control
- Only admin can start tally
- Only authorized staff can create invoices
- All actions audit-logged

---

## Invoice Numbering Strategy

**Reset on April 1st, 2026:**

```
Financial Year 2026-27 (April 2026 - March 2027)

Quotations:    NJ-QT-2026-000001 to NJ-QT-2027-999999
Estimates:     NJ-EST-2026-000001 to NJ-EST-2027-999999
Invoices:      NJ-INV-2026-000001 to NJ-INV-2027-999999
GST Invoices:   NJ-GST-2026-000001 to NJ-GST-2027-999999
E-GST Invoices: NJ-EINV-2026-000001 to NJ-EINV-2027-999999
```

**Implementation:**

```python
async def generate_invoice_number(invoice_type: str) -> str:
    """Generate sequential invoice number for financial year"""

    today = datetime.now()
    if today.month >= 4:  # April onwards
        fy_start = today.year
        fy_end = today.year + 1
    else:  # Jan to March
        fy_start = today.year - 1
        fy_end = today.year

    financial_year = f"{fy_start}-{str(fy_end)[2:]}"

    # Get last invoice number
    prefix_map = {
        "quotation": "NJ-QT",
        "estimate": "NJ-EST",
        "invoice": "NJ-INV",
        "gst_invoice": "NJ-GST",
        "egst_invoice": "NJ-EINV"
    }

    prefix = prefix_map[invoice_type]

    # Find last invoice of this type & FY
    last_invoice = await db.invoices.find_one(
        {
            "invoice_type": invoice_type,
            "financial_year": financial_year
        },
        sort=[("invoice_number", -1)]
    )

    if last_invoice:
        last_num = int(last_invoice["invoice_number"].split("-")[-1])
        new_num = last_num + 1
    else:
        new_num = 1

    return f"{prefix}-{financial_year[:4]}-{new_num:06d}"
```

---

## Next Steps

1. ✅ **Review this plan** with Vraj
2. ✅ **Prioritize features** - What's most critical for April 1st?
3. ✅ **Set up development** - Create branch for billing module
4. ✅ **Get OM export** - Request CSV export from Online Munim
5. ✅ **Start with Stock schema** - Foundation for everything else

---

**Document prepared by:** Henry (PAI v3.0)
**For:** Vraj, Navrang Jewellers
**Date:** 2026-02-19
**Target:** Production go-live April 1st, 2026
