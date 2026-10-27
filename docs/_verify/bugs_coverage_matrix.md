# 12-report claim coverage matrix

Second-pass coverage check for the 12 bug and security reports that were deleted in `c8d97405`. The source text was read from the parent commit `ae97bbb4`, so every claim was checked against the exact version that existed before deletion.

## 1. VERIFIED_ISSUES_REPORT.md

| Claim | Status | Evidence |
|---|---|---|
| Issue 1, backups silently broken | Fixed in code; live cron/R2 external | `backup_mongo.sh` has no `--oplog`, writes status and alerts; `OPS-01` |
| Issue 2, live secrets in a tracked file | Fixed; rotation external | `SECURITY_AUDIT.md` redactions, no `.env` tracked; `OPS-09` |
| Issue 3, money operations not atomic | Fixed for settlements, returns, IE1 clear and approvals | `e8d7fc40`, `d767b834`; tag 14153 remains `DEC-04` |
| Issue 4, invoice amounts as floats | Fixed for new money; one stored value remains | Decimal path in billing/cashfree; `OPS-05` |
| Issue 5, stock has no firm field | Closed by owner decision: stock is shared | `backend/app/routers/stock.py:1365-1366` |
| Issue 6, health dashboard lies about backups | Fixed in `68c8ee10` | `/system/health` now reads `_backup_health` |

## 2. SECURITY_AUDIT.md

### Corrected or fixed

- #1 secrets in git: corrected by the audit's own 2026-10-22 update; no `.env` tracked.
- #2 to #4 stored XSS: fixed by `select_autoescape` and escaped renderers.
- #5 missing rate limits: global 600/min limit plus auth/WebAuthn decorators.
- #6 Redis exposure: `--requirepass`, no host port.
- #7 MongoDB exposure: `--auth`, `--keyFile`, no published port.
- #8 SlowAPI in-memory: Redis storage is wired.
- #13 session hash truncation: full hash used.
- #14 missing security headers: headers middleware present.
- #15 CORS credentials: explicit allowlist.
- #18 Cashfree replay window: tolerance capped at 300 seconds.
- #23 file ownership metadata: upload response returns only filename and URL.
- #24 session deletion on password/role change: `_revoke_login_credentials` revokes sessions.
- #25 webhook hardening: Cashfree signature verification is enforced.
- #30 source maps: `GENERATE_SOURCEMAP=false` in Docker and CI.

### Still open in MASTER.md

- #9 customer-portal token: `SEC-08`.
- #10 gallery key from JWT secret: `SEC-09`.
- #11 IE1 firm hash in history: `SEC-15` (doc deleted, rotate hash).
- #12 mass assignment via `extra="ignore"`: `SEC-10`.
- #16 OpenAI key through proxy: `SEC-03`.
- #19 audit logs share the app DB: `SEC-11`.
- #20 containers run as root, no limits: `SEC-12`.
- #22 no dependency scanning: `SEC-13`.
- #26 CSP allows `unsafe-inline`: `SEC-14`.
- #27 backup encryption/offsite verification: `OPS-01` (external).
- #29 no WAF rules documented: `SEC-04` (external).

### Residual low or external, not escalated

- #17 R2 bucket public readability: cannot be proven from the repo; the API now serves authenticated image URLs, but bucket policy is host state.
- #21 customer-portal phone brute force: only the global 600/min limit applies; no per-route limit. Low, not escalated.
- #28 JWT payload leaks role/modules: accepted design trade-off for the SPA.

## 3. INVENTORY_STOCK_BUG_REPORT.md

| Claim | Status | Evidence |
|---|---|---|
| BUG #1, stock PATCH race | Fixed | `stock.py:3230-3241` |
| BUG #2, status race | Fixed | `stock.py:3836-3850` |
| BUG #3, missing inventory audit | Fixed | `inventory.py:576-590,740-750` |
| BUG #4, no inventory firm isolation | **Still open** | `SEC-07`; models, queries and indexes lack `firm_id` |
| BUG #5, wrong `balance_after_grams` | Fixed | `inventory.py:404,432,559,720` |
| BUG #6, manual rollback | Fixed | `inventory.py:260-262` |
| BUG #7, import provenance | Fixed | `stock_import.py:544-563` |
| BUG #8 to #19 | Fixed per the report's summary; spot checks pass | inventory/stock tests |
| DECISION 1, staff pricing edit | Owner decision | `DEC-01` |
| DECISION 2, public gallery live pricing | Owner decision | `DEC-02` |

