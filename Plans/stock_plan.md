# Stock Module Plan — Navrang Jewellers
*Saved: March 15, 2026 — pending Vraj review before build*

---

## What's Already Built (Feb 2026)

### Backend — `/api/stock/` ✅
- **StockItem model** — full schema with all fields
- **CRUD endpoints** — create, read, update, delete
- **Barcode generation** — `NAV-26-XXXXXXXX` format, auto-sequential per year
- **ZPL endpoint** — `/stock/{barcode}/zpl` for Zebra ZD220 printing

### Frontend — `/src/stock/` ✅
- **StockEntry.js** (22KB) — entry form with gold details + pricing calc
- **StockList.js** (13KB) — list page
- Route `/stock` added to App.js, button in Dashboard quickActions

---

## Stock Item Schema

| Section | Fields |
|---|---|
| **Basic** | item_name, category, subcategory |
| **Gold** | purity (22K/18K/20K), touch (916/833/750), gross_weight, net_weight, stone_weight, melting_ghat |
| **Pricing** | gold_rate_per_gram (locked at entry), making_code (AJ9.5/SK800/etc), making_charges, diamond, rhodium, hallmark, other charges |
| **Calculated** | gold_value, total_amount, GST (3%), customer_price |
| **Hallmark** | HUID (6 chars), has_bis_hallmark |
| **Physical** | size, location (showroom/vault/karigar), shelf code |
| **Supplier** | supplier_id, supplier_batch |
| **Status** | in_stock / sold / reserved / on_approval / returned / damaged |

---

## Barcode System

```
NAV-26-00013321
│    │   └── Sequential ID (8 digits, resets each year)
│    └────── Year (26 = 2026)
└─────────── Brand (NAV = Navrang)

Billing shortcut: Enter just "00013321"
```

---

## Label Design (81mm × 12mm, Zebra ZD220)

```
[BIS LOGO]  NAVRANG JEWELLERS     │ ▓▓▓BARCODE▓▓▓ │ NJ91613321
            22K NECKLACE SET      │               │ HUID:ABC123
            GW:15.550g NW:15.450g │               │
            MC:8.5% | D:150 | R:95│               │
            S:16                  │               │
```

---

## Making Charge Codes

| Code | Meaning | Calculation |
|------|---------|-------------|
| AJ9.5 | Ameza Jewels 9.5% | 9.5% × gold value |
| SK800 | Shree Krishna ₹800/gm | ₹800 × net weight |
| RJ12 | Raj Jewellers 12% | 12% × gold value |
| NM500 | Navrang fixed | ₹500 flat |

---

## Categories

Necklace Set, Necklace, Ring, Bangles, Earrings, Pendant, Pendant Set, Mangalsutra, Bridal Set, Anklet/Payal, Maang Tikka, Chain, Other

---

## What's NOT Built Yet

| Feature | Status |
|---|---|
| Stock list UI (view, search, filter by category/purity/status) | needs full rebuild |
| Stock entry form (review if current 22KB form is usable) | built but unreviewed |
| Barcode label printing to ZD220 via browser | ZPL endpoint exists, BrowserPrint SDK not integrated |
| Mobile camera barcode scanner (scan to lookup) | Not built |
| Stock tally (monthly count vs system count) | Not built |
| OM migration (CSV import) | Not built |

---

## Full Business Flow

```
Supplier → Jewellery Entry → [Settlement + Ledger] ✅ working
                ↓
Stock ADD → Barcode Print (ZD220) → Showroom/Vault
                ↓
Customer → SCAN → Billing/POS → Invoice/GST → Payment
                ↓
         Stock deducted
```

**April 1st deadline** — Stock is foundation for Billing/POS.

---

*Status: PAUSED — Vraj to review and confirm tweaks before build resumes*
