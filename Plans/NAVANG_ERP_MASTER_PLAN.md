# NAVRANG ERP - COMPLETE BUSINESS TRANSFORMATION PLAN
## "From Custom Orders to Full Retail Management - Your Way, Vraj"

**Date:** February 19, 2026
**For:** Vraj - Vyapari & B.Tech Student
**Target:** Full ERP Replacement by April 1st, 2026
**Financial Year:** 2026-27 (New "NJ" Invoice Series)

---

## 📊 YOUR BUSINESS - AS I UNDERSTAND IT NOW

### Business Profile:
- **10kg Ready Stock** (22K, 20K, 18K mix) - ~₹8+ crore value
- **15+ Suppliers** - Regular deliveries of ready jewellery
- **Custom Orders** - Separate from ready stock (wedding orders, karigar work)
- **All Payment Types:**
  - 100% upfront customers
  - 80-90% advance + balance in days/months
  - Regular customers: ₹10L purchase, ₹8L advance, ₹2L EMI @₹40K/month
  - **Old Gold Exchange** (hallmark testing or lab-tested)
- **Group-Based Customers** - Trust is everything, late billing happens
- **Multi-Device Setup:** 1 iMac + 1 MacBook + 5-6 mobile PWA

### Current Working Modules (Don't Touch These):
✅ **Jewellery Entry** - Add new jewellery from suppliers
✅ **Settlements** - Pay suppliers for jewellery received
✅ **Ledger** - Supplier accounts (fine payable vs cash paid)
✅ **Customer Installments** - EMI tracking, payment schedules
✅ **Customer Debits** - Pending bills management
✅ **Gold Rates** - Daily rate entry (24K, 22K, 20K, 18K, 14K)
✅ **Approvals** - Staff entries need your approval before going live
✅ **Suppliers** - 15+ supplier master data
✅ **R2 Storage** - All images in Cloudflare

### What's Missing (Your Pain Points):
❌ **Stock Management** - No barcode system, manual tally
❌ **Billing/POS** - No scan-to-bill, manual invoice creation
❌ **GST Invoicing** - No GST breakup, no E-GST JSON
❌ **Order Module** - Exists but wrong for retail (built for custom production)
❌ **Customer 360°** - Weak customer history, preferences
❌ **Theft Prevention** - No real-time stock monitoring

### Online Munim - What Works & What Doesn't:
✅ **Stock Add & Tally** - Good UI, you like this
✅ **Inventory Management** - Great for tracking stock
❌ **Billing** - Hard to use, not scan-based
❌ **Orders** - Complicated, not practical
❌ **GST** - Manual, painful
❌ **Customer Management** - Weak

---

## 🎯 THE MASTER PLAN - 8 PHASES TO FULL ERP

```
┌─────────────────────────────────────────────────────────────────┐
│           NAVRANG ERP - VRAJ'S BUSINESS FLOW                    │
├─────────────────────────────────────────────────────────────────┤
│                                                                   │
│  SUPPLIERS → JEWELLERY ENTRY → [SETTLEMENTS + LEDGER] ✅        │
│                                              (CURRENT - WORKING) │
│                                                                   │
│  STOCK → [BARCODE PRINT] → SHOWROOM/VAULT                        │
│          ↓                                                         │
│  CUSTOMER → SCAN → [BILLING POS] → INVOICE/GST → PAYMENT        │
│                            ↓                                      │
│                    [STOCK DEDUCTED]                               │
│                                                                   │
│  OLD GOLD → [TESTING] → VALUATION → PAYMENT ADJUSTMENT         │
│                                                                   │
│  MONTH END → [STOCK TALLY] → VARIANCE REPORT → THEFT ALERT      │
│                                                                   │
└─────────────────────────────────────────────────────────────────┘
```

---

## 📋 PHASE 1: STOCK MANAGEMENT (Foundation)
**Timeline:** Week 1-2 | **Priority:** CRITICAL (Everything else depends on this)

### 1.1 What We're Building

```
┌─────────────────────────────────────────────────────────────────┐
│              STOCK ITEM - SINGLE PIECE TRACKING                   │
├─────────────────────────────────────────────────────────────────┤
│  ID: STK-2026-001234                                             │
│  Barcode: 8901234567890 (EAN-13)                                 │
│                                                                   │
│  Item: 22K Gold Necklace Set with Ruby Stones                   │
│  Category: Necklace Set                                          │
│  Purity: 22K (916)                                               │
│                                                                   │
│  Gross Weight: 15.550 g                                         │
│  Net Weight: 15.450 g (stoneless)                               │
│  Stone Weight: 0.100 g                                           │
│  Touch: 916                                                      │
│                                                                   │
│  Pricing (Locked at Entry):                                     │
│  Gold Rate: ₹7,200/gm                                            │
│  Gold Value: ₹1,11,240                                           │
│  Making: ₹8,000                                                  │
│  Stones: ₹15,000                                                 │
│  Hallmark: ₹350                                                  │
│  Other: ₹500                                                     │
│  ─────────────────────                                         │
│  Total: ₹1,35,090                                                │
│  + GST (3%): ₹4,053                                              │
│  Customer Price: ₹1,39,143                                       │
│                                                                   │
│  Image: [Jewellery Photo]                                        │
│  Location: Showroom / Vault                                     │
│  Status: In Stock                                               │
│  Entry Date: 2026-04-01                                          │
│  Supplier: Shree Krishna Jewellers (BATCH-OM-2026-04-01)        │
└─────────────────────────────────────────────────────────────────┘
```

### 1.2 Database Schema

```python
# backend/app/models/stock_item.py (NEW)

class StockItem(BaseModel):
    """Individual jewellery piece with barcode tracking"""

    # Identity
    id: str = "STK-2026-001234"
    barcode: str = "8901234567890"  # EAN-13 format

    # Basic Info
    item_name: str
    category: str  # Necklace, Ring, Bangles, etc.
    subcategory: str | None = None  # Wedding, Daily Wear, etc.

    # Gold Details (YOUR WAY - Gujarati Jeweller Style)
    purity: str  # "22K", "18K", "20K"
    touch: str = "916"  # 916, 833, 750, etc.
    gross_weight_grams: float  # Total weight
    net_weight_grams: float  # Stoneless weight (YOUR "STONELESS")
    stone_weight_grams: float = 0  # Stone weight (deducted)
    melting_ghat_grams: float = 0  # YOUR "GHAT" (melting loss)

    # Pricing (LOCKED at stock entry - like you do now)
    gold_rate_per_gram: float  # Locked rate
    gold_value: float  # net_weight × rate
    making_charges: float
    making_charge_type: str = "per_gram"  # per_gram or fixed
    stone_charges: float = 0
    hallmark_charges: float = 0
    other_charges: float = 0
    other_charges_description: str | None = None

    # Calculated Totals
    total_amount: float  # Sum of all above
    gst_rate: float = 3.0  # Jewellery GST
    gst_amount: float = 0  # Calculated
    customer_price: float  # With GST (for billing)

    # Images
    image_urls: list[str] = []  # Multiple angles
    thumbnail_url: str | None = None

    # Status & Location
    status: str = "in_stock"  # in_stock, sold, reserved, with_karigar, returned
    location: str = "showroom_1"  # showroom, vault, karigar
    shelf_number: str | None = None  # YOUR display location

    # Customer Link (When Sold)
    last_invoice_id: str | None = None
    last_invoice_date: str | None = None
    last_customer_id: str | None = None

    # Supplier Tracking (For OM Migration)
    supplier_id: str | None = None
    supplier_batch: str = "BATCH-OM-2026-04-01"

    # GST Compliance
    hsn_code: str = "71131900"  # Jewellery HSN

    # Audit
    entry_date: str
    entered_by: str
    notes: str | None = None

    class Config:
        extra = "ignore"
```

