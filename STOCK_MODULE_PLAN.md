# Navrang Stock Module — Full Build Plan
*March 16, 2026 — Review before approving build*

---

## Context

Navrang has ~10kg gold (₹8+ crore) in stock with no digital tracking system. The stock
module is the foundation for the Billing/POS system (April 1 deadline). Backend CRUD is
fully built. Frontend was intentionally deleted for a proper rebuild. This plan covers
the complete stock module from scratch: List, Entry, Dashboard, AI photo features,
product image enhancement pipeline, OM import, and Jewellery Entry → Stock integration.

---

## What's Already Built (DO NOT REBUILD)

| Component | File | Status |
|---|---|---|
| Stock CRUD API | `backend/app/routers/stock.py` (548 lines) | ✅ Complete |
| Stock model | `backend/app/models/stock.py` (233 lines) | ✅ Complete |
| Barcode generation | Inside `stock.py` (`GET /api/stock/barcode/next`) | ✅ Complete |
| ZPL label endpoint | `GET /api/stock/{barcode}/zpl` | ✅ Complete |
| AI vision service | `backend/app/services/ai_vision_service.py` | ✅ Reuse `detect_jewelry_type()` |
| Inventory (gold weight) | `backend/app/routers/inventory.py` | ✅ Separate module, don't touch |
| Stock router registered | `server.py` line 241 | ✅ Done |

---

## Routes & Pages (5 New Frontend Pages)

| Route | Page | Who Uses |
|---|---|---|
| `/stock` | StockDashboard | Admin + Staff |
| `/stock/list` | StockList | Admin + Staff |
| `/stock/new` | StockEntry | Admin + Staff |
| `/stock/import` | StockImport | Admin only |
| `/stock/:barcode` | StockDetail | Admin + Staff |

App.js: add lazy imports + 5 protected routes under `requiredModules={['inventory']}` (reuse existing module permission).

---

## Page 1: Stock Dashboard (`/stock`)

**Purpose:** Command centre — know your stock value at a glance.

### Sections

**Top Stats Row (4 cards)**
- Total Items In Stock
- Total Stock Value (₹)
- Items Added This Month
- Items Sold This Month

**Value by Purity (horizontal bar chart)**
- 22K value vs 18K value vs other — visual weight of inventory

**AI Insights Panel** (calls `GET /api/stock/stats/summary`)
- Dead stock: items with `entry_date` > 60 days ago still `in_stock`
- Slow movers: categories with 0 sales in 30 days
- Top value items: 5 most expensive items in stock
- Location summary: showroom vs vault vs karigar count + value

**Location Summary (3 cards)**
- Showroom: count + value
- Vault: count + value
- Karigar (with artisan): count + value

**Quick Actions**
- `+ Add Item` → `/stock/new`
- `📷 Photo Entry` → `/stock/new?mode=photo`
- `📦 Import from OM` → `/stock/import`
- `🔍 Scan Barcode` → opens camera scanner inline

---

## Page 2: Stock List (`/stock/list`)

**Purpose:** Browse, search, filter all stock. Scan to lookup.

### Features

**Filter Bar**
- Status: All / In Stock / Sold / Reserved / On Approval
- Category: dropdown (Necklace Set, Ring, Bangles, etc.)
- Purity: 22K / 18K / 20K / All
- Location: Showroom / Vault / Karigar / All
- Date range picker (entry date)

**Natural Language Search**
- Text input: "22K rings in vault under 50000"
- Client-side parser converts to filter params (no AI API call needed for basic queries)
- Handles: purity ("22K"), category ("ring"/"rings"), location ("vault"/"showroom"), price ("under 50000"), status ("sold"/"in stock")

**Camera Barcode Scanner**
- Button: `📷 Scan Barcode`
- Opens device camera (ZXing JS library or html5-qrcode)
- Reads `NAV-26-XXXXXXXX` → redirects to `/stock/{barcode}`
- Also accepts manual short code entry (8 digits)

**Stock Table (card view on mobile, table on desktop)**
- Columns: Photo thumbnail | Item name | Barcode | Purity | Net weight | Customer price | Status | Location | Actions
- Row actions: View | Edit | Print Label | Mark Sold
- Pagination (50 per page)

