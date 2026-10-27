# bugs validation pass

Independent second-pass validation of the 12 bug and security reports. This pass re-read each file and re-checked the claims against HEAD `395c454b` and the fix commits.

## Coverage

All 12 assigned files exist and are referenced in `docs/_verify/bugs.md`:

`VERIFIED_ISSUES_REPORT.md`, `SECURITY_AUDIT.md`, `INVENTORY_STOCK_BUG_REPORT.md`, `ROUTING_ANALYSIS.md`, `ROUTING_ISSUES_QUICK_REF.md`, `GST_BUG_ANALYSIS.md`, `GST_BUG_FIXED.md`, `GST_DELIVERY_LOCATION_FIX.md`, `FRONTEND_BUG_AUDIT_REPORT.md`, `FRONTEND_BUG_REPORT.md`, `FRONTEND_FINAL_REPORT.md`, `FRONTEND_FIXES_ELI5.md`.

## VERIFIED_ISSUES_REPORT

- Issue 1, backups: confirmed fixed in code. `backend/scripts/backup_mongo.sh` has no `--oplog`, writes `last_backup.json`, and posts a failure alert. `setup_backup_cron.sh` exists. Live cron and R2 state remain external (OPS-01).
- Issue 2, secrets: confirmed redacted in `SECURITY_AUDIT.md:102-106`; no `.env` is tracked. Rotation on the VPS remains external (OPS-09).
- Issue 3, transactions: confirmed. Settlements, supplier returns and the IE1 clear path use `with_transaction`; the nightly consistency job exists. The tag 14153 data heal remains an owner decision (DEC-04).
- Issue 4, money: confirmed. `money_utils` is used by billing, cashfree uses the same Decimal HALF_UP rule, and `backend/scripts/fix_money_dust.py` exists. The stored invoice value still needs a live scrub (OPS-05).
- Issue 5, stock firm scoping: closed by explicit owner decision. `backend/app/routers/stock.py:1365-1366` says stock is shared across firms and firm filtering is intentionally absent.
- Issue 6, health dashboard: only partially fixed. `/system-ops/health-summary` is real, but `backend/app/routers/health.py:246-247` still returns `backup_status: "success"` and `last_backup: None`, and `AdminControlPanel` still reads `/system/health`. Tracked as SEC-06.

## SECURITY_AUDIT

Confirmed still open at HEAD:

- Starlette `0.37.2` CVE-2024-47874 (`backend/requirements.txt:123`).
- Gallery share create/update/duplicate use `require_stock_view` (`backend/app/routers/stock_gallery.py:656,744,836`).
- IE1 firm hash is still printed in `SECURITY_AUDIT.md:216`.
- Customer portal token is deterministic and has no expiry (`backend/app/routers/customer_portal.py:52-64`).
- Gallery encryption falls back to the JWT secret (`backend/app/routers/stock_gallery.py:66`).
- 70 models use `extra = "ignore"` and only 5 use `forbid`.
- Audit logs use the app's Mongo credentials (`backend/app/utils/audit.py:68`).
- No container `user:` or resource limits in `docker-compose.yml`.
- No dependency scanning in CI.
- CSP still allows `script-src 'unsafe-inline'` (`frontend/nginx.conf:24,83`).

External only:

- OpenAI proxy value and key rotation.
- `api.nj.zexus.co` DNS and Cloudflare bypass.
- Secret rotation confirmation.

Accepted risk:

- Full Aadhaar/PAN in `GET /billing/customer-search` is an explicit owner directive at `backend/app/routers/billing.py:988-1004`. It is a decision, not a silent bug.

## INVENTORY_STOCK_BUG_REPORT

The report says 19/19 fixed. The second pass confirms most fixes but finds one contradiction:

- BUG #4, inventory firm isolation: not applied. `backend/app/models/inventory.py` has no `firm_id`; `backend/app/routers/inventory.py` has no `firm` reference; `backend/app/database.py:448-456` keeps the pre-fix indexes. Tracked as SEC-07.

