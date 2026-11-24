# Navrang ERP — Business Rules

The rules encoded in this codebase that you cannot guess and will break things if
you ignore. Read this before touching billing, stock, HUID, advances or rates.

**Scope:** verified against the working tree on 2026-09-29 (`f9e02bb2`). Every rule
cites where it is enforced. If a citation is wrong, fix the citation in the same
commit as your code change.

**Companion docs:** `CLAUDE.md` (how the app is put together), `docs/DEPLOYMENT_RUNBOOK.md`
(how to ship), `docs/TAG_PROFILES.md` (label printing).

Line numbers drift. Treat them as "look around here", not as exact addresses.

---

## 0. The three rules that matter most

If you read nothing else:

1. **One HUID lives in exactly one place.** A sale MOVES the code, it never copies it. (§3.1)
2. **Money never goes through a float.** Use `money_round()` / `Decimal`. (§1.1)
3. **Never widen a delete filter.** The 72-hour delivery cleanup and every purge path
   are narrow on purpose; one missing predicate destroys live financial records. (§12)

---

## 1. Money, rounding and totals

**1.1 Rupees are Decimal, HALF-UP, 2 dp. Weights are 3 dp.**
Never use Python `round()` or float arithmetic for money.
`round(2.675, 2)` returns `2.67` (banker's rounding plus float wobble) and silently
loses paise. Invoice INV/0044 once stored `185118.72164`.
*Where:* `backend/app/utils/money_utils.py:39-57`, `billing.py:268-308`,
tests `test_money_rounding.py`, `test_money_dust_scrub.py`.
*Breaks:* the invoice book stops balancing across invoices, reports and the ledger.

**1.2 Grand total is a whole rupee, HALF-UP, and never negative.**
`grand_total` is `_round_half_up(after_adjustments)` to integer rupees; a negative
total is a 422. The difference is stored in `round_off`.
*Where:* `billing.py:298-308`, `billing.py:542-543`, `test_money_rounding.py:39-52`.
*Breaks:* off-by-one rupee bills; reconciliation fails.

**1.3 User-typed money is re-parsed through `Decimal(str(x))` at the door.**
Never trust a float that arrived from JSON or the POS.
*Where:* `billing.py:268-281`, `test_money_rounding.py:54-57`.
*Breaks:* binary dust re-enters the book even when the output rounding looks right.

**1.4 Line money is recomputed server-side and never trusted from the client.**
On finalize, correct and split, the server rebuilds every line from raw inputs
(`_recalculate_invoice_money`) and rejects stored values that disagree
(metal value off by more than ₹0.01, net weight off by more than 0.005 g, GST mode mismatch).
*Where:* `billing.py:377-561`, `billing.py:4140-4167`.
*Breaks:* client-side price manipulation; inconsistent bills.

**1.5 Making-charge billable weight uses the owner's half-gram rule (2026-11-14).**
Weights are quantized to 3 dp first. Exact whole grams stay exact; any fraction
from `.001` up to and including `.500` rounds UP to the half gram (`5.001`–`5.500`
→ making on `5.5` g); any fraction above `.500` rounds UP to the next whole gram
(`5.501`–`5.999` → making on `6` g). It applies **only** to per-gram making
charges, never to the gold value. Backend and frontend must agree exactly.
*Where:* `money_utils.py:calculate_making_weight`, `billing.py:_making_billable_weight`,
`frontend/src/utils/makingWeight.js`, tests `test_audit_gold_money_2026_11_14.py` (F1),
`makingWeight.audit.test.js`.
*Breaks:* making charges wrong by up to a gram per piece; POS preview ≠ stored bill.

**1.6 Discount cannot exceed the invoice value; old gold cannot exceed value after discount.**
`discount > gross` → 422. `exchange_value > gross - discount` → 422. Discount percent capped at 100.
*Where:* `billing.py:528-541`. *Breaks:* negative taxable base, wrong GST.

**1.7 Payments may not exceed payable, with a ₹1 tolerance — counted NET.**
`net_payments_total > grand_total - advance_amount + 1` → 400, where net =
`amount − refunded_amount` per payment (`_net_invoice_payment_total`). The
finalize guard, finalize balance, edit path and correction path all use the
same net total (audit F4).
*Where:* `billing.py:_validate_invoice_for_finalization`, `billing.py:_finalize_invoice_in_transaction`.
*Breaks:* over-collection, negative `balance_due`, or blocking fully-paid bills
that carry a partial refund.

---

## 2. Firm scoping (NJ primary, IE1 second firm)

**2.1 Invoice visibility is STRICT per firm.**
IE1 queries see only `firm_id:"IE1"`. NJ queries see NJ **and** legacy rows with no `firm_id`.
*Where:* `billing.py:311-315` (mirrored at `:2030`, `:2137`, `:4258`), `test_billing_stock_safety.py:58-73`.
*Breaks:* cross-firm leak; NJ totals inflated by IE1 sales.

**2.2 Other firm-scoped collections use an OWNER-WIDE IE1 view.**
For non-invoice collections, `firm_scope_filter("IE1")` deliberately includes
`IE1`, `NJ`, `None` and missing. The owner runs IE1 as a "see everything" mode for
ledger and settlements.
*Where:* `backend/app/dependencies.py:326-331`.
*Breaks:* reusing this helper for invoices destroys the strict rule in 2.1; reusing
the invoice filter for ledger hides the owner's NJ ledger.

**2.3 Invoice number series.**
NJ: `NJ/1/INV/{seq:04d}`. IE1: `IE1/{seq:04d}`. Estimates: `NJ/1/QUO/...`, `IE1/QUO/...`.
Counters are per-firm Mongo counter documents.
*Where:* `billing.py:3706-3712`, `:4796`, `:5051-5055`.

**2.4 Invoice numbers are never reused.**
Allocation walks the counter forward, skips numbers already on an invoice, and skips
numbers consumed by a `finalized_to_estimate` audit record. `repair-counter` only
lowers to the high-water mark of live plus consumed numbers.
*Where:* `billing.py:3714-3752`, `:3765-3861`. *Breaks:* two sales share a number; GST/audit failure.

**2.5 Drafts must NOT store `invoice_number: null`.**
Pop the field before insert so the partial unique index skips the document. MongoDB 8
indexes explicit nulls even under `sparse`, so two drafts would collide.
*Where:* `billing.py:1025-1029`. *Breaks:* draft creation fails with `DuplicateKeyError`.

**2.6 Cashfree is NJ-only.**
Every Cashfree query and write hardcodes `firm_id:"NJ"`; IE1 is rejected.
*Where:* `cashfree_payments.py:160,176-178,507-515,542,598,615,627,658,667`.
Do not add IE1 gateway support.

**2.7 Advances are usable ACROSS firms (owner decision 2026-09-29).**
An advance created under one firm may settle an invoice of the other firm, in either
direction. The advance keeps its own `firm_id`; nothing rewrites it. Two guards still
hold: the caller must be operating in the INVOICE's firm, and the advance must belong
to the same customer. See §5.7 and §5.8.

---

## 3. HUID (BIS Hallmark Unique ID)

**3.1 One HUID lives in exactly ONE place.**
On an IE1 sale, each sold piece's HUID is inserted into `huid_entries` and then
**removed** from the piece (`huid` cleared, recorded in `released_huids`). It is a
move, never a copy. NJ sales skip this step, because an NJ bill prints the HUID on the
invoice itself.
*Where:* `billing.py:4384-4453` (push), `billing.py:4314-4343` (clear);
link path `stock.py:3299-3358`, `:3270-3296`; test `test_huid_manager_rule.py`.
*Breaks:* duplicate HUIDs; one HUID effectively sold to two customers.

**3.2 Cancelling a restored bill pulls released HUIDs back, but only if still free.**
`_pull_released_huids_back` deletes the `huid_entries` row and puts the code back on
the piece, but **skips** any code another product has already taken (it stays in the
Manager). A failure here is logged, never fatal to the restore.
`released_huids` is the memory that makes cancellation safe.
*Where:* `billing.py:4346-4381`, called from `billing.py:1353-1370`;
`test_huid_manager_rule.py::test_a_huid_another_product_used_is_never_duplicated`.
*Breaks:* the same HUID on two pieces, or a cancelled sale that cannot restore stock.

**3.3 HUID codes are exactly 6 uppercase alphanumerics.**
Regex `^[A-Z0-9]{6}$`, stored uppercased.
*Where:* `billing.py:4311`, `models/huid.py:44-50`, `stock.py` `_HUID_CODE_RE`.

**3.4 HUID Manager purity is only 916 / 833 / 750.**
A closed `Literal["916","833","750"]`. Commercial 21K/875 maps to government **833**.
14K/585 is not a valid HUID purity.
*Where:* `models/huid.py:15,36`; `utils/stock_purity.py::huid_touch_for_stock` (`875 → 833`);
`billing.py:4310`. *Breaks:* wrong purity sent to BIS, or a silent push skip when the
touch is unsupported (`purity` is None).

**3.5 Importing a HUID from the Manager must match the piece exactly.**
Purity, weight (3 dp), category (case-insensitive), centre and issue date must all equal
the Manager record, otherwise 409 with a field-by-field reason. The Manager record is
authoritative; a mismatch means the wrong physical piece.
*Where:* `stock.py:708-780`.

**3.6 Claiming a Manager HUID is atomic and consumes the entry.**
Stock insert and `huid_entries.delete_many` run in one transaction; if another stock
entry took a selected HUID, the whole insert fails with 409.
*Where:* `stock.py:783-821`.

**3.7 Deleted HUIDs may be re-registered.**
Uniqueness is a partial index on non-deleted rows only. Create returns 409 only when a
live entry exists; delete is a soft delete.
*Where:* `huid.py:310-321`, `:397-415`.
*Breaks:* if you make it a plain unique index, a melted piece's code can never be reissued.

**3.8 Selling post-July-2026 HUID stock on IE1 needs four-eyes admin approval.**
A piece with a non-empty HUID and (`bis_july2026` OR `issue_date >= 2026-07-01`) is
"restricted". Finalizing such an IE1 bill consumes a `pending_approvals` row of type
`ie1_huid_sale` whose `invoice_fingerprint` matches the bill exactly, else 409.
*Where:* `billing.py:1835-1846`, `:1881-1925`, `:4488-4493`; `test_billing_stock_safety.py:155-213`.
*Breaks:* restricted stock sold unreviewed, or fingerprint drift blocking every IE1 HUID sale.

**3.9 Pushing HUIDs to the Manager is additive, idempotent and never fatal.**
It skips bis-July-2026 pieces and codes that already exist. Errors are swallowed
because this path must never touch money or block a finalize.
*Where:* `billing.py:4408-4447`, `stock.py:3313-3352`.

---

## 4. Stock lifecycle, statuses and inventory

**4.1 Stock status lifecycle.**
`pending_hallmark → sent_for_hallmarking → in_stock → sold | reserved | on_approval | damaged`.
Imports start as `in_stock`. `returned` is transient. `melted` is admin-only.
*Where:* `models/stock.py:13-24`.

**4.2 Finalize claims only clean, unsold, tag-verified stock.**
The claim requires `deleted_at: None`, `status:"in_stock"`, `invoice_id: None`, and one of
`tag_workflow_required != True`, `tag_workflow_state == attached_tallied`, or
`allow_no_tag_sale`. Exactly one document must be modified or the whole transaction aborts.
*Where:* `billing.py:4051-4092`; `test_billing_stock_safety.py:117-152`.
*Breaks:* two bills claiming one tag; selling an unverified or mislabelled piece.

**4.3 A tag cannot appear twice on one invoice.** Duplicate barcode → 409.
*Where:* `billing.py:4033-4047`; `test_billing_stock_safety.py:23-31`.

**4.4 A billed line must match the stock record.**
Net weight within 0.005 g, normalized purity equal to `stock_items`, and `item_id` equal
to the tag id.
*Where:* `billing.py:4140-4167`. *Breaks:* billing a different piece than the one scanned.

**4.5 `stock_items.invoice_id` carries TWO dialects.**
It holds either the invoice **UUID** (written by finalize) or the human **invoice number**
(written by admin "link invoice" and the IE1-clear flow). Every lookup must accept both.
*Where:* `stock.py:1415-1423` (builds `sold_refs` from both), `stock.py:3593`.
*Breaks:* sold items vanish from stock lists; false orphan alarms.

**4.6 Soft delete vs hard delete of stock.**
Delete is blocked for `sold` or invoiced items; otherwise it stamps `deleted_at`.
Trash restore refuses to revive a `sold`/invoiced item.
*Where:* `stock.py:3140-3177`, `purge.py:871-877`. *Breaks:* phantom inventory.

**4.7 Sets ("sold together") are informational, and capped at 10 tags.**
`set-link` requires 2–10 distinct tags, refuses tags already in another set, and refuses
sold or invoiced tags. Members stay individually sellable; the link never blocks billing.
*Where:* `stock.py:3799-3903`, `stock.py:3756-3765`.
*Breaks:* sets silently become a selling restriction.

**4.8 Sets dissolve when fewer than 2 live members remain.**
On sale-claim, delete or unlink, if fewer than 2 live unsold members remain, the group id
is cleared from all members.
*Where:* `stock.py:3936-3958`, `billing.py:4093-4131`, `stock.py:3179-3204`.

**4.9 OG net weight is informational only.**
`og_net_weight_grams` (true metal weight without bed or stones) is stored for records and
reports and is **never** used by selling weight, POS, tags or invoices. Zero and blank
normalise to None. Staff cannot edit it after RFID verification.
*Where:* `models/stock.py:111,310-311`, `stock.py:2961`, `test_stock_og_net_weight.py`.
*Breaks:* bills and weights change silently if someone "syncs" OG into net weight.

**4.10 Financial and identity fields are locked down.**
Non-admins cannot edit pricing (`making_charges`, `wastage_percent`, `diamond_charges`,
`rhodium_charges`, `hallmark_charges`, `other_charges`, `addons`) at any stage. After
`attached_tallied`, non-admins cannot edit product identity, weights, HUID or supplier
fields. RFID fields and storage location change only via scan verification.
*Where:* `stock.py:2933-2974`, `stock.py:2886-2910`. *Breaks:* staff silently repricing or relabelling stock.

**4.11 Copper-core pieces carry no HUID.**
If a "copper core" addon has weight > 0, `huids` is cleared, `hallmark_state` becomes
`stamped_no_huid`, and `has_bis_hallmark` is false. Copper-core pieces are BIS-exempt.
*Where:* `stock.py:186-188`, `:2999-3003`.

**4.12 Purity presets are a closed list.**
22K/916, 21K/875, 20K/833, 18K/750, 14K/585 with aliases. Imports must resolve to one
preset; non-standard or ambiguous purity is flagged for manual review.
*Where:* `utils/stock_purity.py:6-45,64-101`, warnings in `stock_report.py`.

**4.13 Melted stock is admin-only.** Only the `stock.melt` permission can set or restore `melted`.
*Where:* `stock.py:2924-2931`, `:3706-3716`. Melting destroys a physical asset record.

---

## 5. Advances

**5.1 Advance use is atomic, idempotent and balance-guarded.**
`find_one_and_update` on `{status: Active, remaining_amount >= amount, usage key not present}`,
with `balance_due` decremented in the same transaction. An exact retry is a no-op; a changed
payload reusing the same key is 409.
*Where:* `advance.py:318-514`; `test_advance_use_safety.py:195-297`.
*Breaks:* double-spend or lost money.

**5.2 An advance cannot exceed the invoice balance due.** `amount_used > balance_due + 0.005` → 400.
*Where:* `advance.py:438-443`.

**5.3 Fully consumed advances are HARD-purged.**
When `remaining_amount` hits 0 on any consumption path, the advance is `delete_one`d.
No archive, no lingering "Used" rows. This is an explicit owner decision (2026-09-24) and
the owner rejected archiving. A one-time migration purged 114 legacy zero-balance rows
(`advance_purge_log/purge-2026-09-24`).
*Where:* `billing.py:4591-4596`, `advance.py:502-510`. Do not "re-add an archive flow".

**5.4 Cancelling a bill recreates a purged advance with the SAME id.**
If the advance row is gone but the bill's `advance_breakdown` references it, restore
recreates it (or tops up a previously recreated one); a duplicate-key on `id` is tolerated.
*Where:* `billing.py:1420-1481`, `:1373-1417`; `test_billing_reversal_transactions.py:273-284`.
*Breaks:* the customer's money is lost on cancellation.

**5.5 Advance balances must reconcile.** `remaining + used == amount` within ₹0.01,
`used <= amount`, `remaining >= 0`. Legacy rows missing `remaining_amount` are normalised
inside the transaction.
*Where:* `billing.py:4170-4244`, `:1373-1417`, `advance.py:398-436`.

**5.6 An advance on a bill requires a customer and cannot exceed the total.**
`advance_amount > grand_total` → 400. `advance_amount > 0` with no `customer_id` → 400.
*Where:* `billing.py:4292-4295`.

**5.7 An advance may be used ACROSS firms (owner decision 2026-09-29).**
An NJ advance may settle an IE1 invoice and vice versa. The old rule that the advance's
`firm_id` had to equal the invoice's was overruled and removed from the settle endpoint.
`use` never rewrites the advance's own `firm_id`, and neither finalize nor the correction
path filters the candidate advances by firm any more.
Two guards remain, and must not be relaxed:
- the caller must be operating in the **invoice's** firm (a firm-context check,
  `advance.py:352-357`),
