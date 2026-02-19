# NAVRANG ERP - Stock & Barcode System Design
## Complete Design Document - February 19, 2026

---

## 📋 CURRENT UNDERSTANDING SUMMARY

### Hardware Setup
| Item | Details |
|------|---------|
| **Printer** | Zebra ZD220 Thermal Printer |
| **Label Size** | 81mm × 12mm |
| **Pre-printed** | BIS Hallmark logo (blue shield with orange triangle) |
| **Devices** | iMac, MacBook, 5-6 Mobile PWA, iPad |

### Current Barcode Format (Online Munim)
```
NJ91613321
│  │   │
│  │   └── Unique ID (used for billing: enter "13321")
│  └────── Purity (916 = 22K)
└───────── Brand (NJ = Navrang Jewellers)
```

### Current Label Fields (from your OM labels)
- Product Name: "LADIES RING"
- Weights: Gross (1.686g), Net (1.671g) - shown as "GN 1.686 1.671"
- Purity: 916 (22K)
- Size: S: 15
- Other Charges: Rs 150 (Diamond), Rs 95 (Rhodium)
- Barcode Number: NJ91613321

---

## 🎯 NEW SYSTEM DESIGN

### 1. BARCODE FORMAT (New)

```
NAV-26-00013321
│    │   │
│    │   └── Sequential ID (8 digits)
│    └────── Year (26 = 2026)
└─────────── Brand prefix (NAV = Navrang)

For billing: Scan barcode OR enter just "00013321"
```

**Alternative Option:**
```
NJ91600013321
│  │   │
│  │   └── Sequential ID
│  └────── Purity embedded (helps quick identification)
└───────── Brand

For billing: Scan barcode OR enter just "00013321"
```

### 2. LABEL DESIGN (Modern Redesign)

**Size:** 81mm × 12mm (same as current)

**Layout - Left to Right:**

```
┌─────────────────────────────────────────────────────────────────────────────┐
│ [BIS LOGO]     NAVRANG JEWELLERS          │    ║║║║║║║║║║║║    │ NJ91613321 │
│               22K NECKLACE SET            │    ▓▓▓▓▓▓▓▓▓▓▓▓    │             │
│               GW:15.550g NW:15.450g       │                      │             │
│               MC:8.5% | D:150 | R:95      │                      │ HUID:ABC123│
│               S:16                        │                      │             │
└─────────────────────────────────────────────────────────────────────────────┘
   20mm              35mm                          15mm              11mm
```

**Fields Explained:**
| Field | Example | Meaning |
|-------|---------|---------|
| GW | 15.550g | Gross Weight |
| NW | 15.450g | Net Weight (stoneless) |
| MC | 8.5% | Making Charges percentage |
| D | 150 | Diamond charges (₹) |
| R | 95 | Rhodium charges (₹) |
| S | 16 | Size (if applicable) |
| HUID | ABC123 | Hallmark Unique ID (6 chars) |

### 3. MAKING CHARGE CODES (New System)

**Format:** `[SUPPLIER_CODE][RATE]`

| Code | Supplier | Rate Type | Example Meaning |
|------|----------|-----------|-----------------|
| AJ9.5 | Ameza Jewels | 9.5% of gold value | ₹7,200 × 15.45g × 9.5% = ₹10,519 |
| SK800 | Shree Krishna | ₹800/gram | ₹800 × 15.45g = ₹12,360 |
| RJ12 | Raj Jewellers | 12% of gold value | ₹7,200 × 15.45g × 12% = ₹13,348 |
| NM500 | Navrang Making | ₹500 fixed | ₹500 flat |

**Code Structure:**
- First 2 letters: Supplier/Maker code
- Number: Rate (% or per gram or fixed)
- No decimal for per-gram: SK800 = ₹800/gm
- Decimal for percentage: AJ9.5 = 9.5%
- "NM" prefix = Navrang's own making

### 4. STOCK ITEM DATABASE MODEL

