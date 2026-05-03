# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

---

## ⚠️ PRODUCTION SAFETY — READ BEFORE EVERY CHANGE

**This app is LIVE with real gold (~₹8+ crore) and real money transactions. Every git push goes directly to production. There is no staging environment.**

### Before making ANY code change:
1. **Understand the blast radius.** Ask: "What is the worst thing that can happen if this code is wrong?" Financial mutations (invoices, advances, settlements) are irreversible in the real world even if soft-deleted in the DB.
2. **Never drop, overwrite, or unset financial data fields.** Treat `invoice_number`, `grand_total`, `balance_due`, `advance_breakdown`, `payments` as sacred — only append or correct, never clear.
3. **Validate Python syntax before marking done:** `python3 -c "import ast; ast.parse(open('backend/app/routers/FILE.py').read()); print('ok')"`
4. **Validate JS brace balance before marking done:** `node -e "const c=require('fs').readFileSync('frontend/src/path.js','utf8'); const o=(c.match(/\{/g)||[]).length,cl=(c.match(/\}/g)||[]).length; console.log(Math.abs(o-cl)<=5?'ok':o+'/'+cl);"`
5. **Spawn review agents before deploying multi-file changes.** Use `Agent` with subagent_type=`general-purpose` to check for: off-by-one errors in financial calculations, missing rollbacks on DB mutations, unhandled exceptions that could corrupt state, JSX nesting errors, missing dependency-array entries.

### Deploy checklist (run mentally before every `git push`):
- [ ] Does this change touch financial records? If yes, is there a rollback path?
- [ ] Does any new MongoDB query include the correct `deleted_at` / firm_id filter?
- [ ] If a new index was added, could it fail on existing data and block startup?
- [ ] If a cleanup/delete job was changed, could it accidentally delete live data?
- [ ] Was `ast.parse` run on every modified `.py` file?
- [ ] Was brace balance checked on every modified `.js` file?
- [ ] If the change spans both backend AND frontend, did review agents check the integration points?

### Data loss red flags — NEVER do these without explicit user confirmation:
- `delete_many` without a very specific filter (especially without `delivery_token` AND `is_manual_delivery: True` guards on settlements/supplier_returns)
- Removing `deleted_at` filters from queries (would expose soft-deleted records)
- Changing unique index options on `invoices.invoice_number` (can break finalization for all firms)
- Resetting counter collections (would duplicate invoice numbers)
- `update_many` with `$unset` on financial fields
- Removing `is_manual_delivery: True` from delivery cleanup queries — real settlement/return records also have `delivery_token` set after PDF download; only `is_manual_delivery` distinguishes lightweight delivery stubs from live records

---

## Project Overview

**Navrang Jewellers ERP** — Full-stack jewellery business management system. Owner: Vraj (merchant, not a coder). The business has ~10kg gold (~₹8+ crore), 15+ active suppliers, 5-6 staff on mobile PWA + iMac/iPad.

**Stack:** FastAPI (Python) + React (JS) + MongoDB 8 (replica set rs0) + Redis + Cloudflare R2 + Docker on Oracle Cloud Ubuntu VPS.