Spot-checked fixes that are present: stock PATCH guard (`stock.py:3230-3241`), status optimistic lock (`stock.py:3836-3850`), inventory audit logs (`inventory.py:576-590,740-750`), `balance_after_grams` post-update state (`inventory.py:404,432,559,720`), negative-balance assertion (`inventory.py:260-262`), and import provenance (`stock_import.py:544-563`).

## ROUTING_ANALYSIS and ROUTING_ISSUES_QUICK_REF

- AppLayout: 27 routes were wrapped in `395c454b`; 4 authenticated route elements remain bare: `/analytics`, `/stock/report`, `/updates`, `/insights`. Tracked as DOC-03.
- Module ID mismatch: false positive. `billing.create` and `billing.view` are action IDs defined in `backend/app/permissions.py:41-42` and used in `frontend/src/App.js:898-928`.
- Hub dashboards: still admin-only at `frontend/src/App.js:257,267,277`. Tracked as DEC-08.
- ProtectedRoute OR logic: still `.some()` with no comment (`frontend/src/auth/ProtectedRoute.js:69`). Tracked as DOC-13.
- InvoiceList dead code: removed. File is absent.
- Undocumented `/suppliers` mapping: fixed. Sidebar now points at `/supplier-master` with `module: 'suppliers'` (`Sidebar.js:109`). The old DOC-16 item was stale and was removed from `MASTER.md`.

## GST documents

- `ffc5a7de` adds the Gujarat IGST warning.
- `3e124c62` skips stock validation for finalized-invoice edits (`backend/app/routers/billing.py:2695-2697`).
- `71dd54ee` switches tax mode to delivery location (`frontend/src/pages/POSNew.js:868-873,2013-2024`).

One documentation conflict remains: `GST_BUG_ANALYSIS.md` says an admin manually picked IGST, while `GST_DELIVERY_LOCATION_FIX.md` says automatic logic used `customer.state`. Both describe invoice `NJ/1/INV/0090`. Tracked as DOC-20.

## FRONTEND reports

All 14 listed fixes were spot-checked and are present:

- CashFlow double-submit guard (`creatingEntry` at `CashFlow.js:39,169,947`).
- Advance modal reset (`closeUseModal` at `AdvanceMoney.js:131-133`).
- Customer360 firm dependency (`Customer360.js:18,37-57`).
- Settlement NaN guard (`SettlementForm.js:130,136`).
- Dashboard `TONE_CLASSES` (`Dashboard.js:31`).
- IE1 CA Pack guard (`InvoiceListV2.js:564,660`).
- GoldInventory total label (`GoldInventory.js:378-379`).
- SupplierMaster request-id guard (`SupplierMaster.js:16,144,156`).
- OrderForm zero-weight guard (`OrderForm.js:447-448`).
- InvoiceList deletion.
- Settlement preview guard.
- VoiceRecorder cleanup (`VoiceRecorder.js:31-36`).
- NotificationCenter guards (`NotificationCenter.js:184-192`).
- Settlement `toFixed` safety.

Stale counts in the reports:

- AppLayout: reports say 29, 37 or 42 pages. Actual remaining is 4.
- `window.confirm`: reports say 29. Actual count is 69.
- Challan and Payment Reminders module mismatches: fixed by matching `requiredModules` in `App.js`.
- The three owner decisions: decision 1 is mostly done, decisions 2 and 3 are fixed.

## Clean-run verification

Run in a detached worktree at HEAD `58f2851e`, so the concurrent customer edits in the main working tree could not affect the result.

```bash
cd <worktree>/backend
python -m pytest -q
```

Result: `1503 passed, 16 skipped, 346 warnings in 7.02s`, exit 0. The skips are the known tesseract and no-Mongo environment skips.

Cited fix commits verified as ancestors of HEAD:

| Commit | What it touches |
|---|---|
| `ffc5a7de` | Gujarat IGST warning in `POSNew.js` |
| `3e124c62` | skip stock validation for finalized invoice edits |
| `71dd54ee` | delivery-location tax mode |
| `e8d7fc40` | atomic financial writes, Decimal money, `fix_money_dust.py` |
| `d767b834` | IE1 clear transaction, nightly consistency job |
| `4267ecac` | backup repair, real backup health, System Ops |
| `0105e4f0` | green suite, last UI gaps |
| `c24a8270` | supplier prefill on the three ledger forms |