### 1.3 Stock Entry Screen (Your Way)

```
┌─────────────────────────────────────────────────────────────────┐
│         ADD STOCK ITEM - NAVRANG JEWELLERS                       │
├─────────────────────────────────────────────────────────────────┤
│                                                                   │
│  [📷 CAMERA] - Take jewellery photo (auto-compress)              │
│                                                                   │
│  Item Details:                                                    │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ Item Name: [22K Gold Necklace Set with Ruby________]    │  │
│  │ Category:  [Necklace Set ▼]                               │  │
│  │ Subcategory: [Wedding Collection ▼]                       │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                   │
│  Gold Details (YOUR TRADITION):                                   │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ Purity:    [22K ▼]  Touch: [916________]                 │  │
│  │                                                           │  │
│  │ Gross:     [15.550_____] g                              │  │
│  │ Net:       [15.450_____] g  (Stoneless)                 │  │
│  │ Stone:     [0.100_____] g                               │  │
│  │ Ghat:      [0.000_____] g  (Melting Loss)               │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                   │
│  Today's Gold Rate: ₹7,200/gm (22K) - Ahmedabad Market         │
│                                                                   │
│  Charges:                                                        │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ Gold Value:  15.450g × ₹7,200 = ₹1,11,240              │  │
│  │ Making:      [8000____] (per gm) / [fixed____]          │  │
│  │ Stones:      [15000___]                                 │  │
│  │ Hallmark:    [350_____]                                  │  │
│  │ Other:       [500_____]  [Description____________]      │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                   │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ Total:           ₹1,35,090                               │  │
│  │ + GST (3%):      ₹4,053                                  │  │
│  │ = Customer Price: ₹1,39,143                              │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                   │
│  Location: [Showroom ▼]  Shelf: [A-15________]               │
│                                                                   │
│  [GENERATE BARCODE] [SAVE TO STOCK]                             │
│                                                                   │
└─────────────────────────────────────────────────────────────────┘
```

### 1.4 Barcode Label Print

```
┌────────────────────────────┐
│  NAVRANG JEWELLERS          │
│  22K Gold Necklace Set      │
│  ┌──────────────────┐       │
│  │ ═══║║║║║║║║║║║═ │       │
│  │ 8901234567890    │       │
│  └──────────────────┘       │
│  15.450g | 22K | ₹1.39L     │
│  ID: STK-2026-001234        │
└────────────────────────────┘
     2.5" × 1.5" label
```

**Implementation:**
- Python library: `python-barcode` (Code128) + `qrcode` + `reportlab` (PDF)
- Print to thermal printer (2.5" × 1.5" labels)
- Stick to EACH jewellery piece
- Scan with mobile PWA (your 5-6 devices)

---

## 📱 PHASE 2: BARCODE & SCAN SYSTEM
**Timeline:** Week 2-3 | **Priority:** CRITICAL

### 2.1 Barcode Generation

**Library Setup:**
```python
# backend/app/services/barcode_service.py (NEW)

import barcode
from barcode.writer import ImageWriter
import qrcode
from reportlab.pdfgen import canvas
from reportlab.lib.units import mm
from io import BytesIO

def generate_barcode_image(code: str) -> bytes:
    """Generate Code128 barcode image"""
    rv = BytesIO()
    Code128(code, writer=ImageWriter()).write(rv)
    return rv.getvalue()

def generate_barcode_pdf(stock_item: dict) -> bytes:
    """Generate 2.5\" × 1.5\" barcode label PDF"""
    buffer = BytesIO()
    p = canvas.Canvas(buffer, pagesize=(63.5*mm, 38.1*mm))

    # Header
    p.setFont("Helvetica-Bold", 8)
    p.drawString(5*mm, 35*mm, "NAVRANG JEWELLERS")

    # Item name (truncated)
    p.setFont("Helvetica", 6)
    name = stock_item['item_name'][:30]
    p.drawString(5*mm, 32*mm, name)

    # Barcode
    barcode_img = generate_barcode_image(stock_item['barcode'])
    p.drawImage(barcode_img, 5*mm, 20*mm, width=50*mm, height=10*mm)

    # Details
    p.drawString(5*mm, 15*mm, f"{stock_item['purity']} | {stock_item['net_weight_grams']}g | ₹{stock_item['customer_price']/1000:.1f}L")
    p.drawString(5*mm, 12*mm, f"ID: {stock_item['id']}")

    p.save()
    return buffer.getvalue()
```

### 2.2 Mobile PWA Scanner

```
┌─────────────────────────────────────────────────────────────────┐
│         NAVRANG POS - SCAN TO BILL                               │
├─────────────────────────────────────────────────────────────────┤
│                                                                   │
│  [📷 SCAN BARCODE]                                               │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │                                                           │  │
│  │            [Camera View - Auto Focus]                     │  │
│  │                                                           │  │
│  │           Point at barcode...                              │  │
│  │                                                           │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                   │
│  OR                                                              │
│  [🔍 MANUAL SEARCH] - Enter Stock ID/Barcode                     │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ STK-2026-001234 or 8901234567890_______________________    │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                   │
└─────────────────────────────────────────────────────────────────┘
```

**After Scan:**

```
┌─────────────────────────────────────────────────────────────────┐
│         ITEM FOUND - ADD TO BILL?                                │
├─────────────────────────────────────────────────────────────────┤
│                                                                   │
│  [📷 IMAGE]                                                       │
│                                                                   │
│  22K Gold Necklace Set with Ruby Stones                          │
│  ID: STK-2026-001234 | Barcode: 8901234567890                      │
│                                                                   │
│  Gross:  15.550 g                                                │
│  Net:    15.450 g (stoneless)                                    │
│  Stone:  0.100 g                                                 │
│  Touch:  916 (22K)                                               │
│                                                                   │
│  Gold Value:  ₹1,11,240                                          │
│  Making:       ₹8,000                                            │
│  Stones:       ₹15,000                                           │
│  Hallmark:     ₹350                                              │
│  Other:        ₹500                                              │
│  ────────────────────────────                                   │
│  Item Total:    ₹1,35,090                                        │
│  + GST (3%):     ₹4,053                                           │
│  = Customer Price: ₹1,39,143                                      │
│                                                                   │
│  Location: Showroom - Shelf A-15                                  │
│                                                                   │
│  [➕ ADD TO INVOICE] [✓ CORRECT] [✗ WRONG ITEM]                 │
│                                                                   │
└─────────────────────────────────────────────────────────────────┘
```

---

## 💳 PHASE 3: BILLING & POS SYSTEM
**Timeline:** Week 3-5 | **Priority:** CRITICAL (Your Biggest Pain)

### 3.1 The "Navrang POS" Workflow

**Scenario 1: Customer Buys Ready Jewellery (Most Common)**