- the advance must belong to the **same customer** (`advance.py:393-395`).
*Where:* `advance.py:386-395`, `billing.py:4521-4531` (finalize candidate query),
`billing.py:1622-1626` (`_allocate_invoice_advances_in_session`, which was already
firm-agnostic).
*Breaks:* rejecting a legitimate cross-firm settlement, or - worse - relaxing the
customer check and letting one customer spend another's money.

**5.8 A purged advance is recreated in its ORIGINAL firm, not the invoice's.**
Fully consumed advances are hard-purged (§5.3). When the bill is later cancelled, the
recreated advance takes `firm_id` from the invoice's `advance_breakdown` snapshot, which
records the advance's own firm at allocation time. It only falls back to the invoice's
firm for legacy invoices whose snapshot predates this field.
*Where:* `billing.py:1445`, `billing.py:4607-4613` and `billing.py:1707-1713` (the two
snapshot builders in billing), `advance.py:486-495` (the third builder, in the manual
settle endpoint), `billing.py:1529-1548` (firm carried into the restore);
tests `test_advance_cross_firm_restore.py` and the "third advance_breakdown writer"
block in `test_advance_use_safety.py`.
*Breaks:* an NJ advance used on an IE1 bill would come back as an IE1 advance on
cancellation, so the customer's money reappears in the wrong firm.

