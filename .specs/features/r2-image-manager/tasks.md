# Tasks: R2 Image Manager

**Feature:** R2-IMG  
**Status:** Ready  
**Total tasks:** 5  
**Parallel groups:** T1+T2 can run together; T3 depends on T1; T4 depends on T1+T2; T5 is last

---

## T1 — Backend: `/r2/invoice-images` endpoint

**What:** New FastAPI endpoint that queries invoices with `item_image` on line items, generates presigned URLs, returns grouped response.

**Where:** `backend/app/routers/r2_images.py` (new file)

**Depends on:** Nothing

**Reuses:**
- `r2_service.generate_presigned_url(key, expires_in=3600)` for presigning
- `r2_service.extract_r2_key_from_url(url)` to normalise stored values
- Existing firm_id filter pattern from `billing.py` (`$or` for NJ, exact for IE1)
- `require_role([UserRole.ADMIN])` from `dependencies.py`

**Implementation notes:**
- MongoDB aggregation: `$match` (firm filter + `items.item_image != null`) → `$sort` created_at desc → `$skip/$limit`
- For each matched invoice, iterate `items` array and only include items where `item_image` is non-null/non-empty
- Wrap `generate_presigned_url()` in try/except per image; skip failed images (R2-IMG-14)
- Exclude `status == "Cancelled"` and soft-deleted invoices
- Query parameter: `firm_id: Optional[str] = Query("NJ")`, `page: int = 1`, `page_size: int = 20`

**Response shape:**
```json
{
  "items": [
    {
      "invoice_id": "uuid",
      "invoice_number": "NJ/1/INV/0042",
      "customer_name": "Vraj Anandpara",
      "invoice_date": "2026-05-01",
      "images": [
        {
          "item_description": "Gold Necklace",
          "presigned_url": "https://...r2...?X-Amz-Signature=...",
          "r2_key": "filename.jpg"
        }
      ]
    }
  ],
  "total": 42,
  "page": 1,
  "page_size": 20,
  "total_pages": 3
}
```

**Done when:**
- `GET /r2/invoice-images?firm_id=NJ` returns correct grouped invoices
- A request with `firm_id=IE1` without X-Firm-Token gets 403 (middleware)
- Invoices with `item_image: null` on ALL items are excluded

**Gate:** `python3 -c "import ast; ast.parse(open('backend/app/routers/r2_images.py').read()); print('OK')"`

---

## T2 — Backend: `/r2/entry-images` endpoint  `[P]`

**What:** Second endpoint in same router file for jewellery entry images.

**Where:** `backend/app/routers/r2_images.py` (append to T1's file)

**Depends on:** T1 (same file)

**Reuses:** Same presign + key-extract utilities as T1.

**Implementation notes:**
- Query `jewellery_entries` collection
- Match entries where any item has `jewellery_image != null` OR `jewellery_images` non-empty array
- Normalise: prefer `jewellery_images` array if present, fall back to `[jewellery_image]` single
- No firm_id filter (jewellery entries are NJ-only per CLAUDE.md)
- Sort: `entry_date` desc

**Response shape:** Same envelope as T1 but with `entry_id`, `entry_date`, `supplier_name` instead of invoice fields.

**Done when:**
- `GET /r2/entry-images` returns grouped entries
- Entries with no images on any item excluded

**Gate:** Same file as T1 — already covered by T1's gate.

---

## T3 — Backend: Register router  

**What:** Export + mount the new router so endpoints are reachable.

**Where:**
1. `backend/app/routers/__init__.py` — add `from .r2_images import router as r2_images_router` + include in `__all__`
2. `backend/server.py` — `app.include_router(r2_images_router, prefix="/api/r2", tags=["R2 Images"])`

**Depends on:** T1 (router must exist)

**Done when:**
- `curl http://localhost:8000/api/r2/invoice-images` returns 401 (not 404)
- Router appears in `/api/docs`

**Gate:** `python3 -c "import ast; ast.parse(open('backend/server.py').read()); print('OK')"`

---

## T4 — Frontend: R2ImageManager.js rewrite

**What:** Replace the existing placeholder with the full gallery page.

**Where:** `frontend/src/pages/R2ImageManager.js`

**Depends on:** T1 + T2 (endpoints must be defined, even if not yet running)

**Reuses:**
- `useSecondFirm()` from `../contexts/SecondFirmContext` → `currentFirmId`
- `useAuth()` from `../contexts/AuthContext` → `isAdmin()`
- `get()` from `../utils/api`
- `ImageModal` from `../components/ImageModal` — existing full-size viewer
- `AppLayout` + `BottomNavigation` (match other admin pages)
- Tailwind classes matching the app's design system (Space Grotesk font, rounded-2xl cards, emerald accent)

**Implementation notes:**
- Two tabs: "Invoice Images" / "Entry Images" — state: `activeTab`
- Firm badge in header: amber "IE1" when `isSecondFirmMode`, slate "NJ" otherwise
- `useEffect([currentFirmId, activeTab, page])` triggers fetch on firm/tab/page change
- Thumbnail grid: `grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2` within each invoice card
- Image `<img>` with `loading="lazy"` and `onError` fallback (broken images show placeholder)
- Click thumbnail → `setCurrentImage(presigned_url); setShowImageModal(true)`
- Empty state: centred icon + "No images found for [firm]" message
- Pagination: simple prev/next with page count (not full paginator component)
- DO NOT add upload/delete buttons (R2-IMG-11)

**Done when:**
- Page renders two tabs, grouped cards, thumbnail grid
- Firm switch (IE1 activation) re-renders with IE1 data
- Click thumbnail opens ImageModal with correct URL
- Empty state shown when no images

**Gate:** `node -e "const c=require('fs').readFileSync('frontend/src/pages/R2ImageManager.js','utf8'); const o=(c.match(/\{/g)||[]).length,cl=(c.match(/\}/g)||[]).length; console.log(Math.abs(o-cl)<=5?'OK':'UNBAL diff='+(o-cl));"`

---

## T5 — Syntax verification (all files)

**What:** Final check that all changed files parse cleanly.

**Where:** All files touched by T1–T4.

**Depends on:** T1, T2, T3, T4

**Gate:**
```bash
python3 -c "
import ast, glob
files = ['backend/app/routers/r2_images.py','backend/app/routers/__init__.py','backend/server.py']
[print('OK:', f) if not print('ERR:', f, str(e)) else None
 for f in files
 for _ in [ast.parse(open(f).read())]]
" 2>/dev/null || echo "syntax error"

node -e "
const fs = require('fs');
['frontend/src/pages/R2ImageManager.js'].forEach(f => {
  const c = fs.readFileSync(f,'utf8');
  const d = Math.abs((c.match(/\{/g)||[]).length-(c.match(/\}/g)||[]).length);
  console.log(d<=5?'OK: '+f:'UNBAL: '+f);
});
"
```

---

## Execution Order

```
T1 (invoice endpoint)  ──┐
T2 (entry endpoint)    ──┤→ T3 (register) → T4 (frontend) → T5 (verify)
```

T1 and T2 share a file so they must be sequential despite the `[P]` marker — T2 appends to T1's output.