```
STEP 1: Customer selects items in showroom
         ↓
STEP 2: Staff scans with mobile PWA (5 devices)
         ↓
STEP 3: Items added to bill cart
         ↓
STEP 4: Customer comes to counter (iMac/MacBook)
         ↓
STEP 5: Select customer, apply old gold if any
         ↓
STEP 6: Choose invoice type (Quotation/GST/Regular)
         ↓
STEP 7: Payment (Cash/UPI/Card/Old Gold)
         ↓
STEP 8: Print invoice + SMS to customer
         ↓
STEP 9: Stock automatically deducted
```

**Scenario 2: Regular Customer (EMI Basis)**

```
STEP 1: Customer selection (same as above)
         ↓
STEP 2: Scan items to bill cart
         ↓
STEP 3: Select existing customer (auto-fill history)
         ↓
STEP 4: Payment terms: ₹8L advance, ₹2L in EMI
         ↓
STEP 5: Create installment plan automatically
         ↓
STEP 6: Print invoice + EMI schedule
         ↓
STEP 7: Stock deducted, payment tracking starts
```

**Scenario 3: Old Gold Exchange (YOUR TESTING PROCESS)**

```
STEP 1: Customer brings old gold
         ↓
STEP 2: Check for hallmark (916/833/750 etc.)
         ↓
STEP 3A: Has HALLMARK → Weigh immediately
    STEP 3B: NO hallmark → Send to lab
         ↓
STEP 4: Calculate YOUR WAY:
    Gross weight - Melting ghat - Stone deduction
    = Net weight × Purity % = Pure gold weight
    Pure gold × 24K rate = Value
         ↓
STEP 5: Add to bill as "Old Gold Exchange"
         ↓
STEP 6: Adjust final payment (New amount - Old gold value)
```

### 3.2 Invoice Types (Your NJ Series)

| Type | Prefix | Use Case | Example |
|------|--------|----------|---------|
| **Quotation** | NJ-QT-2026-000001 | Price quote, not final, no GST | Customer asking price, tentative |
| **Estimate** | NJ-EST-2026-000001 | Proforma, ready to bill, no GST | Customer confirmed, will collect soon |
| **Invoice** | NJ-INV-2026-000001 | Final sale, B2C, composite GST | Regular customer sale |
| **GST Invoice** | NJ-GST-2026-000001 | B2B sale with GST breakup | Business customer, needs GST |
| **E-GST Invoice** | NJ-EINV-2026-000001 | GST portal upload | GST portal filing |

### 3.3 Billing Screen (Desktop - iMac/MacBook)

```
┌─────────────────────────────────────────────────────────────────┐
│         NAVRANG POS - CREATE INVOICE                             │
├─────────────────────────────────────────────────────────────────┤
│                                                                   │
│  Customer: [🔍 Select Customer_______________] [➕ New Customer]│
│           Rajesh Kumar | 9876543210 | Regular since 2023         │
│                                                                   │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ SCANNED ITEMS (3)                     Total: ₹3,89,250    │  │
│  │ ┌─────────────────────────────────────────────────────┐ │  │
│  │ │ 1. 22K Gold Necklace Set (Ruby)        ₹1,39,143  [×]│ │  │
│  │ │    STK-2026-001234 | 15.450g | 916 Touch          │  │  │
│  │ │                                                     │  │  │
│  │ │ 2. 22K Gold Bangles (Set of 4)          ₹85,000   [×]│ │  │
│  │ │    STK-2026-001235 | 25.000g | 916 Touch          │  │  │
│  │ │                                                     │  │  │
│  │ │ 3. 18K Diamond Pendant                 ₹1,65,107  [×]│ │  │
│  │ │    STK-2026-001236 | 8.500g | 750 Touch          │  │  │
│  │ └─────────────────────────────────────────────────────┘ │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                   │
│  [📷 SCAN MORE ITEMS]                                            │
│                                                                   │
│  PAYMENT & OLD GOLD:                                              │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ Old Gold Exchange:                     [ADD OLD GOLD ▼]     │  │
│  │ Gross: 5.000g | Purity: 22K (Hallmark)                     │  │
│  │ Net: 4.850g | Value: ₹2,32,000 @ ₹7,200/gm (24K)           │  │
│  │                                             Value: ₹2,32,000│  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                   │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ Subtotal:                    ₹3,89,250                      │  │
│  │ + GST (3%):                    ₹11,678                      │  │
│  │ - Old Gold Exchange:           -₹2,32,000                  │  │
│  │ ─────────────────────────────────────────────               │  │
│  │ NET PAYABLE:                  ₹1,68,928                     │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                   │
│  Payment: [💵 Cash] [📱 UPI] [💳 Card] [💳 Bank Transfer]       │
│  Paying: ₹1,68,928 | Balance: ₹0                               │
│                                                                   │
│  Invoice Type: [GST Invoice ▼]  FY: 2026-27                    │
│                                                                   │
│  [💾 SAVE AS DRAFT] [✓ CREATE INVOICE & PRINT]                 │
│                                                                   │
└─────────────────────────────────────────────────────────────────┘
```

### 3.4 Old Gold Valuation System (YOUR WAY)

```
┌─────────────────────────────────────────────────────────────────┐
│         OLD GOLD EXCHANGE - VALUATION                            │
├─────────────────────────────────────────────────────────────────┤
│                                                                   │
│  Customer: [Rajesh Kumar_______________] Mobile: 9876543210      │
│                                                                   │
│  Item: 2gm Ring (No Hallmark)                                    │
│                                                                   │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ TESTING METHOD                                              │  │
│  │ ○ Has Hallmark (Quick Test)                                │  │
│  │ ● Lab Tested (Purity Certificate)                          │  │
│  │                                                           │  │
│  │ Lab Report: 72% Pure Gold                                  │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                   │
│  Weight Calculations:                                            │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ Gross Weight:        2.000 g                               │  │
│  │ - Melting Ghat:     0.150 g                               │  │
│  │ - Stone/Mel:        0.100 g                               │  │
│  │ = Net Weight:        1.750 g                               │  │
│  │                                                           │  │
│  │ Lab Purity:         72%                                    │  │
│  │ Pure Gold:          1.260 g (1.750 × 72%)               │  │
│  │                                                           │  │
│  │ 24K Rate Today:     ₹15,600/gm                            │  │
│  │ = Value:            ₹19,656                               │  │
│  │                                                           │  │
│  │ Rounding:           ₹19,700 (YOUR ₹44 round-up)            │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                   │
│  [📷 UPLOAD LAB REPORT] [✓ ADD TO INVOICE]                       │
│                                                                   │
└─────────────────────────────────────────────────────────────────┘
```

### 3.5 Invoice PDF Generation

**All Invoice Types - Professional GST Format:**

