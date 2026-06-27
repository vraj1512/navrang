# Navrang Jewellers ERP — Domain Glossary

> Updated as decisions crystallise during design sessions.
> Implementation details do not belong here — only terminology and domain rules.

---

## Core Terms

**Jewellery Entry**
A supplier receipt document. Records the total weight, purity, wastage, fine payable, and extra charges for a batch of items delivered by one supplier. An entry can contain multiple items (rows), each from the same or different supplier. This is an *accounting* document — it drives the supplier ledger and settlement. It does not know about individual pieces, barcodes, or sale prices.
Status lifecycle: `pending` → `approved`.

**Stock Item**
A single physical jewellery piece in the shop. Identified by a `tag_number` (the short number on the physical tag, used at POS) and a `barcode` string (`NAV-YY-XXXXXXXX`, used for label printing). Created manually by staff after a supplier delivery — it is **not** auto-generated from a Jewellery Entry. These are *inventory* documents — they drive the sales floor and POS.

Status lifecycle — two starting points:
- **New supplier piece:** `pending_hallmark` → `sent_for_hallmarking` → `in_stock` → (`sold` | `reserved` | `on_approval` | `damaged`)
- **Import / already hallmarked:** starts directly as `in_stock`

Statuses:
- `pending_hallmark` — newly entered piece, waiting to go to BIS hallmark centre. **Default** for new supplier pieces.
- `sent_for_hallmarking` — dispatched to a hallmark centre (e.g. VAB, Shreeji).
- `in_stock` — hallmarked, on the shelf, available for sale.
- `reserved` — physically in shop but held for a specific customer (see **Reserved**).
- `on_approval` — piece is with a customer on trial; not yet sold (see **On Approval**).
- `sold` — invoice finalised.
- `returned` — transient status during a customer return; system flips to `in_stock` on completion.
- `damaged` — piece is bent, broken, or otherwise unsaleable as-is; needs repair or melt.
- `melted` — admin-only action; piece destroyed, HUID released to library.

**Stock IN**
The event of a new Stock Item being manually confirmed/saved into the system. Triggered by staff action — never automatically by a Jewellery Entry approval.

**Stock OUT**
The event of a Stock Item's status changing to `sold`. Triggered when the invoice that contains that item is **finalised** (not on draft creation, not on delivery).

**Jewellery Entry ↔ Stock Item relationship**
These are independent workflows. A Jewellery Entry is not a prerequisite for creating Stock Items. Stock Items carry an *optional* `jewellery_entry_id` reference — staff can pick which delivery batch a piece came from, but it is never required and never blocks any operation. No reconciliation warnings, no "closing" logic. The reference exists solely to enable future audit reports (e.g. "all pieces from Sonu's March delivery").

**Jewellery Entry Reference (on a Stock Item)**
An optional `jewellery_entry_id` field on a Stock Item. Links a piece back to the Jewellery Entry batch it came from for audit purposes only. Has no effect on workflow, pricing, or stock counts.

**Stock Item Pricing Rule**
A Stock Item stores only the *fixed* inputs needed to calculate price — never the price itself. Specifically:
- **Stored (fixed at stock entry):** net_weight_grams, purity, making_charges, making_code, addon charges (diamond, rhodium, hallmark, other), wastage_percent.
- **Never stored:** gold_rate_per_gram, gold_value, total_amount, gst_amount, customer_price.

At POS, the system fetches today's gold rate and calculates the price fresh every time. There is no "locked price" on a piece.

**Wastage (on a Stock Item)**
The wastage percentage associated with the supplier who supplied this piece, at this purity. Stored per Stock Item as metadata. Auto-filled from the Supplier's saved wastage profile (per-supplier, per-purity) when a supplier is selected during stock entry. Staff can override it. Used for cost/inventory-valuation calculations, not for modifying the physical weight fields.

**Supplier Wastage Profile**
A per-supplier, per-purity mapping of wastage percentages. Stored in the `suppliers` collection (`default_wastage` field). Auto-fills the wastage field during Jewellery Entry *and* Stock Item entry.

**Gross Weight**
The total weight of the piece as weighed on the scale at the time of stock entry. Includes stones, fitting parts, and any packaging.

**Less Weight**
All non-gold deductions from Gross Weight that are part of the piece itself — stones, diamonds, meenakari, fitting parts. A single combined field (not broken out per material). Optional — zero when a piece arrives without any stones.

**Packaging Weight**
The weight of non-piece materials included in the weigh-up — thread, box, fastener, etc. Separate from Less Weight. Optional — zero when the piece is weighed bare.

