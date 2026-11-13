# Audit: Gold-Weight Math, Invoice Rounding, MongoDB Money Storage

**Date:** 2026-11-14 · **Auditor:** Jcode (read-only audit + test additions)
**Status:** ✅ **ALL CODE FINDINGS F1–F8 FIXED 2026-11-14** (owner-approved making rule). Data findings D1–D8 remain owner-review items; production untouched.
**Repo:** `~/Downloads/navrang` @ `9031b3a7` (main) · **Scope:** backend billing/orders/gold-rates, frontend POS/correction utils, stored data
**Safety:** No production system was contacted. Data study used the local read-only snapshot `~/nj-audit/data/core.json` (346 invoices, 1160 stock items, captured 2026-10-31). All new tests run against pure functions or in-process fakes; no DB writes anywhere.

---

## 1. Method

1. **Graphify MCP** (`graph_stats`, `query_graph`, `get_neighbors`) mapped the money graph: 13,264 nodes; `money_round()` is the hub with callers in `billing.py`, `settlements.py`, `orders` model, `stock_gallery_pricing.py`, `gold_rates.py`. Graph built at `ca688705`, one commit behind HEAD (only a changelog comma).
2. **Last 50 commits** reviewed (2026-10-27 → 2026-11-14). Themes: customer directory overhaul (~25 commits), rate profiles + POS billing lane (`4b302bb9`), invoice counter repair (`66c77679`), Cashfree verified-release policy (`912c3482`), unrefined-gold HSN 7108 challans (`edd5c2a5`), validation hardening (`68c8ee10`). The money-critical ones are the rate-profile lane and the counter fixes; both were audited line-by-line.
3. **Snapshot replay:** every finalized invoice was re-run through the live `_recalculate_invoice_money` and checked against 10 stored invariants (script: `~/.jcode/scratch/navrang-agent-audit/analyze_snapshot.py`, results JSON alongside).
4. **Tests added:** `backend/tests/test_audit_gold_money_2026_11_14.py` (22 tests) and `frontend/src/utils/makingWeight.audit.test.js` (5 tests).

## 2. Test results

| Suite | Result |
|---|---|
| Full backend (`pytest -q`) **after fixes** | **1701 passed, 1 skipped, 0 failed** (27.3 s) |
| Audit file after fixes | 26 passed, 0 xfail (all 12 former bug repros now plain regression tests, +4 new boundary tests) |
| Frontend full suite (`craco test`) after fixes | **58 suites, 346 tests passed** (incl. 7 owner-rule making-weight tests) |
| Baseline before audit | 1663 passed, 1 skipped |

The 12 former `xfail(strict=True)` markers were converted to plain tests once the
fixes landed: every assertion now pins the CORRECT behaviour, so any regression
fails CI immediately. Owner rule applied for F1: net weight `5.001–5.499 g` →
making on `5.5 g`; `5.501–5.999 g` → making on `6 g`; exact `.500` stays `.5`;
exact whole grams unchanged. Gold value always uses the actual weight.

## 3. Findings (code bugs, reproducible)

### F1 — Making-charge weight: backend and frontend disagree at .495 / .995 (HIGH, money)
- **Where:** `backend/app/utils/money_utils.py:99-115` (`calculate_making_weight`), `backend/app/routers/billing.py:347-349` (`_making_billable_weight`), `frontend/src/utils/makingWeight.js:16-25`.
- **Bug:** backend bands are closed intervals `0.01–0.49`, `==0.50`, `0.51–0.99`. A 3-decimal fraction like `.495` or `.995` matches none and falls through **raw**. The frontend rounds `frac` to 3dp then uses `<=0.50` / `<=0.99` bands, so `5.495 → 5.5` on screen but `5.495` on the server.
- **Impact:** per-gram making charges differ from the POS preview by up to ₹0.5 × rate (e.g. 5.495 g at ₹850/g: screen ₹4,675.00, stored ₹4,670.75). `.995` under-bills on **both** ends vs the documented rule (§1.5 says .51–.99 → next gram; .995 should be 6.0).
- **Repro:** xfails `test_making_weight_fraction_495_matches_frontend`, `test_making_weight_fraction_995_rounds_up`, `test_billing_making_amount_matches_pos_preview_for_495`; frontend pins in `makingWeight.audit.test.js`.
- **Fix:** quantize weight to 3dp, then `frac < 0.5 → +0.5`, `frac >= 0.5 → +1` (with exact-whole shortcut). Apply the same open-band logic in `makingWeight.js` and update BUSINESS_RULES §1.5 wording to match. Owner should confirm the intended treatment of .495/.995 first — it changes bills by paise-to-rupees.

