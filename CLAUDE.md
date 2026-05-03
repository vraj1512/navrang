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
5. **Review agent before deploying multi-file changes.** Use `/review` or spawn a review Agent to check for: off-by-one errors in financial calculations, missing rollbacks on DB mutations, unhandled exceptions that could corrupt state.

### Deploy checklist (run mentally before every `git push`):
- [ ] Does this change touch financial records? If yes, is there a rollback path?
- [ ] Does any new MongoDB query include the correct `deleted_at` / firm_id filter?
- [ ] If a new index was added, could it fail on existing data and block startup?
- [ ] If a cleanup/delete job was changed, could it accidentally delete live data?
- [ ] Was `ast.parse` run on every modified `.py` file?
- [ ] Was brace balance checked on every modified `.js` file?

### Data loss red flags — NEVER do these without explicit user confirmation:
- `delete_many` without a very specific filter (especially without `delivery_token` or `deleted_at` guards)
- Removing `deleted_at` filters from queries (would expose soft-deleted records)
- Changing unique index options on `invoices.invoice_number` (can break finalization for all firms)
- Resetting counter collections (would duplicate invoice numbers)
- `update_many` with `$unset` on financial fields

---

## Project Overview

**Navrang Jewellers ERP** — Full-stack jewellery business management system. Owner: Vraj (merchant, not a coder). The business has ~10kg gold (~₹8+ crore), 15+ active suppliers, invoices generated ~₹87.58L, 5-6 staff on mobile PWA + iMac/iPad.

**Stack:** FastAPI (Python) + React (JS) + MongoDB + Redis + Cloudflare R2 + Docker on Oracle Cloud Ubuntu VPS.

---

## Development Commands

### Deploy to production (Oracle VPS)
```bash
cd ~/navrang && git pull && docker compose build --no-cache && docker compose up -d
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

### Docker (from root)
```bash
docker compose up -d                      # All services
docker compose logs -f backend            # Watch backend logs
docker compose build --no-cache backend   # Rebuild backend only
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
server.py                         # FastAPI entry point — registers all routers, middleware, startup hooks
app/
  config/                         # Config class with env var validation + defaults
  database.py                     # MongoDB connect, ALL indexes defined here, default admin user
  dependencies.py                 # Auth: get_current_user, require_role, require_module_access + MODULE_* constants
  models/                         # Pydantic models — READ models are tolerant, CREATE models strict-validate
  routers/                        # 30+ routers, one file per domain
  services/
    pdf_generator.py              # ReportLab PDFs (settlements, supplier returns, orders)
    r2_service.py                 # Cloudflare R2 upload/presign/delete
    cache_service.py              # Redis get/set/invalidate with key sanitization
  scheduler/                      # Background jobs (separate worker process)
  middleware/
    request_id.py                 # Adds X-Request-ID, body-size limit (1MB JSON / 15MB upload)
  utils/
    audit.py                      # create_audit_log() — always call after financial mutations
    datetime_utils.py             # get_ist_now_isoformat() — ALL timestamps must use this
    doc_utils.py                  # sanitize_doc() — converts MongoDB _id to string
    security.py                   # JWT encode/decode, bcrypt, token blacklist (Redis + in-memory fallback)
  templates/
    invoices/
      v1_editorial.html           # ONLY invoice theme — Jinja2 template, cream/maroon/gold luxury style
      assets/                     # navrang-logo.png + bis-logo.png (embedded as base64 in HTML)
```

### Frontend (`frontend/src/`)
```
App.js                            # All route definitions with lazy imports + ProtectedRoute guards
auth/
  Login.js                        # Password + WebAuthn biometric login, exponential backoff on fails
  ProtectedRoute.js               # Checks isAuthenticated + requiredRoles + requiredModules + panic mode
contexts/
  AuthContext.js                  # user state, login/logout, hasModuleAccess(), idle timer (30min/8hr)
  PanicContext.js                 # "Ghost Mode" — hides sensitive routes on-demand (secret URL /v)