**Melting Ghat**
Gold dust or powder lost during the casting/manufacturing process. Some suppliers charge this as a weight deduction — e.g. "0.2g melting ghat on an 18g piece". Optional — only filled when the supplier explicitly accounts for it. This is distinct from Less Weight (stones) and from Packaging Weight.

**Net Weight**
`Gross Weight − Less Weight − Packaging Weight − Melting Ghat`. The pure gold weight of the piece. Auto-calculated by the system from whichever deduction fields are non-zero; never entered manually.

**Purity (Gold)**
Fixed enumeration: `916` (22K), `833` (20K), `750` (18K). Not free text. Silver purity tracked separately (module not yet designed).

**Firm**
One of two business entities: `NJ` (Navrang Jewellers, primary) or `IE1` (second firm, hidden). Stock Items are firm-scoped — NJ and IE1 maintain separate inventories.

**Metal**
Toggle: `Gold` or `Silver`. Gold module is designed first. Silver module is a future phase — no decisions made for Silver yet.

**HUID**
Hallmark Unique Identifier — a 6-character BIS-assigned code stamped on a hallmarked gold piece. Every piece that goes for BIS hallmarking gets one. When a hallmarked piece is melted down or returned by the customer, its HUID code may be eligible for reuse on a new piece of similar weight and category.

**HUID Manager**
A library of HUID codes that are available for reuse. Codes enter the library when a piece is melted or returned and its HUID is reclaimed. Codes leave the library when a stock item claims them. The library is a *helper tool* — staff pick from it manually; the system does not auto-assign or auto-validate.

Reuse eligibility rules (for UI filtering, never hard-blocking):
- **Weight range**: HUID from a 5.66g piece is eligible for items in the ~3g–8.5g range (±50% of the registered weight).
- **Category compatibility**: similar categories share codes (e.g. Pendant / Butti / Ring can share a HUID).
- **Mix Ornament**: a special category meaning "universal" — that HUID can be reused on any item regardless of category.

**HUID Library Entry**
A record in `huid_entries` representing one HUID code. Fields: `huid` (6 chars), `weight_grams` (the weight of the original piece), `purity`, `category`, `centre`, `issue_date`. Status: available for reuse or currently in-use (reference to which stock_item holds it). When a stock item claims this HUID, the entry is marked in-use. When the piece is returned or melted, the entry reverts to available.

**HUID Flow on a Stock Item**
1. Piece arrives from supplier → stock item created with status `pending_hallmark`.
2. Staff clicks "Send to Hallmark Centre" → status changes to `sent_for_hallmarking`.
3. Piece returns from centre with HUID → staff enters HUID on the stock item via one of two paths:
   - **New BIS code**: type the fresh 6-char code directly. The code is stored on the stock item. It does not automatically create a HUID Manager library entry — it only enters the library when the piece is eventually melted.
   - **Reuse from library**: pick an available HUID from the HUID Manager library, filtered by weight range and category compatibility. The chosen library entry is marked in-use and references this stock item.
4. Stock item status → `in_stock`. Piece is ready for sale.

**Melting a Stock Item (admin-only)**
An explicit "Melt" action on a stock item, available to admin role only (not staff). When executed:
1. Stock item status changes to `melted`.
2. If the piece had a HUID that came from the HUID Manager library, that library entry reverts to available.
3. If the piece had a brand-new BIS HUID (not from the library), a new HUID Manager library entry is created automatically as available, so the code can be reused in future.
4. Piece disappears from active stock count.
5. Audit log created: piece barcode, HUID released, who authorised, date.

**Full HUID Lifecycle**
`New BIS code assigned at hallmarking centre` → `staff enters code on stock item` → `piece sold` → `customer returns piece` → `piece back to in_stock, HUID still in use` → `piece eventually melted (admin action)` → `HUID released to HUID Manager library as available` → `reused on a new piece of similar weight and category`

**Custom Order / Karigar Work**
A piece made to a customer's specification by a karigar. Three cases determine whether it enters stock:

- **Made-to-order, immediate delivery** — piece is made for a specific customer and delivered directly. Never enters `stock_items`. Lives only in the Orders module with no tag number.
- **Speculative karigar work** — karigar brings unsolicited finished pieces hoping the shop buys them. Treated identically to a supplier delivery: enters `stock_items` as `in_stock` with a tag number.
- **Paid now, deliver later** — customer pays today, delivery is months away. Piece is made within a week. Enters `stock_items` as `reserved`, linked to the customer's order via `order_id`. If the order is cancelled before delivery, staff can flip the piece back to `in_stock` and sell it to anyone. When the customer collects, the piece flips from `reserved` → `sold` on invoice finalisation.

