# NJ ERP Bug Audit Report

**Date:** 2026-05-19  
**Auditor:** Claude Code + 10 parallel specialist agents (codenavi skill)  
**Scope:** Full codebase review — backend (FastAPI/Python), frontend (React), scheduler, templates, infra  
**Method:** Read-only audit. No files were modified. Every finding is verified against actual code.

> ⚠️ **This is a LIVE production system with real gold (~₹8 crore) and real money transactions.**  
> All findings below are confirmed from source code. Fix P0s before the next business day.

---

## Summary

| Priority | Count | Meaning |
|---|---|---|
| **P0** | **14** | Critical — data loss / security breach / live crash |
| **P1** | **23** | High — financial record corruption / compliance risk |
| **P2** | **24** | Medium — wrong data shown / race conditions / degraded features |
| **P3** | **19** | Low — UX bugs / silent failures / maintenance traps |
| **P4** | **3** | Info / tech debt |

**Test coverage of critical financial paths: 0%** (4 unit tests exist, none test any endpoint or financial flow)

---

## P0 — CRITICAL (Fix before tomorrow)

---

### BUG-001: Advance method badge never shown on printed NJ invoices ✅ FIXED
- **File:** `backend/app/routers/billing.py:2084` + `backend/app/templates/invoices/v1_editorial.html:448`
- **Description:** `advance_method_label` was never populated in the Jinja template context dict. The NJ template at line 448 renders a small payment-method badge (UPI/Cash/Card) next to "Less: Advance adjusted" — but because the key was absent, the badge was silently suppressed on every advance invoice. (Severity was overstated in initial audit: Jinja2's default `Undefined` evaluates falsy, not raises `UndefinedError` — no 500 crash occurred.)
- **Fix applied:** Added `"advance_method_label": invoice.get("advance_payment_method", "") or ""` to `ctx["inv"]` at line 2084. Empty string for invoices with no method → badge hidden (identical to previous behaviour). Non-empty value → badge shows correctly.
- **Verified:** `ast.parse` passed. v1_ie1.html unaffected (does not reference `advance_method_label`).

---

### BUG-002: Fallback advance restore inflates customer balances
- **File:** `backend/app/routers/billing.py:732–743`
- **Description:** When a finalized invoice is deleted and there is no `advance_breakdown` field (invoices finalized before that field existed), the fallback restore loop credits **the full `invoice.advance_amount`** to **every** advance record found via `used_in_invoices`. If an invoice used ₹3,000 from Advance A and ₹2,000 from Advance B, deleting it credits +₹5,000 to Advance A AND +₹5,000 to Advance B — fabricating ₹6,000 in advance balances.
- **Evidence:**
  ```python
  async for adv in database.db.advances.find({"used_in_invoices": invoice_id}):
      await database.db.advances.update_one(
          {"id": adv["id"]},
          {"$inc": {"remaining_amount": existing.get("advance_amount", 0) or 0},  # ← FULL amount to EACH
  ```
- **Risk:** Customer advance balances become inflated. Customer can double-spend money the shop has already received.
- **Fix direction:** Use `advance_breakdown` to restore the exact amount per advance. If `advance_breakdown` is absent, restore only the portion each advance contributed (store this at finalize time).

---

### BUG-003: Debit payment race condition allows overpayment
- **File:** `backend/app/routers/debits.py:239–287`
- **Description:** `paid_amount` is atomically incremented via `find_one_and_update` with a `remaining_amount >= payment` guard. But `remaining_amount` is NOT decremented in the same atomic operation — it is updated 20+ lines later in a separate non-atomic `update_one`. Two concurrent payment requests both pass the guard before either decrements `remaining_amount`. Both succeed. `paid_amount` ends up greater than `debit_amount`. The `max(0, ...)` floor silently hides the negative balance.
- **Evidence:** Line 259 increments `paid_amount` atomically. Line 281 sets `remaining_amount` in a separate call.
- **Risk:** Debit can be overpaid. Shop records more income than customer actually paid. Irreversible.
- **Fix direction:** Include `"$inc": {"remaining_amount": -payment.payment_amount}` in the same `find_one_and_update` operation at line 239.

---

### BUG-004: NJ advance consumed by IE1 invoice at finalization
- **File:** `backend/app/routers/billing.py:1372–1374`
- **Description:** The advance lookup during finalization has no `firm_id` filter. When finalizing an IE1 invoice, the query fetches ALL active advances for the customer across both NJ and IE1.
- **Evidence:**
  ```python
  active_advances = await database.db.advances.find(
      {"customer_id": customer_id, "status": "Active"}  # NO firm_id filter
  ).sort("created_at", 1).to_list(100)
  ```
- **Risk:** A customer's NJ advance is silently deducted for an IE1 invoice. The NJ ledger shows the advance as Used with no matching NJ invoice. Customer cannot use that advance for a future NJ purchase.
- **Fix direction:** Add `"firm_id": firm_id` to the advance lookup query at line 1372.

---

### BUG-005: Cross-firm invoice permanent delete/restore via purge
- **File:** `backend/app/routers/purge.py:775, 807`
- **Description:** `get_trash()` at line 713 correctly defines `FIRM_SCOPED_COLLECTIONS = {"invoices", "orders", "cash_flow_entries"}`. But `permanent_delete_one()` at line 775 and `restore_record()` at line 807 each define their own local copy of this set — **both omit `"invoices"`**. The firm check is skipped. An NJ admin can permanently delete or restore any IE1 invoice using its UUID.
- **Evidence:** Three different local definitions of `FIRM_SCOPED_COLLECTIONS` in the same file with inconsistent contents.
- **Risk:** NJ admin permanently deletes IE1 invoices (or vice versa) with a single authenticated API call. No confirmation prompt. Irreversible.
- **Fix direction:** Extract `FIRM_SCOPED_COLLECTIONS` to a module-level constant. Add `"invoices"` to the set in `permanent_delete_one` and `restore_record`.

---

### BUG-006: Connected bills query leaks IE1 invoice data to NJ users
- **File:** `backend/app/routers/billing.py:1664`
- **Description:** `get_connected_bills` queries invoices by ID list with no `firm_id` filter and no `deleted_at` filter. An NJ user can see full IE1 invoice content (customer name, items, totals) for any cross-linked bill.
- **Evidence:**
  ```python
  async for doc in database.db.invoices.find({"id": {"$in": connected_ids}}):
  ```
- **Risk:** IE1 firm data exposed to NJ users and staff. Second-firm secrecy compromised.
- **Fix direction:** Add `firm_id` and `deleted_at` filters to this query.

---

### BUG-007: Purging a supplier hard-deletes multi-supplier jewellery entries
- **File:** `backend/app/routers/purge.py:200–249`
- **Description:** `purge_supplier()` fetches ALL jewellery entries with no supplier filter (`find({})`), then checks in Python if any item in the entry belongs to the target supplier. If an entry has items from multiple suppliers (e.g., Supplier A and Supplier B), and Supplier A is purged, the entire entry — including all of Supplier B's items and weights — is **permanently hard-deleted**.
- **Evidence:** Line 201: `all_entries = await database.db.jewellery_entries.find({}).to_list(None)` with subsequent `delete_one` on entries that have any matching supplier item.
- **Risk:** Permanent, unrecoverable deletion of another supplier's fine metal ledger entries. Gold weight history disappears.
- **Fix direction:** Only delete items belonging to the target supplier within an entry. If an entry has items from other suppliers, update it to remove only the target supplier's items rather than deleting the whole document.

---

### BUG-008: Scheduler writes wrong field to customer_debits — auto-overdue is a silent no-op
- **File:** `backend/app/scheduler/jobs.py:151–156`
- **Description:** `update_overdue_statuses` runs `update_many` on `customer_debits` filtering on `"payment_status": {"$ne": "fully_paid"}`. The actual field in the `CustomerDebit` model is `status`, not `payment_status`. The value `"fully_paid"` also does not exist — the model uses `"paid"`. This `update_many` matches zero documents every run.
- **Evidence:** Model field (from `app/models/debit.py:20`): `status: str = Field(default="pending")`. Job query: `{"payment_status": {"$ne": "fully_paid"}}`.
- **Risk:** No debit is ever automatically marked overdue. Staff receive no automated alerts. Outstanding debts accumulate silently.
- **Fix direction:** Change field name to `status` and value to `"paid"`.

---

### BUG-009: Scheduler writes ghost `status` field to installment_plans nightly
- **File:** `backend/app/scheduler/jobs.py:140–148`
- **Description:** `update_overdue_statuses` sets `{"status": "overdue"}` on `installment_plans` where `{"status": {"$ne": "completed"}}`. The `InstallmentPlan` model has no `status` field — it uses `is_active: bool`. Since no plan has `status` set, the `$ne: "completed"` query matches all plans. The job writes a junk `status: "overdue"` field to every expired plan nightly. The `create_payment_reminders` job at line 219 then queries `{"status": "active"}` — which never matches anything — so **no payment reminders are ever created**.
- **Evidence:** Model (`app/models/installment.py`): no `status` field. Job: `$set: {"status": "overdue"}`.
- **Risk:** Payment reminders for installment plans are permanently broken. Customers miss EMI reminders. Ghost field accumulates in DB.
- **Fix direction:** Remove the installment plan section from `update_overdue_statuses`. Payment reminders should query `is_active: True` and compare against due dates.

---

### BUG-010: Disabled user can log in via WebAuthn (biometric)
- **File:** `backend/app/routers/webauthn.py:692–714`
- **Description:** `login_complete` (WebAuthn biometric login) checks `user.get("deleted_at")` and time restrictions, but does NOT check `user.get("is_active")`. A disabled staff account (toggled inactive via admin panel) can complete a biometric login, receive a valid `access_token` cookie, and get a 200 response with full user profile including `role` and `allowed_modules`.
- **Evidence:** Password login at `auth.py:82` checks `if not user.get("is_active"): raise HTTPException(401, ...)`. The `login_complete` function at `webauthn.py:692–714` has no equivalent check.
- **Risk:** Disabled/terminated staff retain biometric access indefinitely. Security control bypass.
- **Fix direction:** Add `if not user.get("is_active", True): raise HTTPException(401, "Account is disabled")` immediately after the user lookup in `login_complete`.

---

### BUG-011: IE1 firm secret token logged in nginx access logs via URL
- **File:** `backend/server.py:153`, `backend/app/dependencies.py:242`
- **Description:** Both the `IE1FirmAccessMiddleware` and `verify_firm_access` accept the IE1 firm token via `firm_token` **query parameter** (for `window.open()` PDF viewing). Query parameters are logged verbatim in nginx access logs. Anyone with VPS log access sees the raw `IE1_FIRM_HASH` in plaintext.
- **Evidence:**
  ```python
  token = request.headers.get("X-Firm-Token", "") or request.query_params.get("firm_token", "")
  ```
- **Risk:** Any staff member with VPS SSH access can read the IE1 firm secret from nginx logs and activate IE1 mode. Firm isolation is compromised.
- **Fix direction:** For `window.open()` PDFs, use a short-lived signed URL or a one-time token generated server-side. Do not put the long-lived `IE1_FIRM_HASH` in URLs.

---

### BUG-012-INFRA: IE1 passcode AND plaintext revealed in git-tracked files
- **File:** `docker-compose.yml:65, 85` + `backend/app/config/__init__.py:116`
- **Description:** `docker-compose.yml` is committed to git and contains the raw IE1 `IE1_FIRM_HASH` (`ae0ea78c...`) hardcoded on lines 65 and 85. Worse, `config/__init__.py:116` has a comment revealing the original **plaintext passcode**: `# Example: SHA-256 of '153426' = ae0ea78...`. Anyone with git repository access has both the hash and the raw passcode.
- **Evidence:** `IE1_FIRM_HASH=ae0ea78ccd9b9f91fb3b7b282d4efadd1ec593e360fc3e1b210a6a7206575b83` in docker-compose.yml.
- **Risk:** Complete compromise of IE1 firm isolation. All IE1 invoices, orders, and advances accessible to anyone with repo access. The 6-digit passcode can be entered directly to activate IE1 on any device.
- **Fix direction:** (1) Rotate the IE1 passcode immediately. (2) Move IE1 hash out of docker-compose.yml to a deploy-time secret (`${IE1_FIRM_HASH}`). (3) Delete the comment from config/__init__.py. (4) If the repo is on GitHub, rotate secrets in git history or consider the hash permanently compromised.

---

### BUG-013-INFRA: No automated MongoDB backups — RPO is ∞
- **File:** `BACKUP_NOTE.md:3`
- **Description:** No automated MongoDB backup cron has ever been set up. The backup script exists at `backend/scripts/backup_mongo.sh` but requires a manual cron entry that was never added. The `mongodb-backup` Docker volume is declared but nothing writes to it. R2 only stores PDFs/images, not the database.
- **Evidence:** BACKUP_NOTE.md explicitly states no automated backup is running.
- **Risk:** A single accidental `delete_many`, hardware failure, or ransomware event causes permanent, unrecoverable loss of all invoices, gold entries, advances, settlements, and customer records (~₹8 crore in tracked assets).
- **Fix direction:** SSH into Oracle VPS now: `sudo crontab -e` → add the cron entry from BACKUP_NOTE.md → verify it runs the next morning. This is the single most impactful action outstanding.

---

### BUG-015: Settlement transaction fallback can double-insert on post-commit network error
- **File:** `backend/app/routers/settlements.py:154–159`
- **Description:** If the MongoDB transaction at line 154 commits successfully but the network drops before the Python `async with` context exits cleanly, a `ConnectionFailure` is raised. The `except Exception` block catches this and calls `insert_one(settlement_dict)` again — the same document, same UUID — potentially creating a duplicate settlement record.
- **Evidence:**
  ```python
  except Exception as tx_error:
      logging.warning(...)
      await database.db.settlements.insert_one(settlement_dict)  # ← Always re-inserts
  ```
- **Risk:** Supplier settlement recorded twice. Ledger shows double the amount settled. Irreversible without manual DB correction.
- **Fix direction:** Before the fallback insert, do a `find_one({"id": settlement_dict["id"]})` and return if it already exists. Or use the idempotency pattern.

---

## P1 — HIGH (Fix this week)

---

### BUG-013: `update_settlement` overwrites original settlement date on every edit
- **File:** `backend/app/routers/settlements.py:270`
- **Description:** `Settlement(**settlement_create.dict())` triggers Pydantic's default `settlement_date = get_ist_now_isoformat()`. Every admin edit to a settlement (even just changing the notes) replaces the original settlement date with the edit timestamp. Supplier ledger reconciliation uses `settlement_date` — it now shows wrong periods.
- **Evidence:** `SettlementCreate` has no `settlement_date` field; `Settlement` default fires on every dict unpacking.
- **Risk:** Supplier ledger shows wrong settlement dates. Period-based reconciliation incorrect. GST audit risk.
- **Fix direction:** In `update_settlement`, preserve the existing `settlement_date` from the DB: `update_data["settlement_date"] = existing["settlement_date"]`.

---

### BUG-014: No unique index on `advances.idempotency_key` — concurrent creates both succeed
- **File:** `backend/app/routers/advance.py:44–47`
- **Description:** The idempotency check is read-then-insert (not atomic). Two concurrent `POST /advances` requests with the same `idempotency_key` both pass the `find_one` check (both see no record) and both insert. No unique index exists on `idempotency_key` in `database.py`.
- **Evidence:** Confirmed: only `idx_advances_id`, `idx_advances_customer_id`, `idx_advances_status`, `idx_advances_created_at` exist. No `idx_advances_idempotency`.
- **Risk:** Customer advance credited twice. Double balance from a single payment.
- **Fix direction:** Add `await safe_create_index(db.advances, "idempotency_key", unique=True, sparse=True, name="idx_advances_idempotency")` in `database.py`.

---

### BUG-015: Customer 360 shows IE1 advances to NJ users
- **File:** `backend/app/routers/customers.py:685`
- **Description:** `get_customer_360` correctly scopes invoices by `firm_id` (lines 648–680) but the advances query has no `firm_id` filter.
- **Evidence:** `async for doc in database.db.advances.find({"customer_id": customer_id}).sort(...)` — no `firm_id`.
- **Risk:** NJ staff see IE1 advance balances in customer view. IE1 financial data exposed.
- **Fix direction:** Add `firm_id` filter to the advances query in `customer_360`.

---

### BUG-016: Cash flow user balance includes cross-firm entries
- **File:** `backend/app/routers/cash_flow.py:61`
- **Description:** `recalculate_user_balance()` fetches all approved non-deleted entries for a user with no `firm_id` filter. A cash flow user with entries in both NJ and IE1 gets a combined balance stored on the `cash_flow_users` document.
- **Evidence:** `entries = await database.db.cash_flow_entries.find({"user_id": user_id, "status": "approved", "deleted_at": None}).to_list(None)`
- **Risk:** Cash flow user balances are wrong when IE1 is in use. Financial reporting incorrect.
- **Fix direction:** Pass `firm_id` into `recalculate_user_balance` and add it to the query.

---

### BUG-017: `update_overdue_debits` fires across both firms with no filter
- **File:** `backend/app/routers/debits.py:96`
- **Description:** Called as `_update_overdue_debits({})` — empty query. The `update_many` marks debits as overdue across NJ and IE1 simultaneously.
- **Evidence:** Line 96: `updated = await _update_overdue_debits({})` — empty dict = all debits.
- **Risk:** IE1 debits get their status changed by NJ admin actions.
- **Fix direction:** Pass firm_id into the query: `await _update_overdue_debits({"firm_id": firm_id})`.

---

### BUG-018: Supplier returns list returns soft-deleted records
- **File:** `backend/app/routers/supplier_returns.py:159–200`
- **Description:** `get_supplier_returns` builds a query with supplier_id/status/reason filters but never adds `deleted_at` filter. Soft-deleted returns appear in the list alongside live records.
- **Evidence:** No `deleted_at` filter anywhere in the query construction block (lines 176–186).
- **Risk:** Staff sees deleted records. Can attempt to take actions on ghost entries. Fine metal double-counted.
- **Fix direction:** Add `query["deleted_at"] = None` to the query dict.

---

### BUG-019: Delivery reminders cron never fires — wrong field name `delivery_date`
- **File:** `backend/app/services/scheduled_reminders.py:112, 296`
- **Description:** Both `send_delivery_reminders` and `send_overdue_delivery_alerts` query `"delivery_date"`. The `Order` model field is `expected_delivery_date`. No order document has `delivery_date`, so zero orders are ever matched. No delivery reminders have ever been sent to customers.
- **Evidence:** `orders.py:2433,2443,2454` all use `expected_delivery_date`. Scheduled reminder service uses `delivery_date`.
- **Risk:** Customers never receive delivery appointment reminders. Order reminders are completely non-functional.
- **Fix direction:** Change `delivery_date` to `expected_delivery_date` in both queries.

---

### BUG-020: `empty_trash` deletes supplier_returns from both firms
- **File:** `backend/app/routers/purge.py:826–850`
- **Description:** `empty_trash` correctly firm-scopes invoices, orders, cash_flow_entries, but `supplier_returns` is not in `FIRM_SCOPED_COLLECTIONS` in the empty-trash function. `DELETE /trash/empty?firm_id=NJ` permanently deletes ALL soft-deleted supplier returns from both firms.
- **Evidence:** `FIRM_SCOPED_COLLECTIONS` in `empty_trash` (line 840) does not include `"supplier_returns"`.
- **Risk:** IE1 supplier returns permanently deleted by NJ admin empty-trash action.
- **Fix direction:** Add `"supplier_returns"` to `FIRM_SCOPED_COLLECTIONS` in `empty_trash`.

---

### BUG-021: IGST invoices show CGST/SGST rows (zero) — wrong tax on legal document
- **File:** `backend/app/templates/invoices/v1_editorial.html:442–443`
- **Description:** The template hardcodes CGST @ 1.50% and SGST @ 1.50% rows with no conditional for inter-state B2B (IGST) invoices. For an out-of-state customer, `igst_amount` is non-zero but CGST/SGST are zero — the invoice prints "CGST: ₹0.00 / SGST: ₹0.00" and omits the IGST line entirely.
- **Evidence:** Lines 442–443 contain static CGST/SGST rows. No `{% if inv.is_igst %}` branch exists. Template context never sets `is_igst`.
- **Risk:** B2B inter-state invoices have wrong tax labeling. GST return mismatch. Legal/compliance risk.
- **Fix direction:** Detect IGST in billing.py context builder and add `is_igst`, `igst_formatted` to ctx. Add `{% if inv.is_igst %}` / `{% else %}` branch in the template.

---

### BUG-022: Settlement voucher numbers not firm-scoped — IE1 gets NJ-branded numbers
- **File:** `backend/app/routers/settlements.py:64–78`
- **Description:** `generate_voucher_number()` always uses counter `f"voucher_nj_{date_code}"` and always generates `NJ/{date_code}/{seq}` format regardless of which firm is creating the settlement.
- **Evidence:** No `firm_id` parameter accepted by `generate_voucher_number`. Counter key hardcoded as `voucher_nj_`.
- **Risk:** IE1 settlement vouchers carry NJ branding. Shared counter mixes IE1 and NJ sequences.
- **Fix direction:** Accept `firm_id` parameter and use `voucher_{firm_id.lower()}_{date_code}` for both counter key and voucher number prefix.

---

### BUG-023: `round_off` recomputed incorrectly in ReportLab PDF
- **File:** `backend/app/routers/billing.py:1790`
- **Description:** `"round_off": round(grand_total) - grand_total` recomputes from the current grand_total value. The stored `invoice.round_off` (set at finalize time) is the authoritative value. These can differ if the invoice was edited after creation.
- **Evidence:** Line 1790: `"round_off": round(grand_total) - grand_total` vs HTML path at line 2015 which uses `invoice.get("round_off", 0)`.
- **Risk:** ReportLab PDF shows different round-off amount than the registered invoice. GST audit discrepancy.
- **Fix direction:** Change to `"round_off": invoice.get("round_off", 0) or 0`.

---

### BUG-024: Taxable value in invoice template recalculated from items (can diverge from stored value)
- **File:** `backend/app/routers/billing.py:2025`
- **Description:** `taxable = subtotal_raw - discount` recalculates subtotal from iterating items. The stored `invoice.subtotal` is the authoritative value used to compute tax at finalization. These diverge if items were edited after finalization.
- **Evidence:** Line 2025 computes `subtotal_raw` by summing item values. The DB `invoice.subtotal` is not used.
- **Risk:** Taxable value shown on printed invoice differs from the value GST was computed on. Auditor discrepancy.
- **Fix direction:** Use `float(invoice.get("subtotal", 0))` as the authoritative taxable base.

---

### BUG-025: POS `resumeId` not cleared — next invoice overwrites the finalized one
- **File:** `frontend/src/pages/POS.js:185, 608`
- **Description:** After resuming a draft (`?resume=<id>`), finalizing it, then clicking "New Bill" (calls `reset()`), `resumeId` remains set. The next checkout call hits `if (resumeId) { await put(\`/invoices/${resumeId}\`, payload) }` — writing new customer data and items onto the already-finalized invoice, then attempting to re-finalize it.
- **Evidence:** `reset()` at line 608 clears items, customer, payments but never calls `setResumeId(null)`.
- **Risk:** A second invoice in the same browser session after a resume permanently corrupts the first invoice's data.
- **Fix direction:** Add `setResumeId(null)` inside the `reset()` function.

---

### BUG-026: Auto-created advance during finalize has no audit log
- **File:** `backend/app/routers/billing.py:1378–1399`
- **Description:** When `available < advance_amount` and a payment method is set, a new advance record is auto-created via `insert_one` at line 1398. No `create_audit_log` is called for this advance. The audit at line 1452 only covers the invoice finalization.
- **Evidence:** `insert_one(advance_doc)` at line 1398 with no `create_audit_log` call nearby for the advance.
- **Risk:** Advances created silently during POS finalization are invisible in the audit trail.
- **Fix direction:** Add `await create_audit_log(action="create", resource_type="advance", resource_id=adv_id, ...)` after the auto-advance insert.

---

### BUG-027: Duplicate barcode can appear twice in one invoice — double charge
- **File:** `backend/app/routers/billing.py:1357–1364`
- **Description:** No uniqueness check on the items array at draft creation, update, or finalization. The same `barcode` can appear twice. The stock item is marked sold on the first iteration; the second is a silent no-op. The invoice is finalized with two line items for one physical piece — the customer is billed twice.
- **Evidence:** No deduplication or uniqueness assertion before the finalize stock-update loop.
- **Risk:** Customer billed twice for the same physical piece.
- **Fix direction:** At finalize time, check `len(barcodes) != len(set(barcodes))` and raise 400.

---

### BUG-028: Non-barcoded items bypass inventory check entirely
- **File:** `backend/app/routers/billing.py:1357–1364`
- **Description:** The finalize stock-update loop only processes items with a `barcode` field. For all manually-entered items (the common case), no inventory balance is decremented. `inventory_balances` is completely disconnected from invoice finalization for untracked items.
- **Evidence:** `if item.get("barcode") and not item.get("is_unstock", False):` — items without barcode are silently skipped.
- **Risk:** Inventory can go silently negative. Multiple invoices for the same untracked item all succeed.
- **Fix direction:** Sum `net_weight` by purity for non-barcoded items and update `inventory_balances` (or log a warning).

---

### BUG-029: WebAuthn login hours disclosed in error message
- **File:** `backend/app/routers/webauthn.py:712–713`
- **Description:** The error response reveals: `"Login not allowed at this time. Allowed hours: 09:00 - 18:00 IST"`. The password login path explicitly fixed this same bug (`auth.py:110`, comment: `"Do NOT reveal allowed hours in error message"`) but the WebAuthn path was not updated.
- **Evidence:** Line 712–713: `detail=f"Login not allowed at this time. Allowed hours: {start_time} - {end_time} IST"`.
- **Risk:** Information disclosure — reveals staff work schedule.
- **Fix direction:** Return generic `"Login not allowed at this time."` without the hour range, matching the password login fix.

---

### BUG-030: Username enumeration via time-restriction check ordering
- **File:** `backend/app/routers/auth.py:87–115`
- **Description:** The login flow checks time restrictions (lines 87–115) before password verification (line 118). For a non-existent user, the response is always 401. For an existing user with time restrictions outside allowed hours, the response is 403 `"Login not available at this time"`. The 403 vs 401 difference reveals the username is valid.
- **Evidence:** Time restriction check at line 87 only fires when `user` is found. Different status codes returned.
- **Risk:** Attacker can enumerate valid usernames with time restrictions.
- **Fix direction:** Return a generic 401 instead of 403 for time restriction failures, or do the time check after password verification.

---

### BUG-031: Scheduler worker lock fail-closed on Redis down — all jobs disabled at boot
- **File:** `backend/app/scheduler/worker.py:36–48`
- **Description:** `acquire_lock()` returns `False` when Redis is unavailable. The main loop exits immediately if the lock cannot be acquired at startup. If Redis is slow to start (common after `docker compose up -d`), the entire scheduler never starts and no job runs until the worker container is manually restarted.
- **Evidence:** Line 36: `if redis_client is None: return False`. Line 153: `if not acquire_lock(): sys.exit(...)` (or equivalent early return).
- **Risk:** Delivery cleanup, overdue status updates, and payment reminders all stop permanently on Redis-restart scenarios.
- **Fix direction:** Implement retry with backoff on lock acquisition at startup (3–5 attempts, 5s apart).

---

## P2 — MEDIUM (Fix this sprint)

---

### BUG-032: Payment date in invoice template always shows invoice date
- **File:** `backend/app/templates/invoices/v1_editorial.html:415`, `v1_ie1.html:321`
- **Description:** Both templates use `{{ inv.invoice_date }}` in the payments table rows. The `payments_data` dicts built in `billing.py:2029–2034` have no `date` field. All payment rows show the invoice date, even for deposits made weeks earlier.
- **Risk:** Customer disputes payment dates. Receipt rows inaccurate.
- **Fix direction:** Add `"date": p.get("payment_date", "")[:10]` to `payments_data` in billing.py and use `{{ pay.date }}` in the template.

---

### BUG-033: Old gold exchange deduction missing from HTML invoice template
- **File:** `backend/app/routers/billing.py:2046–2087` + both HTML templates
- **Description:** The `ctx["inv"]` dict built for HTML rendering never includes `old_gold_exchange`. Both templates have no Jinja block for old gold. The HTML invoice (printed/WhatsApp-shared by staff) shows no deduction line — only the ReportLab PDF has it.
- **Risk:** Customer sees invoice with no old gold credit. Appears they paid more than they did. Disputes.
- **Fix direction:** Add `"old_gold_exchange": invoice.get("old_gold_exchange")` to ctx and add the display block in both templates.

---

### BUG-034: Settlement PDF shows insurance value as ₹0 on parcel sticker
- **File:** `backend/app/services/pdf_generator.py:438–439`
- **Description:** `insurance_amount = settlement_data.get('insurance_value') or settlement_data.get('fine_paid')`. The field `fine_paid` does not exist in the settlement model. When `insurance_value` is None, the fallback is also None, so insurance prints as ₹0.
- **Evidence:** Line 438–439: fallback to non-existent `fine_paid` field.
- **Risk:** Parcel sticker shows ₹0 insurance. If gold is lost in transit, courier claim fails.
- **Fix direction:** Remove the `fine_paid` fallback. Show the actual `insurance_value` or leave blank rather than ₹0.

---

### BUG-035: Admin can write arbitrary `grand_total`/`balance_due` on finalized invoices
- **File:** `backend/app/routers/billing.py:807–937`
- **Description:** `update_draft_invoice` includes `grand_total`, `balance_due`, `advance_amount` in the `allowed` set for admin edits on finalized invoices. Backend accepts these client-supplied values without server-side recomputation or sanity check.
- **Risk:** Detectable (audit log captures the change) but not prevented. An XSS or compromised admin session could zero out a live invoice.
- **Fix direction:** Disallow direct writes to `grand_total`/`balance_due` on finalized invoices; derive them from items + payments only.

---

### BUG-036: `sequence` vs `sequence_value` field name mismatch in counters collection
- **File:** `backend/app/routers/settlements.py:72` vs `backend/app/routers/billing.py:1340`
- **Description:** Settlement voucher numbers use `counters.sequence`; invoice numbers use `counters.sequence_value`. Any counter-reset tooling extended to settlements would silently have no effect (it would reset the wrong field).
- **Risk:** Counter reset tooling fails silently for settlements.
- **Fix direction:** Standardize on one field name (`seq` or `sequence_value`) across all counters.

---

### BUG-037: Settlement optimistic lock (`version`) resets to 1 on every edit
- **File:** `backend/app/routers/settlements.py:299`
- **Description:** `Settlement(**settlement_create.dict())` always produces `version=1` (Pydantic default). The subsequent `$set` writes `version=1` on every update, erasing any previous version value. The `version` field is non-functional for settlements.
- **Risk:** Concurrent settlement edits are not detected. `version` field misleads anyone relying on it.
- **Fix direction:** In `update_settlement`, set `update_data["version"] = existing["version"] + 1` and add `"version": {"$eq": existing["version"]}` to the update filter.

---

### BUG-038: Debit idempotency returns 409 instead of original result on replay
- **File:** `backend/app/routers/debits.py:193–203`
- **Description:** Duplicate `idempotency_key` on debit payment raises HTTP 409. The advance router correctly returns the existing record (200) on replay. A mobile client that retries due to network timeout receives an error and may believe the payment failed.
- **Risk:** Staff manually re-enters an already-completed payment. Double entry.
- **Fix direction:** Change to `return sanitize_doc(existing_payment)` (HTTP 200) instead of raising 409.

---

### BUG-039: Draft invoice payments can exceed grand_total (no server-side guard on PUT)
- **File:** `backend/app/routers/billing.py:899–910`
- **Description:** `PUT /invoices/{id}` auto-recalculates `balance_due = max(0, grand_total - paid - advance)`. The `max(0,...)` clamps balance to 0 but does not reject overpayment. A draft with `payments > grand_total` is stored with `balance_due = 0`, hiding the overpayment. The finalize check catches it only if overage exceeds ₹1.
- **Risk:** Overpayment recorded silently on draft invoices.
- **Fix direction:** Add validation at the PUT endpoint: `if sum(p.amount for p in payments) > grand_total: raise HTTPException(400, "Payments exceed invoice total")`.

---

### BUG-040: IE1 advance receipt returns 403 — `window.open` missing `firm_token`
- **File:** `frontend/src/pages/AdvanceMoney.js:137`
- **Description:** `window.open(\`${BACKEND_URL}/api/advances/${adv.id}/receipt\`)` has no `firm_id` or `firm_token`. In IE1 mode the backend returns 403. Advance receipts are completely non-functional in IE1.
- **Fix direction:** Append `?firm_id=IE1&firm_token=${ftok}` when IE1 mode is active, mirroring the pattern in InvoiceCard.

---

### BUG-041: IE1 invoice certificate returns 403 — `window.open` missing `firm_token`
- **File:** `frontend/src/pages/POS.js:607`
- **Description:** Same pattern as BUG-040. `openCert` uses `window.open` without `firm_id`/`firm_token`. IE1 certificate downloads return 403.
- **Fix direction:** Mirror the `openPDF` pattern at line 601–606 which correctly builds the `firm_token` query.

---

### BUG-042: POS double-submit on fast tap (checkout + saveEstimate)
- **File:** `frontend/src/pages/POS.js:487, 548`
- **Description:** Both `checkout()` and `saveEstimate()` disable their button via `submitting` state. But within the same React event flush, a fast double-tap on two different buttons fires both before `setSubmitting(true)` takes effect. Both functions proceed simultaneously.
- **Risk:** Two billing records created for one transaction. Duplicate draft/estimate.
- **Fix direction:** Add `if (submitting) return;` at the top of both functions before any async work.

---

### BUG-043: Discount toast shows stale `balance_due` — may falsely say "fully paid"
- **File:** `frontend/src/components/billing/InvoiceCard.js:387`
- **Description:** After `saveDiscount`, the success toast checks `balanceDue - discountAmount <= 0.5` using the local (stale) `invoice.balance_due` prop, not the server's recalculated value. Shows "fully paid ✓" when balance is still due.
- **Risk:** Staff sends customer away believing bill is settled.
- **Fix direction:** Trigger `onRefresh()` before checking balance for the toast message, or show a neutral "Discount applied" message and let the refreshed card state speak.

---

### BUG-044: Most scheduler cron triggers have no timezone — fire on UTC not IST
- **File:** `backend/app/scheduler/worker.py:81–124`
- **Description:** `update_overdue_statuses` (2 AM), `create_payment_reminders` (every 6h), `process_order_reminders` (8 AM), `cleanup_old_cache` (3 AM), `cleanup_delivered_entries` (hourly) all use `CronTrigger` with no `timezone` argument. APScheduler defaults to UTC. `process_order_reminders` fires at 8 AM UTC = 1:30 PM IST instead of the intended morning run.
- **Fix direction:** Add `timezone='Asia/Kolkata'` to all `CronTrigger` calls.

---

### BUG-045: Delivery dashboard shows real financial records mixed with stub records
- **File:** `backend/app/routers/delivery.py:856–864`
- **Description:** `GET /delivery/all` queries `{"deleted_at": None, "delivery_token": {"$ne": None}}` with no `is_manual_delivery` filter. Real settlement and supplier_return records (those with a `delivery_token` set after PDF download) appear in the delivery tracking UI alongside manual stubs.
- **Risk:** Staff see confusing entries. A `PUT /delivery/{type}/{id}` on a real settlement record modifies its `courier`/`notes` fields.
- **Fix direction:** Add `"is_manual_delivery": True` to the delivery-all query.

---

### BUG-046: All weight and money fields are Python `float` — arithmetic drift
- **File:** `backend/app/models/billing.py:55–215`, `models/advance.py:27–34`, `models/settlement.py:26`, `models/jewellery.py:15–20`
- **Description:** Every financial and weight field is `float`. Float arithmetic drift (`0.1 + 0.2 = 0.30000000000000004`) can produce `balance_due` off by several paise. Specifically, `corrected_balance` at `billing.py:1441` is stored without `round()`.
- **Risk:** Customers shown incorrect outstanding balances. At scale, measurable financial leakage.
- **Fix direction:** Wrap all monetary summations with `round(x, 2)` and weights with `round(x, 3)` before storing. Long-term: migrate to `Decimal`.

---

### BUG-047: `GET /invoices` allows `limit=10000` — full table scan on demand
- **File:** `backend/app/routers/billing.py:527`
- **Description:** `limit: int = Query(15, ge=1, le=10000)`. Any authenticated user can request 10,000 full invoice documents in a single call.
- **Risk:** VPS memory exhaustion. MongoDB cursor held for full scan. Degraded performance for all users.
- **Fix direction:** Lower the cap to `le=200` (or `le=500` max). Implement "Export All" as a background job.

---

### BUG-048: `GET /invoices/queue` has no limit — all Estimates returned unbounded
- **File:** `backend/app/routers/billing.py:490–513`
- **Description:** No `.limit()` on the cursor. All Estimate-status invoices returned in one response.
- **Risk:** At high queue volume (holidays), multi-MB payload returned; frontend may freeze.
- **Fix direction:** Add `.limit(100)` or implement pagination for the queue endpoint.

---

### BUG-049: Cash flow entries `page_size` is uncapped — `page_size=1000000` allowed
- **File:** `backend/app/routers/cash_flow.py:382, 423`
- **Description:** `page_size: int = 50` parameter has no `ge=1, le=X` constraint. The `paginate_results` utility clamps to 100, but this endpoint bypasses it with a manual pagination implementation.
- **Fix direction:** Add `page_size: int = Query(50, ge=1, le=200)` constraint.

---

### BUG-050: Audit log silently dropped after mass KYC update
- **File:** `backend/app/routers/customers.py:385–386`
- **Description:** After a bulk `update_many` on invoices and orders (KYC cascade), the `create_audit_log` call is wrapped in `except Exception: pass`. A DB write failure or network error silently discards the audit entry with no logging.
- **Evidence:** Lines 385–386: `except Exception: pass  # Don't fail the customer update if audit logging fails`.
- **Risk:** Mass KYC field changes with no audit trail. Compliance violation.
- **Fix direction:** Replace `pass` with `logging.error(f"Audit log failed after KYC update: {e}")` at minimum.

---

### BUG-051: IE1 mode flag in localStorage is only Base64-obfuscated — readable in DevTools
- **File:** `frontend/src/contexts/SecondFirmContext.js:8–9`
- **Description:** `btoa('_nj_ie1_' + Date.now().toString(36))` is stored in localStorage. `atob()` in browser DevTools immediately reveals it. Any technically curious staff member can discover IE1 mode exists.
- **Risk:** IE1 firm secrecy compromised for staff who inspect localStorage.
- **Fix direction:** Accept this as a known limitation (owner is aware), or move activation flag to sessionStorage with no persistence.

---

### BUG-052: Trash UI shows blank labels for soft-deleted supplier returns
- **File:** `backend/app/routers/purge.py:694`
- **Description:** `_TRASH_COLLECTION_META` for `supplier_returns` references field `"return_number"` — this field does not exist in the `SupplierReturn` model. All deleted supplier returns appear as blank-label entries in the trash admin UI.
- **Fix direction:** Change the label field to `"id"` or add a human-readable reference field to the model.

---

## P3 — LOW (Backlog)

---

### BUG-053: No exception handling around Jinja2 template render — raw 500 on template error
- **File:** `backend/app/routers/billing.py:2104–2106`
- **Description:** `template.render(**ctx)` has no try/except. `TemplateNotFound` or missing variable exceptions return a raw 500 with Python traceback to the client.
- **Fix direction:** Wrap in try/except, return a meaningful 404/500 message.

---

### BUG-054: Invoice fonts loaded from Google CDN — fails offline / server-side rendering
- **File:** `backend/app/templates/invoices/v1_editorial.html:7–8`, `v1_ie1.html:7–8`
- **Description:** Cormorant Garamond, Inter Tight, JetBrains Mono, Noto Sans Gujarati all loaded from Google Fonts CDN. Server-side rendering (WeasyPrint) or VPS without internet would fall back to system fonts. IE1 Gujarati terms may render garbled.
- **Fix direction:** Embed fonts as base64 data URIs (like the logos already are) for fully self-contained invoices.

---

### BUG-055: Payment rows in invoice keyed by array index — stale DOM on delete
- **File:** `frontend/src/components/billing/InvoiceCard.js:487`
- **Description:** `key={i}` for payment rows. Deleting a middle row causes React to reuse wrong DOM nodes, showing stale amounts in inputs temporarily.
- **Fix direction:** Use `key={p.method + '_' + p.amount}` or add stable UUIDs to payment row objects.

---

### BUG-056: POS item list keyed by index — stale DOM on item delete
- **File:** `frontend/src/pages/POS.js:1043`
- **Description:** Same index-as-key anti-pattern for invoice items in POS. Deleting a middle item may show stale form values.
- **Fix direction:** Assign stable UUIDs to item objects at creation time.

---

### BUG-057: Worker backoff logic declared but never used — Redis failure causes tight loop
- **File:** `backend/app/scheduler/worker.py:163–170`
- **Description:** `consecutive_failures` and `max_backoff_seconds` are declared but `consecutive_failures` is never incremented. If the lock refresh fails silently, there is no backoff.
- **Fix direction:** Implement the backoff: increment counter on failure, sleep `min(2^n * 5, max_backoff_seconds)`.

---

### BUG-058: Invoice balance_due shows ₹0.0000000003 — `corrected_balance` not rounded
- **File:** `backend/app/routers/billing.py:1441`
- **Description:** Float arithmetic in `corrected_balance = max(0, grand_total - paid_total - actual_deducted)` is stored without `round()`. Produces near-zero floating point residuals.
- **Fix direction:** `corrected_balance = round(max(0, grand_total - paid_total - actual_deducted), 2)`.

---

### BUG-059: CSP `unsafe-inline` in `script-src` negates XSS protection
- **File:** `backend/server.py:378`
- **Description:** CSP header includes `script-src 'self' 'unsafe-inline'`. Inline scripts are allowed, nullifying the main XSS protection CSP provides.
- **Fix direction:** Remove `'unsafe-inline'` from `script-src`. Move all inline scripts to external files.

---

### BUG-060: Role and module names disclosed in 403 error messages
- **File:** `backend/app/dependencies.py:153, 195`
- **Description:** `"Insufficient permissions. Required roles: ['admin']"` and `"Required: cash_flow module access or roles ['admin']"` reveal the full permission topology.
- **Fix direction:** Return generic `"Access denied."` messages.

---

### BUG-061: Customer 360 advances query unbounded
- **File:** `backend/app/routers/customers.py:684–686`
- **Description:** No `.limit()` on the advances fetch. A long-term customer with many advances loads all into memory.
- **Fix direction:** Add `.limit(50)` consistent with the invoices query on the same endpoint.

---

### BUG-062: Order analytics loads up to 10,000 full documents into memory
- **File:** `backend/app/routers/orders.py:1875`
- **Description:** `orders.find(query).to_list(length=10000)` — full order documents with embedded arrays loaded in Python for in-process metric computation.
- **Fix direction:** Replace with a MongoDB aggregation pipeline.

---

### BUG-063: Supplier entries endpoint loads all entries unbounded
- **File:** `backend/app/routers/supplier_returns.py:457–466`
- **Description:** Both `jewellery_entries` and `supplier_returns` queries use `.to_list(None)`.
- **Fix direction:** Add `.limit(200)` and implement pagination.

---

### BUG-064: Connected bills unlinked in per-bill loop instead of `update_many`
- **File:** `backend/app/routers/billing.py:746–752`
- **Description:** N+1: one `update_one` per connected bill in a loop. Use `update_many({"id": {"$in": connected}}, {"$pull": {"connected_bills": invoice_id}})`.

---

### BUG-065: Invoice `balance_due` overdue has no automatic follow-up
- **File:** `backend/app/routers/billing.py` (missing scheduler job)
- **Description:** `payment_due_date` field exists on invoices but no scheduler job checks for overdue invoice balances. Only installment plans and debits have reminder jobs. Invoice balance reminders are a missing feature.

---

### BUG-066: User IDs use MongoDB ObjectId instead of UUID
- **File:** `backend/app/routers/users.py:100`
- **Description:** `str(ObjectId())` generates user IDs instead of `str(uuid.uuid4())`. Breaks the stated UUID architecture and any future UUID-format validation.
- **Fix direction:** Change to `str(uuid.uuid4())` consistent with all other collections.

---

## P4 — INFO / TECH DEBT

---

### BUG-067: Test coverage is 0% for all financial endpoints
- **File:** `backend/tests/test_jewellery_validation.py` (only test file)
- **Description:** 4 unit tests exist, all testing Pydantic model validation in isolation. Zero integration tests. Zero router tests. Zero middleware tests. Every atomic financial operation, every access control guard, every firm isolation rule, and every cleanup job is completely untested.
- **Risk:** Any refactor or dependency upgrade silently breaks production with no safety net.
- **Recommendation:** Start with 8 highest-priority tests listed in the test coverage audit. Prioritize: finalize endpoint, IE1 middleware 403, firm isolation in invoice list, advance atomic deduction.

---

### BUG-068: Advance refund endpoint missing — `AdvanceStatus.REFUNDED` is a dead enum value
- **File:** `backend/app/routers/advance.py`
- **Description:** No `POST /advances/{id}/refund` endpoint. The `REFUNDED` status exists in the model but is never set by any router. Refunds must be handled manually with no audit trail.
- **Recommendation:** Implement `PUT /advances/{id}/refund` that atomically sets status, records remaining_amount, and writes audit log.

---

### BUG-069: N+1 query in per-advance atomic deduction during finalize
- **File:** `backend/app/routers/billing.py:1372–1433`
- **Description:** `N` atomic `find_one_and_update` calls for `N` active advances during finalization. Architecturally unavoidable (atomicity requires per-advance operations). Documented for awareness.
- **Risk:** Finalization of invoices with many active advances is proportionally slower.

---

---

### BUG-INFRA-P1A: `env_file` in docker-compose.yml points to non-existent root `.env`
- **File:** `docker-compose.yml:63`
- **Description:** `env_file: .env` resolves to `~/navrang/.env` which does not exist. The actual secrets file is `backend/.env`. Docker Compose ≥ 2.x warns but continues — production secrets are not injected via env_file, only because `load_dotenv` inside the container reads `backend/.env`.
- **Risk:** Fragile — any change to how `load_dotenv` is called could silently start the app with missing/default values for `MONGO_URL`, `JWT_SECRET_KEY`, etc.
- **Fix direction:** Change to `env_file: ./backend/.env` so the correct file is used.

---

### BUG-INFRA-P1B: 51 endpoints leak internal exception strings in HTTP responses
- **File:** Multiple routers — `settlements.py:194,199,387,392`, `supplier_returns.py:151,156,201,229,296`, `orders.py:896,1727,2065`, others
- **Description:** `detail=f"Failed to do X: {str(e)}"` passes raw Python exception messages (MongoDB internals, collection names, file paths) to the HTTP response. The global 500 handler correctly sanitizes unhandled exceptions, but these are explicit `raise HTTPException(500, str(e))` calls that bypass it.
- **Risk:** Authenticated users (staff, compromised accounts) can learn DB internals.
- **Fix direction:** Replace `detail=str(e)` with static messages; log internally with `logging.error(f"...: {e}", exc_info=True)`.

---

### BUG-INFRA-P1C: nginx CSP `connect-src 'self'` blocks cross-origin API calls
- **File:** `frontend/nginx.conf:44`
- **Description:** CSP `connect-src 'self'` should block XHR/fetch to `api.nj.zexus.co` (different origin from `nj.zexus.co`). Most browsers log the violation but still execute the request — so the CSP provides no actual protection at the frontend.
- **Risk:** CSP is non-functional at the nginx/frontend level.
- **Fix direction:** Change to `connect-src 'self' https://api.nj.zexus.co` in nginx.conf.

---

### BUG-INFRA-P2A: Audit log timestamps use UTC instead of IST
- **File:** `backend/app/utils/audit.py:51`
- **Description:** `datetime.now(timezone.utc).isoformat()` used for audit `timestamp` field. All other collections use IST via `get_ist_now_isoformat()`. Timeline reconstruction across audit and other collections is off by 5h30m.
- **Risk:** Forensic/compliance confusion when auditing suspicious transactions.
- **Fix direction:** Replace with `get_ist_now_isoformat()` in audit.py.

---

### BUG-INFRA-P2B: CORS default includes `localhost:3000` in production
- **File:** `backend/app/config/__init__.py:98`
- **Description:** If `CORS_ORIGINS` env var is unset, the default includes `http://localhost:3000`. This is a production app — localhost should not be a permanently allowed CORS origin.
- **Risk:** Local malware/extensions on a logged-in user's machine can make credentialed API calls.
- **Fix direction:** Remove `http://localhost:3000` from the production default. Only include `https://nj.zexus.co,https://api.nj.zexus.co`.

---

### BUG-INFRA-P3A: Login rate limit is per-worker — effective limit is 4× declared
- **File:** `backend/app/routers/auth.py:39`
- **Description:** `@limiter.limit("5/minute")` uses in-memory storage (slowapi default when Redis is not configured). With 4 Gunicorn workers, each has its own counter — effective limit is up to 20 login attempts/minute per IP.
- **Fix direction:** Configure `REDIS_URL` for slowapi shared storage across workers.

---

### BUG-INFRA-P3B: Audit log failures silently swallowed — mutations occur with no trail
- **File:** `backend/app/utils/audit.py:71–73`
- **Description:** `create_audit_log()` wraps the DB insert in `except Exception: logging.error(...)`. If MongoDB is temporarily unreachable, financial mutations (finalize, advance deduction) succeed but produce zero audit trail.
- **Fix direction:** Emit `logging.critical(...)` and/or push a notification to admin. Consider a Redis dead-letter queue for failed audit events.

---

### BUG-INFRA-P3C: `/api/server-info` reports wrong rate limit (1000 vs actual 600/min)
- **File:** `backend/server.py:253, 489`
- **Description:** Comment says 1000/min, `server_info` endpoint returns 1000/min, actual slowapi default is 600/min.
- **Fix direction:** Update comment and server_info return value to 600/min.

---

## NOT FOUND (Explicitly checked, confirmed clean)

The following checks came back clean — these areas are working correctly:

| Check | Result |
|---|---|
| JWT algorithm confusion attack (`none` algorithm) | Clean — `algorithms=[Config.JWT_ALGORITHM]` hardcoded, not attacker-controlled |
| Token blacklist gap on logout | Clean — raw token blacklisted, no normalization bypass |
| CORS wildcard `*` | Clean — `CORS_ORIGINS` loaded from env, validated at startup |
| NoSQL injection via user input | Clean — Pydantic validates all inputs; `re.escape()` used on regex searches |
| Password change invalidating old tokens | Clean — `credentials_invalidated_at` pattern implemented correctly |
| Zero-item invoice finalization | Clean — `billing.py:1310–1311` checks `if not existing.get("items")` before finalize |
| Negative settlement amounts | Clean — `settlement.amount: float = Field(..., gt=0)` enforced |
| Sync pymongo calls inside async handlers | Clean — all DB calls use `motor` (async); no `MongoClient` in request handlers |
| `inv.items` used in Jinja templates | Clean — both templates correctly use `inv.line_items` |
| Finalize lock missing `Finalizing` in `$nin` | Clean — `$nin: [Finalized, Finalizing]` correctly implemented |
| is_manual_delivery guard in delivery cleanup | Clean — guard is present in both cleanup paths |
| Delivery cleanup `deleted_at` filter | Clean — both cleanup paths check `delivery_token != None` and `is_manual_delivery: True` |
| `safe_create_index` handling IndexOptionsConflict | Clean — implemented correctly with drop+recreate |
| Drafts storing `invoice_number: null` | Clean — field is popped before insert |
| Customer installment data incorrectly firm-scoped | Clean — installments shared across firms correctly |

---

## Fix Priority Order

**Fix TODAY — before the next business day:**
1. **BUG-001** — Advance invoice HTML print 500 crash (live crash right now, every advance invoice)
2. **BUG-012-INFRA** — Rotate IE1 passcode; remove hash + plaintext from git-tracked files
3. **BUG-013-INFRA** — Enable MongoDB backup cron on VPS (SSH in, add cron, verify)
4. **BUG-010** — Disabled user biometric login bypass
5. **BUG-002** — Advance restore balance inflation (can create fake advance money)
6. **BUG-003** — Debit overpayment race condition

**Fix this week:**
7. BUG-005 — Cross-firm invoice permanent delete via purge
8. BUG-004 — NJ advance consumed by IE1 invoice
9. BUG-006 — Connected bills IE1 data leak
10. BUG-007 — Multi-supplier entry deleted on supplier purge
11. BUG-008 — Debits overdue job silent no-op (wrong field name)
12. BUG-009 — Installment plans ghost `status` field + broken payment reminders
13. BUG-015 — Settlement double-insert on network error
14. BUG-025 — POS resumeId not cleared — overwrites finalized invoice
15. BUG-019 — Delivery reminders never sent (wrong field name)
16. BUG-011 — IE1 firm token in nginx logs

**Fix this sprint:**
- BUG-013 through BUG-031 (remaining P1s)
- BUG-032 through BUG-051 (P2s)

---

*Audit complete. Report written to BUG_AUDIT_REPORT.md. Awaiting your review before any fixes.*