```python
class StockItem(BaseModel):
    """Individual jewellery piece with barcode tracking"""

    # Identity
    id: str                    # NAV-26-00013321
    barcode: str               # NJ91600013321 (or scan code)
    barcode_short: str         # 00013321 (for manual entry)

    # Basic Info
    item_name: str             # "22K Necklace Set with Ruby"
    category: str              # "Necklace Set"
    subcategory: str | None    # "Wedding Collection"

    # Gold Details
    purity: str                # "22K", "18K", "20K"
    touch: str                 # "916", "833", "750"
    gross_weight_grams: float  # 15.550
    net_weight_grams: float    # 15.450 (stoneless)
    stone_weight_grams: float  # 0.100
    melting_ghat_grams: float  # 0.000

    # Pricing (Locked at Entry)
    gold_rate_per_gram: float  # ₹7,200 (day's rate)
    gold_value: float          # net_weight × rate
    making_code: str           # "AJ9.5" (supplier + rate)
    making_charges: float      # Calculated from code
    diamond_charges: float     # 150
    rhodium_charges: float     # 95
    hallmark_charges: float    # 350
    other_charges: float       # Custom
    other_charges_desc: str    # Description

    # Calculated
    total_amount: float        # Sum of all above
    gst_rate: float            # 3.0%
    gst_amount: float          # Calculated
    customer_price: float      # total + GST

    # Hallmark
    huid: str | None           # ABC123 (6 chars)
    has_bis_hallmark: bool     # True/False

    # Size (if applicable)
    size: str | None           # "16", "S", "M", "L"

    # Images
    image_urls: list[str]
    thumbnail_url: str | None

    # Status & Location
    status: str                # "in_stock", "sold", "reserved"
    location: str              # "showroom", "vault"
    shelf: str | None          # "A-15"

    # Supplier Info
    supplier_id: str | None
    supplier_batch: str        # "BATCH-2026-02-19"

    # Sale Info (when sold)
    invoice_id: str | None
    invoice_date: str | None
    customer_id: str | None

    # Audit
    entry_date: str
    entered_by: str
    notes: str | None
```

### 5. PRODUCT CATEGORIES

**Primary Categories (with icons):**
| Category | Icon | Subcategories |
|----------|------|---------------|
| Necklace Set | 💎 | Wedding, Daily, Bridal |
| Necklace | 📿 | Chain, Haar, Rani Haar |
| Ring | 💍 | Ladies, Gents, Engagement, Couple |
| Bangles | ⭕ | Set of 4, Kangan, Pati, Bridal |
| Earrings | ✨ | Tops, Jhumka, Chandbali, Stud |
| Pendant | 🔯 | Solitaire, Diamond, Traditional |
| Pendant Set | 🌟 | Necklace + Earrings |
| Mangalsutra | 🔗 | Traditional, Modern, Diamond |
| Bridal Set | 👰 | Complete Wedding Set |
| Anklet/Payal | 🦶 | Payal, Kamarband |
| Maang Tikka | 👑 | Bridal, Daily |
| Chain | ⛓️ | Men's, Ladies, Kids |
| Other | 📦 | Custom, Mixed |

### 6. APP UI DESIGN

**Brand Colors:**
```css
:root {
  --primary-gold: #D4AF37;        /* Rich Gold */
  --primary-maroon: #800020;      /* Traditional Maroon */
  --accent-cream: #FFFDD0;        /* Cream Background */
  --accent-dark: #2C1810;         /* Dark Brown */
  --text-primary: #1A1A1A;        /* Near Black */
  --text-secondary: #5C4033;      /* Brown */
  --success: #228B22;             /* Green */
  --warning: #DAA520;             /* Golden Rod */
  --error: #8B0000;               /* Dark Red */
}
```

**UI Style: Rich & Traditional**
- Ornamental borders with gold accents
- Card-based layouts with subtle shadows
- Traditional Indian patterns as backgrounds
- Gold gradient buttons
- Maroon headers with gold text
- Elegant typography (Playfair Display for headings)

**Dashboard Layout:**
```
┌─────────────────────────────────────────────────────────────────────┐
│  🏠 NAVRANG ERP                    [🔔] [👤 Vraj] [⚙️]             │
│  ═══════════════════════════════════════════════════════════════════ │
│                                                                       │
│  ┌─────────────┐ ┌─────────────┐ ┌─────────────┐ ┌─────────────┐    │
│  │   📦 STOCK  │ │   🛒 SALES  │ │   👥 CUSTOMERS│ │   💰 DUES  │    │
│  │    245      │ │  ₹12.5L     │ │     156      │ │   ₹3.2L    │    │
│  │   items     │ │   today     │ │   active     │ │   pending  │    │
│  └─────────────┘ └─────────────┘ └─────────────┘ └─────────────┘    │
│                                                                       │
│  ┌──────────────────────────────────────────────────────────────┐   │
│  │                    QUICK ACTIONS                               │   │
│  │  [📷 Scan Item]  [➕ Add Stock]  [📝 New Bill]  [📊 Reports]  │   │
│  └──────────────────────────────────────────────────────────────┘   │
│                                                                       │
│  ┌──────────────────────────────────────────────────────────────┐   │
│  │                    RECENT ACTIVITY                             │   │
│  │  • Invoice NJ-26-000456 created - ₹1,39,143 (2 min ago)      │   │
│  │  • Stock item NAV-26-00013321 added (15 min ago)             │   │
│  │  • Payment received from Rajesh Kumar - ₹50,000 (1 hr ago)   │   │
│  └──────────────────────────────────────────────────────────────┘   │
│                                                                       │
└─────────────────────────────────────────────────────────────────────┘
```

