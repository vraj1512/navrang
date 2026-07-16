# Jewellery Card ↔ Invoice Link — Build Session Record

> **Purpose:** Full plan for linking the invoice screen to the existing Jewellery Card
> (WhatsApp-to-testing-center) tool, saved into the repo so it syncs across machines
> (iMac ↔ home MacBook) via git. On the MacBook, `git pull` then tell Claude Code:
> **"Read Plans/JEWELLERY_CARD_INVOICE_LINK.md and let's build this."**

Session date: 2026-07-16 | Owner: Vraj Anandpara | Shop: Navrang Jewellers, Junagadh

---

## 1. WHAT THIS FEATURE IS (ELI5)

Right now, sending an item for hallmark testing means: open the Jewellery Card page
(`/jewellery-card`) → type customer name → pick purity → pick/type item name → type
weights → type HUID → snap a photo → hit Send. Almost all of that data already lives
on the invoice.

After this build: open an invoice → tap an item → tap a new "Send to Testing Center"
button → Jewellery Card opens pre-filled with that item's name/purity/weight/HUID/photo
→ staff double-checks and hits Send. Nothing is saved to the database — it's generated
fresh every time (owner decision, see §4).

---

## 2. WHY THIS EXISTS / CLARIFICATION FROM OWNER

Owner initially said "we have jewellery card module in app" while I was mid-research
into whether such a feature already existed. Investigation confirmed **two distinct,
unrelated things share confusingly similar names**:

1. **`JewelleryCard.js`** (`/jewellery-card` route) — a standalone, client-side-only
   form that photographs ONE piece of jewellery and WhatsApps the photo + specs to two
   hardcoded external hallmark-testing centers (Shreeji, VAB). **Zero backend calls,
   zero DB persistence.** This is what the owner meant by "jewellery card module."
2. **The "Cert" button on `InvoiceCard.js`** — opens a "Certificate of Authenticity" PDF
   for the invoice's first line item only (`item_index` hardcoded to `0`). Backend-
   generated via ReportLab in `billing.py`. Unrelated to #1.

Owner confirmed via question: the feature they want is **#1, linked from the invoice**
— NOT a new certificate feature. This doc plans that link.

---

## 3. CODEBASE STATE — WHAT'S ALREADY THERE (read-only research, confirmed)

### `frontend/src/pages/JewelleryCard.js` (445 lines)
- Route: `/jewellery-card`, admin/staff only (`App.js:59, 348-353`; karigar redirected out)
- Form state (`formData`): `customerName`, `purity`, `productName`, `customProductName`,
  `grossWeight`, `lessWeight`, `netWeight` (auto-calculated `gross - less`, L57-67), `huid`
- `PURITY_OPTIONS = ['24K999', '22K92', '20K84', '18K76']` (L16)
- `PRODUCT_OPTIONS` = fixed list of item names + `'OTHER'` (free text) (L18-27)
- Image state: `capturedImage` (data URL for preview), `imageFile` (raw File for sharing)
- `generateCardMessage()` (L89-112) builds the WhatsApp text: `NAME:`, `PURITY:`,
  `ITEM NAME:`, `GW/LW/NW` (only if gross weight > 0), `HUID:` (only if non-empty)
- `shareToWhatsApp(phoneNumber, centerName)` (L132-187): Web Share API first (mobile,
  includes image as File), falls back to `wa.me` link + auto-download of the image
- Two send buttons: Shreeji (`917435019019`) and VAB (`917016348099`) — hardcoded, L411-424
- `handleReset()` (L190-203) clears the whole form — reusable escape hatch if a prefill
  is wrong; no new code needed for this

### `frontend/src/components/billing/InvoiceCard.js` (876 lines)
- Per-item list block, L663-730: renders each `detail.items[idx]` with a photo thumbnail
  (upload via `uploadItemImage`, or gallery pick via `ImagePickerModal`/`selectGalleryImage`),
  description, purity, net weight, HUID badge, HUID-exempt badge, and (admin + Finalized
  only) "Add/Edit HUID" and "Mark Exempt" buttons.