**There are exactly three places that append to `advance_breakdown`.** All three must
record `firm_id`. The settle endpoint was missed on the first pass and only caught by
adversarial review, so if you add a fourth writer, record the firm there too.

**5.9 The POS "advance available" figure is firm-agnostic too.**
`get_customer_mini360` (`billing.py:783-832`) sums the customer's active advances with
no firm filter, matching the owner ruling and `CustomersPage`. Its `recent_invoices`
stay strictly firm-scoped. Before this, the POS showed "0 advance available" for a
customer whose only advance sat in the other firm, even though the finalize path would
have accepted it - the feature worked but was invisible.

---

## 6. Finalize, cancel and delete invariants

**6.1 Finalize is one transaction behind a status lock.**
Lock via `find_one_and_update` from `status in [Draft, Estimate]` to `"Finalizing"`. The lock
query must exclude `Finalizing`, or a stuck lock re-increments the invoice counter.
Counter allocation, stock claim, advance deduction and the status flip all commit together
or not at all.
*Where:* `billing.py:4474-4485`, `:4456-4633`, `:4664-4682`. *Breaks:* ghost bills; double-charged advances.

**6.2 Finalize is idempotent on `Idempotency-Key`.** A replay returns the existing invoice.
*Where:* `billing.py:4261-4264`, `:4644-4656`.