utils/
  api.js                          # Axios client with CSRF header, AbortController, setLoggingOut()
  webauthn.js                     # WebAuthn registration/authentication (all axios calls need X-Requested-With)
hooks/
  useAutoDraft.js                 # Auto-save form state to localStorage every 10s, restore on reload
  useCanAccess.js                 # Centralized permission check combining role + module + panic mode
components/billing/
  InvoiceCard.js                  # Expandable invoice row with Print/Share/Cert/Finalize/Delete
  BillingPipeline.js              # Top nav bar for billing flow with live today stats
pages/
  POS.js                          # 3-step billing: Customer → Items → Payment → Finalize
  InvoiceList.js                  # Invoice search/filter/paginate
  GSTQueue.js                     # Pending estimates queue, reorderable
  AdvanceMoney.js                 # Customer advance create/use/receipt
  Dashboard.js / StaffDashboard.js / KarigarDashboard.js
  hubs/                           # 6 hub dashboards (Admin/Analytics/Finance/Operations/Order/System)
  orders/                         # Full order management (form, list, detail, templates, karigar view)
Updates.js                        # In-app changelog — ALWAYS add entry here on any commit (see below)
```

---

## Key Patterns

### Authentication & Session
- JWT in **httpOnly cookie** only — never localStorage, never Authorization header
- `withCredentials: true` on every axios call
- CSRF: every mutating request must include `X-Requested-With: XMLHttpRequest` header (set in `api.js` defaults; manually set in `webauthn.js` and `AuthContext.logout`)
- Logout must call `setLoggingOut(true)` before the POST to suppress 401-redirect during logout window
- WebAuthn (biometric): enrolled per-device, uses `device_lock_registered` localStorage flag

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

**Staff permission matrix (what each role sees by default):**
| | Admin | Staff | Karigar |
|---|---|---|---|
| POS / create invoices | ✅ | ✅ (with pos module) | ❌ |
| View all invoices | ✅ | ✅ | ❌ |
| Edit/delete finalized invoices | ✅ | ❌ | ❌ |
| Business analytics / totals | ✅ | ❌ | ❌ |
| Cash flow full | ✅ | ❌ | ❌ |
| Stock CRUD | ✅ | with module | ❌ |
| Karigar order view | ✅ | ✅ | ✅ (own only) |

**Recommended one-click templates for UserManagement.js:**
- **Cashier** → `pos, invoices_view, invoices_finalize, customers_view, advance_money, customer_360`
- **Senior Staff** → Cashier + `invoices_admin, customers_admin, installments, customer_debits, ledger_view, settlements, inventory_view, inventory_write, reports_my, today_summary`
- **Karigar Mgr** → `jewellery, inventory_view, inventory_write, settlements, reports_my`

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
```

**Audit logs (MANDATORY after every financial mutation):**
```python
await create_audit_log(action="finalize", resource_type="invoice",
    resource_id=invoice_id, user=current_user,
    details={"invoice_number": inv_num, "grand_total": total})
# Required for: invoice create/finalize/delete/update, advance create/use,
#   debit create/pay, settlement create/update, gold rate change, cash flow entry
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

**Idempotency keys on payment endpoints:**
```python
# Check Idempotency-Key header before processing:
idempotency_key = request.headers.get("Idempotency-Key")
if idempotency_key:
    existing = await db.collection.find_one({"idempotency_key": idempotency_key})
    if existing: return existing  # return original result on replay