## 4. ROUTING_ANALYSIS.md and ROUTING_ISSUES_QUICK_REF.md

| Claim | Status | Evidence |
|---|---|---|
| AppLayout missing on 37/42/29 pages | Fixed | `395c454b` plus `68c8ee10`; all four remaining pages now wrapped |
| Module ID mismatch | False positive | `permissions.py:41-42`, `App.js:898-928` |
| Hub dashboards admin-locked | Owner decision | `DEC-08` |
| InvoiceList dead code | Fixed | file absent |
| `/suppliers` mapping | Fixed | `Sidebar.js:109` now points at `/supplier-master` |
| ProtectedRoute OR logic | Fixed | comment at `ProtectedRoute.js:69-70` |
| Missing routes | None | analysis confirmed |
| Sidebar, BottomNavigation, AppLayout, IE1 switch, panic mode | Non-actionable reference | code checked |

## 5. GST_BUG_ANALYSIS.md, GST_BUG_FIXED.md, GST_DELIVERY_LOCATION_FIX.md

| Claim | Status | Evidence |
|---|---|---|
| Gujarat IGST warning | Fixed | `ffc5a7de` |
| Skip stock validation on finalized edit | Fixed | `3e124c62`, `billing.py:2695-2697` |
| Tax mode from delivery location | Fixed | `71dd54ee`, `POSNew.js:868-873,2013-2024` |
| Invoice 0090 corrected | External data action | owner must edit the live invoice |
| Root-cause conflict between the two docs | Moot | both source docs deleted; code is fixed |

## 6. FRONTEND_BUG_AUDIT_REPORT.md

| Claim | Status | Evidence |
|---|---|---|
| BUG #1 to #14 | Fixed | code markers checked in the validation pass |
| DECISION 1, 29 pages missing sidebar | Fixed | `395c454b` and `68c8ee10` |
| DECISION 2, Challan module mismatch | Fixed | `App.js` matching `requiredModules` |
| DECISION 3, Payment Reminders mismatch | Fixed | `App.js` matching `requiredModules` |
| Four false positives | Confirmed false | no action |

## 7. FRONTEND_BUG_REPORT.md

| Claim | Status | Evidence |
|---|---|---|
| FE-001 to FE-006 | Fixed | code checked |
| FE-007, 42 pages missing AppLayout | Fixed | all routes wrapped |
| FP-001 to FP-004 | False positives | no action |
| FE-008, 29 `window.confirm` calls | Open backlog; actual count 69 | `DOC-14` |
| FE-009, async buttons without guards | Open backlog | `DOC-14` |

## 8. FRONTEND_FINAL_REPORT.md

| Claim | Status | Evidence |
|---|---|---|
| FE-001 to FE-010 | Fixed | code checked |
| NAV-001, 29 pages missing AppLayout | Fixed | `395c454b` and `68c8ee10` |
| NAV-002, Challan mismatch | Fixed | `App.js` module guard |
| NAV-003, Payment Reminders mismatch | Fixed | `App.js` module guard |
| Four false positives | Confirmed false | no action |

## 9. FRONTEND_FIXES_ELI5.md

| Claim | Status | Evidence |
|---|---|---|
| Narrative of the six fixed bugs | Non-actionable | each bug is covered above |

## Coverage result

- 12 of 12 reports read at `ae97bbb4` and covered.
- Every major claim maps to a fixed item, an open `MASTER.md` item, a false positive, or a non-actionable narrative.
- No claim from the 12 reports is left unclassified.
- The only residual security items not escalated are the three low/external notes in section 2.