```
┌─────────────────────────────────────────────────────────────────┐
│                                                                 │
│     NAVRANG JEWELLERS                                            │
│     [Your Address]                                              │
│     GSTIN: 24ABCDE1234F1Z5                                      │
│                                                                 │
│  ─────────────────────────────────────────────────────────────  │
│                                                                 │
│  TAX INVOICE                                                    │
│                                                                 │
│  Invoice No: NJ-GST-2026-000456                                 │
│  Date: 15/05/2026                                              │
│                                                                 │
│  Bill To:                                                       │
│  Rajesh Kumar                                                  │
│  123, Main Road                                                │
│  Mumbai - 400001                                              │
│  GSTIN: [For B2B only, blank for B2C]                          │
│                                                                 │
│  ┌──────────────────────────────────────────────────────────┐  │
│  │ Item             | HSN      | Qty  | Rate    | Amount    │  │
│  ├──────────────────────────────────────────────────────────┤  │
│  │ 22K Necklace Set| 71131900 | 1    | ₹139143 | ₹1,39,143│  │
│  │  (15.450g, 916) │          |      |         |          │  │
│  ├──────────────────────────────────────────────────────────┤  │
│  │ 22K Bangles     | 71131900 | 1    | ₹85000  | ₹85,000  │  │
│  │  (25.000g, 916) │          |      |         |          │  │
│  ├──────────────────────────────────────────────────────────┤  │
│  │ 18K Diamond Pend| 71131900 | 1    | ₹165107 | ₹1,65,107│  │
│  │  (8.500g, 750)  │          |      |         |          │  │
│  └──────────────────────────────────────────────────────────┘  │
│                                                                 │
│  Total                               ₹3,89,250                │
│                                                                 │
│  CGST (1.5%)                         ₹5,839                   │
│  SGST (1.5%)                         ₹5,839                   │
│                                                                 │
│  Round off                           -₹7                      │
│                                                                 │
│  Grand Total                         ₹3,95,421                │
│                                                                 │
│  Amount in Words:                                                 │
│  Three Lakhs Ninety Five Thousand Four Hundred Twenty One Only  │
│                                                                 │
│  OLD GOLD EXCHANGE (Adjusted):                                  │
│  Less: Old Gold (22K Hallmark, 4.850g)   -₹2,32,000             │
│                                                                 │
│  NET PAYABLE                         ₹1,63,421                │
│                                                                 │
│  Payment: Cash                                                    │
│                                                                 │
│  ┌──────────────────────────────────────────────────────────┐  │
│  │ BANK DETAILS                                               │  │
│  │ Bank: [Your Bank]                                         │  │
│  │ A/C: [Your Account Number]                                 │  │
│  │ IFSC: [Your IFSC]                                         │  │
│  └──────────────────────────────────────────────────────────┘  │
│                                                                 │
│  Terms:                                                          │
│  1. Goods once sold will not be taken back                     │
│  2. Subject to Ahmedabad jurisdiction                           │
│  3. GST extra as applicable                                     │
│                                                                 │
│  For NAVRANG JEWELLERS          [Your Signature]               │
│                                                                 │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

---

## 🔄 PHASE 4: OLD GOLD EXCHANGE SYSTEM
**Timeline:** Week 5-6 | **Priority:** HIGH (Common in your business)

### 4.1 Old Gold Database Schema

```python
# backend/app/models/old_gold.py (NEW)

class OldGoldTransaction(BaseModel):
    """Old gold received from customer in exchange"""

    id: str = "OLDG-2026-001234"
    invoice_id: str  # Linked to sale invoice

    # Customer
    customer_id: str
    customer_name: str

    # Item Details (What customer gave)
    item_description: str  # "2gm Ring", "22K Necklace Set", etc.
    gross_weight_grams: float
    melting_ghat_grams: float = 0  # YOUR "GHAT"
    stone_weight_grams: float = 0  # Stones/Moti/Mino deducted
    net_weight_grams: float  # After deductions

    # Testing Method
    testing_method: str  # "hallmark", "lab_tested", "estimated"
    hallmark_purity: str | None = None  # "916", "833", "750" etc.
    lab_purity_percent: float | None = None  # 72.5, 91.6, etc.
    lab_report_number: str | None = None
    lab_report_date: str | None = None

    # Valuation (YOUR CALCULATION METHOD)
    purity_percent: float  # 72.0 for lab tested, 91.6 for 22K hallmark
    pure_gold_weight_grams: float  # net_weight × purity_percent
    valuation_rate_per_gram: float  # 24K rate (always use 24K for valuation)
    pure_gold_value: float  # pure_gold_weight × valuation_rate

    # Adjustment
    adjustment_amount: float = 0  # YOUR round-up (₹44 in example)
    final_value: float  # What customer gets

    # Status
    status: str = "accepted"  # accepted, rejected, sent_to_lab

    # Audit
    tested_by: str  # Staff name
    created_at: str

    class Config:
        extra = "ignore"
```

### 4.2 Old Gold Testing Workflow

```
┌─────────────────────────────────────────────────────────────────┐
│         OLD GOLD TESTING - VALUATION                            │
├─────────────────────────────────────────────────────────────────┤
│                                                                   │
│  Customer: [Select Customer_________________]                    │
│                                                                   │
│  Step 1: Describe Item                                           │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ Item: [2gm Gold Ring_______________]                       │  │
│  │ Gross Weight: [2.000_____] g                               │  │
│  │                                                           │  │
│  │ Testing Method:                                            │  │
│  │ ○ Has Hallmark (916/833/750 etc.)                         │  │
│  │ ● Lab Tested (Has Certificate)                             │  │
│  │ ○ Estimated (No testing available)                         │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                   │
│  Step 2: Hallmark Details (if applicable)                        │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ Hallmark: [916 ▼]                                         │  │
│  │ Purity:  91.6% (22K)                                      │  │
│  │                                                           │  │
│  │ [✓ VERIFIED & LOCKED]                                      │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                   │
│  Step 3: Lab Certificate (if applicable)                         │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ Lab Report: [UPLOAD/PASTE CERTIFICATE]                     │  │
│  │ Certificate No: [LAB-2026-001234________]                   │  │
│  │ Date: [15/05/2026________]                                 │  │
│  │                                                           │  │
│  │ Purity: [72.0_____] %                                     │  │
│  │                                                           │  │
│  │ [✓ VERIFIED & LOCKED]                                      │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                   │
│  Step 4: Deductions (YOUR WAY)                                   │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ Gross Weight:        2.000 g                               │  │
│  │ - Melting Ghat:     [0.150_____] g                       │  │
│  │ - Stone/Melting:    [0.100_____] g                       │  │
│  │ = Net Weight:        1.750 g                               │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                   │
│  Step 5: Pure Gold Calculation                                   │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ Net Weight:         1.750 g                               │  │
│  │ Purity %:          72.0 %                                 │  │
│  │ = Pure Gold:        1.260 g (1.750 × 0.72)               │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                   │
│  Step 6: Valuation (Always 24K Rate)                            │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ Today's 24K Rate:   ₹15,600/gm                            │  │
│  │ Pure Gold:          1.260 g                               │  │
│  │ = Base Value:       ₹19,656                               │  │
│  │                                                           │  │
│  │ Round-up:           [₹44_____] (YOUR adjustment)           │  │
│  │ = Final Value:       ₹19,700                              │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                   │
│  [📷 UPLOAD ITEM PHOTO] [📄 UPLOAD LAB REPORT]                  │
│  [✓ ADD TO INVOICE] [💾 SAVE AS DRAFT]                           │
│                                                                   │
└─────────────────────────────────────────────────────────────────┘
```

---

## 👥 PHASE 5: CUSTOMER 360° SYSTEM
**Timeline:** Week 6-7 | **Priority:** MEDIUM (Important but not urgent)

### 5.1 Customer History & Preferences

```
┌─────────────────────────────────────────────────────────────────┐
│         CUSTOMER PROFILE - RAJESH KUMAR                          │
├─────────────────────────────────────────────────────────────────┤
│                                                                   │
│  [📷 PHOTO]  Rajesh Kumar  |  ⭐ Regular Customer (VIP)          │
│             9876543210                                          │
│             rajesh@example.com                                   │
│             123, Main Road, Mumbai - 400001                      │
│             GSTIN: (if available)                                │
│                                                                   │
│  📊 CUSTOMER SUMMARY:                                            │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ Total Purchases:    ₹45,89,250                            │  │
│  │ Total Invoices:      23                                    │  │
│  │ First Purchase:     March 2023                             │  │
│  │ Last Purchase:      2 days ago                             │  │
│  │ Pending Balance:    ₹0                                    │  │
│  │ Active EMIs:        2 (₹85,000 remaining)                 │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                   │
│  💰 PAYMENT PREFERENCES:                                          │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ Preferred Method:  UPI (65%), Card (30%), Cash (5%)        │  │
│  │ Average Order:     ₹1,99,000                              │  │
│  │ Payment Pattern:    80% advance, settles balance in 30d   │  │
│  │ Credit Score:       ★★★★★ (Excellent - Always pays on time)│  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                   │
│  🎁 PREFERENCES (LEARNED FROM HISTORY):                             │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ Favourite Items:                                            │  │
│  │ • 22K Necklace Sets (5 purchased)                          │  │
│  │ • Diamond Pendants (3 purchased)                            │  │
│  │ • Antique Bangles (2 purchased)                             │  │
│  │                                                           │  │
│  │ Preferred Purity: 22K (90% purchases)                       │  │
│  │ Preferred Making: Traditional Gujarati designs             │  │
│  │ Stone Preference: Ruby, Emerald (Diamond rarely)            │  │
│  │                                                           │  │
│  │ Gift Giving:                                                 │  │
│  │ • Wife's Birthday: October (buys necklace)                 │  │
│  │ • Wedding Anniversary: March (buys bangles)                │  │
│  │ • Diwali: Always purchases 1 week before                     │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                   │
│  📜 RECENT INVOICES:                                             │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ NJ-GST-2026-000456 | May 15, 2026 | ₹3,95,421 | PAID       │  │
│  │ NJ-GST-2026-000389 | Apr 28, 2026 | ₹1,85,000 | PAID       │  │
│  │ NJ-INV-2026-000298 | Mar 15, 2026 | ₹2,45,000 | EMI Active │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                   │
│  📊 ACTIVE EMIs:                                                 │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ Plan #EMI-2026-0045                                        │  │
│  │ Total: ₹2,00,000 | Paid: ₹1,60,000 | Remaining: ₹40,000     │  │
│  │ Monthly: ₹40,000 | Next Due: June 15, 2026                  │  │
│  │ [VIEW SCHEDULE] [RECORD PAYMENT]                            │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                   │
│  [✓ EDIT CUSTOMER] [📱 SEND SMS] [📧 CREATE QUOTATION]             │
│  [📊 VIEW ANALYTICS] [📜 FULL HISTORY]                            │
│                                                                   │
└─────────────────────────────────────────────────────────────────┘
```

### 5.2 Customer Database Enhancement

```python
# backend/app/models/customer.py (ENHANCED)