**6.3 Only Draft/Estimate can be finalized; only Finalized can be cancelled.**
*Where:* `billing.py:4265-4269`, `:2144-2156`.

**6.4 Finalized invoices are SOFT-deleted; drafts are HARD-deleted.**
Finalized → `status: "Cancelled"` plus `deleted_at` and `deleted_by_username`, images kept.
Drafts → `delete_one`, R2 images freed unless another invoice references the key.
*Where:* `billing.py:2202-2230`, `:2062-2089`. Financial history is legally required.

**6.5 Delete or cancel is blocked by verified Cashfree money.**
A verified Cashfree payment, or an ACTIVE / VERIFIED_PENDING_POST / REVIEW_REQUIRED request,
blocks delete, cancel, correct, split and manual payment.
*Where:* `billing.py:2032-2050`, `:2158-2168`, `:3211-3224`, `:3000-3017`.
*Breaks:* deleting a bill whose money was actually collected.

**6.6 IE1 "clear bill" is a permanent, no-restore delete (admin only).**
It deletes the invoice document (not a soft delete), keeps stock sold and advances deducted,
and writes the audit plus delete in one transaction. NJ bills are always refused.
*Where:* `billing.py:2253-2382`. *Breaks:* stock silently returned, advance money re-credited,
or an NJ bill destroyed (a GST violation).