**Empty State**
- "No stock items yet. Add your first item or import from Online Munim."

---

## Page 3: Stock Entry (`/stock/new`)

**Two Entry Modes** (tabs at top)

### Mode A: Manual Entry

**Form Sections:**

1. **Basic Info**
   - Item Name (text, required)
   - Category (dropdown: Necklace Set / Ring / Bangles / Earrings / Pendant / Pendant Set / Chain / Mangalsutra / Bridal Set / Anklet / Maang Tikka / Other)
   - Subcategory (optional text)

2. **Gold Details**
   - Purity (22K / 18K / 20K / 14K)
   - Touch (auto-fills from purity: 916/833/750/585, editable)
   - Gross Weight (g) / Net Weight (g) / Stone Weight (g) / Melting Loss (g)

3. **Pricing** (auto-calculates live as fields change)
   - Gold Rate/gram (pre-filled from current rate API)
   - Making Code (dropdown: AJ9.5 / SK800 / RJ12 / NM500 + Custom)
   - Making Charges (auto-calculated from code, editable)
   - Diamond Charges (₹) / Rhodium Charges (₹) / Hallmark (₹) / Other (₹)
   - **Live price box**: Gold Value | + Making | + Extras | = Total | + 3% GST | = **Customer Price**

4. **Hallmark**
   - BIS Hallmarked toggle
   - HUID (6 chars, if hallmarked)

5. **Physical**
   - Size (optional)
   - Location (Showroom / Vault / Karigar)
   - Shelf code (optional, e.g. "A-15")

6. **Supplier**
   - Supplier (dropdown from existing suppliers)
   - Batch / PO number (optional)

7. **Photos**
   - Upload raw photo(s)
   - After upload: AI Enhancement button (see pipeline below)
   - Preview: Original | Enhanced (if run)

8. **Notes** (optional textarea)

**Save button** → POST to `/api/stock` → shows barcode card with `NAV-26-XXXXXXXX` + print button.

---

### Mode B: Photo AI Entry

1. User taps camera / uploads photo
2. App calls `POST /api/ai/detect-stock` (new backend endpoint wrapping `detect_jewelry_type()`)
3. Response fills form: category, purity estimate, item name, estimated weight, description
4. **Low confidence (<0.75)**: fields highlighted yellow "Please verify"
5. User reviews, adjusts any fields, fills in pricing
6. Submit = same as manual entry

---

## AI Product Image Enhancement Pipeline

**Flow (after photo upload in stock entry):**

```
Raw photo upload → Stored in R2 (as original)
        ↓
[Enhance Image] button
        ↓
POST /api/stock/enhance-image
        ↓
Step 1: Gemini Vision → detailed description
        "A 22K gold necklace set with ruby stones, traditional Indian design,
         floral motif, approximately 15 grams..."
        ↓
Step 2: Construct image gen prompt
        "Professional product photography of: [description].
         Pure white background, studio soft-box lighting, sharp focus on details,
         gold sheen visible, gemstone colours vivid, 4K resolution, ecommerce style,
         no shadows, centred, full piece visible"
        ↓
Step 3: Flux 1.1 Pro (via Replicate API) generates enhanced image
        ↓
Step 4: Enhanced image stored in R2 (new URL)
        ↓
Step 5: Both URLs saved to stock item: image_urls[0]=original, image_urls[1]=enhanced
        ↓
Frontend: shows before/after preview, user confirms
```

**In stock list/detail:** Show enhanced image if exists, original as fallback.
**For catalogue/WhatsApp:** Share enhanced image URL directly.

---

## Page 4: Stock Import (`/stock/import`)

**Purpose:** Bulk import from Online Munim CSV/Excel/JSON export.

**Steps:**
1. Upload file (CSV, Excel, JSON accepted)
2. Backend parses and shows field mapping preview (OM field → Navrang field)
3. Show preview table: first 10 rows with mapped values
4. Validation errors highlighted (missing required fields, bad values)
5. Confirm → bulk create via `POST /api/stock/import` (new endpoint)
6. Result: "247 items imported, 3 skipped (errors shown)"