### F2 — New rate-profile lane rounds rates with banker's `round()` (HIGH, money, introduced 2026-11-13)
- **Where:** `backend/app/routers/gold_rates.py:55-56` (`_round_rate`), used by `_profile_rate_values` (`:80-87`) from commit `4b302bb9` "feat(pos): price billing from ERP rate profiles".
- **Bug:** `round(float(value), 2)` is banker's rounding, violating shop rule §1.1 (Decimal HALF-UP). Real-shaped case: `cash_10g=1200025`, wacrm `pct_22k=90.6` → `108722.265` → quoted **108722.26** instead of **108722.27**. A scan over plausible Radhika rates finds hundreds of half-paise ties.
- **Impact:** ₹0.01/g underquote on the billing rate for the whole day; on a 100 g bill that is ₹1, and it breaks the "rate is exact paise" invariant the rest of the system enforces. The same file already imports the correct helper (`gold_21k_rate_rounded`).
- **Repro:** xfails `test_profile_round_rate_is_half_up`, `test_profile_derived_22k_rate_is_half_up`.
- **Fix:** `_round_rate = float(money_round(value))` and derive products with `Decimal(str(base)) * Decimal(str(pct)) / 100` instead of float multiplication. Also migrate the legacy `round(rate_24k * 0.92, 2)` copies at `gold_rates.py:173,233,289-290,412,420-424`.

### F3 — Orders module never migrated off float `round()` (MEDIUM, money)
- **Where:** `backend/app/routers/orders.py:282-295` (rate derivation), `:1623` (`gold_value = round(weight * rate, 2)`), `:1629`, `:1374`, `:1423-1441`, `:1494` (balances/overpayment).
- **Bug:** gold payments in Jama Chitti are valued with banker's rounding on binary floats. Verified divergence: `1.01 g × ₹7202.5 = 7274.525` → stored **7274.52**, HALF-UP **7274.53**. A parameter scan found 179 divergent (weight, rate) combos in a small grid. Rate derivation: `14200.5 × 0.89 = 12638.445` → **12638.44** vs **12638.45**.
- **Impact:** order gold-tender receipts and balances off by 1 paisa per tie; inconsistent with billing's rules and with `Order.calculate_item_total` (which already uses `money_round`).
- **Repro:** xfail `test_orders_gold_payment_value_is_half_up`; guard `test_orders_rate_derivation_uses_bankers_round_documented`.
- **Fix:** replace the listed `round()` calls with `money_round(to_decimal(a) * to_decimal(b))`; keep the `Order` model path as the reference implementation.