**6.7 Restore-on-cancel requires the exact invoice link.**
Restore only matches `status:"sold"` and `invoice_id == this invoice id`; a mismatch is 409.
*Where:* `billing.py:1331-1352`. *Breaks:* un-selling another bill's tag; inventory double count.

**6.8 Verified Cashfree payments cannot be forged or removed.**
Payment arrays are validated: forged `verified`/`cf_payment_id` rows are rejected, and
verified rows must be preserved on every edit.
*Where:* `billing.py:127-200`.

---

## 7. Split invoice and split collection

**7.1 A split keeps at least one item on the original, and allocates discount and advance
without overpaying either side.** Cannot move all items. New discount ≤ original. New
advance ≤ original. Each side's payments plus advance ≤ its total. Totals reconcile within ₹1.
*Where:* `billing.py:3226-3293`, `:3128-3158`. *Breaks:* money created or destroyed by a split.

**7.2 Split is blocked on IRN-issued, old-gold-exchange, refunded or Cashfree-locked invoices.** 409.
*Where:* `billing.py:3204-3224`, `:3141-3142`.

**7.3 The split-collection link amount is the SERVER's `balance_due`, and a remainder below
₹1 cannot become a link.**
Manual part-payments are recorded first (UTR mandatory for non-cash). The link is minted for
the server-reported remainder. A leftover of `0 < leftover < 100` paise aborts with guidance;
≤ ₹0.50 is treated as settled. One active link per invoice. Link creation is blocked while a
request is pending.
*Where:* `frontend/src/components/billing/SplitCollectionModal.js:35-41,144-151,202-211`;
server guards `cashfree_payments.py:504-515`.
*Breaks:* a link for the wrong amount; over-funded invoices.