**OM Field Mapping (to be confirmed with actual OM CSV):**
- OM `item_name` → `item_name`
- OM `purity` / `touch` → `purity` + `touch`
- OM `gross_weight` → `gross_weight_grams`
- OM `net_weight` → `net_weight_grams`
- OM `rate` → `gold_rate_per_gram`
- OM `barcode` → stored in `notes` (OM reference), new NAV barcode generated

**Backend endpoint needed:** `POST /api/stock/import` — accepts multipart file, returns import result.

---

## Page 5: Stock Detail (`/stock/:barcode`)

- Full item details display
- Edit mode (patch fields)
- Status history timeline
- Image gallery (original + enhanced)
- Print label button (`GET /api/stock/{barcode}/zpl` → BrowserPrint SDK)
- Delete (admin only, only if in_stock)

---

## Jewellery Entry → Stock Integration

**Where:** In the existing Jewellery Entry detail/view page.

**Add:** "Add to Stock" button per item in the entry.

**Behaviour:**
- Opens `/stock/new` with pre-filled query params:
  `?from_entry={entry_id}&item_index={0}&supplier_id={x}&purity={916}&gross={15.5}&net={15.3}&rate={7200}`
- Stock entry form reads params and auto-fills those fields
- User adds item name, category, making charges, and saves

**No backend changes needed** — just URL params + form auto-fill on frontend.

---

## New Backend Endpoints to Build

| Endpoint | Purpose |
|---|---|
| `POST /api/ai/detect-stock` | Wrap `detect_jewelry_type()`, return stock-formatted fields |
| `POST /api/stock/enhance-image` | Gemini describe + Flux generate → save enhanced image to R2 |
| `POST /api/stock/import` | Parse CSV/Excel/JSON, bulk create stock items |

All added to existing routers (ai.py and stock.py).

---

## New Libraries Needed

| Library | Purpose |
|---|---|
| `html5-qrcode` or `@zxing/browser` | Camera barcode scanner in browser |
| `xlsx` or `papaparse` | Parse Excel/CSV on backend (Python: `openpyxl`, `pandas`) |
| `replicate` (Python) | Call Flux 1.1 Pro for image generation |

---

## Build Order (Sequential)

1. **Backend first** — 3 new endpoints (detect-stock, enhance-image, import)
2. **StockEntry.js** — manual mode first, photo AI second
3. **StockList.js** — table + filters + camera scanner
4. **StockDashboard.js** — stats cards + AI insights
5. **StockDetail.js** — view/edit/gallery
6. **StockImport.js** — file upload + preview + confirm
7. **App.js** — wire up all 5 routes
8. **Jewellery Entry** — add "Add to Stock" button to existing page

---

## Files to Create

**Frontend (new):**
- `frontend/src/pages/StockDashboard.js`
- `frontend/src/pages/StockList.js`
- `frontend/src/pages/StockEntry.js`
- `frontend/src/pages/StockDetail.js`
- `frontend/src/pages/StockImport.js`

**Frontend (modify):**
- `frontend/src/App.js` — add 5 routes
- `frontend/src/pages/JewelleryEntry.js` (or detail view) — add "Add to Stock" button

**Backend (modify):**
- `backend/app/routers/ai.py` — add `POST /api/ai/detect-stock`
- `backend/app/routers/stock.py` — add `POST /api/stock/enhance-image` + `POST /api/stock/import`

---

## Verification Plan

1. Add a stock item manually → barcode `NAV-26-XXXXXXXX` generated → appears in list
2. Upload jewellery photo → AI fills category/purity/name → form editable → saves
3. Image enhance → before/after preview → both images stored in R2
4. Barcode scanner → camera opens → scan barcode → opens correct item
5. Natural language search → "22K rings vault" → correct filtered results
6. Import CSV from OM → field mapping → preview → 10 items imported
7. Jewellery Entry → "Add to Stock" → stock form pre-filled with supplier/weight/purity
8. Dashboard stats → value by purity correct → dead stock alert shows old items

---

## Open Questions (answer before build starts)

1. **OM CSV format** — can you export a sample from Online Munim so I can confirm field names?
2. **Replicate API key** — needed for Flux 1.1 Pro image generation. Do you have one, or should I use a different image gen service?
3. **Making charge "Custom"** — when user picks Custom making code, do they enter a % of gold value or a flat ₹ amount?
4. **Staff delete permissions** — should staff be able to DELETE stock items, or admin only?
