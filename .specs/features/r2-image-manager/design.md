# Design: R2 Image Manager

**Feature:** R2-IMG  
**Status:** Designed

---

## Architecture

```
Frontend (React)                  Backend (FastAPI)              Cloudflare R2
─────────────────────            ──────────────────────         ──────────────
R2ImageManager.js
  │
  ├─ Tab: Invoice Images     →   GET /r2/invoice-images         presigned GET
  │     useSecondFirm()              ?firm_id=NJ|IE1            URL (1h expiry)
  │     currentFirmId                ?page=1&page_size=20  →    per image key
  │
  └─ Tab: Entry Images       →   GET /r2/entry-images
        (same firm context)        ?firm_id=NJ|IE1
                                   ?page=1&page_size=20
                 ↓
          ImageModal.js
          (existing component,
           no changes needed)
```

---

## Backend

### New Router: `backend/app/routers/r2_images.py`

Two endpoints, both admin-only:

#### `GET /r2/invoice-images`

```
Parameters:
  firm_id: Optional[str] = Query("NJ")
  page: int = 1
  page_size: int = 20

Auth: get_current_user (admin role enforced via require_role)

MongoDB query:
  Filter invoices where:
  - firm filter (NJ $or / IE1 exact — existing pattern)
  - items array has at least one element with item_image != null
  - deleted_at absent/null
  - status != "Cancelled"
  Sort: created_at descending
  Pagination: skip + limit

Response shape (per invoice group):
  {
    invoice_number: str,
    customer_name: str,
    invoice_date: str,
    invoice_id: str,
    images: [
      {
        item_description: str,
        presigned_url: str,   ← generated via r2_service.generate_presigned_url()
        r2_key: str           ← extracted via extract_r2_key_from_url()
      }
    ]
  }
```

#### `GET /r2/entry-images`

```
Parameters: same as above

MongoDB query on jewellery_entries:
  - No firm_id field on jewellery entries (shared per CLAUDE.md)
  - items where jewellery_image != null OR jewellery_images is non-empty
  - No deleted_at field on jewellery_entries

Response shape (per entry group):
  {
    entry_id: str,
    entry_date: str,
    supplier_name: str,   ← items[0].supplier_name
    images: [
      {
        item_description: str,
        presigned_url: str,
        r2_key: str
      }
    ]
  }
```

**Error handling:** `r2_service.generate_presigned_url()` wrapped in try/except per image — failed images omitted from response (not a 500).

**Registration:** Router registered in `backend/app/routers/__init__.py` and mounted in `server.py` with prefix `/r2`.

---

## Frontend

### `frontend/src/pages/R2ImageManager.js` — rewrite existing placeholder

**State:**
- `tab`: `'invoices' | 'entries'`
- `page`: int (per tab)
- `data`: list of grouped records
- `loading`: bool
- `totalPages`: int

**Hooks used:**
- `useSecondFirm()` → `currentFirmId` — firm switch triggers data reload via `useEffect`
- `useAuth()` → `isAdmin()` guard (consistent with existing admin pages)

**Key interactions:**
- Tab switch → reset page to 1, refetch
- Firm change (IE1 mode activated) → refetch via `useEffect([currentFirmId, tab, page])`
- Thumbnail click → open `ImageModal` (existing component at `../components/ImageModal`)

**Layout:**
```
Header: "R2 Image Gallery" + firm badge (NJ / IE1 amber)
Tabs:  [Invoice Images (N)]  [Entry Images (N)]
─────────────────────────────────────────────
Grid: invoice cards, each showing:
  ┌──────────────────────────────────────────┐
  │ NJ/1/INV/0042  ·  Vraj Anandpara  ·  5 May │
  │  [thumb]  [thumb]  [thumb]               │
  └──────────────────────────────────────────┘
Pagination: prev / page N of M / next
```

**No new components** — reuses `ImageModal` for full-size view.

---

## Data Flow

```
1. User opens /r2-images in NJ mode
2. R2ImageManager mounts → fetches GET /r2/invoice-images?firm_id=NJ&page=1
3. Backend: queries invoices with item_image, generates presigned URLs per image
4. Frontend: renders grouped grid, images load directly from R2 via presigned URL
5. User clicks thumbnail → ImageModal opens with presigned_url
6. User activates IE1 mode (Sidebar triple-click + passcode)
   → currentFirmId changes to "IE1"
   → useEffect fires → fetches GET /r2/invoice-images?firm_id=IE1&page=1
   → IE1FirmAccessMiddleware validates X-Firm-Token before backend handles it
7. IE1 images shown, NJ images hidden
```

---

## Files Changed

| File | Change |
|---|---|
| `backend/app/routers/r2_images.py` | **NEW** — two endpoints |
| `backend/app/routers/__init__.py` | Export `r2_images_router` |
| `backend/server.py` | Mount router at prefix `/r2` |
| `frontend/src/pages/R2ImageManager.js` | **REWRITE** existing placeholder |

**No changes to:** `r2_service.py`, `presigned_url_utils.py`, `ImageModal.js`, `App.js`, `Sidebar.js`

---

## Firm Isolation Guarantee

- `firm_id` query param injected automatically by `api.js` interceptor (`_currentFirmId`)
- `X-Firm-Token` header injected automatically by `api.js` when IE1 is active
- `IE1FirmAccessMiddleware` in `server.py` blocks IE1 requests without valid token at middleware level — before router runs
- Entry images endpoint does NOT filter by firm_id (jewellery entries are NJ-only per CLAUDE.md: "suppliers deliver to NJ only") — IE1 users see the same entry images as NJ users in this tab