---

## 8. Tax, GST and e-invoice

**8.1 NJ is GST-taxed; IE1 is tax-free.**
NJ uses 1.5% CGST + 1.5% SGST (intra-state) or 3% IGST (inter-state). IE1 forces
`tax_mode = "none"` and no HSN. `convert-firm` adds 3% when moving to NJ and strips it for IE1.
*Where:* `billing.py:389-390`, `:493-495`, `:549-556`, `:4820-4900`.

**8.2 Tax mode is inferred from stored `tax_details`, not recomputed from the address.**
`_infer_invoice_tax_mode` reads IGST > 0 → igst, any CGST/SGST > 0 → cgst_sgst, else none.
*Where:* `billing.py:318-331`. *Breaks:* silently switching an IGST bill to CGST+SGST.

**8.3 Place of supply defaults to Gujarat (24).**
An unknown or blank state, or a bad GSTIN prefix, falls back to `"24"`.
*Where:* `utils/gst_state_codes.py:57-60`. *Breaks:* inter-state bills classified as intra-state.

**8.4 E-invoice: B2B GSTIN required, one IRN, cancel to re-submit.**
Only Finalized B2B invoices with a buyer GSTIN can be e-invoiced. A second submit is 409
until cancelled. IRN-issued invoices are locked from split and manual edit.
*Where:* `einvoice.py:211-215`, `:233-290`, `billing.py:3204-3205`, `:3013-3014`.

**8.5 Customer upsert never overwrites an existing name; contact is identity.**
Matching prefers the selected `customer_id`, then phone (`contact`), then name. Blank POS
fields never erase stored KYC. A phone collision is swallowed so the bill still saves.
*Where:* `billing.py:613-712`. *Breaks:* customers silently renamed or relinked.

---

## 9. Rates

**9.1 Only an admin sets gold rates, and there is one rate per date.**
Rate create/update/delete are admin-only. A second create for the same date is 400; use PUT.
*Where:* `gold_rates.py:461-481`, `:556-560`, `:784-787`.

**9.2 21K is derived as 24K × 0.875 (exact decimal) and is never a saved field.**
Single source `GOLD_21K_FACTOR = Decimal("0.875")`. Other purities use saved rates with
fallbacks (18K = 0.75, 14K = 0.585, 20K = 0.89).
*Where:* `utils/gold_rates.py:14-42`, `gold_rates.py:725-739`.
Six hand-copied `0.875` sites previously caused cross-module price drift. Check for
stragglers (see §14.6).

**9.3 The 22K-with-GST rate is 24K-with-GST × 0.92**, derived on create. *Where:* `gold_rates.py:503`.

**9.4 Rate reads fall back to the latest available date.**
A requested date with no rate uses the most recent rate at or before it, else the latest overall.
*Where:* `gold_rates.py:700-716`. POS must not hard-fail on a holiday.

**9.5 An order's gold rate is locked at order time.**
Orders store `locked_gold_rate` and recalculate from it. A quoted price is a contract.
*Where:* `models/order.py`, totals in `orders.py`.

---

## 10. Ledger

**10.1 The ledger excludes soft-deleted entries and settlements.**
Jewellery entries with `status:"deleted"` and settlements with `deleted_at != None` are
excluded from balances.
*Where:* `ledger.py:74-77`, `:109-110`; `test_ledger_soft_delete.py`.

**10.2 `get_ledger()` returns models on a cache MISS and dicts on a cache HIT.**
It is a route handler reused as a function. Internal callers (exports, purge, reports) must
handle both with an `isinstance(item, dict)` branch, and must pass a real `Request`.
*Where:* `ledger.py:35,61-65,211-223`. *Breaks:* attribute access 500s on cache hits; broken
firm verification and audit IP when `Request` is None.

**10.3 Invalidate `ledger:*` after any settlement or jewellery mutation.**
The ledger is cached for 30 minutes.
*Where:* `ledger.py:223`, `approvals.py:153,182,221,234,238,595`, `delivery.py:618`, `jewellery.py:163`.

**10.4 Nang (diamond/stone setting) suppliers never move gold.**
Suppliers whose name matches `/nang\s*sitting/i` (Haydarbhai, Sefudinbhai) or carry
`supplier_type:"nang"` bill per-piece labour: C and S are both swarovski piece counts,
`rate_per_pc` is usually ₹6, `pota_amount` is an extra ₹ line. They also sell small goods
(moti etc, `item_kind:"goods"`). Their items MUST have `fine_payable`, `net_weight`,
`gross_weight` all zero; the ₹ total lives in `extra_charges`, so the existing cash ledger
math applies unchanged. `item_kind` is `'nang'|'goods'|None`; the model rejects non-zero
gold on nang/goods items and checks `extra_charges` against `(c_pcs+s_pcs)*rate_per_pc+pota_amount`
(±₹1). Legacy nang entries in prod have NO `item_kind` — detect them by supplier, not by field.
*Where:* `models/jewellery.py` (`validate_nang_item`), `routers/ledger.py` item passthrough,
`frontend/src/features/nang/nang.js` (shared contract), `test_nang_items.py`.
*Verified against real vouchers 2026-11-23:* C-376=2256 S-22=132 TO=2388; 871×6=5226 +209 Pota =5435.