class Customer(BaseModel):
    """Enhanced customer model with 360° view"""

    id: str = "CUST-2026-001234"

    # Basic Info
    name: str
    contact: str
    email: str | None = None
    address: str | None = None
    city: str | None = None
    state: str | None = None
    pincode: str | None = None
    gstin: str | None = None  # For B2B customers

    # NEW: Customer Intelligence
    customer_type: str = "regular"  # vip, regular, occasional, new
    credit_score: str = "A"  # A+, A, B, C based on payment history
    preferred_payment_method: str = "upi"  # Learned from history
    average_order_value: float = 0
    total_purchases: float = 0
    first_purchase_date: str | None = None
    last_purchase_date: str | None = None

    # NEW: Preferences (Learned)
    favourite_categories: list[str] = []  # ["necklace", "bangles"]
    preferred_purity: str | None = None  # "22K" (90% buys this)
    preferred_making_style: str | None = None  # "traditional", "modern", "antique"
    stone_preferences: list[str] = []  # ["ruby", "emerald"]

    # NEW: Important Dates (For reminders)
    birthday: str | None = None
    anniversary: str | None = None
    diwali_reminder: bool = True  # Remind before Diwali every year

    # NEW: Family & Relations (Group-based customers)
    family_members: list[str] = []  # Other family IDs
    referred_by: str | None = None  # Who referred them

    # GST & Compliance
    pan_number: str | None = None
    aadhar_number: str | None = None  # For high-value purchases

    # Audit
    created_at: str
    updated_at: str | None = None
    deleted_at: str | None = None

    class Config:
        extra = "ignore"
