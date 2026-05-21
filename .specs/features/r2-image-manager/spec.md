# Spec: R2 Image Manager — Read-Only Gallery

**Feature ID:** R2-IMG  
**Status:** Specified  
**Scope:** Large — new backend endpoint + frontend page update  
**Firm-aware:** Yes (NJ / IE1)

---

## Problem

There is no way to browse jewellery images attached to invoices. The sidebar has a placeholder
at `/r2-images` pointing to `R2ImageManager.js` (admin-only) but it renders nothing useful.
R2 credentials are backend-only so URLs must be presigned server-side on every request.

---

## Image Sources — IMPORTANT FINDING

Research revealed two distinct image collections. Scope must be confirmed:

| Source | Collection | Field | Type |
|---|---|---|---|
| Invoice line item photos | `invoices` | `items[].item_image` | `Optional[str]` (R2 key or full URL) |
| Jewellery entry voucher photos | `jewellery_entries` | `items[].jewellery_image` / `items[].jewellery_images` | `Optional[str]` / `Optional[List[str]]` |

**This spec covers BOTH sources** — two tabs on the same page. If only one is needed, drop the other tab in the Tasks phase.

---

## Requirements

### Functional

| ID | Requirement |
|---|---|
| R2-IMG-01 | Page is accessible at `/r2-images`, admin-only (existing guard preserved) |
| R2-IMG-02 | Two tabs: **Invoice Images** (item_image) and **Jewellery Entry Images** (jewellery_image/jewellery_images) |
| R2-IMG-03 | Active firm (NJ or IE1) controls which images are shown — switching firm immediately reloads |
| R2-IMG-04 | Invoice tab: images grouped by invoice (invoice_number, customer_name, date, item description) |
| R2-IMG-05 | Jewellery Entry tab: images grouped by entry (entry_date, supplier_name, item description) |
| R2-IMG-06 | Click any thumbnail → full-size view using the existing `ImageModal` component |
| R2-IMG-07 | Presigned URLs generated server-side (1-hour expiry), never stored |
| R2-IMG-08 | IE1 images only returned when request carries valid `X-Firm-Token` header (existing IE1FirmAccessMiddleware enforces this) |
| R2-IMG-09 | Records with no images are excluded from results |
| R2-IMG-10 | Pagination: 20 records per page, newest first |

### Non-Functional

| ID | Requirement |
|---|---|
| R2-IMG-11 | Read-only — no upload, delete, or rename in this phase |
| R2-IMG-12 | Empty state shown when no images exist for active firm |
| R2-IMG-13 | Backend endpoint respects rate limiter (inherit global default: 600/min) |
| R2-IMG-14 | Presigned URL generation must not block — R2 errors return empty image, not 500 |

---

## Out of Scope (This Phase)

- Upload new images
- Delete images
- Edit image metadata
- Download zip of all images
- Search/filter by customer or date range (future)

---

## Acceptance Criteria

1. Admin can navigate to `/r2-images`, see two tabs
2. In NJ mode: Invoice tab shows invoice-grouped images from NJ invoices
3. Activate IE1 mode (triple-click passcode) → page reloads → shows IE1 invoice images only
4. Clicking a thumbnail opens `ImageModal` with full-size presigned image
5. Jewellery Entry tab shows images from `jewellery_entries` grouped by entry
6. A record with `item_image: null` (or missing) is not shown
7. Network tab confirms images load from Cloudflare R2 signed URLs (not stored URLs)
