# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Navrang Jewellers is a full-stack ERP system for jewellery business operations including order management, inventory tracking, customer finance (installments/debits), supplier management, and AI-powered voice/vision order entry.

## Development Commands

### Backend (Python/FastAPI)
```bash
# Local development (from backend/)
python server.py                           # Run API server on port 8000

# Tests
pytest                                     # Run all tests
pytest tests/test_file.py -v              # Run specific test file

# Linting
flake8 app/ --max-line-length=100         # Lint check
black app/ --check                        # Format check
isort app/ --check                        # Import order check

# Scheduler worker (runs background jobs)
python -m app.scheduler.worker            # Start scheduler standalone
```

### Frontend (React)
```bash
# Development (from frontend/)
npm start                                  # Run dev server on port 3000
npm run build                              # Production build

# Linting
npx eslint src/                           # Lint check
```

### Docker (from root)
```bash
# FIRST TIME ONLY: generate MongoDB keyfile (required for replica set + transactions)
openssl rand -base64 756 > mongo-keyfile && chmod 400 mongo-keyfile

docker compose up -d                       # Start all services (MongoDB, backend, frontend)
docker compose up mongodb                  # Start only MongoDB
docker compose logs -f backend             # View backend logs

# FIRST TIME ONLY: initiate the replica set (run once after first docker compose up)
docker exec nj-mongodb mongosh 'mongodb://navratna_admin:<PASSWORD>@localhost:27017/admin?authSource=admin' \
  --eval 'rs.initiate({_id:"rs0", members:[{_id:0, host:"mongodb:27017"}]})'
```

## Architecture

### Backend Structure
```
backend/
├── server.py              # FastAPI app entry point, router registration
├── app/
│   ├── config/            # Environment configuration (Config class with validation)
│   ├── database.py        # MongoDB connection, indexes, default users
│   ├── dependencies.py    # Auth dependencies (get_current_user, require_role)
│   ├── models/            # Pydantic models (order, user, customer, etc.)
│   ├── routers/           # 23+ API routers, one per domain
│   ├── services/          # Business logic (pdf_generator, r2_service, ai_*, etc.)
│   ├── scheduler/         # Background jobs (runs as separate worker process)
│   ├── middleware/        # Request ID, authentication middleware
│   └── utils/             # Helpers (security, audit, datetime_utils)
```

### Frontend Structure
```
frontend/src/
├── App.js                 # Route definitions, lazy-loaded pages
├── auth/                  # Login, ProtectedRoute
├── contexts/              # AuthContext, ModalContext
├── components/            # Reusable UI (shadcn/ui based)
├── pages/                 # Route pages (Dashboard, orders/, hubs/)
├── utils/                 # API client, helpers (api.js, webauthn.js)
└── config/                # Environment validation
```

## Key Patterns

### Authentication
- JWT stored in httpOnly cookies (NOT localStorage or Authorization headers)
- Frontend uses `withCredentials: true` for all API calls (see `frontend/src/utils/api.js`)
- Backend validates via `get_current_user` dependency in `app/dependencies.py`
- WebAuthn biometric authentication available (see `app/routers/webauthn.py`)

### Backend Router Pattern
Each router in `app/routers/` is a standalone module exported via `__init__.py`:
```python
# Router files use: router = APIRouter(prefix="/resource", tags=["Resource"])
# server.py imports and includes with: app.include_router(xxx_router, prefix="/api")
```

### User Roles & Authorization
- Roles: `admin`, `staff`, `karigar` (see `UserRole` enum in `app/models/user.py`)
- Use `require_role([UserRole.ADMIN])` dependency for role-based access
- Users have `allowed_modules` list for fine-grained permissions

### MongoDB Transactions
- Requires replica set configuration (not standalone MongoDB)
- **Note**: Oracle VPS runs standalone MongoDB, so transactions are disabled
- Server validates replica set on startup and logs warning if unavailable
- Code should gracefully handle missing transaction support

### Scheduler Jobs
- Run as **separate worker process** (`python -m app.scheduler.worker`)
- Uses Redis-based distributed lock to prevent duplicate execution across instances
- **Redis required** - use free Redis Cloud tier (30MB) if not running local Redis
- Jobs defined in `app/scheduler/jobs.py` and `app/services/scheduled_reminders.py`

### File Storage
- Cloudflare R2 for images and PDFs (see `app/services/r2_service.py`)
- Presigned URLs for secure temporary access
- Voucher PDFs auto-deleted after 84 hours (configurable via `VOUCHER_RETENTION_HOURS`)

### AI Services
- Voice: OpenAI Whisper or Google Speech-to-Text (configurable via `AI_VOICE_PROVIDER`)
- Vision: OpenAI GPT-4o or Google Gemini (configurable via `AI_VISION_PROVIDER`)
- See `app/services/ai_voice_service.py` and `ai_vision_service.py`

## Environment Variables

### Backend (see `backend/.env.example`)
Required: `MONGO_URL`, `DB_NAME`, `JWT_SECRET_KEY`, `R2_*` credentials, `CORS_ORIGINS`
Optional: `REDIS_URL`, `SENTRY_DSN`, `OPENAI_API_KEY`, `GOOGLE_*` credentials