```

---

## 🔍 PHASE 6: STOCK TALLY & THEFT PREVENTION
**Timeline:** Week 7 | **Priority:** HIGH (₹8+ crore at stake)

### 6.1 Monthly Tally Workflow

```
┌─────────────────────────────────────────────────────────────────┐
│         STOCK TALLY - FEBRUARY 2026                              │
├─────────────────────────────────────────────────────────────────┤
│                                                                   │
│  Select Month: [February 2026 ▼]                                 │
│                                                                   │
│  Expected Stock: 245 items across all purities                   │
│                                                                   │
│  [📱 START TALLY - SCAN ALL ITEMS]                                 │
│                                                                   │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ TALLY PROGRESS                                             │  │
│  │ ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ 78%              │  │
│  │                                                           │  │
│  │ Scanned: 191 / 245 items                                   │  │
│  │ Remaining: 54 items                                         │  │
│  │                                                           │  │
│  │ By Purity:                                                │  │
│  │ 22K: ████████████████████ 145/150                         │  │
│  │ 18K: ████████████░░░░░░  28/35                           │  │
│  │ 20K: ██████████████░░░░░  18/20                           │  │
│  │                                                           │  │
│  │ By Location:                                              │  │
│  │ Showroom: ████████████████░░ 158/165                      │  │
│  │ Vault:    ████████████░░░░░   33/80                       │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                   │
│  SCAN ITEMS:                                                     │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ [📷 SCAN BARCODE] OR                                       │  │
│  │ [🔍 ENTER BARCODE MANUALLY]                                │  │
│  │                                                           │  │
│  │ Last Scanned: STK-2026-001234 (22K Necklace)              │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                   │
│  [✓ COMPLETE TALLY] [💾 SAVE PROGRESS] [📊 VIEW REPORT]           │
│                                                                   │
└─────────────────────────────────────────────────────────────────┘
```

### 6.2 Tally Report & Variance Analysis

```
┌─────────────────────────────────────────────────────────────────┐
│         TALLY REPORT - FEBRUARY 2026                              │
├─────────────────────────────────────────────────────────────────┤
│                                                                   │
│  Tally Date: February 28, 2026                                    │
│  Tally By: Vraj                                                   │
│  Tally Duration: 2 hours 15 minutes                               │
│                                                                   │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ SUMMARY                                                   │  │
│  ├───────────────────────────────────────────────────────────┤  │
│  │ Expected Items:    245                                   │  │
│  │ Scanned Items:     238                                   │  │
│  │ Variance:           7 MISSING                             │  │
│  │                                                           │  │
│  │ Expected Value:     ₹8,45,00,000                         │  │
│  │ Scanned Value:     ₹8,23,50,000                         │  │
│  │ Variance Value:     ₹1,45,000                             │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                   │
│  ⚠️  VARIANCE DETECTED:                                            │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ MISSING ITEMS (7):                                         │  │
│  │ ─────────────────────────────────────────────────────    │  │
│  │ 1. STK-2026-001234 | 22K Necklace | 15.450g | ₹1,39,143   │  │
│  │ 2. STK-2026-005678 | 18K Pendant  | 8.500g  | ₹85,000    │  │
│  │ 3. STK-2026-009876 | 22K Ring      | 5.200g  | ₹52,000    │  │
│  │ 4. STK-2026-011234 | 20K Bangles   | 25.000g | ₹2,25,000   │  │
│  │ 5. STK-2026-013567 | 22K Tops      | 3.800g  | ₹38,000    │  │
│  │ 6. STK-2026-015678 | 18K Payal     | 12.500g | ₹1,12,500   │  │
│  │ 7. STK-2026-017890 | 22K Haar      | 45.000g | ₹4,05,000   │  │
│  │                                                           │  │
│  │ TOTAL VARIANCE: 7 items | 120.250g | ₹7,06,643        │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                   │
│  🔍 INVESTIGATION:                                               │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ STATUS: Investigating...                                   │  │
│  │                                                           │  │
│  │ Possible Causes:                                          │  │
│  │ • Late billing (father/staff sold, bill not created)     │  │
│  │ • Items with karigar (not counted in ready stock)        │  │
│  │ • Data entry error (billing but stock not updated)         │  │
│  │ • Actual theft (rare - need to verify)                     │  │
│  │                                                           │  │
│  │ [📞 CALL FATHER/STAFF] [🔍 CHECK KARIGAR LEDGER]           │  │
│  │ [✓ VERIFIED - LATE BILL] [❓ STILL MISSING]                │  │
│  │                                                           │  │
│  │ Resolution: [ADD DESCRIPTION]___________________            │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                   │
│  [📊 EXPORT TO EXCEL] [🖨️ PRINT REPORT] [📧 EMAIL TO CA]         │
│  [✓ MARK RESOLVED] [🚨 MARK THEFT - FILE REPORT]                 │
│                                                                   │
└─────────────────────────────────────────────────────────────────┘
```

### 6.3 Late Billing Handling (YOUR GROUP-BASED CUSTOMERS)

```
┌─────────────────────────────────────────────────────────────────┐
│         LATE BILLING - MISSING ITEM RESOLUTION                  │
├─────────────────────────────────────────────────────────────────┤
│                                                                   │
│  Missing Item: STK-2026-001234 (22K Necklace - 15.450g)          │
│                                                                   │
│  Investigation:                                                  │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ [📞 Called Father] → "Yes, I sold this to Ramesh bhai"      │  │
│  │                                                           │  │
│  │ Customer: Ramesh bhai Patel                                 │  │
│  │ Phone: 9876543210                                          │  │
│  │ Date: February 15, 2026                                     │  │
│  │ Payment: Cash ₹1,40,000 (approx)                           │  │
│  │                                                           │  │
│  │ Verify with customer: [📞 CALL CUSTOMER]                    │  │
│  │                                                           │  │
│  │ [✓ VERIFIED - CUSTOMER CONFIRMED]                          │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                   │
│  Create Late Bill:                                               │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ Date: [15/02/2026_________] (Actual sale date)             │  │
│  │ Invoice: NJ-GST-2026-000XXX (Back-dated)                   │  │
│  │                                                           │  │
│  │ Customer: Ramesh bhai Patel                                 │  │
│  │ Items: [Add from tally___]                                 │  │
│  │                                                           │  │
│  │ Actual Payment: [Cash ▼] | Amount: [₹1,40,000_______]    │  │
│  │                                                           │  │
│  │ Notes: Late billing - sold by father, tally discovered     │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                   │
│  [✓ CREATE LATE BILL] [💾 SAVE TO TALLY AS RESOLVED]            │
│                                                                   │
└─────────────────────────────────────────────────────────────────┘
```

---

## 🔄 PHASE 7: ONLINE MUNIM MIGRATION
**Timeline:** Week 4-5 | **Priority:** HIGH (10kg data to import)

### 7.1 Export from Online Munim

**Steps:**
1. Login to Online Munim
2. Go to Stock/Inventory module
3. Export to CSV/Excel
4. Include fields: Item name, category, purity, gross weight, net weight, stone weight, gold rate, making charges, stone charges, total amount, barcode (if any), image URL
5. Save to: `OM_Stock_Export_Feb2026.csv`

### 7.2 Import to Navrang ERP

**Migration Script:**
```python
# backend/scripts/migrate_om_stock.py (NEW)

async def migrate_online_munim_stock(csv_file_path: str):
    """Import stock from Online Munim CSV export"""

    # Read CSV
    import pandas as pd
    df = pd.read_csv(csv_file_path)

    migrated = []
    errors = []

    for index, row in df.iterrows():
        try:
            # Generate Navrang IDs
            stock_id = f"STK-2026-{uuid.uuid4().hex[:6].upper()}"

            # Check if barcode exists in OM export
            barcode = row.get('barcode', f"890{str(uuid.uuid4().int)[:10]}")

            # Calculate pricing (if not in OM)
            gold_value = row['net_weight'] * row['gold_rate']

            # Download and migrate image (if URL exists)
            image_url = None
            if row.get('image_url'):
                image_url = download_and_upload_to_r2(row['image_url'], stock_id)

            # Create stock item
            stock_item = {
                "id": stock_id,
                "barcode": barcode,
                "item_name": row['item_name'],
                "category": normalize_category(row['category']),
                "purity": normalize_purity(row['purity']),
                "touch": row.get('touch', calculate_touch(row['purity'])),

                # Weights (YOUR Gujarati system)
                "gross_weight_grams": float(row['gross_weight']),
                "net_weight_grams": float(row['net_weight']),
                "stone_weight_grams": float(row.get('stone_weight', 0)),
                "melting_ghat_grams": 0,

                # Pricing (from OM or calculated)
                "gold_rate_per_gram": float(row['gold_rate']),
                "gold_value": gold_value,
                "making_charges": float(row.get('making_charges', 0)),
                "making_charge_type": "per_gram" if row.get('making_rate_per_gram') else "fixed",
                "stone_charges": float(row.get('stone_charges', 0)),
                "hallmark_charges": float(row.get('hallmark_charges', 0)),
                "other_charges": float(row.get('other_charges', 0)),

                # Totals
                "total_amount": float(row['total_amount']),
                "gst_rate": 3.0,
                "gst_amount": float(row['total_amount']) * 0.03,
                "customer_price": float(row['total_amount']) * 1.03,

                # Images
                "image_urls": [image_url] if image_url else [],
                "thumbnail_url": image_url,

                # Status
                "status": "in_stock",
                "location": "showroom",
                "entry_date": get_ist_now_isoformat(),
                "entered_by": "system_migration",

                # OM Tracking
                "supplier_batch": f"OM-MIGRATION-{datetime.now().date()}"
            }

            # Save to database
            await db.stock_items.insert_one(stock_item)

            # Update inventory_balances
            await update_inventory_balance(stock_item['purity'])

            migrated.append(stock_id)

        except Exception as e:
            errors.append({
                "row": index,
                "item": row.get('item_name', 'Unknown'),
                "error": str(e)
            })

    return {
        "migrated_count": len(migrated),
        "error_count": len(errors),
        "migrated_ids": migrated,
        "errors": errors
    }