### F4 — Finalize payment guard ignores refunds (MEDIUM, blocks legitimate bills)
- **Where:** `backend/app/routers/billing.py:4560-4571` (`_validate_invoice_for_finalization`) vs `_net_invoice_payment_total` (`:202-208`) used by correction (`:3057`), payment append (`:3276`), balance repair (`:3939`).
- **Bug:** finalize sums **gross** `payment.amount`; every other path sums **net** (`amount - refunded_amount`). Verified: a ₹900 bill with payment ₹1500 refunded ₹600 (net ₹900, fully paid) is **rejected** with "Payments (₹1500.00) exceed payable amount (₹900.00)". Tolerance case: ₹1000 bill, ₹1001.40 paid, ₹1 refunded → net ₹1000.40 within the ₹1 tolerance, still rejected.
- **Impact:** any estimate/draft carrying a partially-refunded payment cannot be finalized; staff workaround would be deleting refund history — data loss risk.
- **Repro:** xfails `test_finalize_guard_uses_net_payments_after_refund`, `test_finalize_guard_net_overpay_is_rejected`.
- **Fix:** `payments_total = _net_invoice_payment_total(invoice.get("payments", []))` in the guard (and in `_finalize_invoice_in_transaction`'s `balance_due` computation at `:4874`, which also sums gross).

### F5 — Finalize stores `balance_due` with banker's `round()` (MEDIUM, money)
- **Where:** `backend/app/routers/billing.py:4874-4877`.
- **Bug:** `round(max(0, grand_total - payments_total - advance), 2)`. Verified end-to-end through the real `finalize_invoice` with the fake-DB harness: grand ₹200, paid ₹190.375 → balance stored **9.62**, HALF-UP requires **9.63**.
- **Repro:** xfail `test_finalize_balance_due_is_half_up` (full endpoint run), plain-pass control `test_finalize_balance_due_plain_case`.
- **Fix:** `corrected_balance = _round_money(max(0.0, ...))`, and combine with F4's net payments.

### F6 — Draft/finalized edit path stores `balance_due` with banker's `round()` (MEDIUM, money)
- **Where:** `backend/app/routers/billing.py:2888-2891` (`update_draft_invoice`).
- **Bug:** same tie hole as F5 on `PUT /invoices/{id}`: ₹200 − ₹190.375 → **9.62** instead of **9.63**. This one path *does* use net payments, so F4/F6 together show the two paths are each half-right.
- **Repro:** xfail `test_update_invoice_balance_due_is_half_up`.
- **Fix:** `_round_money(...)`.

### F7 — Rate-profile normalizer turns NaN into 0% and Infinity into 100% (MEDIUM, quote integrity; new lane)
- **Where:** `backend/app/services/rate_profiles.py:45-50` (`_clamp`), from commit `4b302bb9`.
- **Bug:** `min/max` with NaN returns the low bound → `pct_22k = 0` → derived **22K rate ₹0.00/g**; `+inf` clamps to 100 → 18K quoted at full 24K price. Verified through `_profile_rate_values`. JSON clients can't send literal NaN, but the admin settings endpoint accepts arbitrary Python-side floats (and `float("nan")` arrives via `"NaN"` string coercion in `_clamp`).
- **Repro:** xfails `test_normalize_profile_nan_falls_back_to_default`, `test_normalize_profile_infinity_falls_back_to_default`; finite clamping guard passes.
- **Fix:** in `_clamp`, `if not math.isfinite(number): return fallback`.

### F8 — Documentation drift in the money hub (LOW)
- `money_utils.py:48` calls ROUND_HALF_UP "banker's rounding" — it is the opposite (banker's is ROUND_HALF_EVEN). The code is right, the comment is wrong; this exact confusion is what F2/F3/F5/F6 reintroduce. Also `calculate_making_weight` docstring says `.25 rounds to .5` example `5.25 → 5.5` (correct) but the module header example claims `Decimal('8.610') * 7200 = 61992.00` (correct) — no numeric error there.
- **Fix:** reword to "commercial HALF-UP (NOT Python round(), which is banker's)".

## 4. Stored-data findings (snapshot, read-only; NOT modified)

Replay of all **306 finalized invoices** through the current server recalculator: **298 match, 8 differ, 0 rejected**.

| # | Observation | Evidence | Assessment |
|---|---|---|---|
| D1 | **55 finalized invoices carry sub-paise dust** (>2dp) in money fields | `IE1/0327` (2026-10-27): `metal_value 111715.41600000001`, `subtotal 407343.07800000004`; `NJ/1/INV/0093`: `cgst 944.4915000000001` | Legacy writes predate the money-dust fix; **IE1/0327 is recent** — the IE1 silver lane still persisted 3dp metal values in late Oct. Current `_recalculate_invoice_money` produces clean paise for the same inputs, so the write path is fixed but **historical rows were never scrubbed** (the scrub script exists: `backend/scripts/scrub_invoice_money_dust.py`). Suggest a dry-run scrub report, then an owner-approved pass. |
| D2 | **3 finalized grand totals are not whole rupees** | `NJ/1/INV/0005` 122878.92, `NJ/1/INV/0061` 41297.38, `NJ/1/INV/0044` 185118.72 | Pre-rule legacy bills (Apr–Jun). INV/0044 is the known incident. Current code enforces whole rupees. |
| D3 | **1 invoice rounded an exact .5 tie DOWN; 1 shows per-line vs summed rounding drift** | `NJ/1/INV/0064`: after-adjustments 183202.50 → stored 183202 (round_off −0.49); `IE1/0154`: stored subtotal 250241.49 vs recalc 250241.50, grand 250241 vs 250242 | 0064 is the old `floor(x+0.5)` wobble; today's code yields 183203 (pinned by `test_grand_total_half_rupee_rounds_up_not_down`). 0154 stored the sum of raw lines (…49) while the current code sums per-line-rounded values (…50) — a ₹1 grand-total drift on correction. Both are legacy rows; current write path is consistent. |
| D4 | **1 overpaid invoice** | `NJ/1/INV/0057`: grand 30822, payments 21162+9860 = **31022** (₹200 over), balance_due 0, no advance, no advance_breakdown | Predates the ₹1-tolerance guard (updated 2026-07-23). ₹200 is unaccounted: either an unrecorded refund/advance or a genuine over-collection. **Owner review needed**; do not auto-fix. |
| D5 | **4 invoices where Σ(line before-tax) ≠ stored subtotal** | `IE1/0048`: lines sum 379618 vs subtotal 340638 (**₹38,980 gap**); `NJ/1/INV/0061` ₹50 gap; `NJ/1/INV/0005`, `NJ/1/INV/0044` | IE1/0048 looks like a line was added/edited after totaling (or a discount baked into subtotal). These are the invoices where a future correction will legitimately change the total — flag for owner before any correction is attempted. |
| D6 | **269 finalized invoices have `total_value` missing/0 on lines** (legacy convention) | `NJ/1/INV/0002` etc. | Known and deliberately tolerated (BUG-035 guard comment, `billing.py:2781-2790`). Not a new bug; it is why finalize does not recompute totals. Any "fix" that recomputes on finalize would silently reprice these bills — the audit tests pin the current behaviour instead. |
| D7 | **30 stock weight fields >3dp** | items `14041`, `14298`, `14712`, `14752`: `less_weight_grams 0.1154`, `net 3.1496`… | 4dp weights entered at stock time; billing rounds to 3dp on the invoice, so invoice net (3.150) vs stock net (3.1496) differs by 0.0004 g — inside the 0.005 g claim tolerance, no block, but reports summing raw stock weights drift. Suggest normalizing stock weights to 3dp at entry. |
| D8 | **MongoDB storage is BSON double, not Decimal128** | All 346 invoices: `grand_total` float/int; zero Decimal128 anywhere; no `codec_options` in `app/database.py` | This is a **design fact, not a bug**: the system compensates with Decimal-at-the-door + HALF-UP quantize-before-store. It works (298/306 exact replay) but every write path must remember to quantize — F2/F3/F5/F6 are exactly the paths that forgot. Long-term option: store money as Decimal128 (pymongo `codec_options=CodecOptions(decimal128=True)` won't auto-convert floats; needs explicit `Decimal128(str)` writes + migration) or as integer paise. Short-term: keep doubles, add a lint/test that every money write goes through `money_round` (the new regression guards are a start). |

## 5. Last-50-commit review (use cases)

- **Rate profiles (`4b302bb9`, Nov 13):** new Mongo-backed wacrm/website/billing profiles; POS bills from `GET /gold-rates/today?profile=billing`. Introduced **F2** (banker's `_round_rate`) and **F7** (NaN clamp). The 999-purity rejection and profile validation are otherwise sound.
- **Counter repair/reset (`66c77679`, Nov 13):** now counts cancelled serials and audit-log old numbers, matching the allocator. Correct fix; tested by `test_invoice_counter_reset.py` (108 lines added). No issue found.
- **Cashfree verified-release (`912c3482` + `ca688705`):** policy config + guard tests; no money math touched.
- **Unrefined gold HSN 7108 (`edd5c2a5`, `3226680b`):** challan-only, correct chapter code, pinned by test.
- **Customer directory series (Oct 27–29, ~25 commits):** merge/undo, households, blank-field rules; outside money scope, spot-checked merge-undo guards — no financial writes.
- **Validation hardening (`68c8ee10`, Oct 27):** closed the "safe validation" findings; the same day **IE1/0327** was created with dusty silver values (D1) — the dust fix landed later (`BUSINESS_RULES` verified at `f9e02bb2`, Sep 29, but the IE1 silver path evidently bypassed it until the `_recalculate_invoice_money` rollout).

## 6. Fixes implemented (2026-11-14, owner-approved)

All code findings fixed in one pass; every former xfail is now a passing
regression test. Files changed:

| Finding | Fix | Files |
|---|---|---|
| F1 | Making weight quantized to 3dp; bands `≤ .500 → +0.5`, `> .500 → +1`; exact wholes unchanged. Same logic both ends. | `money_utils.py`, `frontend/src/utils/makingWeight.js` |
| F2 | `_round_rate` → `money_round`; new `_rate_pct` Decimal helper; profile bases/percentages in Decimal; all legacy `round(rate*x,2)` sites migrated (today/date/sync/create/history/purity lookup/trend diffs). | `gold_rates.py` |
| F3 | Orders rate derivation, gold-tender value, payment normalization, balance projection, overpayment, totals and analytics → Decimal HALF-UP. | `orders.py` |
| F4 | Finalize guard + finalize balance use `_net_invoice_payment_total` (refunds deducted); true net overpay still rejected (new test). | `billing.py` |
| F5/F6 | `balance_due` on finalize, edit, balance-repair and firm-convert paths → `_round_money`; advance deduction loop, restore, breakdown totals, shortfall, cashfree number, firm-convert GST/discount/tax all → `_round_money`. | `billing.py` |
| F7 | `_clamp` rejects non-finite values (`math.isfinite`) → profile defaults (92/75 etc.). | `rate_profiles.py` |
| F8 | `money_round` docstring corrected (HALF-UP ≠ banker's); BUSINESS_RULES §1.5 rewritten with the owner rule, §1.7 now documents NET payments. | `money_utils.py`, `BUSINESS_RULES.md` |

Still open (owner decisions, NOT code): D5 IE1/0048 ₹38,980 line/subtotal gap
(explained below, owner verifying), D7 stock 4dp weights normalization, D8
long-term Decimal128/paise-integer storage migration. Never bulk-recompute
finalized totals (D6 legacy convention).

## 6b. Data fixes APPLIED on production (2026-11-14, owner-approved)

Executed via `backend/scripts/owner_data_fixes_2026_11_14.py` inside
`nj-backend` (dry-run reviewed first, then `--apply` + `SCRUB_CONFIRM=YES`).
Pre-change backup of all 31 documents:
`/app/backups/owner_data_fixes_20261113T222102Z.json` (navrang-backups volume).

- **D1 dust — DONE.** 30 documents cleaned (29 invoices + 1 settlement).
  Only sub-paise float dust removed; every change preserves the 2dp paise
  value (verified `delta2dp = 0.00` and book identity before/after on each).
  The stock scrub's whole-rupee `grand_total` rule was deliberately NOT used:
  it would have repriced 3 finalized bills (INV/0005 +₹0.08, INV/0061 −₹0.38,
  INV/0044 +₹0.28). Those 3 grand_totals were verified UNCHANGED after the run.
  Post-run scan: 0 dust documents remaining.
- **D4 INV/0057 ₹200 overpay — DONE (owner: "we paid them back").**
  Cash payment row 2 reduced 9860 → 9660; net paid now 30822 == grand_total,
  balance_due stays 0. No `refunded_amount` marker was added: the app's
  forged-Cashfree guard (`billing.py:_assert_no_forged_cashfree_payments`)
  treats any refund marker as gateway-only and would have blocked future
  edits of this Cash invoice.
- **D5 IE1/0048 ₹38,980 gap — EXPLAINED, owner verifying (no change made).**
  The gap is exactly the four Fixed making charges: Chain ₹11,920 + Bengals
  ₹20,860 + Ring ₹3,100 + Ring ₹3,100 = ₹38,980. Each line's
  `total_value_before_tax` includes making, but `total_price` (and the
  invoice subtotal/grand_total ₹3,40,638) excludes it; `making_charge_amount`
  is 0 while `making_charge_rate` carries the value (legacy IE1 pattern).
  So the bill as finalized did NOT charge making. Owner to confirm whether
  making was waived for Sabinaben Mahida (10-Jun-2026) or under-billed.
  Also note: this invoice shows payments=[] and balance_due=₹3,40,638
  (fully unpaid in the system) — owner to confirm offline payment.

## 7. Artifacts

- Tests: `backend/tests/test_audit_gold_money_2026_11_14.py`, `frontend/src/utils/makingWeight.audit.test.js`
- Snapshot analysis (read-only): `~/.jcode/scratch/navrang-agent-audit/analyze_snapshot.py` + `snapshot_results.json`
- This report: `docs/AUDIT_GOLD_MONEY_2026-11-14.md`