### Frontend (see `frontend/.env.example`)
Required: `REACT_APP_BACKEND_URL`
Optional: `REACT_APP_COOKIE_DOMAIN`, `REACT_APP_ONESIGNAL_APP_ID`

## Important Conventions

- **Timezone**: All timestamps stored as ISO strings in IST (Asia/Kolkata)
- **IDs**: UUID strings (not ObjectId), generated client-side or server-side
- **Soft deletes**: Users have `deleted_at` field, filtered at query level
- **API prefix**: All backend routes use `/api` prefix
- **Error handling**: Frontend sanitizes error messages to hide internal details (see `api.js`)

## Production Deployment

All services hosted on Oracle Cloud Ubuntu VPS (Always Free tier) using Docker:

- **Docker Compose**: `docker compose up -d` starts all services
- **Backend**: Gunicorn + 4 Uvicorn workers (see `Dockerfile`)
- **Frontend**: nginx serving static build
- **MongoDB**: Docker container (standalone mode - no replica set)
- **Redis**: Free tier (Redis Cloud or similar) - required for scheduler locks and rate limiting

### Oracle VPS Notes
- MongoDB runs in standalone mode (no replica set), so transactions are disabled
- Scheduler requires Redis for distributed locking - use free Redis Cloud tier (30MB free)
- All services communicate via Docker network (`nj-network`)

---

## Recent Changes (Session 2026-03-26)

### Session 6 — Full-Stack Cleanup + 6 Broken Features Fixed