### 7. STOCK ENTRY WORKFLOW

**Step 1: Basic Info**
```
┌─────────────────────────────────────────────────────────────────────┐
│  ➕ ADD NEW STOCK ITEM                                              │
│  ═════════════════════════                                          │
│                                                                       │
│  [📷 Take Photo]                    [Images will auto-upload to R2] │
│                                                                       │
│  Item Name:     [22K Necklace Set with Ruby Stones____________]    │
│  Category:      [Necklace Set          ▼]                           │
│  Subcategory:   [Wedding Collection    ▼]                           │
│                                                                       │
└─────────────────────────────────────────────────────────────────────┘
```

**Step 2: Gold Details**
```
┌─────────────────────────────────────────────────────────────────────┐
│  ⚖️ GOLD DETAILS                                                     │
│  ══════════════                                                      │
│                                                                       │
│  Purity:        [22K ▼]    Touch:     [916_____]                    │
│                                                                       │
│  Gross Weight:  [15.550____] g   (Total with stones)                │
│  Net Weight:    [15.450____] g   (Stoneless - for billing)          │
│  Stone Weight:  [0.100_____] g   (Deducted from gross)              │
│  Melting Ghat:  [0.000_____] g   (Your "Ghat" loss)                 │
│                                                                       │
│  Size (if applicable): [16___]  or [No Size]                        │
│                                                                       │
│  HUID (Hallmark): [ABC123_____] (6 characters)                      │
│                                                                       │
└─────────────────────────────────────────────────────────────────────┘
```

**Step 3: Pricing**
```
┌─────────────────────────────────────────────────────────────────────┐
│  💰 PRICING (Today's 22K Rate: ₹7,200/gm)                          │
│  ════════════════════════════════════════                           │
│                                                                       │
│  Gold Value:   15.450g × ₹7,200 = ₹1,11,240  (auto-calculated)     │
│                                                                       │
│  Making Charges:                                                  │
│  ┌─────────────────────────────────────────────────────────────┐   │
│  │ Code: [AJ9.5____]  →  9.5% of gold value = ₹10,519        │   │
│  │ OR                                                          │   │
│  │ Manual: [₹________] per gram / [₹________] fixed           │   │
│  └─────────────────────────────────────────────────────────────┘   │
│                                                                       │
│  Additional Charges:                                               │
│  Diamond:      [₹150____]    Rhodium:    [₹95_____]                │
│  Hallmark:     [₹350____]    Other:      [₹_____] [Desc:______]    │
│                                                                       │
│  ┌─────────────────────────────────────────────────────────────┐   │
│  │ CALCULATED TOTALS                                           │   │
│  │ Gold Value:      ₹1,11,240                                  │   │
│  │ Making (9.5%):   ₹10,519                                    │   │
│  │ Diamond:         ₹150                                       │   │
│  │ Rhodium:         ₹95                                        │   │
│  │ Hallmark:        ₹350                                       │   │
│  │ ───────────────────────────────────                         │   │
│  │ Total:           ₹1,22,354                                  │   │
│  │ + GST (3%):      ₹3,671                                     │   │
│  │ ═══════════════════════════════════                         │   │
│  │ Customer Price:  ₹1,26,025                                  │   │
│  └─────────────────────────────────────────────────────────────┘   │
│                                                                       │
└─────────────────────────────────────────────────────────────────────┘
```