**Two firms:** NJ (Navrang Jewellers, primary) + IE1 (hidden second firm). See [IE1 Multi-Firm Mode](#ie1-multi-firm-mode) below.

---

## Development Commands

### Deploy to production (Oracle VPS)
```bash
cd ~/navrang && git pull && docker compose build --no-cache && docker compose up -d
```

For backend-only or frontend-only changes, build just that service:
```bash
docker compose build --no-cache backend && docker compose up -d
docker compose build --no-cache frontend && docker compose up -d
```

### Local backend (from `backend/`)
```bash
python server.py                          # API on port 8000
pytest tests/test_file.py -v             # Run specific test
python -m app.scheduler.worker           # Background jobs worker
```

### Local frontend (from `frontend/`)
```bash
npm start                                 # Dev server on port 3000
npm run build                             # Production build
```

### Watch logs
```bash
docker compose logs -f backend            # Backend
docker compose logs -f frontend           # Frontend (nginx)
docker compose logs --tail=150 backend    # Last 150 lines (debugging)
```

### Verify changes won't break live app
```bash
# After any backend edit:
python3 -c "import ast; ast.parse(open('backend/app/routers/FILENAME.py').read()); print('ok')"

# After any frontend edit (brace balance):
node -e "const c=require('fs').readFileSync('frontend/src/path.js','utf8'); const o=(c.match(/\{/g)||[]).length,cl=(c.match(/\}/g)||[]).length; console.log(Math.abs(o-cl)<=5?'ok':o+'/'+cl);"
```

---

## Architecture

### Backend (`backend/`)
```
server.py                         # FastAPI entry point — registers routers, middleware (CORS LAST = outermost), startup hooks
                                  # Includes IE1FirmAccessMiddleware that gates ?firm_id=IE1 requests by X-Firm-Token header
app/
  config/                         # Config class with env var validation + defaults (incl. IE1_FIRM_HASH)
  database.py                     # MongoDB connect, ALL indexes (with safe_create_index helper that handles IndexOptionsConflict)
  dependencies.py                 # Auth: get_current_user, require_role, require_module_access, verify_firm_access
                                  # MODULE_* constants — use these, not raw strings
  models/                         # Pydantic models — READ models tolerant, CREATE models strict-validate
  routers/                        # 30+ routers, one per domain
  services/
    pdf_generator.py              # ReportLab PDFs (settlements, supplier returns, orders)
    r2_service.py                 # Cloudflare R2 upload/presign/delete
    cache_service.py              # Redis get/set/invalidate with key sanitization
  scheduler/                      # Background jobs (separate worker process)
                                  # cleanup_delivered_entries: hourly, deletes manual delivery stubs only
  middleware/
    request_id.py                 # Adds X-Request-ID, body-size limit (1MB JSON / 15MB upload)
    auth_middleware.py            # Cookie-based JWT verification
  utils/
    audit.py                      # create_audit_log() — call after EVERY financial mutation
    datetime_utils.py             # get_ist_now_isoformat() — ALL timestamps must use this
    doc_utils.py                  # sanitize_doc() — converts MongoDB _id to string
    security.py                   # JWT encode/decode, bcrypt, token blacklist
  templates/
    invoices/
      v1_editorial.html           # NJ firm invoice — cream/maroon/gold luxury, A4 single page
      v1_ie1.html                 # IE1 firm invoice — same look, Gujarati T&C, tax-free / no HSN
      assets/                     # navrang-logo.png + bis-logo.png (embedded as base64)
```

### Frontend (`frontend/src/`)
```
App.js                            # All routes with lazy imports + ProtectedRoute guards
auth/
  Login.js                        # Password + WebAuthn biometric login, exponential backoff on fails
  ProtectedRoute.js               # isAuthenticated + requiredRoles + requiredModules + panic mode
contexts/
  AuthContext.js                  # user state, hasModuleAccess(), idle timer (30min/8hr)
  PanicContext.js                 # "Ghost Mode" — hides sensitive routes on-demand
  SecondFirmContext.js            # IE1 firm activation/deactivation via SHA-256 passcode
                                  # Sets _currentFirmId + _firmToken in api.js on every state change
utils/
  api.js                          # Axios + setApiFirmId/setApiFirmToken — auto-injects firm_id query
                                  # param and X-Firm-Token header on EVERY request
  webauthn.js                     # WebAuthn registration/authentication
hooks/
  useAutoDraft.js                 # Auto-save form state to localStorage every 10s
  useCanAccess.js                 # Centralized permission check
components/
  Sidebar.js                      # Mobile drawer (fixed inset-y-0 left-0 -translate-x-full when closed)
                                  # Desktop permanent (md:relative md:translate-x-0 md:w-52)
                                  # Collapsible submenus: Billing/Orders/Customers/Inventory
                                  # Triple-click hidden v2.1 badge → SecondFirmModal
  AppLayout.js                    # Wraps pages with Sidebar — listens for 'navrang:open-sidebar' custom event
  BottomNavigation.js             # Mobile tab bar (md:hidden) — 5 tabs: Home/POS/Customers/Reports/Menu
                                  # Menu tab fires window.dispatchEvent(new CustomEvent('navrang:open-sidebar'))
                                  # Shows amber dot + "IE1" label when in IE1 mode
  SecondFirmModal.js              # Passcode entry — SHA-256 hashed and matched against env hash
  billing/
    InvoiceCard.js                # Expandable row: Print/Share/Cert/Edit/Delete/Reset (Finalizing status)
    BillingPipeline.js            # Top nav bar with live today stats
pages/
  POS.js                          # 3-step: Customer → Items → Payment → Finalize
  InvoiceList.js                  # Invoice search/filter/paginate; Missing HUID compliance filter (NJ-only)
  GSTQueue.js                     # Pending estimates queue, reorderable
  AdvanceMoney.js                 # Customer advance create/use/receipt
  Trash.js                        # Admin: view + permanently delete soft-deleted records
  Dashboard.js / StaffDashboard.js / KarigarDashboard.js
  hubs/                           # 6 hub dashboards (Admin/Analytics/Finance/Operations/Order/System)
  orders/                         # Full order management (form, list, detail, templates, karigar view)
  Updates.js                      # In-app changelog — ALWAYS add entry on commit
                                  # NEVER mention IE1 in user-facing changelog entries
```

---

## Key Patterns

### Authentication & Session
- JWT in **httpOnly cookie** only — never localStorage, never Authorization header
- `withCredentials: true` on every axios call
- CSRF: every mutating request must include `X-Requested-With: XMLHttpRequest` header (set in `api.js` defaults; manually set in `webauthn.js` and `AuthContext.logout`)
- Logout must call `setLoggingOut(true)` before the POST to suppress 401-redirect during logout window
- WebAuthn (biometric): enrolled per-device, uses `device_lock_registered` localStorage flag

### IE1 Multi-Firm Mode

A second hidden firm running parallel data series (separate invoice numbers, orders, advances). Customers and suppliers are SHARED across firms.

**Activation flow:**
1. User triple-clicks the `v2.1 · NJ` badge at the bottom of the sidebar within 1 second
2. `SecondFirmModal` opens for passcode entry
3. Frontend SHA-256 hashes the input, compares to `process.env.REACT_APP_SECOND_FIRM_HASH`
4. On match: `setApiFirmId('IE1')` + `setApiFirmToken(FIRM_HASH)` — axios interceptor auto-includes both on every request
5. localStorage flag `_ie1` persists the active state across reloads

**Backend gate:** `IE1FirmAccessMiddleware` (in `server.py`) intercepts `?firm_id=IE1` requests:
- Checks `X-Firm-Token` header (or `firm_token` query param for `window.open()` browser fetches) against `Config.IE1_FIRM_HASH`
- Returns 403 if missing/invalid
- If `IE1_FIRM_HASH` env var is empty (dev), middleware allows all IE1 requests

**Env vars:**
- Backend: `IE1_FIRM_HASH` (raw SHA-256 hex string)
- Frontend (build-time arg): `REACT_APP_SECOND_FIRM_HASH` (same value)

**Data scoping:**
- **Firm-scoped** (have `firm_id` field): `invoices`, `orders`, `advances`, `customer_debits`, `cash_flow_entries`
- **Shared across firms** (no `firm_id`): `customers`, `suppliers`, `installment_plans`/`payments`, `stock_items`, `gold_rates`, `notifications`
- For NJ queries, include legacy docs without `firm_id`:
  ```python
  {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
  ```

**Invoice template selection** in `billing.py`:
```python
template_file = "v1_ie1.html" if invoice.get("firm_id") == "IE1" else "v1_editorial.html"
```

**User-facing language:** Per owner directive, **never mention IE1 in the public changelog (`Updates.js`)** or in any UI text shown to staff. Only the owner knows about it.

### Permission System (two layers)
```python
# Layer 1: Role-based (coarse)
@router.get("/endpoint")
async def fn(user = Depends(require_role([UserRole.ADMIN]))):  # admin only
    ...

# Layer 2: Module-based (fine-grained, within a role)
# Named constants in dependencies.py — use these, not raw strings:
MODULE_POS = "pos"
MODULE_BILLING = "billing"
MODULE_INVENTORY_READ = "inventory_read"
MODULE_INVENTORY_WRITE = "inventory_write"
# ... 20+ more — see dependencies.py ALL_MODULE_IDS frozenset

async def fn(user = Depends(require_module_access(MODULE_CASH_FLOW, [UserRole.ADMIN]))):
    ...  # admin always passes; staff need cash_flow in allowed_modules
```

**Staff permission matrix (default behaviour):**
| | Admin | Staff | Karigar |
|---|---|---|---|
| POS / create invoices | ✅ | ✅ (with pos module) | ❌ |
| View all invoices | ✅ | ✅ | ❌ |
| Edit/delete finalized invoices | ✅ | ❌ | ❌ |
| Business analytics / totals | ✅ | ❌ | ❌ |
| Cash flow full | ✅ | ❌ | ❌ |
| Stock CRUD | ✅ | with module | ❌ |
| Karigar order view | ✅ | ✅ | ✅ (own only) |
| Trash / permanent delete | ✅ | ❌ | ❌ |
| IE1 firm switch | hidden | hidden | hidden |

### Data Safety Patterns

**Soft-delete (MANDATORY for financial records):**
```python
# Finalized invoices MUST soft-delete, never hard-delete:
await db.invoices.update_one({"id": id}, {"$set": {
    "status": "Cancelled", "deleted_at": get_ist_now_isoformat(),
    "deleted_by": user.get("username")
}})
# All reads must filter:
query["$or"] = [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]
# AND status != "Cancelled" if uniqueness re-use is desired
```

**Audit logs (MANDATORY after every financial mutation):**
```python
await create_audit_log(action="finalize", resource_type="invoice",
    resource_id=invoice_id, user=current_user,
    details={"invoice_number": inv_num, "grand_total": total})
# Required for: invoice create/finalize/delete/update, advance create/use,
#   debit create/pay, settlement create/update, gold rate change, cash flow entry,
#   trash empty (multi-collection), invoice number swap/edit
```

**Atomic money operations (NEVER read-then-write for financial fields):**
```python
# CORRECT: atomic conditional update prevents double-spend
result = await db.advances.find_one_and_update(
    {"id": adv_id, "status": "Active", "remaining_amount": {"$gte": deduct}},
    {"$inc": {"remaining_amount": -deduct, "used_amount": deduct}},
    return_document=True
)
if not result: raise HTTPException(400, "Insufficient balance")
```

**Finalize endpoint pattern (rollback-safe):**
```python
# Lock excludes BOTH "Finalized" and "Finalizing" so a stuck invoice can't
# re-increment the counter on retry:
lock = await db.invoices.find_one_and_update(
    {"id": id, "status": {"$nin": [InvoiceStatus.FINALIZED.value, "Finalizing"]}},
    {"$set": {"status": "Finalizing"}}, return_document=True)
if not lock: raise HTTPException(409, "Already being finalized — refresh.")

try:
    # ... counter increment, invoice number assign, stock mark, advance deduct, audit ...
    return result
except HTTPException:
    await db.invoices.update_one({"id": id}, {"$set": {"status": existing["status"]}})
    raise
except Exception:
    await db.invoices.update_one({"id": id}, {"$set": {"status": existing["status"]}})
    raise HTTPException(500, "Failed — invoice reset to Draft. Try again.")
```

**Idempotency keys on payment endpoints:**
```python
idempotency_key = request.headers.get("Idempotency-Key")
if idempotency_key:
    existing = await db.collection.find_one({"idempotency_key": idempotency_key})
    if existing: return existing  # return original result on replay
```

### MongoDB Indexes (`backend/app/database.py`)

All indexes go through `safe_create_index()` which:
- Catches `OperationFailure` with code `85` (`IndexOptionsConflict`) → drops the stale index by name and recreates with new options
- Catches codes `86` and `68` (already exists with same options) → silently skips
- Logs other failures as warnings

**Critical: `idx_invoices_number`** uses `partialFilterExpression` (NOT plain `sparse`):
```python
partialFilterExpression={
    "invoice_number": {"$type": "string"},
    "status": {"$ne": "Cancelled"},
}
```
Why: MongoDB 8 sparse indexes still index `{invoice_number: null}` (only field-absent is skipped). Drafts get the field stripped before insert. Cancelled invoices are excluded so admin can edit a new invoice's number to one that was previously used by a cancelled invoice. The function does an explicit `drop_index` before recreation to guarantee old index options are replaced.

### Invoice HTML Templates

Two themes selected by `firm_id`:
- `v1_editorial.html` — NJ firm, cream/maroon/gold, fits A4 single page (uses `margin-top: auto` on `.summary` to fill page regardless of item count)
- `v1_ie1.html` — IE1 firm, same look but with: tax-free totals (no HSN), Gujarati T&C, "Customer Copy / Estimate Invoice" header, Noto Sans Gujarati font, `Payment Due` amber box

Both templates use `{{ inv.line_items }}` (NOT `inv.items` — that resolves to Python dict's `.items()` method). Logos embedded as base64 data URIs so HTML is self-contained for printing.

Rate / making columns use `fmt_num()` (no trailing `.00`); amount/totals use `fmt_inr()` (always 2 decimals).

### Mobile Navigation

- **BottomNavigation** (`md:hidden`): Home / POS / Customers / Reports / Menu — 5 tabs with `flex-1` equal width. Module-access filtered.
- **Menu tab** dispatches `window.dispatchEvent(new CustomEvent('navrang:open-sidebar'))` to open the drawer.
- **AppLayout** listens for that event and toggles `sidebarOpen` state.
- **Sidebar** on mobile = `fixed inset-y-0 left-0 z-50 w-72` with `-translate-x-full` (closed) → `translate-x-0` (open); on desktop = `md:relative md:translate-x-0 md:w-52`.
- IE1 indicator: when active, the BottomNav Menu tab shows an amber dot + label changes to "IE1".
- Sidebar auto-closes on route change via `useEffect([location.pathname])`.
- IE1 firm switch is **only** triggered by triple-clicking the `v2.1 · NJ` version badge inside the sidebar drawer — no visible button (deliberate; only owner/admin should know).

### Timestamps
All timestamps: `get_ist_now_isoformat()` from `app/utils/datetime_utils.py` — IST (Asia/Kolkata). Never use `datetime.utcnow()` except in WebAuthn challenges (MongoDB TTL indexes require UTC).

### MongoDB IDs
All records use UUID strings (`str(uuid.uuid4())`), stored in field `id`, not MongoDB's `_id`. Always use `sanitize_doc()` before returning documents.

### Caching
Redis cache via `cache_service.py`. Always invalidate `"ledger:*"` after any settlement/jewellery-entry mutation. Cache keys are sanitized (SHA-256 for user input). TTL: 1800s global ledger, 3600s per-supplier.

### Rate Limiting
Via `slowapi`. Global default: 600/min. Per-endpoint limits defined in each router. Finance endpoints: 10/min aggregations, 2/min exports.

### CORS Middleware Order
**CRITICAL:** `CORSMiddleware` MUST be the LAST `add_middleware` call (outermost layer). Starlette stacks middleware inside-out, so the last-added is first-to-process. If CORS is added before `IE1FirmAccessMiddleware` or `CSRFMiddleware`, their early-return 403s will lack CORS headers and the browser will report "Network Error" instead of the actual access-denied message.

---

## Trash / Soft-Delete Module

Admin-only `/trash` page at `frontend/src/pages/Trash.js`, backed by `backend/app/routers/purge.py`.

**Collections in the trash system** (`ALLOWED_TRASH_COLLECTIONS`):
- `invoices` (cancelled/soft-deleted), `users`, `customers`, `suppliers`, `orders`, `cash_flow_entries`, `order_templates`, `supplier_returns`

**Firm-scoped** (filter by current firm in trash view): `invoices`, `orders`, `cash_flow_entries`. Others are tenant-global.

**Empty-trash flow:**
- `DELETE /trash/empty?firm_id=NJ` permanently removes all soft-deleted records in scope
- Writes an `empty_trash` audit log entry with deletion counts
- Admin role required

---

## Delivery / Parcel Cleanup Safety

**Two cleanup paths:**
1. `cleanup_delivered_entries()` in `backend/app/scheduler/jobs.py` — runs hourly via APScheduler
2. `cleanup_old_delivered_entries()` in `backend/app/routers/delivery.py` — runs lazily on every `GET /delivery/all`

**Both must filter on:**
```python
{
    "delivery_status": "delivered",
    "delivered_at": {"$lte": cutoff_72hr_ago},
    "delivery_token": {"$ne": None},
    "is_manual_delivery": True,   # ← CRITICAL — distinguishes lightweight stubs from real records
}
```

The `is_manual_delivery: True` flag is set ONLY on stubs created via `POST /delivery/settlements` and `POST /delivery/supplier-returns`. Real settlement/supplier_return records (created in their own routers) have `delivery_token` set when their PDF is downloaded but lack `is_manual_delivery`. **Removing the `is_manual_delivery: True` filter would permanently delete live financial records.**

---

## Environment Variables

**Backend** (`backend/.env`):
- Required: `MONGO_URL`, `DB_NAME`, `JWT_SECRET_KEY`, `R2_*` (bucket, account_id, access_key, secret_key, public_url), `CORS_ORIGINS`
- Required for delivery: `DELIVERY_BASE_URL=https://nj.zexus.co`
- Required for IE1: `IE1_FIRM_HASH` (raw SHA-256 hex). If empty/unset, IE1 mode allowed without token check (dev only)
- Optional: `REDIS_URL`, `SENTRY_DSN`, `OPENAI_API_KEY`, `GOOGLE_*`

**Frontend** (`frontend/.env` / build args):
- Required: `REACT_APP_BACKEND_URL=https://api.nj.zexus.co`
- Required for IE1: `REACT_APP_SECOND_FIRM_HASH` (same hex as backend's `IE1_FIRM_HASH`) — passed as Docker build arg in `docker-compose.yml`
- Optional: `REACT_APP_PANIC_CODE` (default: `NAVRANG2026`), `REACT_APP_ONESIGNAL_APP_ID`

---

## Production Notes

- **MongoDB**: Replica set `rs0` enabled on Oracle VPS — transactions are available
- **WebAuthn TTL**: 10 minutes for challenge expiry (increased from 2min for mobile)
- **Backup**: Script at `backend/scripts/backup_mongo.sh`, playbook at `BACKUP_NOTE.md`. **Cron not yet enabled — must be set up before stock module goes live.**
- **CSRF middleware**: Fires on POST/PUT/PATCH/DELETE when `access_token` cookie is present. Exempt paths: `/api/auth/login`, `/api/auth/webauthn`, `/api/delivery/`
- **Barcode format**: `NAV-26-XXXXXXXX` where `26` = year, `XXXXXXXX` = 8-digit sequence. `barcode_short` = `26XXXXXXXX` (10 chars, year-prefixed)
- **Invoice series**: NJ uses `NJ/1/INV/XXXX` (sequential 4-digit, padded). IE1 uses `IE1/XXXX`. Counter stored in `counters` collection per firm.

---

## Changelog Convention (MANDATORY)

After every commit, add entries to `frontend/src/pages/Updates.js` → `UPDATES` array:
```js
{ type: 'feat'|'fix'|'infra', title: '...', desc: '...plain language for shop owner...', commit: 'abc1234' }
```

**Important:** Do NOT mention IE1 / second firm / firm switching in any user-facing changelog entry. Use generic phrasing like "fixed invoice generation", "fixed installment plan visibility" — describe the symptom and fix, not the firm-isolation mechanism.

---

## Current Module Status

### ✅ Production-Ready
- **POS / Billing** (`/pos`) — 3-step, GST, addons, advance, multi-payment, B2B/IGST, IE1 tax-free mode
- **Invoices** (`/invoices`) — search, filter, print HTML, cert, edit, admin swap/reset, **Missing HUID compliance filter (BIS-style, NJ-only, with copper/jadtar exceptions)**
- **Pending Bills** (`/gst-queue`) — estimates, reorderable, finalize
- **Advance Money** (`/advance-money`) — atomic double-spend protection, receipt PDF
- **Customer 360** (`/customer/:id`) — invoices, advances, debits, installments tabs
- **Customers, Debits, Installments** — PII-masked for non-admin, audit-logged. Installments are customer-scoped (NOT firm-scoped) — same plans visible from both firms
- **Jewellery Entry, Settlements, Ledger, Supplier Returns** — with audit trail, cache invalidation
- **Orders** (`/orders/`) — full pipeline: form, list, detail, templates, karigar view, reports, clone
- **Gold Rates, Cash Flow, Approvals, Notifications, Reminders**
- **Delivery / Parcel Tracking** (`/parcel-delivery`) — QR code, token-based, hourly auto-cleanup of stubs only
- **User Management** — 27+ modules, biometric setup, session management
- **Reports, Export Center** — CSV/PDF, streaming for large datasets
- **WebAuthn / Device Lock** — Google Pay-style biometric, per-device enrollment
- **Panic Mode** (`/v` secret URL) — hides sensitive routes from inspection, passcode `NAVRANG2026`
- **Trash / Soft-Delete Viewer** (`/trash`) — admin-only, includes invoices + 7 other collections, audit-logged empty
- **IE1 Multi-Firm** — full firm isolation for invoices/orders/advances, shared customers, hidden activation

### 🔨 Next: Stock Module Rebuild
Backend CRUD complete (`app/routers/stock.py`, `app/models/stock.py`). Frontend to be built from scratch per `Plans/STOCK_MODULE_PLAN.md`.

**Pre-conditions before starting:**
1. Backup cron enabled and tested (`BACKUP_NOTE.md`)
2. Permission slots already reserved: `stock_read`, `stock_write`, `stock_audit`, `stock_import`, `stock_print`, `stock_delete`
3. Indexes added: `stock_items(supplier_id, deleted_at, status+purity compound)`
4. Barcode format confirmed: `NAV-26-XXXXXXXX` (8-digit padded sequential per year)

### 🚧 Not Yet Built
1. **Barcode Scan → POS** — Zebra ZD220 label printing, scan-to-add-item in billing
2. **Old Gold Exchange** — Hallmark testing, exchange value calculation
3. **Online Munim Migration** — CSV import script for existing 10kg stock
4. **Staff Permission Templates** — One-click Cashier/Senior/Karigar presets in UserManagement.js

---

## Open Decisions (Owner Choice — NOT Auto-Applied)

| Issue | Recommended Fix | Impact |
|---|---|---|
| Hub dashboards visible to staff with module flags | Change to admin-only | Staff currently using `/finance/hub-dashboard` would lose access |
| StaffDashboard shows store-wide cash/gold totals | Scope to staff's own bills | `today_summary` users see less data |
| Backup cron not running | Enable in crontab (see BACKUP_NOTE.md) | **Critical before stock module** |
| Audit log collection not write-protected at DB level | Create MongoDB write-only user for `audit_logs` | Requires DBA action on Oracle VPS |

---

## Business Context

- **Owner**: Vraj Anandpara — merchant, not a coder. Explanations in plain Gujarati-business-owner terms.
- **Devices**: iMac (admin), MacBook, 5-6 Android phones (staff PWA), iPad
- **Printer**: Zebra ZD220, 81mm × 12mm labels
- **Invoice series**: `NJ/1/INV/XXXXXX` (NJ) and `IE1/XXXX` (IE1)
- **Key fears**: Stock theft, billing errors, data loss, IT raid (Panic Mode covers the last)
- **Payment types**: Cash, UPI, Card, Bank Transfer, Old Gold Exchange, Advance adjustment

---

## Known Gotchas (Past Pain Points — Don't Re-Trigger)

1. **`inv.items` in Jinja templates** — never use, resolves to Python `dict.items()` method. Use `inv.line_items`.
2. **Sparse index alone doesn't skip null in MongoDB 8** — must use `partialFilterExpression`.
3. **CORS middleware ordering** — must be added LAST (outermost) for early-return 403s to carry CORS headers.
4. **Drafts must NOT store `invoice_number: null`** — pop the field before insert; the partial filter excludes documents where the field is absent.
5. **Finalize lock must use `$nin: [Finalized, Finalizing]`** — `$ne: Finalized` lets stuck `Finalizing` records re-increment the counter.
6. **Customer-scoped data (installments, debits) is NOT firm-scoped** — IE1 user must see the same customer's NJ installments. Only invoices/orders/advances/cash_flow_entries have `firm_id` filtering.
7. **Delivery cleanup needs `is_manual_delivery: True`** — without it, real settlement/return records get deleted.
8. **`safe_create_index` swallows IndexOptionsConflict silently** unless you go through the recreate path — when changing index options, prefer explicit `drop_index` first.
9. **eslint-disable comments referencing unknown rules break the build** — only use rule names that are actually configured.
10. **JSX `&&` short-circuits return a single child** — wrapping two siblings without a fragment breaks compilation.