- Existing icon-button pattern to copy: `Btn` component (L871-874) — `icon`, `label`,
  `onClick`, `color`. Used throughout for Print/Share/Cert/Edit Pay/etc. (L272-306).
- `item.item_image` is a relative path; full URL built as
  `` `${process.env.REACT_APP_BACKEND_URL}${item.item_image}` `` (L685) — same pattern
  needed to fetch an existing photo for prefill.
- `useNavigate` already imported (L2) — `navigate('/jewellery-card', {...})` is a one-liner.

### `backend/app/models/billing.py` → `InvoiceLineItem` (L38-75)
Relevant fields already on every line item: `description`, `sub_description`, `purity`,
`gross_weight`, `less_weight`, `net_weight`, `huid` (Optional[str]), `huid_exempt` (bool),
`item_image` (Optional[str], single URL).

**Purity mismatch to handle:** invoice purities are
`['24K','23K','22K','20K','18K','16K','14K','9K','Silver 92.5%','Silver 99.9%','Platinum']`
(`InvoiceCard.js:45`) vs. Jewellery Card's `['24K999','22K92','20K84','18K76']`. Only
24K/22K/20K/18K have a direct equivalent:

| Invoice purity | Jewellery Card purity |
|---|---|
| `24K` | `24K999` |
| `22K` | `22K92` |
| `20K` | `20K84` |
| `18K` | `18K76` |
| anything else (23K/16K/14K/9K/Silver/Platinum) | no match — leave default, staff picks manually |

No backend changes needed anywhere. No new DB fields, no new collection, no new
endpoint — matches "generate on-demand" decision (§4).

---

## 4. DECISIONS ALREADY MADE (so we don't re-litigate at home)

Answered by owner via question during planning:

1. **Which existing thing is "Jewellery Card"?** → The WhatsApp-to-testing-center tool
   (`JewelleryCard.js`), not the invoice Cert button.
2. **Whole invoice or one item at a time?** → **Staff picks per item** — the button sits
   on each individual line item inside the invoice, not once per invoice.
3. **Save the card for later, or generate fresh each time?** → **Generate on-demand.**
   No persistence, no new "jewellery_cards" collection. Every click builds a fresh
   pre-filled form from the invoice's current data.

Additional calls made during planning (flag if you want these changed before building):
- The "Send to Testing Center" button appears on items in **any** invoice status
  (Draft/Estimate/Finalized) — not just Finalized. Easy to restrict later if wrong.
- **Not** expanding Jewellery Card's purity list to cover 23K/16K/14K/9K/Silver/Platinum
  in this pass — that's a separate, larger change to a tool used for external
  communication with testing centers.

---

## 5. IMPLEMENTATION PLAN

### File 1: `frontend/src/components/billing/InvoiceCard.js`
- Import `Send` icon from `lucide-react` (icon already used elsewhere in the file for a
  different button at L273 `Share2` — need a distinct icon; `Send` is unused so far,
  confirm no collision before adding).
- In the per-item render block (L663-730), add a new icon-only button next to the
  existing photo/gallery icons (near L683-699), visible to admin + staff (hide for
  karigar — but `InvoiceCard` doesn't currently branch on karigar, so gate with
  `user?.role !== 'karigar'` or reuse existing `isAdmin()/isStaff()` pattern from
  `JewelleryCard.js:31,49-54` for consistency).
- `onClick` navigates:
  ```js
  navigate('/jewellery-card', {
    state: {
      prefill: {
        customerName: invoice.customer_name,
        purity: item.purity,
        description: item.description,
        grossWeight: item.gross_weight,
        lessWeight: item.less_weight,
        huid: item.huid,
        itemImageUrl: item.item_image
          ? `${process.env.REACT_APP_BACKEND_URL}${item.item_image}`
          : null,
        invoiceNumber: invoice.invoice_number || 'Draft',
      },
    },
  });
  ```