```

---

## 🏗️ PHASE 8: SYSTEM ARCHITECTURE - UNIFIED DESIGN
**Timeline:** Week 1 (Ongoing) | **Priority:** CRITICAL

### 8.1 Complete Data Flow Diagram

```
┌─────────────────────────────────────────────────────────────────┐
│           NAVRANG ERP - COMPLETE SYSTEM FLOW                      │
└─────────────────────────────────────────────────────────────────┘

                    ┌─────────────────┐
                    │  SUPPLIERS      │
                    │  (15+ Active)   │
                    └────────┬────────┘
                             │ Jewellery Delivery
                             ▼
                    ┌─────────────────┐
                    │  JEWELLERY      │ ✅ Working
                    │  ENTRY          │   (Add new items)
                    │                 │   → Staff approval
                    └────────┬────────┘       → Your approval
                             │                    → Ledger update
                             ▼
                    ┌─────────────────┐
                    │  SETTLEMENTS     │ ✅ Working
                    │  (Pay Supplier)  │   (Cash/Payment)
                    └────────┬────────┘       → Ledger update
                             │
                             ▼
              ┌──────────────────────────────┐
              │  RAW GOLD INVENTORY          │ ✅ Working
              │  (By Purity - Current)       │   (24K, 22K, 18K)
              │  - 24K: 500g                 │   → Allocated to orders
              │  - 22K: 2,400g               │   → Purchased
              │  - 18K: 1,800g               │
              └────────────┬─────────────────┘
                           │
                           ▼ NEW MODULE
              ┌──────────────────────────────┐
              │  READY STOCK INVENTORY        │ 🔨 Building
              │  (Individual Pieces)          │   10kg ready stock
              │  - Barcode tracking          │   → Barcode labels
              │  - Scan-to-bill              │   → Each piece tracked
              │  - Location (Showroom/Vault) │   → Theft prevention
              │  - 245 items (example)        │
              └────────────┬─────────────────┘
                           │
                           ▼
              ┌──────────────────────────────┐
              │  CUSTOMER WALKS IN            │
              │  - Selects jewellery         │
              │  - Scans with mobile PWA      │
              │  - Comes to counter          │
              └────────────┬─────────────────┘
                           │
                           ▼
              ┌──────────────────────────────┐
              │  BILLING/POS (NEW MODULE)     │ 🔨 Building
              │  - Desktop: iMac/MacBook      │   → Scan to bill
              │  - Mobile: 5-6 PWA devices     │   → Old gold exchange
              │  - Create invoice             │   → EMI support
              │  - Payment capture            │   → GST invoicing
              └────────────┬─────────────────┘
                           │
                           ├──────────────┐
                           ▼              ▼
              ┌──────────────────┐  ┌─────────────────┐
              │  INVOICE CREATED  │  │  OLD GOLD       │
              │  - Stock deducted│  │  EXCHANGED      │
              │  - GST calculated│  │  - Valued       │
              └─────────┬────────┘  └──────┬──────────┘
                        │                  │
                        ▼                  ▼
              ┌─────────────────────────────────────┐
              │  STOCK AUTO-DEDUCTED                 │
              │  - Items marked "sold"              │
              │  - Removed from available count     │
              │  - Linked to invoice                │
              └─────────────────────────────────────┘
                        │
                        ▼
              ┌─────────────────────────────────────┐
              │  CUSTOMER DATABASE (Enhanced)      │
              │  - Purchase history                 │
              │  - EMI tracking                     │
              │  - Preferences learned              │
              │  - Payment tracking                 │
              └─────────────────────────────────────┘
                        │
                        ▼
              ┌─────────────────────────────────────┐
              │  MONTHLY STOCK TALLY                │ 🔨 Building
              │  - Scan all items                   │
              │  - Compare vs system                │
              │  - Variance report                 │
              │  - Late billing resolution          │
              │  - Theft detection                 │
              └─────────────────────────────────────┘