**Step 4: Location & Save**
```
┌─────────────────────────────────────────────────────────────────────┐
│  📍 LOCATION & SAVE                                                  │
│  ════════════════════                                                │
│                                                                       │
│  Location:     [Showroom ▼]    Shelf:     [A-15_____]              │
│                                                                       │
│  Supplier:     [Ameza Jewels ▼]                                    │
│  Notes:        [________________________________]                   │
│                                                                       │
│  ┌─────────────────────────────────────────────────────────────┐   │
│  │ [🖨️ SAVE & PRINT LABEL]    [💾 SAVE ONLY]    [❌ CANCEL]    │   │
│  └─────────────────────────────────────────────────────────────┘   │
│                                                                       │
└─────────────────────────────────────────────────────────────────────┘
```

### 8. BARCODE LABEL PRINT SPECS

**Printer:** Zebra ZD220
**Label Size:** 81mm × 12mm
**Print Mode:** Thermal Direct

**ZPL Code Template:**
```zpl
^XA
^FX Navrang Jewellers Barcode Label
^PW812
^LL120
^CI28

^FX Header with BIS logo placeholder
^FO20,10^A0N,18,18^FDNAVRANG JEWELLERS^FS

^FX Item Name
^FO20,35^A0N,14,14^FD[ITEM_NAME]^FS

^FX Weights
^FO20,55^A0N,12,12^FDGW:[GROSS]g NW:[NET]g^FS

^FX Making and Charges
^FO20,75^A0N,12,12^FDMC:[MC] | D:[DIAMOND] | R:[RHODIUM]^FS

^FX Barcode
^FO400,20^BY2,2,60^BCN,60,N,N,N^FD[BARCODE]^FS

^FX Barcode Number
^FO410,85^A0N,12,12^FD[BARCODE]^FS

^FX Size and HUID
^FO20,95^A0N,10,10^FDS:[SIZE] | HUID:[HUID]^FS

^XZ
```

---

## 📱 MOBILE PWA SCANNER

### Scanner Screen
```
┌─────────────────────────────────────────────────────────────────────┐
│  📷 SCAN ITEM                                                        │
│  ═════════════                                                       │
│                                                                       │
│  ┌─────────────────────────────────────────────────────────────┐   │
│  │                                                               │   │
│  │                    [CAMERA VIEWFINDER]                        │   │
│  │                                                               │   │
│  │              Point camera at barcode...                       │   │
│  │                                                               │   │
│  │                    ┌─────────────┐                           │   │
│  │                    │ ▓▓▓▓▓▓▓▓▓▓▓ │  ← Scan area             │   │
│  │                    └─────────────┘                           │   │
│  │                                                               │   │
│  └─────────────────────────────────────────────────────────────┘   │
│                                                                       │
│  ────────────── OR ──────────────                                    │
│                                                                       │
│  Enter Barcode: [___________] [🔍 Search]                           │
│                                                                       │
└─────────────────────────────────────────────────────────────────────┘
```

### Item Found Screen
```
┌─────────────────────────────────────────────────────────────────────┐
│  ✅ ITEM FOUND                                                       │
│  ═════════════                                                       │
│                                                                       │
│  ┌─────────────────────────────────────────────────────────────┐   │
│  │ [📷 IMAGE]                                                   │   │
│  │                                                               │   │
│  │ 22K Necklace Set with Ruby                                   │   │
│  │ NAV-26-00013321                                              │   │
│  │                                                               │   │
│  │ GW: 15.550g | NW: 15.450g | 916 Touch                        │   │
│  │                                                               │   │
│  │ Gold: ₹1,11,240 | MC: ₹10,519                               │   │
│  │ Diamond: ₹150 | Rhodium: ₹95 | Hallmark: ₹350               │   │
│  │                                                               │   │
│  │ Total: ₹1,22,354 | +GST: ₹3,671                              │   │
│  │ Customer Price: ₹1,26,025                                    │   │
│  │                                                               │   │
│  │ Location: Showroom - A-15                                    │   │
│  └─────────────────────────────────────────────────────────────┘   │
│                                                                       │
│  [➕ ADD TO BILL]    [🔍 SCAN ANOTHER]    [❌ CANCEL]               │
│                                                                       │
└─────────────────────────────────────────────────────────────────────┘
```

---

## 💳 BILLING/POS SYSTEM