```

### Invoice HTML Template
The only invoice theme is `backend/app/templates/invoices/v1_editorial.html` — a Jinja2 template rendered server-side by `GET /invoices/{id}/html`. Images (navrang-logo.png, bis-logo.png) are embedded as base64 data URIs so the HTML is self-contained for printing.

Template variables use `{{ inv.invoice_number }}`, `{% for item in inv.line_items %}` etc. **Do not use `inv.items`** — that resolves to Python dict's `.items()` method; the key is renamed `line_items` to avoid this Jinja2 gotcha.

The template uses `margin-top: auto` on `.summary` so content fills the full A4 page regardless of item count (1 item or 7 items, both fill the page).

### Timestamps
All timestamps: `get_ist_now_isoformat()` from `app/utils/datetime_utils.py` — IST (Asia/Kolkata). Never use `datetime.utcnow()` except in WebAuthn challenges (MongoDB TTL indexes require UTC).

### MongoDB IDs
All records use UUID strings (`str(uuid.uuid4())`), stored in field `id`, not MongoDB's `_id`. Always use `sanitize_doc()` before returning documents to convert `_id` ObjectId to string.

### Caching
Redis cache via `cache_service.py`. Always invalidate `"ledger:*"` after any settlement/jewellery-entry mutation. Cache keys are sanitized (SHA-256 for user input). TTL: 1800s global ledger, 3600s per-supplier.

### Rate Limiting
Via `slowapi`. Global default: 600/min. Per-endpoint limits defined in each router. Finance endpoints: 10/min aggregations, 2/min exports.

---

## Environment Variables

**Backend** (`backend/.env`):
- Required: `MONGO_URL`, `DB_NAME`, `JWT_SECRET_KEY`, `R2_*` (bucket, account_id, access_key, secret_key, public_url), `CORS_ORIGINS`
- Required for delivery: `DELIVERY_BASE_URL=https://nj.zexus.co`
- Optional: `REDIS_URL`, `SENTRY_DSN`, `OPENAI_API_KEY`, `GOOGLE_*`

**Frontend** (`frontend/.env`):
- Required: `REACT_APP_BACKEND_URL=https://api.nj.zexus.co`
- Optional: `REACT_APP_PANIC_CODE` (default: `NAVRANG2026`), `REACT_APP_ONESIGNAL_APP_ID`

---

## Production Notes

- **MongoDB**: Replica set `rs0` enabled on Oracle VPS — transactions are available
- **WebAuthn TTL**: 10 minutes for challenge expiry (increased from 2min for mobile)
- **Backup**: Script at `backend/scripts/backup_mongo.sh`, playbook at `BACKUP_NOTE.md`. **Cron not yet enabled — must be set up before stock module goes live.**
- **CSRF middleware**: In `server.py` — fires on POST/PUT/PATCH/DELETE when `access_token` cookie is present. Exempt paths: `/api/auth/login`, `/api/auth/webauthn`, `/api/delivery/`
- **Barcode format**: `NAV-26-XXXXXXXX` where `26` = year, `XXXXXXXX` = 8-digit sequence. `barcode_short` = `26XXXXXXXX` (10 chars, year-prefixed to prevent cross-year collision)

---

## Changelog Convention (MANDATORY)

After every commit, add entries to `frontend/src/pages/Updates.js` → `UPDATES` array:
```js
{ type: 'feat'|'fix'|'infra', title: '...', desc: '...plain language for shop owner...', commit: 'abc1234' }
```

---

## Current Module Status (2026-04-30)

### ✅ Production-Ready
- **POS / Billing** (`/pos`) — 3-step, GST, addons, advance, multi-payment, B2B/IGST mode
- **Invoices** (`/invoices`) — search, filter, print HTML, cert, edit, admin swap/reset
- **Pending Bills** (`/gst-queue`) — estimates, reorderable, finalize
- **Advance Money** (`/advance-money`) — atomic double-spend protection, receipt PDF
- **Customer 360** (`/customer/:id`) — invoices, advances, debits, installments tabs
- **Customers, Debits, Installments** — PII-masked for non-admin, audit-logged
- **Jewellery Entry, Settlements, Ledger, Supplier Returns** — with audit trail, cache invalidation
- **Orders** (`/orders/`) — full pipeline: form, list, detail, templates, karigar view, reports, clone
- **Gold Rates, Cash Flow, Approvals, Notifications, Reminders**
- **Delivery / Parcel Tracking** (`/parcel-delivery`) — QR code, token-based confirmation
- **User Management** — 27+ modules, biometric setup, session management
- **Reports, Export Center** — CSV/PDF, streaming for large datasets
- **WebAuthn / Device Lock** — Google Pay-style biometric, per-device enrollment
- **Panic Mode** (`/v` secret URL) — hides sensitive routes from inspection, passcode `NAVRANG2026`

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