```

### 8.2 Module Interdependencies

| Module | Depends On | Feeds Into | Status |
|--------|-----------|------------|--------|
| **Suppliers** | None | Jewellery Entry, Settlements | ✅ Working |
| **Jewellery Entry** | Suppliers, Gold Rates | Raw Gold Inventory | ✅ Working |
| **Settlements** | Suppliers, Jewellery Entry | Ledger | ✅ Working |
| **Ledger** | Jewellery Entry, Settlements | Reports | ✅ Working |
| **Gold Rates** | None | Jewellery Entry, Valuation | ✅ Working |
| **Stock Items** (NEW) | Gold Rates | Billing, Tally | 🔨 Building |
| **Billing/POS** (NEW) | Stock Items, Customers, Gold Rates | Invoices, Stock deduction | 🔨 Building |
| **Old Gold Exchange** (NEW) | Gold Rates, Customers | Billing, Invoices | 🔨 Building |
| **Customer 360** (NEW) | Billing, Old Gold | Billing, Marketing | 🔨 Building |
| **Stock Tally** (NEW) | Stock Items, Billing | Reports, Alerts | 🔨 Building |

---

## 📅 IMPLEMENTATION TIMELINE
**8 Weeks to Full ERP - Starting Now**

| Week | Phase | Deliverable | Working Modules Affected |
|------|-------|------------|-------------------------|
| **Week 1** | **Stock Schema** | Database schema for stock items, barcode service foundation | None (new module) |
| **Week 2** | **Stock Entry UI** | Stock entry form, barcode generation, label printing | None (new module) |
| **Week 3** | **Barcode Scanner** | Mobile PWA scanner, stock lookup API | None (new module) |
| **Week 4** | **OM Migration** | Import script, 10kg data migrated, verified | None (new module) |
| **Week 5** | **Billing Core** | Invoice models, basic POS, scan-to-bill | Stock Items (link created) |
| **Week 6** | **Old Gold System** | Testing workflow, valuation, adjustment | Billing, Customers |
| **Week 7** | **Customer 360** | Enhanced customer model, history, preferences | Billing, Old Gold |
| **Week 8** | **Stock Tally** | Monthly tally, variance reports, late billing | All modules (read access) |
| **April 1** | **GO LIVE** | "NJ" invoice series starts, OM decommissioned | Production system |

---

## ✅ SUCCESS CRITERIA - HOW WE KNOW IT'S WORKING

### Week 2 Checkpoint:
- [ ] Can add stock items with all details (purity, weights, charges)
- [ ] Barcode labels print correctly (2.5" × 1.5")
- [ ] Labels stick to jewellery pieces
- [ ] Stock items visible in system

### Week 4 Checkpoint:
- [ ] All 10kg OM stock imported
- [ ] Barcode scanner works on mobile PWA
- [ ] Scanned items show correct details
- [ ] No data loss in migration

### Week 6 Checkpoint:
- [ ] Can create invoice from scanned items
- [ ] Old gold valuation works (your calculation method)
- [ ] Invoice PDF prints correctly
- [ ] Stock automatically deducted after sale

### Week 8 Checkpoint:
- [ ] Stock tally works (scan vs system)
- [ ] Variance report shows missing items
- [ ] Late billing resolution works
- [ ] Customer history visible

### April 1 Go-Live:
- [ ] "NJ" invoice series working
- [ ] All staff trained (5-6 mobile devices)
- [ ] Old system (OM) decommissioned
- [ ] No data loss, all operations continue

---

## 🚨 YOUR PAIN POINTS - SOLUTIONS SUMMARY

| Pain Point | Solution | Module | Week |
|-----------|----------|--------|------|
| **No barcode system** | Barcode generation + label printing + mobile scanner | Stock Items | 2-3 |
| **Manual tally** | Monthly scan-based tally with variance reports | Stock Tally | 8 |
| **Billing hard** | Scan-to-bill POS, auto-fill from barcode | Billing | 5 |
| **GST headache** | Auto GST calculation, breakup, E-GST JSON | Billing | 5 |
| **Orders hard** | Keep Order module for custom production, separate POS | Orders (Separate) | - |
| **Customer mgmt weak** | Customer 360 with history, preferences, EMI tracking | Customer 360 | 7 |
| **Stock management hard** | Individual piece tracking, location, theft alerts | Stock Items | 1-8 |
| **Late billing** | Tally variance resolution, create late bill, link to invoice | Stock Tally | 8 |
| **Theft prevention** | Real-time stock monitoring, variance alerts, audit trail | Stock Tally | 8 |

---

## 🎯 FINAL SYSTEM - WHAT NAVRANG ERP BECOMES

```
┌─────────────────────────────────────────────────────────────────┐
│         NAVRANG ERP - YOUR COMPLETE BUSINESS SYSTEM                │
├─────────────────────────────────────────────────────────────────┤
│                                                                   │
│  💼 SUPPLIER MANAGEMENT                                          │
│    • 15+ suppliers with settlement tracking ✅                      │
│    • Ledger with fine payable vs cash paid ✅                        │
│                                                                   │
│  📦 RAW GOLD INVENTORY                                           │
│    • Track by purity (24K, 22K, 18K, 20K, 14K) ✅                   │
│    • Allocated to custom orders ✅                                  │
│                                                                   │
│  🏷️  READY STOCK INVENTORY (NEW)                                  │
│    • 10kg individual pieces with barcode 🔨                          │
│    • Scan-to-bill POS 🔨                                            │
│    • Location tracking (Showroom/Vault) 🔨                           │
│    • Theft prevention 🔨                                            │
│                                                                   │
│  🛒 CUSTOM ORDER MANAGEMENT (Keep Existing)                         │
│    • Wedding orders with karigar assignment ✅                      │
│    • Rate locking, production tracking ✅                             │
│    • Design changes, delivery tracking ✅                            │
│                                                                   │
│  💳 BILLING & POS (NEW)                                           │
│    • Scan-to-bill workflow 🔨                                       │
│    • 5 invoice types (Quote/Estimate/Invoice/GST/E-GST) 🔨           │
│    • Old gold exchange (your testing method) 🔨                     │
│    • EMI support 🔨                                                 │
│    • GST compliance 🔨                                              │
│                                                                   │
│  👥 CUSTOMER 360° (ENHANCED)                                      │
│    • Purchase history ✅ → Enhanced with preferences 🔨               │
│    • EMI tracking ✅ → Linked to billing 🔨                          │
│    • Payment patterns 🔨                                            │
│    • Favourite items, important dates 🔨                             │
│                                                                   │
│  🔍 STOCK TALLY & THEFT PREVENTION (NEW)                          │
│    • Monthly scan-based tally 🔨                                     │
│    • Variance reports 🔨                                            │
│    • Late billing resolution 🔨                                     │
│    • Real-time stock monitoring 🔨                                  │
│                                                                   │
│  💰 GOLD RATE MANAGEMENT ✅                                        │
│    • Daily rates (24K, 22K, 18K, 20K, 14K)                           │
│    • Rate locking for orders                                         │
│                                                                   │
│  👨‍💼 STAFF APPROVALS ✅                                             │
│    • Your approval required for entries/settlements                   │
│    • Prevents accidental bad data                                    │
│                                                                   │
│  📊 REPORTS & ANALYTICS ✅                                        │
│    • Business intelligence                                           │
│    • Sales trends                                                  │
│                                                                   │
└─────────────────────────────────────────────────────────────────┘
```

---

## 🚀 NEXT STEPS - VRAJ, WHAT DO YOU WANT TO DO FIRST?

**Option 1: Start Building Immediately (Recommended)**
- I start coding Phase 1 (Stock Management) this week
- Build database schema, barcode service, stock entry UI
- You can test with sample data immediately
- 8 weeks to full system

**Option 2: Review & Refine Plan**
- You review this document
- Ask questions, suggest changes
- We refine the plan together
- Start building next week

**Option 3: Prototype First**
- I build one working module (e.g., Stock Entry)
- You test it, give feedback
- We refine, then build the rest
- Slower but more controlled

---

**Vraj, I've studied your entire app, asked about your business, understood your pain points, and created this comprehensive plan. This is YOUR system, designed for YOUR way of doing jewellery business.**

**What do you want to do next?**

---

**Document prepared by:** Henry (PAI v3.0)
**For:** Vraj - Vyapari & B.Tech Student
**Date:** February 19, 2026
**Location:** `/Users/vrajanandpara/Downloads/navrang/Plans/`
**File:** `NAVRANG_ERP_MASTER_PLAN.md`

---

## 📝 SESSION MEMORY - FEBRUARY 19, 2026

### Today's Accomplishments:
1. **LedgerView Image Dialog Fix** - Replaced "desi" basic image modal with nice ImageModal (zoom, rotate, pan) from NotificationCenter
2. **Session Manager System Built** - Complete session tracking with:
   - Backend API: `/api/sessions/*` endpoints
   - Tracks: device type, browser, OS, IP, location, login time, last activity
   - Admin can see ALL user sessions in UserManagement page
   - Remote logout capability (revoke specific or all sessions)
   - Security use: Check for compromised credentials, force logout

### Files Created Today:
- `backend/app/models/session.py` - Session data model
- `backend/app/routers/sessions.py` - Session API endpoints
- `frontend/src/components/SessionManager.js` - Session manager UI

### Files Modified Today:
- `backend/app/routers/__init__.py` - Added sessions_router
- `backend/server.py` - Registered sessions_router
- `backend/app/routers/auth.py` - Session tracking on login/logout
- `backend/app/utils/security.py` - Added parse_user_agent, get_location_from_ip, hash_string
- `frontend/src/pages/UserManagement.js` - Added SessionManager component
- `frontend/src/pages/LedgerView.js` - Replaced image dialog with ImageModal

### Vraj's Context (Important for Henry to Remember):
- **User:** Vraj, runs Navrang Jewellers
- **Role:** "Vyapari" (merchant) who knows business, not a coder
- **Communication:** Speak directly, use examples, be practical
- **Late Billing Reality:** Father/staff sometimes sell to trusted customers without billing, create bill later
- **Trust-Based Business:** Many customers are family/friends, credit is common
- **Biggest Fear:** Stock theft (10kg gold = ₹8+ crore)
- **Deadline:** April 1st, 2026 - New Financial Year, new "NJ" invoice series
- **Current System Pain:** Online Munim works but billing, GST, customer mgmt are weak
- **Setup:** Shop has iMac, home has MacBook - needs Claude memory synced between both

### Deployment Instructions (For Vraj):
```bash
# On this Mac (home):
# 1. GitHub Desktop → Commit & Push
# 2. On VPS: git pull origin main
# 3. Rebuild container
```

---

*Last Updated: February 19, 2026 - Session Manager Built*