**Broken routes fixed:**
- **`frontend/src/pages/orders/OrderTemplates.js`** — "Use Template" navigated to `/orders/create` (doesn't exist). Fixed to `/orders/new`.
- **`frontend/src/pages/hubs/SystemHubDashboard.js`** — "API Health" button linked to `/system/api-health` (never built). Replaced with "User Sessions" (`/session-management`).

**Settings page fixed:**
- **`frontend/src/pages/SettingsPage.js`** — 6 rows navigated to non-existent sub-routes (`/settings/gst`, `/settings/prefix`, etc.). Rewritten: informational rows show toast with explanation, navigable rows go to correct existing pages (`/gold-rates`, `/users`, `/export-center`, `/system-hub`).

**Cache key mismatch fixed:**
- **`backend/app/routers/supplier_returns.py`** — Used `ledger:all` for cache invalidation (3 places) while every other router uses `ledger:*` wildcard. Changed all 3 to `ledger:*` for consistent invalidation.

**Notifications refactored:**
- **`frontend/src/utils/notifications.js`** — 3 raw `fetch()` calls replaced with `get()` from `api.js`. Now uses same authenticated client as rest of app.

**GoldInventory.js rewritten from mock to real API:**
- **`frontend/src/pages/GoldInventory.js`** — Complete rewrite. Removed 4 hardcoded fake items. Now calls `GET /inventory/balance` and `GET /inventory/transactions`. Shows KPI cards (total stock, available, value), per-purity balance cards, purity filter tabs, and recent transaction list with IN/OUT indicators.

---

### POS Billing System — Production Ready

**3 mockup pages replaced with real API integration:**

1. **`frontend/src/pages/InvoiceList.js`** — Complete rewrite (203 lines)
   - Wired to `GET /invoices` with search, status filters (All/Draft/Finalized/Estimate), pagination
   - Uses `InvoiceCard` component for expandable cards with PDF/Share/Cert/Finalize/Delete
   - `BillingPipeline` navigation bar with live today stats
   - Mobile search toggle, pull-to-refresh, empty states

2. **`frontend/src/pages/GSTQueue.js`** — Complete rewrite (231 lines)
   - Wired to `GET /invoices/queue` for real estimate data
   - Reorder persists to server via `PUT /invoices/queue/reorder`
   - Finalize button calls `PUT /invoices/{id}/finalize` with confirmation
   - Delete button, customer link, live GST total calculation
   - `BillingPipeline` navigation

3. **`frontend/src/pages/AdvanceMoney.js`** — Complete rewrite (374 lines)
   - Wired to `GET /advances` with status filters (Active/Used/All)
   - Create advance: `POST /advances` with customer search, payment method, reference
   - Use advance: `PUT /advances/{id}/use` with invoice linking
   - Receipt PDF: `GET /advances/{id}/receipt`
   - Real KPIs: Active/Used/Total calculated from live data
   - `BillingPipeline` navigation

**Invoice PDF fixes:**
- **`backend/app/routers/billing.py`** — Added `customer_city`, `customer_village`, `customer_state`, `customer_pincode` to PDF data dict
- **`backend/app/routers/billing.py`** — Fixed `balance_due` calculation to account for `advance_amount`
- **`backend/app/services/pdf_generator.py`** — Builds full address from parts (street, village, city, state, pincode), wraps long addresses to 2 lines

**Impact:** All billing pages now use real data. No more demo/mock data anywhere in the billing pipeline. POS → Invoices → Pending Estimates → Advance Money flow is fully functional end-to-end.

### Session 2 — 6-Agent Audit + 15 Critical Bug Fixes

**Docker/Build blockers fixed:**
- **`frontend/tailwind.config.js`** — Typo `not` at start of file caused "ReferenceError: not is not defined" build crash. Docker builds now succeed.
- **`frontend/src/contexts/AuthContext.js`** — ESLint rule `react-hooks/exhaustive-deps` not found. Fixed disable comment.
- **`backend/app/routers/users.py`** — `admin_reset_user_password` missing `request: Request` parameter (required by `@limiter.limit`). Backend crashed on startup.

**POS barcode scan (3 field name mismatches):**
- **`frontend/src/pages/POS.js:196`** — `product_name` → `item_name`, `gross_weight` → `gross_weight_grams`, `less_weight` → `stone_weight_grams`, `net_weight` → `net_weight_grams`
- **`frontend/src/pages/POS.js:196`** — Added `barcode` and `metal_rate` capture from stock scan
- **`frontend/src/pages/POS.js:251,278`** — Added `barcode` field to invoice item payload (was missing, so stock items couldn't be marked as sold)

**Stock/Inventory (2 collection/status bugs):**
- **`backend/app/routers/billing.py:556`** — `db.stock` → `db.stock_items` (wrong collection name, stock never marked as sold)
- **`backend/app/routers/billing.py:557`** — `"Sold"` → `"sold"` (wrong case, StockStatus enum uses lowercase)

**Advance Money:**
- **`backend/app/routers/billing.py:107`** — `db.advance_money` → `db.advances` (customer advance balance always showed ₹0 in POS)

**Customer data:**
- **`backend/app/routers/billing.py:309`** — Customers without WhatsApp were never saved to DB. Now saves by name too.
- **`frontend/src/pages/Customer360.js`** — Complete rewrite from hardcoded mockup to real API (`GET /customers/{id}/360`)
- **`frontend/src/pages/CustomersPage.js`** — Removed `MOCK_CUSTOMERS` array, loads real data from API
- **`frontend/src/pages/Trash.js`** — Removed hardcoded `TRASH_ITEMS`, loads from `GET /trash` API with restore/delete

### Session 3 — 3 Critical Business Logic Fixes + Code Cleanup

**Advance money double-spend fix (CRITICAL):**
- **`backend/app/routers/billing.py`** (finalize endpoint) — When invoice is finalized with advance_amount > 0, now automatically finds the customer's active advances and deducts the amount. Marks advances as "Used" when fully consumed. Adds invoice_id to `used_in_invoices` array. Previously advance was only deducted in the invoice but NEVER marked as used in the advances collection — allowing unlimited reuse of the same advance.

**Invoice delete with full cleanup (CRITICAL):**
- **`backend/app/routers/billing.py`** (delete endpoint) — Previously a bare `delete_one()` with no cleanup. Now:
  - Un-marks stock items from "sold" → "in_stock" (restores inventory)
  - Restores advance money (increments remaining_amount, removes from used_in_invoices)
  - Removes orphan references from connected_bills in linked invoices
  - Logs deletion with username for audit trail

**Gold rate auto-fill in POS (NEW FEATURE):**
- **`frontend/src/pages/POS.js`** — Fetches today's gold rate from `GET /gold-rates/today` on page load. Shows amber banner with 24K/22K/18K rates + trend arrow. When staff selects a purity (22K, 18K etc.), metal rate auto-fills from today's rate. No more manual typing of rate for every item.

**Code cleanup (5 dead files deleted, 3 duplicate functions consolidated):**
- Deleted: `DashboardNotifications.js`, `SplashScreen.js`, `ZoomableImageModal.js`, `useCustomerData.js`, `ModalContext.js`
- Created `app/utils/doc_utils.py` with shared `sanitize_doc()` — replaced 3 duplicate definitions in billing.py, advance.py, cash_flow.py
- Removed duplicate `require_role()` from order_templates.py (now imports from dependencies.py)
- Removed unused imports: `Response` (sessions.py), `timezone` (notifications.py, reminders.py, ledger.py), `Optional`+`get_ist_now_isoformat` (notifications.py), `Edit2` (GoldRatesPage.js)
- Added `logging` import + warning in PIN code lookup bare except block

### Session 4 — Full-Stack Connectivity Audit (6 agents) + Remaining Fixes

**6-agent audit findings fixed:**
- **`backend/app/models/advance.py`** — `customer_id` was required `str` but frontend sends `undefined` when creating advance without customer lookup. Made `Optional[str] = None`. Prevents 422 validation error.
- **`frontend/src/components/dashboard/DashboardKPIs.js`** — Called `/dashboard/summary` but backend route is `/orders/dashboard/summary`. Fixed path.
- **`backend/app/database.py`** — Added missing indexes for `counters` and `customer_debit_payments` collections.
- **`backend/app/routers/billing.py`** — Payment date in PDF was always empty. Now uses invoice's `created_at` date.
- **`frontend/craco.config.js`** — Fixed `onAfterSetupMiddleware` and `https` errors for webpack-dev-server v5 compatibility. Dev server now starts.
- **`frontend/.env`** — Created local dev environment file with `REACT_APP_BACKEND_URL=http://localhost:8000`.

### Session 5 — 12-Agent Full-Stack Audit + Critical Fixes

**12-agent deep audit covered:** POS→Invoice flow, Customer data flow, Stock lifecycle, Advance lifecycle, Installments+Debits, Settlements+Ledger, Cash Flow, Jewellery+Inventory, Orders, Hub Dashboards, Delivery/QR, User Management+Sessions.

**Critical fixes applied:**
- **`frontend/src/pages/CustomerDebits.js`** — Field mismatch: frontend sent `reason` but backend expected `description`. Every debit creation was returning 422 error. Fixed by renaming field.
- **`backend/app/models/customer.py`** — Customer model was missing 10 fields (prefix, father_name, aadhar, pan, city, state, village, pincode). These were saved to MongoDB by billing but lost when retrieved via customer APIs. Added all fields to model.
- **`backend/app/routers/customers.py`** — 360 endpoint was missing `prefix`, `aadhar`, `pan` from response. Added.
- **`backend/app/routers/billing.py`** (finalize) — Advance deduction replaced with **atomic `find_one_and_update`** with `$gte` condition on `remaining_amount`. Prevents race condition double-spend. Now stores `advance_breakdown` array on invoice for accurate per-advance-per-invoice tracking.
- **`backend/app/routers/billing.py`** (delete) — Advance restoration now uses `advance_breakdown` to restore exact amounts per advance. Prevents over-restoration when multiple advances were used. Has fallback for old invoices without breakdown.

**Known issues identified but not fixed (planned):**
- GoldInventory.js is 100% mock (planned Stock Module Rebuild)
- Jewellery entries don't auto-update inventory balance (design decision — manual inventory tracking)
- Cache key inconsistency (`ledger:*` vs `ledger:all`) in settlements/supplier_returns
- No idempotency_key sent from installment/debit payment forms

---

## Recent Changes (Session 2026-02-17)

### 1. PDF Address Fix
- **File**: `backend/app/services/pdf_generator.py`
- **Change**: Updated both `generate_settlement_pdf` and `generate_supplier_return_pdf` to include full address with city, state, and pin_code
- **Lines affected**: ~370-385 (settlement), ~1555-1570 (supplier return)

### 2. Parcel Sticker Box Added
- **File**: `backend/app/services/pdf_generator.py`
- **Change**: Added 6cm x 6.2cm sticker box at bottom of supplier return PDF
- **Purpose**: Staff can cut and paste on parcel box

### 3. QR Code Delivery Tracking System (NEW)
- `backend/app/routers/delivery.py` - Public delivery confirmation endpoints
- Added `delivery_token`, `delivery_status`, `delivered_at`, `delivery_confirmed_by` to settlement and supplier_return models
- QR code embedded in PDFs: `{DELIVERY_BASE_URL}/delivery/{type}/{token}`
- API: `GET /delivery/{type}/{token}` (public HTML page), `POST /delivery/{type}/{token}/confirm`, `GET /api/delivery/status`
- Config required: `DELIVERY_BASE_URL=https://nj.zexus.co`

---

## Recent Changes (Sessions 2026-02-18 to 2026-03-14)

### Feb 18 — WebAuthn & Dashboard
- Fixed WebAuthn credential deletion "not found" error (old credentials in different format)
- Fixed "Security anomaly" WebAuthn login error — added login endpoints to `PUBLIC_PATHS`
- Added biometric setup button and device list popover in dashboard
- Added Purge Module link to admin dashboard
- Fixed Data Management errors

### Feb 19 — Critical Fixes + Stock Module
- **CRITICAL**: Fixed login crash — duplicate `timedelta` import inside login function (commit: b97cbc6)
- **CRITICAL**: Fixed CORS error — moved CORS middleware to be first, before `BaseHTTPMiddleware` (commit: 9bfdc2a)
- Fixed settlement creation crash — `settlement_obj.id` not `settlement_obj.settlement_number` (commit: 378b0e0)
- Built **Stock Module** — `StockEntry.js`, `StockList.js`, barcode generation (commit: a31a03c)
- Created `Plans/STOCK_BARCODE_DESIGN.md` — complete barcode + label design spec

### Feb 20 — Delivery QR Fixes + Stock Cleanup
- CRITICAL: Fixed QR URL path — changed to `/api/delivery/` prefix (commit: 1e219f9)
- Fixed voucher numbering, PDF single-tag layout, larger parcel boxes
- Added manual delivery lookup landing page at `/delivery`
- Updated Gujarati text in QR code section
- Fixed voucher lookup `maxlength` + redirect URLs
- Rewrote `StockEntry.js` and `StockList.js` — removed MUI, using Tailwind CSS only (commit: 07e8816)

### Feb 21 — Cash Flow Module + Biometric Dropdown
- Added **biometric login user dropdown** — `GET /api/auth/webauthn/users` endpoint, dropdown in `Login.js`
- Built **Cash Flow module** — full CRUD for money tracking (commit: 3065f3c)
  - `backend/app/routers/cash_flow.py` + `backend/app/models/cash_flow.py`
  - `frontend/src/pages/CashFlow.js` — 3 tabs: Dashboard, Entries, Users
  - Features: IN/OUT tracking, Cash/Bank/UPI/Card methods, running balance, approval workflow, module-based access
- Added delivery status section to `StaffDashboard.js`
- Fixed case-insensitive voucher lookup in `delivery.py` using `$regex` + `re.escape()`
- Fixed API call bug in CashFlow: `post(url, data, 'PUT')` → `put(url, data)`
- Fixed duplicate JSX `<div>` causing "Unterminated JSX contents" build error

### Feb 22 — Ledger Fixes + Security Hardening
- Fixed **Ledger scroll-to-top bug** when closing ImageModal — used `useRef` + `requestAnimationFrame` + `behavior: 'instant'` (commit: af7af09)
- Added **entry type filter** to Ledger — All / Jewellery Entry / Settlement / Return (commit: b5b39db)
- Fixed **CashFlow ObjectId serialization** — added `sanitize_doc()` helper to convert MongoDB `_id` to string
- Fixed `useNavigate` missing import in CashFlow (commit: c78a875)
- **Security hardening** — added `RequestValidationError` handler, sanitized errors, hid nginx version (commit: 3b3c8a7)

### Mar 14 — Full Delivery Management System
- Built complete delivery management CRUD with full admin UI (commit: 2c7941a)
- Fixed `_id` exclusion from delivery status queries to prevent ObjectId serialization (commit: db6b9ae)
- Updated `CORS_ORIGINS` to include production domains (commit: df1dd34)
- Added **delivery tracking dashboard** for both admin and staff views (commit: e94af19)

### Mar 15 — Bug Fixes + Security + Module Access Control
- Fixed 3 core bugs: draft loss on navigation, hardcoded couriers in delivery, debit payment field (commit: c75736e)
- Fixed wastage auto-fetch — Python `float` was returning `"9.5"` string, broke comparisons (commit: 0d72380)
- Fixed installment payment 500 error — missing `idempotency_key` field in model (commit: 5fad690)
- Merged delivery pages into unified `ParcelDelivery` at `/parcel-delivery` (commit: c1a2363)
- Fixed ParcelDelivery crash + updated dashboard delivery buttons (commit: dcb25d8)
- **Module Access Control complete** — biometric login dropdown fixed + all 27 modules wired in `UserManagement.js` (commit: 0c190e9)
- **Security hardening** — fixed 10 findings from full pentest audit (commit: 532f8ba)
- Removed old stock prototype frontend — full rebuild planned in `STOCK_MODULE_PLAN.md` (commit: d6881ab)

### Mar 16 — Device Lock Auto-Auth + WebAuthn Fixes
- Fixed WebAuthn login crash — `response_model Token` → `LoginResponse` (commit: bf2af03)
- Fixed CSP blocking API calls — added `api.nj.zexus.co` to `connect-src` (commit: 5a7b7c5)
- Built **Device Lock auto-auth** — Google Pay-style biometric login, locks to registered devices (commit: b202b3d)
- Added `autocomplete="username webauthn"` for passkey autofill surfacing (commit: 153ec51)
- Fixed device lock login crash — consistent `startAuthentication` API (commit: 08b9b46)
- Fixed Android device lock — was incorrectly flagging all devices as enrolled (commit: d230589)

### Mar 17 — MongoDB Replica Set + Index Bug Fix
- **Enabled MongoDB replica set** (`rs0`) on Oracle VPS — MongoDB transactions now fully supported
- Generated keyfile (`mongo-keyfile`) for replica set auth, mounted into container via docker-compose
- Updated `MONGO_URL` in `.env` to include `&replicaSet=rs0`
- Updated `docker-compose.yml` — MongoDB command now: `--auth --replSet rs0 --bind_ip_all --keyFile /etc/mongo-keyfile`
- **Fixed `safe_create_index()` bug** — function was missing `sparse` and `partialFilterExpression` params, causing `❌ Failed to create indexes` error on every backend startup
- Cleaned up `.gitignore` — removed 7 duplicate env entries, added `mongo-keyfile` to prevent accidental secret commit

---

### Mar 19 (Session 2) — Panic Mode + 3 Bug Fixes + Second Audit Wave

**Panic Mode / IT Raid Protection (secret URL approach):**
- `frontend/src/contexts/PanicContext.js` — created `PanicProvider`, `usePanic` hook, `PANIC_BLOCKED_ROUTES` (26 routes)
- `frontend/src/components/PanicBanner.js` — fixed amber banner when inspection mode is active; shows "Exit" button with passcode dialog
- `frontend/src/pages/PanicLock.js` — secret URL `/v` that looks like a blank system page; enter passcode → activates inspection mode → redirects to `/invoices`; wrong code → silent redirect to `/`
- `frontend/src/auth/ProtectedRoute.js` — checks `isRouteBlocked()` and redirects blocked routes to `/invoices` during inspection mode
- `frontend/src/pages/Dashboard.js` — filters all 4 module arrays in panic mode using `PANIC_BLOCKED_ROUTES`; removed the old shield button + Ctrl+Shift+P keyboard shortcut
- Removed `/home` route (orphaned — nothing in the app linked to it)
- Exit code: `REACT_APP_PANIC_CODE` env var, default `NAVRANG2026`
- Commits: `a42ab75`, `7267164`, `879a7eb`

**3 API mismatch bugs fixed:**
- `frontend/src/hooks/useCustomerData.js:76` — installment plans called `/installment-plans?customer_id=X` (doesn't exist). Fixed to `/customers/{id}/installment-plans`. Commit: `6070653`
- `frontend/src/pages/hubs/AnalyticsHubDashboard.js` — state shape used non-existent backend fields (`monthly_revenue`, `growth_rate`). Backend returns `total_cash_pending`, `total_fine_pending`, `month_entries_count` etc. Rewrote state + display cards. Commit: `17a5203`
- `frontend/src/pages/SupplierReturnForm.js:95` — step 2 called `/suppliers/{id}/entries` (doesn't exist). Fixed to `/jewellery-entries?supplier_id={id}&page_size=200`. Commit: `00c10db`

**Second audit wave (10 parallel agents) — verified endpoints:**
- `GET /invoices/queue` — confirmed used in GSTQueue.js ✅
- `PUT /invoices/queue/reorder` — confirmed used in GSTQueue.js ✅
- `GET /advances/customer/{id}` — exists in backend, used internally by `/customers/{id}/360` ✅
- `PUT /advances/{id}/use` — backend-only, not called from frontend (advance amount sent via invoice payload) ✅

---

### Mar 19 — Frontend↔Backend API Connectivity Audit (10-agent full-stack audit)

**12 critical mismatches found and fixed:**

**Frontend bugs fixed:**
- **`frontend/src/pages/POS.js`** — Barcode scanner called `/stock/barcode/{barcode}` but backend only has `/stock/{barcode}`. Every barcode scan gave an error. Fixed to correct path.
- **`frontend/src/pages/GoldInventory.js`** — 6 field name mismatches with backend `inventory.py`. Form was sending `weight_grams` but server expected `quantity_grams`. Balance display used `total_weight_grams`/`available_weight_grams` but server returns `current_stock_grams`/`available_stock_grams`. All gold inventory entries were silently failing.

**Backend endpoints added:**
- **`backend/app/routers/analytics.py`** — 6 new hub dashboard endpoints added:
  - `GET /analytics/health-score` — HomeDashboard health score widget
  - `GET /analytics/pending-counts` — HomeDashboard pending orders/operations/finance counts
  - `GET /analytics/admin-metrics` — AdminHubDashboard (users, gold rate, pending approvals)
  - `GET /analytics/finance-metrics` — FinanceHubDashboard (collections, receivables, installments)
  - `GET /analytics/operations-metrics` — OperationsHubDashboard (entries, production, inventory)
  - `GET /analytics/order-metrics` — OrderHubDashboard (total, today, pending, completed)
- **`backend/app/routers/health.py`** — 2 new system endpoints added:
  - `GET /system/health` — SystemHubDashboard database size, uptime, API response time
  - `POST /system/backup` — SystemHubDashboard trigger mongodump backup

**Impact:** All hub dashboards (Admin, Finance, Operations, Order, System) were showing zeros/empty data because their API calls were hitting 404. Now they load real data from MongoDB.

---

### Mar 17-19 — MASSIVE Billing/POS System Build (48hr sprint)

**POS / Billing System (complete):**
- 3-step billing flow: Customer → Items → Payment → Invoice
- Customer search from saved DB + auto-fill all fields
- Mr/Mrs/Shri prefix, Father's name (S/o), WhatsApp, Aadhar (12-digit), PAN
- Full address: street, village, city (Gujarat auto-complete), state, PIN (India Post API lookup)
- Per-item addon charges: Diamond, Rhodium, Kundan, Hallmark (₹45/pc), Other (custom name)
- Auto net weight calc (gross - less), making charge (fixed/per gram/%), HUID validation
- Barcode scan from stock, item image upload (R2), unstock/off-book toggle
- Discount (amount or %), advance money deduction, multiple payment modes
- Save as Estimate (→ Pending Bills queue) or Generate Invoice (→ finalize with NJ/1/INV/XXXXXX)
- Invoice PDF: Tanishq-style clone with addon breakdown, father name, advance deduction
- Certificate of Authenticity PDF per item
- Bill connection system (link related invoices)
- WhatsApp share after invoice creation
- Connected to Customer 360° and Advance Money modules

**Billing Pipeline Navigation:**
- `BillingPipeline` component: POS → Invoices → Pending Bills → Advance
- Today's live stats (bills count, total amount)
- `CustomerMini360` shows purchase history + advance balance when selecting customer
- `InvoiceCard` with expand, PDF, certificate, edit date, delete, customer link, share

**Supporting Modules (complete):**
- **Customer 360°** — `/customer/:id` — full profile with invoices, advances, ledger tabs
- **Advance Money** — `/advance-money` — create/list/use/refund advances, print receipts
- **Trash / Recycle Bin** — `/trash` — view/restore/delete soft-deleted records across all collections
- **Pending Bills** — `/gst-queue` — renamed from GST Queue, reorderable estimates + Udhar tab
- **Updates / Changelog** — `/updates` — every commit explained in plain language
- **Invoice List** — `/invoices` — search by HUID/name/date, pagination, status filters

**Audit & Fixes (60+ issues found and fixed by 7 parallel AI agents):**
- Fixed: PDF missing discount, balance_due calculation inverted, date filter bug
- Fixed: advance amount validation (was accepting 0 and negative), used_in_invoice tracking
- Fixed: dead links in dashboard (/stock, /sessions), dead imports across 4 files
- Fixed: Aadhar/PAN not saving to customer DB, customer_prefix not in PDF
- Fixed: India Post PIN code API integration with DB caching
- Fixed: Gujarat districts data (Botad, Patan duplicates)
- Added: num_to_words Indian system (Crore/Lakh/Thousand)
- Added: invoice edit endpoint (PUT /invoices/{id}) for draft + finalized

---

### Mar 26 — Security Penetration Audit + Code Quality Fixes

**Full-stack security audit (3 parallel pentest agents):**

**CRITICAL fixes:**
- **Advance money double-spend** — TOCTOU race condition in `advance.py`. Two concurrent requests could spend more than remaining balance. Fixed with atomic `find_one_and_update` with `$gte` condition on `remaining_amount`.
- **Stock double-sell** — Race condition in `billing.py` finalize endpoint. Same barcode could appear in two invoices. Fixed with `{"status": {"$ne": "Sold"}}` conditional update.
- **Location save NameError** — `billing.py:228` used undefined variables. Endpoint crashed every call. Fixed.

**HIGH fixes:**
- **Admin password reset rate limiting** — `users.py:445` had NO rate limiter. Added `@limiter.limit("5/hour")`.
- **IDOR in sessions endpoint** — `sessions.py:143` returned `403` leaking user existence. Changed to `404`.

**MEDIUM fixes:**
- **Idle session timeout** — 30-minute idle auto-logout in `AuthContext.js`. Resets on mouse/keyboard/scroll/touch.
- **Login brute-force protection** — Exponential backoff in `Login.js`. After 3 fails: 5s→15s→30s→60s→120s lockout.

**Code quality fixes:**
- Fixed bare `except:` → `except (JWTError, Exception):` in `security.py` (2 places)
- Deleted orphaned `HomeDashboard.js`
- Added 30+ database indexes for invoices, advances, cash_flow, stock, sessions, locations, module_settings
- Replaced untyped `dict` params with Pydantic models: `LocationCreate`, `UseAdvanceRequest`
- Fixed 5 silent `.catch(() => {})` → `toast.error()` in GoldRatesPage, Trash, AdvanceMoney, CustomersPage
- Added `aria-label` to 7 icon-only buttons in POS.js + fixed missing `alt` on item image

### Mar 26 (Session 3) — 8 UX Features + Bug Fixes

**Feature 1: Today's Summary KPI Card**
- Dashboard.js: Added KPI card showing Bills Today, Today's Amount, Cash Pending, Fine Pending
- Admin-only by default; admin can enable per-user via `today_summary` module in UserManagement
- Uses existing `/billing/today-stats` + `/analytics/dashboard-metrics` endpoints

**Feature 2: HSN Auto-fill by Purity**
- POS.js: Added `PURITY_HSN_MAP` constant. When purity changes (22K→7113, Silver→7114), HSN auto-fills
- HSN remains editable for overrides

**Feature 3: Use Advance Modal (replaced browser prompt)**
- AdvanceMoney.js: Replaced `prompt()` with proper modal
- Invoice search with dropdown, amount pre-filled with remaining balance, confirm button
- Uses `GET /invoices/search?q=...` for invoice lookup

**Feature 4: Date Range Filter on Invoices**
- InvoiceList.js: Added date filter pills (Today, This Week, This Month, Custom)
- Custom shows date range pickers. Backend already supported `date_from`/`date_to` params

**Feature 5: Bottom Navigation Overlap Fix**
- Added `pb-24 md:pb-0` to 7 pages: POS.js, OrderForm.js, OrderDetail.js, ScanOrderEntry.js, VoiceOrderEntry.js, OrderList.js, SupplierReturnForm.js

**Feature 6: Auto-Draft Save**
- New hook: `frontend/src/hooks/useAutoDraft.js` — reusable draft save with per-user keying, 10s interval, 24hr TTL, unmount save
- Integrated into POS.js: saves customer, items, payments, discount, advance, notes, step
- Restore prompt on page load; cleared on successful checkout/estimate save

**Feature 7: Customer 360 Enhancement**
- Already working with real data. Added "Send Reminder" WhatsApp button (visible when balance > 0)

**Feature 8: Global Data Search**
- GlobalSearch.js: Extended Ctrl+K search to include invoices + customers
- Debounced API search (300ms) when query >= 2 chars
- Shows 3 sections: Modules, Invoices (with amount), Customers (with phone)
- Type "00231" to find invoice NJ/1/INV/000231 (backend regex matches partial)

**Bug Fixes:**
- GoldRatesPage: Replaced raw `fetch()` with `get()`/`post()` from api.js (was bypassing auth cookies)
- UserManagement.js: Added `today_summary` module to available modules list

### Mar 26 (Session 4) — Dashboard Reorganization

**Admin Dashboard (`Dashboard.js`):**
- Quick Actions moved to TOP (first thing visible, before welcome text)
- Welcome + Today's KPI combined into single compact row (name left, KPI numbers right)
- Added pending alerts bar (amber) — shows pending estimates + undelivered parcels with click-to-navigate
- All Modules section reorganized with category headers (Billing, Orders, Operations, People, Finance)
- Added `AlertCircle` import for pending alerts
- Admin, Hub Dashboards, Delivery Status, Activity Feed sections unchanged

**Staff Dashboard (`StaffDashboard.js`):**
- Added GlobalSearch (Ctrl+K) + NotificationSystem to header
- Added prominent "New Invoice / POS" CTA button at very top (big emerald button)
- Quick Actions reordered: POS first, then Entry, Customers, Settlement, Order, Delivery
- Quick Actions filtered by `allowed_modules` (+ global modules always visible)
- Added Today's KPI section (visible if user has `today_summary` in allowed_modules)
- Added POS/Billing, Invoices, Advance Money to staff module list
- Global modules (always visible): billing, orders, jewellery, settlements, ledger, customers
- Permission-gated modules: cash_flow, inventory, installments, etc.
- Stats cards made more compact, moved below Quick Actions

---

## Current Module Status

### ✅ Working (Production)
- **Billing / POS** — complete 3-step billing at `/pos` ✅ (completed Mar 19)
- **Invoice List** — real API, search, filter, expand, PDF, cert, delete, edit date at `/invoices` ✅ (wired to real API Mar 26)
- **Pending Bills (GST Queue)** — real API, reorderable estimates + finalize at `/gst-queue` ✅ (wired to real API Mar 26)
- **Advance Money** — real API, create/use/receipt at `/advance-money` ✅ (wired to real API Mar 26)
- **Customer 360°** — full profile at `/customer/:id` ✅ (completed Mar 19)
- **Trash / Recycle Bin** — at `/trash` ✅
- **Updates / Changelog** — at `/updates` ✅
- Jewellery Entry, Settlements, Ledger (with entry type filter)
- Customer Installments, Customer Debits
- Gold Rates, Approvals, Suppliers
- R2 Storage (Cloudflare), WebAuthn/Biometric Login
- QR Delivery Tracking → unified ParcelDelivery at `/parcel-delivery`
- Cash Flow (IN/OUT tracking + approval workflow)
- Session Management
- Module Access Control — all 27+ modules wired in UserManagement.js
- Device Lock Auto-Auth — Google Pay-style biometric login

### 🔨 In Progress
- **Stock Module Rebuild** — backend CRUD complete, frontend being rebuilt from scratch

### 🚧 Not Yet Built (from Master Plan)
1. **Barcode Scan System** — Zebra ZD220 label printing, scan-to-bill (stock module dependency)
2. **Old Gold Exchange** — Hallmark testing, lab-tested exchange
3. **Stock Tally & Theft Prevention** — Physical count vs DB
4. **Online Munim Migration** — CSV import of existing 10kg stock
5. ~~**Panic Mode / IT Raid Protection**~~ — ✅ Built Mar 19 (commit: a42ab75)

---

## Plans Folder Summary

| File | Contents |
|------|----------|
| `Plans/NAVANG_ERP_MASTER_PLAN.md` | Full 8-phase ERP transformation plan (April 1, 2026 deadline) |
| `Plans/STOCK_BARCODE_DESIGN.md` | Barcode format `NAV-26-XXXXXXXX`, label layout, ZPL template, making charge codes |
| `Plans/calm-forging-micali.md` | UI/UX market-ready transformation plan (12 weeks, incremental) |
| `Plans/snappy-shimmying-ladybug.md` | Premium UI overhaul plan — luxury design, mobile-first, feature flags |
| `Plans/STOCK_MODULE_PLAN.md` | Stock module full rebuild — 5 pages, backend already built, frontend from scratch |
| `docs/plans/2026-02-12-fix-docker-backend-cors.md` | ✅ Completed — Redis optional, CORS fix |
| `docs/plans/2026-02-12-module-access-control-design.md` | ✅ Completed — 27 modules all wired in UserManagement.js (Mar 15) |

### Barcode Format (from design doc)
```
NAV-26-00013321
│    │   └── Sequential ID (8 digits)
│    └────── Year (26 = 2026)
└─────────── Brand prefix (NAV = Navrang)
```
Label: 81mm × 12mm, Zebra ZD220 ZPL template ready in `Plans/STOCK_BARCODE_DESIGN.md`

### Making Charge Codes
| Code | Supplier | Rate |
|------|----------|------|
| AJ9.5 | Ameza Jewels | 9.5% of gold value |
| SK800 | Shree Krishna | ₹800/gram |
| RJ12 | Raj Jewellers | 12% of gold value |
| NM500 | Navrang Making | ₹500 fixed |

---

## Business Context

- **Owner**: Vraj — Vyapari (merchant), not a coder
- **Stock**: ~10kg gold (~₹8+ crore), 15+ active suppliers
- **Devices**: iMac, MacBook, 5-6 Mobile PWA, iPad
- **Printer**: Zebra ZD220, 81mm × 12mm labels
- **Deadline**: April 1, 2026 — New financial year, "NJ" invoice series
- **Key fears**: Stock theft, billing errors
- **Payment types**: Cash, UPI, Card, Bank Transfer, Old Gold Exchange

---

## TODO / Next Steps

1. **Stock Module Rebuild** — 5 new pages (Dashboard, List, Entry, Import, Detail) per `STOCK_MODULE_PLAN.md`
2. **Old Gold Exchange** — Hallmark testing, lab-tested exchange, exchange value calculation
3. **Online Munim Migration** — CSV import script for existing 10kg stock data
4. ~~**Panic Mode**~~ — ✅ Done (commit: a42ab75) — Inspection Mode, 21 hidden routes, NAVRANG2026 exit code
5. **Barcode Scan → Bill** — Zebra ZD220 label printing, scan from stock into POS

## Changelog / Updates Convention

**IMPORTANT**: When making commits, also add an entry to `frontend/src/pages/Updates.js` in the UPDATES array.
Each entry needs: `{ type: 'feat'|'fix'|'infra', title: '...', desc: '...explained simply...', commit: 'abc1234' }`
The description should be written so a non-technical shop owner can understand what changed and why it matters.
This keeps the in-app changelog up to date automatically.