---

## 11. Debits and installments

**11.1 Debits: firm-scoped, soft-deleted, and payment rows are never deleted.**
Payment rows are described in code as "immutable financial evidence". Staff need approval and
cannot delete a debit that has payments; only an admin can archive one.
*Where:* `debits.py:29-55`, `:501-589`; `test_debit_installment_transactions.py`.

**11.2 Installment reads ARE firm-scoped (changed 2026-11-24, isolation fix L6).**
NJ sees NJ+legacy plans; IE1 is owner-wide and still sees every plan of a shared
customer. Mutations (update/delete/pay) pre-check the plan is visible to the
session firm. The old "NOT firm-scoped" rule conflated cross-firm usability with
NJ visibility of IE1 money and leaked the moment IE1 created a plan.
*Where:* `installments.py` (`_plan_or_404_in_firm`, read handlers);
`tests/test_installments_firm_isolation.py`.

**11.3 An installment plan with any payment cannot be deleted** (400). Reminders are
auto-cancelled instead of blocking; schedules are soft-deleted.
*Where:* `installments.py:536-578`.

**11.4 Installment payment methods are a closed whitelist:**
`cash, card, bank_transfer, upi, cheque, online`. *Where:* `installments.py:80-86`.

**11.5 Payment totals use a ₹0.005 tolerance and clamp.**
`paid_amount` is clamped to `[0, total]`; over-payment is 400; `is_active` is false when
remaining ≤ tolerance. *Where:* `installments.py:32,89-130`.

---

## 12. Delivery and challans

**12.1 Delivery tokens expire after 90 days by default; legacy tokens never expire.**
`DELIVERY_TOKEN_TTL_DAYS` (env, default 90). Only vouchers carrying `token_expiry` can expire,
so already-printed paper keeps working.
*Where:* `delivery.py:105-129`, `:174-186`.

**12.2 Delivery confirmation is token-gated and single-shot, with no auth.**
Confirm is guarded by `delivery_token` and `delivery_status != delivered`; a second confirm is 409.
*Where:* `delivery.py:548-613`.

**12.3 Manual delivery stubs are flagged `is_manual_delivery: True`.**
Set **only** on stubs created by `POST /delivery/settlements` and `/delivery/supplier-returns`.
Real settlement and supplier-return records also carry a `delivery_token` once their PDF is
downloaded, but they do **not** have `is_manual_delivery`.
*Where:* `delivery.py:683-740`, `:743-783`.

**12.4 The 72-hour delivery cleanup MUST filter `is_manual_delivery: True`.**
Cleanup deletes only delivered, tokened, manual stubs older than 72 hours. Removing that
predicate permanently deletes live settlement and supplier-return records.
*Where:* `backend/app/scheduler/jobs.py:184-197`.
**This is the single most destructive mistake available in this codebase.**

**12.5 Bring-back challans: a permanent delete requires a prior soft-delete.**
404 unless the challan is already soft-deleted and firm-matches. The audit warns IRREVERSIBLE.
*Where:* `bring_back_challan.py:440-481`.

**12.6 A bring-back challan's delivery receipt is set only by the public token flow.**
The update endpoint refuses to set delivery receipt status directly.
*Where:* `bring_back_challan.py:242-251`.

---

## 13. Purge and trash

**13.1 Supplier purge requires ZERO pending balance.**
Eligible only when both fine and cash pending are 0. Purge then permanently deletes entries,
settlements, approvals, and voucher images/PDFs.
*Where:* `purge.py:26-152`, `:153-341`. Never purge a supplier you still owe, or who owes you.

**13.2 Trash is admin-only and allow-listed (15 collections).**
`ALLOWED_TRASH_COLLECTIONS` = invoices, users, customers, suppliers, orders, cash_flow_entries,
order_templates, supplier_returns, bring_back_challans, stock_items, jewellery_entries,
huid_entries, settlements, cash_deposits, installment_plans.
Restore and permanent-delete re-check that the record is still soft-deleted (a race guard), and
every permanent delete is audited.
*Where:* `purge.py:682-687`, `:791-842`, `:843-893`.

**13.3 Trash restore refuses to revive sold or invoiced stock** (409). *Where:* `purge.py:871-877`.