### File 2: `frontend/src/pages/JewelleryCard.js`
- Add `useLocation` import from `react-router-dom`.
- On mount, read `location.state?.prefill`. If present:
  - `customerName`, `huid` → direct copy into `formData`.
  - `grossWeight` → `String(prefill.grossWeight || '')`, `lessWeight` similarly (the
    existing `useEffect` at L57-67 will auto-recompute `netWeight`).
  - `purity` → map through the table in §3; if no match, leave default `'22K92'`.
  - `productName` → set to `'OTHER'`, `customProductName` → `prefill.description`
    (uppercase, matching the existing `.toUpperCase()` convention at L322).
  - `itemImageUrl` → if present, `fetch()` the image, convert to a `File`/Blob, and set
    both `capturedImage` (data URL for preview) and `imageFile` (for `shareToWhatsApp`)
    — mirrors what `handleImageCapture` (L70-80) already does, just sourced from a URL
    instead of a file input. Wrap in try/catch; on failure, leave the photo slot empty
    and `toast.error('Could not load invoice photo — please attach one manually')`
    rather than blocking the whole prefill.
- Add a small banner above the form when prefill is active:
  `Pre-filled from Invoice {invoiceNumber} — {description}` (dismissible or just
  informational — no interaction needed).
- No changes to `generateCardMessage`, `shareToWhatsApp`, `PURITY_OPTIONS`,
  `PRODUCT_OPTIONS`, or the WhatsApp numbers.

### No backend changes
No new routes, no new Pydantic fields, no new Mongo collection, no new indexes.

---

## 6. VALIDATION CHECKLIST (before commit, per repo CLAUDE.md)

```bash
node -e "const c=require('fs').readFileSync('frontend/src/components/billing/InvoiceCard.js','utf8'); const o=(c.match(/\{/g)||[]).length,cl=(c.match(/\}/g)||[]).length; console.log(Math.abs(o-cl)<=5?'ok':o+'/'+cl);"

node -e "const c=require('fs').readFileSync('frontend/src/pages/JewelleryCard.js','utf8'); const o=(c.match(/\{/g)||[]).length,cl=(c.match(/\}/g)||[]).length; console.log(Math.abs(o-cl)<=5?'ok':o+'/'+cl);"
```

Then manually test in browser (dev server, `npm start` in `frontend/`):
1. Open an invoice with at least one item that has a purity of 24K/22K/20K/18K, a photo,
   and a HUID.
2. Click the new "Send to Testing Center" button on that item.
3. Confirm `/jewellery-card` opens with customer name, purity, item name, weights, HUID,
   and photo all pre-filled, plus the "Pre-filled from Invoice ..." banner.
4. Confirm "Reset Form" still clears everything.
5. Confirm the standalone flow (navigating to `/jewellery-card` directly, no invoice
   context) still works exactly as before — no prefill, blank form.
6. Test an item with a non-standard purity (e.g. Silver 92.5%) — confirm it falls back
   to the default purity instead of crashing.
7. Test an item with no photo — confirm the photo slot stays empty with no error, rather
   than the fetch failure toast.

### Changelog entry (mandatory per repo CLAUDE.md)
Add to `frontend/src/pages/Updates.js` → `UPDATES` array, e.g.:
```js
{ type: 'feat', title: 'Send items straight to testing centers from an invoice', desc: 'Tap an item in a bill and jump to Jewellery Card with customer, purity, weight, HUID and photo already filled in.', commit: '<hash>' },
```
Remember the trailing-comma rule (every block needs one except the last) and never
mention IE1/second-firm anywhere in this file.

---

## 7. DEPLOY (once built + committed at home)

```bash
# Frontend-only change — no backend touched
git push
ssh -i ~/Downloads/ssh-key-2026-03-22.key ubuntu@140.245.215.236
cd ~/navrang && git pull
docker compose build --no-cache frontend && docker compose up -d
docker compose logs --tail=50 frontend
```