**Returned (Stock Status)**
A Stock Item that came back from a customer. Status flips directly back to `in_stock` when the return is processed — the piece returns to the shelf and is available for sale again. The HUID is still stamped on the physical piece and remains "in use" in the HUID Manager. HUID does *not* re-enter the available library on a customer return.

**Reserved (Stock Status)**
A Stock Item is `reserved` when it is physically in the shop but not available for general sale. Two sub-cases:
1. Showroom piece set aside for a customer who is coming back shortly to pay (no order linkage; staff manually reserves it).
2. A finished piece linked to a paid order awaiting future delivery (has an `order_id` on the stock item).
A reserved piece can always be freed back to `in_stock` by staff. When the linked customer's invoice is finalised, the piece automatically becomes `sold`.

**On Approval (Stock Status)**
A Stock Item is `on_approval` when a customer has physically taken the piece home or on trial — very common in jewellery retail ("show the family overnight, come back tomorrow"). The piece has left the shop but is not sold. If the customer confirms, an invoice is raised and status moves to `sold`. If the customer returns it, status flips back to `in_stock`. No HUID state change occurs during on-approval.

**Damaged (Stock Status)**
A Stock Item is `damaged` when it is bent, broken, or otherwise unsaleable in its current condition — e.g. a ring that got crushed, a chain with a broken clasp. The piece is not available for sale until repaired. An admin can either repair it (status back to `in_stock`) or melt it (status → `melted`, HUID released). No UI workflow for `damaged` is implemented yet — the status is reserved for future use.

**Tag Number**
A globally unique short integer on the physical tag attached to each piece. The single primary lookup field for POS. Staff type 4–5 digits → system finds the piece instantly. Stored as `tag_number: int`, uniquely indexed. The full barcode string on the label is derived from the tag number, but staff never type the full string.

Tag number ranges (fixed, never change):
- **0001–0999** — new stock, assigned sequentially starting from 0001.
- **1001–13999** — Online Munim import stock; these numbers match the physical tags already on the ~11 kg of existing stock and must be preserved exactly during the one-time import.
- **14000+** — new stock going forward, assigned sequentially after 0001–0999 is exhausted (counter skips 1000–13999 automatically).

Physical label prints just the number: `1058`. Staff type `1058` at POS. Simple.

`id = str(tag_number)`. POS lookup: `db.stock_items.find_one({"tag_number": 1058})`

**Barcode Symbol (on a Label)**
The machine-readable barcode printed on the physical label encodes only the tag number as a plain integer string (e.g. "1058"). When a barcode scanner reads the label, it returns "1058" — the same value staff would type. There is no NAV-26-XXXXXXXX format. The `barcode` field has been removed from the data model; `id` and `tag_number` are the only identity fields.

**Opening Stock**
The ~11 kg of existing gold inventory in Online Munim. Physical tags are already attached with tag numbers 1001–13999. These must be imported with their original tag numbers preserved — no re-tagging. Import is done via a one-time CSV script (not yet built). Until import is done, these pieces exist physically in the shop but are invisible to the ERP's stock module.

---

## Decided Rules

- Each physical piece = one Stock Item record (no bundling multiple pieces into one record).
- POS primary lookup: staff types `tag_number` (4–5 digits) → system returns matching `in_stock` piece and auto-fills all details.
- POS fallback lookup: search by item name / category → pick from list of `in_stock` pieces.
- If a POS line has no `tag_number` / `barcode`, it is `is_unstock: true` — no inventory effect on finalisation.
- Tag numbers are globally unique integers. New stock auto-assigned from 0001–0999, then 14000+. Import stock uses 1001–13999.
- Gold stock and Silver stock are separate (different metal type; Silver not yet designed).
- NJ stock and IE1 stock are separate (firm-scoped).
- Stock Item entry requires: item_name, category, gross_weight, less_weight, packaging_weight, purity, supplier, making_charge details.
- Autocomplete is provided for: category, item_name — saved from previous entries (same pattern as HUID Manager).
- HSN code auto-fills from category/item_name, using the same HSN lookup as POS invoice line items.
- All manually typed fields are persisted for future autocomplete suggestions.
- Voucher/reference images are compressed and uploaded to R2 (same pattern as Jewellery Entry).
- Making charge fields mirror the invoice line item addon fields exactly (no new fields invented).