**13.4 Firm-scoped collections in trash:** invoices, orders, cash_flow_entries,
bring_back_challans, installment_plans, settlements. *Where:* `purge.py:728,805,857,908`.

---

## 14. Audit and timestamps

**14.1 Every financial mutation writes an audit log; a post-commit audit failure is logged,
not fatal.** `create_audit_log` runs on finalize, delete, clear, advance use, payments, rate
changes, stock status changes, set link/unlink and trash operations.
*Where:* `utils/audit.py`; for example `billing.py:4718-4734`, `:2062-2075`.

**14.2 All timestamps are IST ISO strings.**
Use `get_ist_now_isoformat()`. Never `datetime.utcnow()`, except in WebAuthn TTL fields where
MongoDB TTL indexes require UTC.
*Where:* `utils/datetime_utils.py`.

---

## 15. Contradictions and open questions

These are places where the documentation, the code, or two parts of the code disagree.
**Do not silently "fix" one side.** Confirm with the owner first.

**15.1 RESOLVED 2026-09-29 - advances ARE cross-firm.**
The owner ruled that an advance may be used across firms. The code now matches: the
advance-vs-invoice firm comparison was removed from the settle endpoint
(`advance.py:386-395`) and the finalize candidate query is firm-agnostic
(`billing.py:4521-4531`). This also removed a real inconsistency: the shared allocator
used by the correction path had never filtered by firm, so the two paths disagreed.
See §5.7 and §5.8 for the guards that remain and for the restore-firm fix.

Still firm-scoped, deliberately: single-advance reads (`advance.py:293-308`), the
customer-advances endpoint (`advance.py:260`, which currently has no frontend caller),
and the receipt/permanent-delete checks. Those protect the hidden IE1 firm rather than
restrict money movement. Known rough edge: an IE1 advance used on an NJ invoice has a
receipt that can only be opened in IE1 mode.

**15.2 RESOLVED 2026-09-29 - the hallmark charge is ₹75 per piece.**
The value now lives in exactly one place, `app/utils/gold_rates.py`
(`HALLMARK_RATE_PER_PIECE`), and everything else derives from it: stock entry and the
POS charge it, `GET /config/tax-rates` advertises it, and the invoice footer prints it
from the same constant, so the bill can no longer state a different amount than the one
billed. It used to be hand-copied in three places that had drifted (charged 75,
advertised 45, printed 45) - the same failure mode as the `GOLD_21K_FACTOR` copies.
`backend/tests/test_hallmark_rate_consistency.py` pins this.

Records created before the change keep their original ₹45 charge (see the changelog
entry for that release and `backend/scripts/reprice_hallmark_75.py`, the one-time
migration). A freshly imported legacy row therefore still lands at 45 and needs the
reprice script; that is intentional, not a bug.

**15.3 CLAUDE.md's trash section was stale.** It listed 8 collections and 3 firm-scoped ones;
the code has 15 and 6. The code is authoritative (§13.2, §13.4). Corrected in this doc; fix
`CLAUDE.md` if it drifts again.

**15.4 GST is not actually configurable.**
`gold_rates.py:752-779` advertises "centralized rate management if the government changes rates",
but `billing.py:493-495` and `:549-556` hardcode 1.5%/1.5%/3%. Changing GST rates is a code
change, not a config change.

**15.5 Two different IE1 scoping semantics.** Invoices are strict IE1-only (`billing.py:311-315`).
Other collections let IE1 see NJ plus legacy (`dependencies.py:326-331`). An agent that reuses
one helper for the other collection will silently break firm isolation or hide data.

**15.6 Is `0.875` still hand-copied?**
The backend now centralises it in `utils/gold_rates.py`. The Sep 21 review flagged frontend copies
(`POSNew.js:741`, `stockToStockPosItem.js:73`) that were not re-verified during this pass.

### Still unverified (do not treat as rules)

1. **Melted stock releases its HUID to the library** — claimed in the `models/stock.py:24`
   docstring, but `update_stock_status` (`stock.py:3690-3749`) does not touch HUIDs. Not confirmed.
2. **Sub-₹1 link rejection may be client-only.** `SplitCollectionModal.js:144-151` enforces it; no
   server-side minimum was found in `cashfree_payments.py`. Confirm whether the gateway rejects it.
3. **Cashfree campaign terms** (active window, ₹20L/month GTV cap, 40% UPI share) are documented in
   `CLAUDE.md`, not enforced as a hard block. The tracker exists (`cashfree_payments.py:267-380`)
   but it was not verified to refuse over-cap requests.
4. **Some owner decisions live only in commit messages** (advance hard-purge, IE1 clear). The code
   matches the described behaviour, but not every rationale was independently verified.