## What Was Done (Session 2026-04-30) — Explained Simply

Think of the app like a jewellery shop building. We did two things this session:

**1. The Security Inspection (10 agents, 44 files):**
Like hiring 10 security guards to inspect every door and window in the building at the same time. They found and fixed things like:
- *"If you accidentally press Delete on a real invoice, it now goes to the trash instead of disappearing forever"* — finalized invoices are now soft-deleted (moved to trash), not permanently erased. Your ₹87.58L of invoices are safe.
- *"Staff could see the total money the whole shop earned — like showing a cashier the boss's full accounts"* — analytics pages that showed store-wide totals now require admin role (flagged but NOT auto-applied — you decide).
- *"The login page had a secret timing trick where hackers could figure out if a username exists"* — fixed so login always takes the same time.
- *"If internet hiccups and you click Pay twice, you might charge a customer twice"* — added idempotency keys so double-taps return the same result.
- *"Nobody was writing down who finalized which invoice"* — audit logs added to billing, advances, debits, installments, settlements, gold rates, cash flow.
- *"The Karigar could open the Finance Hub and see supplier balances"* — route guards flagged (you decide when to restrict).
- *"Scans on POS could scan twice if your finger slipped"* — button now disables itself while the scan is being processed.
- *"If you switch tabs fast, old data could pop up in wrong places"* — race conditions fixed in GSTQueue, InvoiceList, AdvanceMoney, GlobalSearch.
- *"There was no written plan for what to do if the database computer breaks"* — created `BACKUP_NOTE.md` and `backend/scripts/backup_mongo.sh`.

**2. Invoice Theme Finalized:**
Previously there were 3 invoice designs (Editorial/Modern/Heritage). Now there's only 1 — the cream/maroon/gold luxury design (v1 Editorial). It now fits perfectly on a single A4 page whether you have 1 item or 7, and has white margins when printed.

---

## What's Flagged (Your Decision — NOT Auto-Applied)

These were found but intentionally left untouched because they remove existing features. You say when:

| Issue | Recommended Fix | Impact |
|---|---|---|
| Hub dashboards visible to staff with module flags | Change to admin-only | Staff currently using `/finance/hub-dashboard` would lose access |
| StaffDashboard shows store-wide cash/gold totals | Scope to staff's own bills | `today_summary` users see less data |
| Analytics endpoints accessible to staff | Require admin role | 403 for staff on dashboard aggregates |
| Backup cron not running | Enable in crontab (see BACKUP_NOTE.md) | **Critical before stock module** |
| No DB-level unique constraint on invoice_number | Add unique index | Belt-and-suspenders (counter is already atomic) |
| Audit log collection not write-protected at DB level | Create MongoDB write-only user for audit_logs | Requires DBA action on Oracle VPS |

---

## Business Context

- **Owner**: Vraj Anandpara — merchant, not a coder. Explanations should be in plain Gujarati-business-owner terms.
- **Deadline pressure**: New financial year started April 1, 2026. Stock module is the next gate.
- **Devices**: iMac (admin), MacBook, 5-6 Android phones (staff PWA), iPad
- **Printer**: Zebra ZD220, 81mm × 12mm labels
- **Invoice series**: `NJ/1/INV/XXXXXX` (6-digit sequential, auto-assigned on finalize)
- **Key fears**: Stock theft, billing errors, data loss, IT raid (Panic Mode covers the last one)
- **Payment types**: Cash, UPI, Card, Bank Transfer, Old Gold Exchange, Advance adjustment