### Main Billing Screen (Desktop)
```
┌─────────────────────────────────────────────────────────────────────┐
│  🛒 CREATE INVOICE                              NJ-INV-26-000456   │
│  ═════════════════════════════════════════════════════════════════   │
│                                                                       │
│  Customer: [🔍 Select Customer...        ▼] [➕ New Customer]       │
│                                                                       │
│  ┌───────────────────────────────────────────────────────────────┐ │
│  │ SCANNED ITEMS (3)                              Subtotal: ₹3.89L│ │
│  │ ───────────────────────────────────────────────────────────── │ │
│  │ 1. 22K Necklace Set (Ruby)           ₹1,26,025          [×]   │ │
│  │    NAV-26-00013321 | 15.450g | 916                           │ │
│  │                                                               │ │
│  │ 2. 22K Bangles (Set of 4)              ₹85,000          [×]   │ │
│  │    NAV-26-00013322 | 25.000g | 916                           │ │
│  │                                                               │ │
│  │ 3. 18K Diamond Pendant                ₹1,65,107          [×]   │ │
│  │    NAV-26-00013323 | 8.500g | 750                             │ │
│  └───────────────────────────────────────────────────────────────┘ │
│                                                                       │
│  [📷 SCAN MORE]  [🔍 SEARCH STOCK]                                  │
│                                                                       │
│  ┌───────────────────────────────────────────────────────────────┐ │
│  │ 💰 PAYMENT SUMMARY                                            │ │
│  │ ───────────────────────────────────────────────────────────── │ │
│  │ Subtotal:                              ₹3,76,132              │ │
│  │ + GST (3%):                              ₹11,284              │ │
│  │ ───────────────────────────────────────────────────────────── │ │
│  │ Grand Total:                           ₹3,87,416              │ │
│  │                                                               │ │
│  │ [Toggle: Show Price Breakup ▼]                                │ │
│  └───────────────────────────────────────────────────────────────┘ │
│                                                                       │
│  ┌───────────────────────────────────────────────────────────────┐ │
│  │ PAYMENT METHODS                                               │ │
│  │ [💵 Cash] [📱 UPI] [💳 Card] [🏦 Bank Transfer]               │ │
│  │                                                               │ │
│  │ Amount Received: [₹3,87,416_____]  Balance: ₹0                │ │
│  └───────────────────────────────────────────────────────────────┘ │
│                                                                       │
│  [💾 SAVE DRAFT]  [📄 QUOTATION]  [✓ CREATE INVOICE & PRINT]       │
│                                                                       │
└─────────────────────────────────────────────────────────────────────┘
```

---

## 📤 ONLINE MUNIM MIGRATION

### Expected CSV Fields (from OM Export)
| Field | Example | Maps To |
|-------|---------|---------|
| item_name | 22K Necklace Set | item_name |
| category | Necklace Set | category |
| purity | 22K | purity |
| gross_weight | 15.550 | gross_weight_grams |
| net_weight | 15.450 | net_weight_grams |
| stone_weight | 0.100 | stone_weight_grams |
| barcode | NJ91613321 | barcode |
| making_charges | 10519 | making_charges |
| diamond | 150 | diamond_charges |
| rhodium | 95 | rhodium_charges |
| total_amount | 122354 | total_amount |
| huid | ABC123 | huid |
| size | 16 | size |

### Migration Process
1. Export from Online Munim → CSV file
2. Upload CSV to Navrang ERP
3. System maps fields automatically
4. Preview and confirm import
5. Generate new NAV-26-XXXXXX barcodes
6. Print new labels
7. Verify stock count matches

---

## ✅ QUESTIONS RESOLVED

| Question | Answer |
|----------|--------|
| Barcode format | New NAV-26-XXXXXXXX format |
| Label size | 81mm × 12mm (same as current) |
| Pre-printed logo | BIS logo already on labels |
| Making charges | New code system (AJ9.5, SK800, etc.) |
| Other charges | Diamond, Rhodium separate fields |
| HUID | Yes, on label |
| Weight unit | Grams only |
| Categories | Manual entry, flexible |
| Scanner type | Both mobile camera + dedicated |
| Payments | Cash, UPI, Card, Bank Transfer |
| Price display | Toggle breakup on/off |
| Devices | iMac, MacBook, 5-6 Mobile PWA, iPad |
| Brand colors | Gold/Maroon traditional |
| UI style | Rich & Traditional |
| Label design | Modern redesign |
| OM migration | CSV export, import later |

---

## 🚀 READY TO BUILD?

**Vraj, I have captured everything. This design document is ready for implementation.**

**Next Steps:**
1. Confirm this design is correct
2. Start building Phase 1: Stock Management + Barcode
3. Test with your Zebra ZD220 printer
4. Migrate OM data when ready

---

*Document created by: Henry (PAI v3.0)*
*Date: February 19, 2026*
*For: Vraj - Navrang Jewellers*
