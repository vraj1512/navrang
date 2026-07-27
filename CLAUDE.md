# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

---

## ⚠️ MANDATORY DEPLOYMENT WORKFLOW — NEVER SKIP

**ALL code changes MUST follow this exact sequence:**

1. **Make changes locally** on Mac (in `/Users/vrajanandpara/Documents/GitHub/navrang`)
2. **Validate** — run `ast.parse` on any `.py` file, brace-balance check on any `.js` file
3. **Commit locally** — `git commit -m "..."`
4. **User pushes to GitHub** — `git push` (Claude cannot push; safety hook blocks it)
5. **Pull on Oracle VPS** — `ssh -i ~/Downloads/ssh-key-2026-03-22.key ubuntu@140.245.215.236`
   ```bash
   cd ~/navrang && git pull
   ```
6. **Build and deploy on VPS** — frontend-only or full depending on what changed:
   ```bash
   # Frontend-only change:
   docker compose build --no-cache frontend && docker compose up -d
   # Backend-only change:
   docker compose build --no-cache backend && docker compose up -d
   # Both changed:
   docker compose build --no-cache && docker compose up -d
   ```
7. **Verify** — `docker compose logs --tail=50 backend` to confirm no startup errors

**VPS SSH access:** `ssh -i ~/Downloads/ssh-key-2026-03-22.key ubuntu@140.245.215.236`
**MongoDB container:** `nj-mongodb` (NOT `nj-mongo`)
**DB name:** `navratna_production` (from `MONGO_URL` in `~/navrang/.env`)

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

**Analytics/dashboard endpoints are cached** (`analytics.py`) so HomeDashboard + hub dashboards stop re-scanning collections on every load/poll:
- `dashboard-metrics` 120s, `sales-trend`/`top-suppliers` 300s
- Hub endpoints 60s: `health-score`, `pending-counts`, `finance-metrics`, `operations-metrics`, `order-metrics`
- **Firm-scoped endpoints MUST put `firm_id` in the cache key** (e.g. `f"analytics:health_score:{firm_id}"`) — a static key would leak NJ↔IE1 financial data across firms. `operations-metrics` has no `firm_id` param → static key is safe.
- Cache get/set wraps ONLY the success path; the `except` fallback returns `cached or {defaults}` (stale-but-real beats hardcoded zeroes on a transient DB error). 60s staleness is fine for a dashboard; the notification bell badge polls separately and is NOT cached.

### PWA Service Worker
`frontend/public/service-worker.js` — registered by `src/utils/notifications.js`. **Conservative by design (live financial app):**
- Cache-first ONLY for immutable content-hashed build assets (`/static/`, hashed `.js/.css/.woff2/.png…`) → faster PWA reopens on phones.
- **NEVER caches HTML/navigations** (always network → new deploys + auth/firm state always fresh) and **NEVER touches the API** (backend is a different origin `api.nj.zexus.co`; also hard-guards same-origin `/api`). No risk of stale invoices/balances/gold rates.
- Non-GET always bypassed. Also handles `notificationclick` (focus/open tab) for push notifications.
- **Rollback:** delete the file + the `register()` call in `notifications.js`, or bump `CACHE_NAME` and ship an `unregister()` build, then rebuild frontend.
- The SW also handles `push` (closed-app notifications) + `notificationclick`. See Notifications below.

### Notifications & Web Push (self-hosted VAPID)
**OneSignal was removed** (never worked — never subscribed/tagged users, and CSP blocked its CDN script). Replaced with self-hosted Web Push (VAPID + `pywebpush`), same model as the gattuwala app.

- **Backend:**
  - `app/utils/push.py` → `send_web_push_to_user(user_id, title, body, url, tag)` — lazy-imports `pywebpush`, **no-op if VAPID keys unset or lib missing**, never raises, auto-prunes dead (404/410) subscriptions.
  - `app/utils/notify.py` → `notify_user(user_id, title, body, url, ntype, tag)` — writes a per-user `notifications` doc **and** fires push. Fully swallowed; a notification failure can never break the business write that triggered it. Always call it wrapped in try/except at the call site too.
  - `app/routers/push.py` → `GET /push/vapid-public-key`, `POST /push/subscribe`, `POST /push/unsubscribe`, `GET /notifications/feed`, `GET /notifications/feed/unread-count`, `POST /notifications/feed/mark-read`.
  - New collections (additive, never financial): `notifications` (per-user feed, `read` flag) + `push_subscriptions` (one doc per device, keyed by `endpoint`). Indexes in `database.py`.
  - Triggers wired: **new approval submitted → notify all admins** (`approvals.py`). Add more triggers by calling `notify_user(...)` (wrapped in try/except) — do NOT add them inside invoice-finalize / advance-deduct without a rollback-safe review.
- **Frontend:**
  - `utils/push.js` → `ensurePushSubscription({requestPermission})` (subscribe + register device), `pushSupported()`.
  - `utils/sound.js` → synthesized WebAudio "ting" (`playNotificationSound`, `initSoundUnlock`) — replaces the two duplicated base64 WAVs going forward.
  - `components/NotificationCards.js` → WhatsApp-style in-app toast stack (listens for `nj_notify_card` CustomEvent).
  - `components/NotificationsRuntime.js` → polls `/notifications/feed` every 20s, plays ting + fires card on new items, silent re-subscribe if already granted, shows the one-time "Turn on alerts" prompt. Mounted in `App.js` (inside AuthProvider + BrowserRouter).
  - `components/UpdateGate.js` → polls build-stamped `/VERSION` (60s + on focus/online); on change shows a **manual** "New version ready — Update" toast that clears caches + reloads. Never auto-reloads (never interrupt a half-typed bill). Loop-safe (baseline captured once at load).
- **iOS caveat:** web push only works when the PWA is installed to the Home Screen (Apple requirement).
- **Keys:** set `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` in backend `.env`. The gattuwala app on the same VPS already has a keypair — copy those 3 values to reuse it. Frontend pulls the public key from `/push/vapid-public-key` (no frontend env var needed).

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
- Optional for web push: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (push is disabled/no-op if unset). Reuse the gattuwala keypair on the same VPS.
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
4. **Permission coverage audit** — Continue replacing remaining coarse role-only APIs with action capabilities when those workflows need delegation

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
6. **Customer-scoped data (installments, debits) is NOT firm-scoped** — IE1 user must see the same customer's NJ installments. Invoices/orders/cash_flow_entries have `firm_id` filtering.
   - **Advances are deliberately CROSS-FIRM (owner decision).** Although the `advances` collection carries a `firm_id` field, an advance may be used in EITHER firm's billing (the operator decides at billing time). So: Customer-360 shows ALL of a customer's advances regardless of firm (no `firm_id` filter on that read), and the finalize advance-deduction is intentionally NOT firm-scoped. Do NOT "fix" these by adding a `firm_id` filter — it breaks the owner's workflow.
7. **Delivery cleanup needs `is_manual_delivery: True`** — without it, real settlement/return records get deleted.
8. **`safe_create_index` swallows IndexOptionsConflict silently** unless you go through the recreate path — when changing index options, prefer explicit `drop_index` first.
9. **eslint-disable comments referencing unknown rules break the build** — only use rule names that are actually configured.
10. **JSX `&&` short-circuits return a single child** — wrapping two siblings without a fragment breaks compilation.

---

## MongoDB Collection Schemas

> Generated from `backend/app/models/` on 2026-05-19. Update when models change.

### `users`
**Source model:** `app/models/user.py` → `User`
**Used by router:** `app/routers/auth.py`, `app/routers/users.py`

| Field | Type | Required | Default | Indexed |
|---|---|---|---|---|
| id | str | yes | uuid4() | idx_users_id |
| username | str | yes | — | idx_users_username (unique) |
| full_name | str | yes | — | — |
| role | Literal["admin","manager","staff","karigar"] | yes | — | idx_users_role |
| allowed_modules | List[str] | no | [] | — |
| permission_profile | Optional[str] | no | None | — |
| access_version | int | no | 1 | — |
| permissions_updated_at | Optional[str] | no | None | — |
| permissions_updated_by | Optional[str] | no | None | — |
| requires_approval | bool | no | True | — |
| is_active | bool | no | True | — |
| allowed_login_start | Optional[str] | no | None | — |
| allowed_login_end | Optional[str] | no | None | — |
| biometric_enabled | bool | no | False | — |
| webauthn_credentials | List[str] | no | [] | — |
| password_hash | str | yes (inserted manually) | — | — |
| must_change_password | bool | no | False | — |
| created_at | str (IST ISO) | no | get_ist_now_isoformat() | — |
| deleted_at | Optional[str] | no | None | — |

**Notes:** Soft-delete via `deleted_at`. Password is stored as bcrypt hash (`password_hash`) outside the Pydantic model.

---

### `customers`
**Source model:** `app/models/customer.py` → `Customer`
**Used by router:** `app/routers/customers.py`

| Field | Type | Required | Default | Indexed |
|---|---|---|---|---|
| id | str | yes | uuid4() | idx_customers_id |
| name | str | yes | — | idx_customers_name |
| prefix | Optional[str] | no | None | — |
| father_name | Optional[str] | no | None | — |
| contact | Optional[str] | no | None | idx_customers_contact, idx_customers_contact_unique (partial: deleted_at=null) |
| address | Optional[str] | no | None | — |
| city | Optional[str] | no | None | — |
| state | Optional[str] | no | None | — |
| village | Optional[str] | no | None | — |
| pincode | Optional[str] | no | None | — |
| aadhar | Optional[str] | no | None | — |
| pan | Optional[str] | no | None | — |
| gstin | Optional[str] | no | None | — |
| business_name | Optional[str] | no | None | — |
| created_at | str | no | get_ist_now_isoformat() | idx_customers_created_at |
| deleted_at | Optional[str] | no | None | — |

**Notes:** Shared across firms (no `firm_id`). PII (Aadhar) is masked at API output for non-admin. Phone is unique among non-deleted customers.

---

### `suppliers`
**Source model:** `app/models/supplier.py` → `Supplier`
**Used by router:** `app/routers/suppliers.py`

| Field | Type | Required | Default | Indexed |
|---|---|---|---|---|
| id | str | yes | uuid4() | idx_suppliers_id |
| name | str | yes | — | idx_suppliers_name (unique) |
| contact | Optional[str] | no | None | — |
| gst_number | Optional[str] | no | None | — |
| address | Optional[str] | no | None | — |
| city | Optional[str] | no | None | — |
| state | Optional[str] | no | None | — |
| pin_code | Optional[str] | no | None | — |
| default_wastage | Optional[dict] | no | {} | — |
| created_at | str | no | get_ist_now_isoformat() | idx_suppliers_created_at |
| deleted_at | Optional[str] | no | None | — |

**Notes:** Shared across firms. Name uniqueness enforced at DB level.

---

### `invoices`
**Source model:** `app/models/billing.py` → `Invoice`
**Used by router:** `app/routers/billing.py`

| Field | Type | Required | Default | Indexed |
|---|---|---|---|---|
| id | str | yes | uuid4() | idx_invoices_id |
| invoice_number | Optional[str] | no | None | idx_invoices_number (unique, partial: type=string AND status!=Cancelled) |
| quotation_number | Optional[str] | no | None | — |
| status | str | no | "Draft" | idx_invoices_status, idx_invoices_status_date |
| customer_id | Optional[str] | no | None | idx_invoices_customer_id, idx_invoices_customer_active_date |
| customer_name | str | yes | — | — |
| customer_prefix / whatsapp / phone / address / city / state / village / pincode / aadhar / pan / father_name | Optional[str] | no | None | — |
| items | List[InvoiceLineItem] | no | [] | idx_invoices_items_huid (sparse, on items.huid) |
| subtotal | float | no | 0.0 | — |
| discount_percent | Optional[float] | no | None | — |
| discount_amount | float | no | 0.0 | — |
| tax_details | TaxDetails (nested) | no | TaxDetails() | — |
| old_gold_exchange | Optional[OldGoldExchange] | no | None | — |
| grand_total | float | no | 0.0 | — |
| round_off | float | no | 0.0 | — |
| payments | List[PaymentDetail] | no | [] | — |
| balance_due | float | no | 0.0 | — |
| advance_amount | float | no | 0.0 | — |
| advance_payment_method | Optional[str] | no | None | — |
| advance_reference | Optional[str] | no | None | — |
| payment_due_date | Optional[str] | no | None | — |
| created_at | str | no | get_ist_now_isoformat() | idx_invoices_created_at, idx_invoices_status_date, idx_invoices_firm_created |
| updated_at | str | no | get_ist_now_isoformat() | — |
| created_by | Optional[str] | no | None | — |
| notes | Optional[str] | no | None | — |
| connected_bills | List[str] | no | [] | — |
| customer_gstin | Optional[str] | no | None | — |
| customer_business_name | Optional[str] | no | None | — |
| is_b2b | bool | no | False | — |
| place_of_supply | Optional[str] | no | None | — |
| place_of_supply_code | Optional[str] | no | None | — |
| irn | Optional[str] | no | None | — |
| ack_no | Optional[str] | no | None | — |
| ack_date | Optional[str] | no | None | — |
| e_invoice_signed_qr | Optional[str] | no | None | — |
| e_invoice_status | Optional[str] | no | None | — |
| e_invoice_generated_at | Optional[str] | no | None | — |
| firm_id | Optional[str] | no | "NJ" | idx_invoices_firm_created |
| deleted_at | Optional[str] | no | absent | idx_invoices_deleted_at |

**Notes:** Firm-scoped (`firm_id`). Soft-delete via `deleted_at` + `status="Cancelled"`. `invoice_number` field stripped from Drafts before insert. Nested types: `InvoiceLineItem`, `ItemAddon`, `TaxDetails`, `PaymentDetail`, `OldGoldExchange`.

---

### `advances`
**Source model:** `app/models/advance.py` → `AdvanceEntry`
**Used by router:** `app/routers/advance.py`

| Field | Type | Required | Default | Indexed |
|---|---|---|---|---|
| id | str | yes | uuid4() | idx_advances_id |
| customer_id | Optional[str] | no | None | idx_advances_customer_id, advances_customer_status_idx, idx_advances_firm_customer |
| customer_name | str | yes | — | — |
| amount | float | yes | — | — |
| payment_method | Literal[Cash/UPI/Card/Bank Transfer/Cheque] | no | "Cash" | — |
| reference_number | Optional[str] | no | None | — |
| notes | Optional[str] | no | None | — |
| status | Literal[Active/Used/Refunded] | no | "Active" | idx_advances_status |
| used_in_invoices | List[str] | no | [] | — |
| used_amount | float | no | 0.0 | — |
| remaining_amount | float | no | 0.0 | — |
| idempotency_key | Optional[str] | no | None | — |
| created_by | Optional[str] | no | None | — |
| created_at | str | no | get_ist_now_isoformat() | idx_advances_created_at, advances_created_at_idx |
| updated_at | str | no | get_ist_now_isoformat() | — |
| firm_id | Optional[str] | no | "NJ" | idx_advances_firm_customer |

**Notes:** Firm-scoped. Atomic conditional update used for deductions (prevents double-spend).

---

### `customer_debits`
**Source model:** `app/models/debit.py` → `CustomerDebit`
**Used by router:** `app/routers/debits.py`

| Field | Type | Required | Default | Indexed |
|---|---|---|---|---|
| id | str | yes | uuid4() | idx_customer_debits_id |
| customer_id | str | yes | — | idx_customer_debits_customer_id, idx_debits_firm_customer |
| customer_name | str | yes | — | — |
| debit_amount | float | yes | — | — |
| description | str | yes | — | — |
| due_date | Optional[date] | no | None | idx_customer_debits_status_due |
| follow_up_date | Optional[date] | no | None | — |
| payment_method | Optional[str] | no | "cash" | — |
| status | str | no | "pending" | idx_customer_debits_status, idx_customer_debits_status_due |
| paid_amount | float | no | 0.0 | — |
| remaining_amount | float | no | 0.0 | — |
| created_by | str | yes | — | — |
| created_at | str | no | get_ist_now_isoformat() | — |
| updated_at | Optional[str] | no | None | — |
| firm_id | Optional[str] | no | "NJ" | idx_debits_firm_customer |

**Notes:** Firm-scoped.

---

### `customer_debit_payments`
**Source model:** `app/models/debit.py` → `CustomerDebitPayment`
**Used by router:** `app/routers/debits.py`

| Field | Type | Required | Default | Indexed |
|---|---|---|---|---|
| id | str | yes | uuid4() | idx_debit_payments_id |
| debit_id | str | yes | — | idx_debit_payments_debit_id |
| customer_id | str | yes | — | — |
| payment_amount | float | yes | — | — |
| payment_date | date | no | date.today() | — |
| payment_method | str | no | "cash" | — |
| notes | Optional[str] | no | None | — |
| created_by | str | yes | — | — |
| created_at | str | no | get_ist_now_isoformat() | idx_debit_payments_created_at |
| idempotency_key | Optional[str] | no | None | — |

---

### `installment_plans`
**Source model:** `app/models/installment.py` → `InstallmentPlan`
**Used by router:** `app/routers/installments.py`

| Field | Type | Required | Default | Indexed |
|---|---|---|---|---|
| id | str | yes | uuid4() | idx_installment_plans_id |
| customer_id | str | yes | — | idx_installment_plans_customer_id, idx_installments_firm_customer |
| customer_name | str | yes | — | — |
| total_amount | float | yes | — | — |
| installment_amount | float | yes | — | — |
| frequency | Literal[monthly/weekly/yearly/custom] | yes | — | — |
| due_day | int | yes | — | — |
| custom_interval_days | Optional[int] | no | None | — |
| start_date | str | yes | — | — |
| end_date | Optional[str] | no | None | — |
| total_installments | Optional[int] | no | None | — |
| paid_amount | float | no | 0.0 | — |
| remaining_amount | float | no | 0.0 | — |
| is_active | bool | no | True | — |
| status | str | no | (derived) | idx_installment_plans_status |
| created_by | str | yes | — | — |
| created_at | str | no | get_ist_now_isoformat() | — |
| version | int | no | 1 | — |
| firm_id | Optional[str] | no | "NJ" | idx_installments_firm_customer |

**Notes:** Per CLAUDE.md: installments are customer-scoped, NOT firm-scoped at the query level — model carries `firm_id` for create-source tracking but queries don't filter on it. Optimistic locking via `version`.

---

### `installment_schedules`
**Source model:** `app/models/installment.py` → `InstallmentSchedule`
**Used by router:** `app/routers/installments.py`

| Field | Type | Required | Default | Indexed |
|---|---|---|---|---|
| id | str | yes | uuid4() | idx_installment_schedules_id |
| plan_id | str | yes | — | idx_installment_schedules_plan_id |
| customer_id | str | yes | — | idx_installment_schedules_customer_id |
| installment_number | int | yes | — | — |
| due_date | str | yes | — | idx_installment_schedules_status_due |
| due_amount | float | yes | — | — |
| status | str | no | "pending" | idx_installment_schedules_status_due |
| paid_amount | float | no | 0.0 | — |
| paid_date | Optional[str] | no | None | — |
| days_overdue | int | no | 0 | — |
| created_at | str | no | get_ist_now_isoformat() | — |

---

### `installment_payments`
**Source model:** `app/models/installment.py` → `InstallmentPayment`
**Used by router:** `app/routers/installments.py`

| Field | Type | Required | Default | Indexed |
|---|---|---|---|---|
| id | str | yes | uuid4() | idx_installment_payments_id |
| plan_id | str | yes | — | idx_installment_payments_plan_id |
| schedule_id | Optional[str] | no | None | — |
| customer_id | str | yes | — | idx_installment_payments_customer_id |
| amount | float | yes | — | — |
| payment_date | str | yes | — | — |
| payment_type | str | no | "regular" | — |
| payment_method | Optional[str] | no | "cash" | — |
| notes | Optional[str] | no | None | — |
| created_by | str | yes | — | — |
| created_at | str | no | get_ist_now_isoformat() | — |
| idempotency_key | Optional[str] | no | None | — |

---

### `jewellery_entries`
**Source model:** `app/models/jewellery.py` → `JewelleryEntry`
**Used by router:** `app/routers/jewellery.py`

| Field | Type | Required | Default | Indexed |
|---|---|---|---|---|
| id | str | yes | uuid4() | idx_jewellery_id |
| entry_date | str | no | get_ist_now_isoformat() | idx_jewellery_entry_date |
| items | List[JewelleryItem] | yes (min 1, max 100) | — | — |
| voucher_image | Optional[str] | no | None | — |
| voucher_images | Optional[List[str]] | no | None | — |
| notes | Optional[str] | no | None | — |
| status | str | no | "pending" | idx_jewellery_status |
| created_at | str | no | get_ist_now_isoformat() | idx_jewellery_supplier_date |
| created_by | Optional[str] | no | None | — |
| created_by_name | Optional[str] | no | None | — |

**Notes:** Each `JewelleryItem` has `supplier_id` (idx_jewellery_supplier_id, idx_jewellery_supplier_date). Items nested: supplier_id, supplier_name, purity, gross_weight, net_weight, wastage_percent, ghat_weight, fine_payable, extra_charges, jewellery_image(s), item_description.

---

### `settlements`
**Source model:** `app/models/settlement.py` → `Settlement`
**Used by router:** `app/routers/settlements.py`

| Field | Type | Required | Default | Indexed |
|---|---|---|---|---|
| id | str | yes | uuid4() | idx_settlements_id |
| voucher_number | Optional[str] | no | None | — |
| supplier_id | str | yes | — | idx_settlements_supplier_id, idx_settlements_supplier_date |
| supplier_name | str | yes | — | — |
| settlement_date | str | no | get_ist_now_isoformat() | idx_settlements_supplier_date |
| settlement_type | Literal[fine_metal/rate_cut/money] | yes | — | idx_settlements_type |
| amount | float | yes | — | — |
| rate_per_gram | Optional[float] | no | None | — |
| cash_paid | Optional[float] | no | None | — |
| notes | Optional[str] | no | None | — |
| voucher_image | Optional[str] | no | None | — |
| voucher_pdf_url | Optional[str] | no | None | — |
| voucher_generated_at | Optional[str] | no | None | — |
| insurance_value | Optional[float] | no | None | — |
| courier | Optional[str] | no | None | — |
| created_at | str | no | get_ist_now_isoformat() | — |
| created_by | Optional[str] | no | None | — |
| created_by_name | Optional[str] | no | None | — |
| version | int | no | 1 | — |
| delivery_token | Optional[str] | no | None | — |
| delivery_status | str | no | "pending" | — |
| delivered_at | Optional[str] | no | None | — |
| delivery_confirmed_by | Optional[str] | no | None | — |

**Notes:** Optimistic locking via `version`. Delivery cleanup must filter `is_manual_delivery: True` to avoid wiping real records.

---

### `supplier_returns`
**Source model:** `app/models/supplier_return.py` → `SupplierReturn`
**Used by router:** `app/routers/supplier_returns.py`

| Field | Type | Required | Default | Indexed |
|---|---|---|---|---|
| id | str | yes | uuid4() | idx_supplier_returns_id |
| supplier_id | str | yes | — | idx_supplier_returns_supplier_id, idx_supplier_returns_supplier_deleted |
| supplier_name | str | yes | — | — |
| entry_id | str | yes | — | — |
| entry_date | str | yes | — | — |
| item_index | int | yes | — | — |
| item_description | Optional[str] | no | None | — |
| purity | float | yes | — | — |
| gross_weight | float | yes | — | — |
| net_weight | float | yes | — | — |
| fine_metal_returned | float | yes | — | — |
| return_date | str | no | get_ist_now_isoformat() | idx_supplier_returns_return_date |
| return_reason | Literal[faulty/wrong_item/quality_issue/damage_in_transit/other] | yes | — | — |
| return_notes | Optional[str] | no | None | — |
| insurance_value | float | yes | — | — |
| courier | str | yes | — | — |
| tracking_number | Optional[str] | no | None | — |
| voucher_pdf_url | Optional[str] | no | None | — |
| voucher_generated_at | Optional[str] | no | None | — |
| return_images | Optional[List[str]] | no | None | — |
| created_at | str | no | get_ist_now_isoformat() | — |
| created_by | Optional[str] | no | None | — |
| created_by_name | Optional[str] | no | None | — |
| status | str | no | "pending" | — |
| acknowledged_at | Optional[str] | no | None | — |
| acknowledged_by_supplier | Optional[bool] | no | False | — |
| delivery_token | Optional[str] | no | None | — |
| delivery_status | str | no | "pending" | — |
| delivered_at | Optional[str] | no | None | — |
| delivery_confirmed_by | Optional[str] | no | None | — |
| deleted_at | Optional[str] | no | None | idx_supplier_returns_deleted_at, idx_supplier_returns_supplier_deleted |
| deleted_by | Optional[str] | no | None | — |

**Notes:** Soft-delete via `deleted_at`.

---

### `orders`
**Source model:** `app/models/order.py` → `Order`
**Used by router:** `app/routers/orders.py`

| Field | Type | Required | Default | Indexed |
|---|---|---|---|---|
| id | str | yes | uuid4() | idx_orders_id |
| order_number | str | yes | — | idx_orders_order_number (unique) |
| customer_id | Optional[str] | no | None | idx_orders_customer_id |
| customer_name | str | yes | — | — |
| customer_phone | str | yes | — | idx_orders_customer_phone |
| customer_address | Optional[str] | no | None | — |
| customer_whatsapp | Optional[str] | no | None | — |
| occasion | Optional[str] | no | None | — |
| order_notes | Optional[str] | no | None | — |
| special_instructions | Optional[str] | no | None | — |
| reference_images | List[str] | no | [] | — |
| items | List[OrderItem] | yes (1-50) | — | — |
| total_items_count | int | no | 0 | — |
| total_weight_grams | float | no | 0 | — |
| total_gold_value | float | no | 0 | — |
| total_making_charges | float | no | 0 | — |
| total_stone_charges | float | no | 0 | — |
| total_hallmark_charges | float | no | 0 | — |
| total_other_charges | float | no | 0 | — |
| discount_percent | Optional[float] | no | None | — |
| discount_amount | float | no | 0 | — |
| discount_reason | Optional[str] | no | None | — |
| subtotal | float | no | 0 | — |
| grand_total | float | no | 0 | — |
| total_paid | float | no | 0.0 | — |
| balance_remaining | float | no | 0.0 | — |
| payment_percentage | float | no | 0.0 | — |
| payment_count | int | no | 0 | — |
| order_date | str | no | get_ist_now_isoformat() | — |
| expected_delivery_date | str | yes | — | idx_orders_delivery_date, idx_orders_status_delivery |
| promised_delivery_date | Optional[str] | no | None | — |
| actual_delivery_date | Optional[str] | no | None | — |
| status | OrderStatus | no | "booked" | idx_orders_status, idx_orders_status_delivery |
| status_history | List[dict] | no | [] | — |
| production_started_at | Optional[str] | no | None | — |
| production_completed_at | Optional[str] | no | None | — |
| all_items_ready | bool | no | False | — |
| quality_check_passed | Optional[bool] | no | None | — |
| quality_check_notes | Optional[str] | no | None | — |
| delivery_scheduled_time | Optional[str] | no | None | — |
| delivery_confirmed_at | Optional[str] | no | None | — |
| delivery_confirmed_by | Optional[str] | no | None | — |
| delivery_signature_image | Optional[str] | no | None | — |
| delivery_photos | List[str] | no | [] | — |
| delivery_notes | Optional[str] | no | None | — |
| final_weight_verification | Optional[dict] | no | None | — |
| customer_feedback | Optional[str] | no | None | — |
| customer_rating | Optional[int] | no | None | — |
| source | str | no | "manual" | — |
| voice_recordings | List[str] | no | [] | — |
| scanned_order_image | Optional[str] | no | None | — |
| ai_extracted_data | Optional[dict] | no | None | — |
| reminder_settings | dict | no | {...defaults} | — |
| last_reminder_sent | Optional[str] | no | None | — |
| next_reminder_date | Optional[str] | no | None | — |
| created_by | str | yes | — | — |
| created_by_name | Optional[str] | no | None | — |
| created_at | str | no | get_ist_now_isoformat() | idx_orders_created_at, idx_orders_firm_created |
| updated_at | Optional[str] | no | None | — |
| updated_by | Optional[str] | no | None | — |
| deleted_at | Optional[str] | no | None | — |
| deleted_by | Optional[str] | no | None | — |
| cancellation_reason | Optional[str] | no | None | — |
| version | int | no | 1 | — |
| firm_id | Optional[str] | no | "NJ" | idx_orders_firm_created |

**Notes:** Firm-scoped. Soft-delete via `deleted_at`. Optimistic locking via `version`. Nested `OrderItem` has full pricing/production fields per item.

---

### `order_payments`
**Source model:** `app/models/order.py` → `OrderPayment`
**Used by router:** `app/routers/orders.py`

| Field | Type | Required | Default | Indexed |
|---|---|---|---|---|
| id | str | yes | uuid4() | idx_order_payments_id |
| order_id | str | yes | — | idx_order_payments_order_id, idx_order_payments_idempotency |
| order_number | str | yes | — | — |
| customer_name | str | yes | — | — |
| customer_phone | str | yes | — | — |
| payment_date | str | no | date.today().isoformat() | idx_order_payments_payment_date |
| amount | float | yes | — | — |
| payment_method | PaymentMethod | no | "cash" | — |
| receipt_number | str | yes | — | idx_order_payments_receipt_number (unique) |
| receipt_image | Optional[str] | no | None | — |
| order_total | float | yes | — | — |
| previous_paid | float | yes | — | — |
| total_paid_after | float | yes | — | — |
| balance_after | float | yes | — | — |
| notes | Optional[str] | no | None | — |
| is_gold_payment | bool | no | False | — |
| gold_weight_grams | Optional[float] | no | None | — |
| gold_purity | Optional[str] | no | None | — |
| gold_rate_used | Optional[float] | no | None | — |
| gold_value | Optional[float] | no | None | — |
| received_by | str | yes | — | — |
| received_by_name | Optional[str] | no | None | — |
| created_at | str | no | get_ist_now_isoformat() | — |
| pdf_generated | bool | no | False | — |
| pdf_url | Optional[str] | no | None | — |
| pdf_generated_at | Optional[str] | no | None | — |
| idempotency_key | Optional[str] | no | (from Create) | idx_order_payments_idempotency (sparse unique with order_id) |

---

### `order_changes`
**Source model:** `app/models/order.py` → `OrderChange`
**Used by router:** `app/routers/orders.py`

| Field | Type | Required | Default | Indexed |
|---|---|---|---|---|
| id | str | yes | uuid4() | idx_order_changes_id |
| order_id | str | yes | — | idx_order_changes_order_id |
| order_number | str | yes | — | — |
| change_date | str | no | get_ist_now_isoformat() | idx_order_changes_change_date |
| change_type | ChangeType | yes | — | — |
| item_id | Optional[str] | no | None | — |
| field_name | str | yes | — | — |
| old_value | Optional[str] | no | None | — |
| new_value | str | yes | — | — |
| reason | Optional[str] | no | None | — |
| requested_by | str | no | "customer" | — |
| images | List[str] | no | [] | — |
| voice_note | Optional[str] | no | None | — |
| created_by | str | yes | — | — |
| created_by_name | Optional[str] | no | None | — |
| created_at | str | no | get_ist_now_isoformat() | — |

---

### `order_reminders`
**Source model:** `app/models/order.py` → `OrderReminder`
**Used by router:** `app/routers/orders.py`

| Field | Type | Required | Default | Indexed |
|---|---|---|---|---|
| id | str | yes | uuid4() | idx_order_reminders_id |
| order_id | str | yes | — | idx_order_reminders_order_id |
| order_number | str | yes | — | — |
| customer_name | str | yes | — | — |
| customer_phone | Optional[str] | no | None | — |
| reminder_type | ReminderType | yes | — | — |
| reminder_date | str | yes | — | idx_order_reminders_reminder_date, idx_order_reminders_status_date |
| target | str | no | "shop" | — |
| target_phone | Optional[str] | no | None | — |
| message | str | yes | — | — |
| message_gujarati | Optional[str] | no | None | — |
| status | str | no | "pending" | idx_order_reminders_status, idx_order_reminders_status_date |
| channel | str | no | "whatsapp" | — |
| sent_at | Optional[str] | no | None | — |
| acknowledged_at | Optional[str] | no | None | — |
| retry_count | int | no | 0 | — |
| last_error | Optional[str] | no | None | — |
| created_at | str | no | get_ist_now_isoformat() | — |

---

### `order_templates`
**Source model:** `app/models/order_template.py` → `OrderTemplate`
**Used by router:** `app/routers/order_templates.py`

| Field | Type | Required | Default | Indexed |
|---|---|---|---|---|
| id | str | yes | uuid4() | idx_order_templates_id |
| template_name | str | yes | — | — |
| template_name_english | Optional[str] | no | None | — |
| category | TemplateCategory | no | "custom" | idx_order_templates_category, idx_order_templates_category_active |
| description | Optional[str] | no | None | — |
| items | List[OrderTemplateItem] | yes (min 1) | — | — |
| is_active | bool | no | True | idx_order_templates_is_active, idx_order_templates_category_active |
| is_public | bool | no | True | idx_order_templates_is_public |
| usage_count | int | no | 0 | — |
| created_by_id | str | yes | — | idx_order_templates_created_by_id |
| created_by_name | str | yes | — | — |
| created_at | str | no | get_ist_now_isoformat() | — |
| updated_at | Optional[str] | no | None | — |
| deleted_at | Optional[str] | no | None | idx_order_templates_deleted_at |

**Notes:** Soft-delete via `deleted_at`. Text fields sanitized for HTML/script tags.

---

### `gold_rates`
**Source model:** `app/models/gold_rate.py` → `GoldRate`
**Used by router:** `app/routers/gold_rates.py`

| Field | Type | Required | Default | Indexed |
|---|---|---|---|---|
| id | str | yes | uuid4() | idx_gold_rates_id |
| rate_date | str | yes | — | idx_gold_rates_rate_date (unique), idx_gold_rates_rate_date_desc |
| rate_24k | float | yes | — | — |
| rate_22k | float | yes | — | — |
| rate_20k | Optional[float] | no | None | — |
| rate_18k | Optional[float] | no | None | — |
| rate_14k | Optional[float] | no | None | — |
| silver_rate | Optional[float] | no | None | — |
| source | str | no | "manual" | — |
| source_reference | Optional[str] | no | None | — |
| market_name | Optional[str] | no | "Ahmedabad" | — |
| trend | Optional[str] | no | None | — |
| change_from_yesterday | Optional[float] | no | None | — |
| notes | Optional[str] | no | None | — |
| created_by | str | yes | — | — |
| created_by_name | Optional[str] | no | None | — |
| created_at | str | no | get_ist_now_isoformat() | — |
| updated_at | Optional[str] | no | None | — |

---

### `cash_flow_users`
**Source model:** `app/models/cash_flow.py` → `CashFlowUser`
**Used by router:** `app/routers/cash_flow.py`

| Field | Type | Required | Default | Indexed |
|---|---|---|---|---|
| id | str | yes | — | idx_cash_flow_users_id (unique) |
| name | str | yes | — | — |
| description | Optional[str] | no | None | — |
| is_active | bool | no | True | — |
| current_balance | float | no | 0.0 | — |
| total_in | float | no | 0.0 | — |
| total_out | float | no | 0.0 | — |
| created_at | str | no | get_ist_now_isoformat() | idx_cash_flow_users_created_at |
| updated_at | str | no | get_ist_now_isoformat() | — |
| created_by | Optional[str] | no | None | — |
| created_by_name | Optional[str] | no | None | — |

---

### `cash_flow_entries`
**Source model:** `app/models/cash_flow.py` → `CashFlowEntry`
**Used by router:** `app/routers/cash_flow.py`

| Field | Type | Required | Default | Indexed |
|---|---|---|---|---|
| id | str | yes | — | idx_cash_flow_entries_id (unique) |
| user_id | str | yes | — | idx_cash_flow_entries_user_id, idx_cash_flow_entries_user_status_deleted |
| entry_type | Literal[in/out] | yes | — | — |
| amount | float | yes | — | — |
| payment_method | str | no | "cash" | — |
| reference | Optional[str] | no | None | — |
| description | Optional[str] | no | None | — |
| entry_date | Optional[str] | no | None | — |
| firm_id | Optional[str] | no | "NJ" | idx_cashflow_firm_created |
| status | str | no | "pending" | idx_cash_flow_entries_status, idx_cash_flow_entries_user_status_deleted |
| approved_at | Optional[str] | no | None | — |
| approved_by | Optional[str] | no | None | — |
| approved_by_name | Optional[str] | no | None | — |
| rejected_at | Optional[str] | no | None | — |
| rejected_by | Optional[str] | no | None | — |
| rejected_reason | Optional[str] | no | None | — |
| created_at | str | no | get_ist_now_isoformat() | idx_cashflow_firm_created |
| created_by | Optional[str] | no | None | — |
| created_by_name | Optional[str] | no | None | — |
| deleted_at | Optional[str] | no | None | idx_cash_flow_entries_deleted_at, idx_cash_flow_entries_user_status_deleted |

**Notes:** Firm-scoped. Soft-delete via `deleted_at`.

---

### `pending_approvals`
**Source model:** `app/models/approval.py` → `PendingApproval`
**Used by router:** `app/routers/approvals.py`

| Field | Type | Required | Default | Indexed |
|---|---|---|---|---|
| id | str | yes | uuid4() | idx_pending_approvals_id |
| type | Literal[jewellery_entry/settlement] | yes | — | — |
| data | dict (max 1MB) | yes | — | — |
| submitted_by | str | yes | — | — |
| submitted_by_name | str | yes | — | — |
| submitted_at | str | no | get_ist_now_isoformat() | — |
| status | ApprovalStatus | no | "pending" | idx_pending_approvals_status |
| reviewed_by | Optional[str] | no | None | — |
| reviewed_at | Optional[str] | no | None | — |
| rejection_reason | Optional[str] | no | None | — |

---

### `module_settings`
**Source model:** `app/models/approval.py` → `ModuleSettings`
**Used by router:** `app/routers/modules.py`

| Field | Type | Required | Default | Indexed |
|---|---|---|---|---|
| module_id | str | yes | — | — |
| module_name | str | yes | — | — |
| is_enabled | bool | no | True | — |
| updated_by | str | yes | — | — |
| updated_at | str | no | get_ist_now_isoformat() | — |
| user_id | str | (added at insert) | — | idx_module_settings_user_id |

---

### `payment_reminders`
**Source model:** `app/models/notification.py` → `PaymentReminder`
**Used by router:** `app/routers/notifications.py`

| Field | Type | Required | Default | Indexed |
|---|---|---|---|---|
| id | str | yes | uuid4() | idx_payment_reminders_id |
| customer_id | str | yes | — | idx_payment_reminders_customer_id |
| customer_name | str | yes | — | — |
| installment_plan_id | Optional[str] | no | None | — |
| due_date | str | yes | — | idx_payment_reminders_due_date |
| amount | float | yes | — | — |
| reminder_type | str | yes | — | — |
| status | str | no | "pending" | idx_payment_reminders_status |
| whatsapp_sent | bool | no | False | — |
| push_sent | bool | no | False | — |
| created_at | str | no | get_ist_now_isoformat() | — |

---

### `sales_entries`
**Source model:** `app/models/customer.py` → `SalesEntry`
**Used by router:** `app/routers/customers.py`

| Field | Type | Required | Default | Indexed |
|---|---|---|---|---|
| id | str | yes | uuid4() | idx_sales_entries_id |
| customer_id | str | yes | — | idx_sales_entries_customer_id |
| customer_name | str | yes | — | — |
| transaction_type | Literal[credit/debit] | yes | — | — |
| amount | float | yes | — | — |
| description | str | yes | — | — |
| created_by | str | yes | — | — |
| created_at | str | no | get_ist_now_isoformat() | — |

---

### `sessions`
**Source model:** `app/models/session.py` → `UserSession`
**Used by router:** `app/routers/sessions.py`

| Field | Type | Required | Default | Indexed |
|---|---|---|---|---|
| id | str | yes | sess_<ts> | — |
| user_id | str | yes | — | idx_sessions_user_id |
| username | str | yes | — | — |
| full_name | str | yes | — | — |
| session_token | str | yes | — | — |
| user_agent | str | no | "" | — |
| device_type | str | no | "unknown" | — |
| browser | str | no | "unknown" | — |
| os | str | no | "unknown" | — |
| ip_address | str | no | "" | — |
| location | str | no | "" | — |
| login_time | str | no | utcnow().isoformat() | — |
| last_activity | str | no | utcnow().isoformat() | — |
| expires_at | str | yes | — | — |
| is_active | bool | no | True | — |
| revoked | bool | no | False | — |
| revoke_reason | Optional[str] | no | None | — |
| login_successful | bool | no | True | — |
| failed_attempts | int | no | 0 | — |
| status | str | (manual) | — | idx_sessions_status |
| created_at | str | (manual) | — | idx_sessions_created_at |

---

### `webauthn_credentials`
**Source model:** `app/models/webauthn.py` → `UserCredential`
**Used by router:** `app/routers/webauthn.py`

| Field | Type | Required | Default | Indexed |
|---|---|---|---|---|
| id | str | yes | uuid4() | idx_webauthn_credentials_id |
| user_id | str | yes | — | idx_webauthn_credentials_user_id |
| credential_id | str | yes | — | idx_webauthn_credentials_credential_id (unique) |
| public_key | str | yes | — | — |
| sign_count | int | no | 0 | — |
| transports | List[str] | no | [] | — |
| aaguid | Optional[str] | no | None | — |
| credential_type | str | no | "public-key" | — |
| device_name | Optional[str] | no | None | — |
| created_at | str | no | get_ist_now_isoformat() | — |
| last_used_at | Optional[str] | no | None | — |

---

### `webauthn_challenges`
**Source model:** `app/models/webauthn.py` → `Challenge`
**Used by router:** `app/routers/webauthn.py`

| Field | Type | Required | Default | Indexed |
|---|---|---|---|---|
| challenge | str | yes | — | idx_webauthn_challenges_challenge (unique) |
| user_id | str | yes | — | idx_webauthn_challenges_user_id |
| challenge_type | str | yes | — | — |
| created_at | datetime (UTC) | no | datetime.utcnow() | idx_webauthn_challenges_ttl (TTL 600s) |

**Notes:** TTL index on `created_at` (600s) auto-deletes stale challenges. UTC required for MongoDB TTL.

---

### `inventory_balances`
**Source model:** `app/models/inventory.py` → `GoldInventoryBalance`
**Used by router:** `app/routers/inventory.py`

| Field | Type | Required | Default | Indexed |
|---|---|---|---|---|
| id | str | yes | uuid4() | — |
| purity | str | yes | — | idx_inventory_balances_purity (unique) |
| current_stock_grams | float | no | 0 | — |
| allocated_stock_grams | float | no | 0 | — |
| available_stock_grams | float | no | 0 | — |
| current_rate_per_gram | float | no | 0 | — |
| total_value | float | no | 0 | — |
| last_updated | str | no | get_ist_now_isoformat() | idx_inventory_balances_last_updated |

---

### `inventory_transactions`
**Source model:** `app/models/inventory.py` → `InventoryTransaction`
**Used by router:** `app/routers/inventory.py`

| Field | Type | Required | Default | Indexed |
|---|---|---|---|---|
| id | str | yes | uuid4() | idx_inventory_transactions_id |
| transaction_type | TransactionType | yes | — | idx_inventory_transactions_type |
| purity | str | yes | — | idx_inventory_transactions_purity, idx_inventory_transactions_purity_date |
| quantity_grams | float | yes | — | — |
| rate_per_gram | float | yes | — | — |
| transaction_value | float | yes | — | — |
| order_id | Optional[str] | no | None | idx_inventory_transactions_order_id |
| order_number | Optional[str] | no | None | — |
| supplier_id | Optional[str] | no | None | — |
| supplier_name | Optional[str] | no | None | — |
| reference_number | Optional[str] | no | None | — |
| notes | Optional[str] | no | None | — |
| created_by_id | str | yes | — | — |
| created_by_name | str | yes | — | — |
| created_at | str | no | get_ist_now_isoformat() | idx_inventory_transactions_created_at, idx_inventory_transactions_purity_date |
| balance_after_grams | float | no | 0 | — |

---

### `stock_items`
**Source model:** `app/models/stock.py` → `StockItem`
**Used by router:** `app/routers/stock.py`

| Field | Type | Required | Default | Indexed |
|---|---|---|---|---|
| id | str | yes | (=barcode) | idx_stock_items_id |
| barcode | str | yes | — | idx_stock_items_barcode (unique, sparse) |
| barcode_short | str | yes | — | — |
| barcode_year | int | yes | — | — |
| barcode_sequence | int | yes | — | — |
| item_name | str | yes | — | — |
| category | str | yes | — | — |
| subcategory | Optional[str] | no | None | — |
| purity | str | yes | — | idx_stock_items_status_purity |
| touch | str | yes | — | — |
| gross_weight_grams | float | yes | — | — |
| net_weight_grams | float | yes | — | — |
| stone_weight_grams | float | no | 0.0 | — |
| melting_ghat_grams | float | no | 0.0 | — |
| gold_rate_per_gram | float | yes | — | — |
| making_code | str | yes | — | — |
| making_charges | float | no | 0.0 | — |
| diamond_charges | float | no | 0.0 | — |
| rhodium_charges | float | no | 0.0 | — |
| hallmark_charges | float | no | 0.0 | — |
| other_charges | float | no | 0.0 | — |
| other_charges_desc | Optional[str] | no | None | — |
| huid | Optional[str] | no | None | — |
| has_bis_hallmark | bool | no | False | — |
| size | Optional[str] | no | None | — |
| image_urls | List[str] | no | [] | — |
| thumbnail_url | Optional[str] | no | None | — |
| status | StockStatus | no | "in_stock" | idx_stock_items_status, idx_stock_items_status_purity |
| location | StockLocation | no | "showroom" | — |
| shelf | Optional[str] | no | None | — |
| supplier_id | Optional[str] | no | None | idx_stock_items_supplier_id |
| supplier_batch | Optional[str] | no | None | — |
| po_number | Optional[str] | no | None | — |
| notes | Optional[str] | no | None | — |
| gold_value | float | no | 0.0 | — |
| total_amount | float | no | 0.0 | — |
| gst_amount | float | no | 0.0 | — |
| customer_price | float | no | 0.0 | — |
| invoice_id | Optional[str] | no | None | — |
| invoice_date | Optional[str] | no | None | — |
| customer_id | Optional[str] | no | None | — |
| sale_price | Optional[float] | no | None | — |
| entry_date | str | no | utcnow().isoformat() | — |
| entered_by | str | yes | — | — |
| last_modified | str | no | utcnow().isoformat() | — |
| modified_by | Optional[str] | no | None | — |
| created_at | str | (added by router) | — | idx_stock_items_created_at |
| deleted_at | Optional[str] | (added by router) | — | idx_stock_items_deleted_at |

**Notes:** `id` = `barcode` (same primary key). Soft-delete via `deleted_at`.

---

### `challans`
**Source model:** `app/models/challan.py` → `DigitalChallan`
**Used by router:** `app/routers/challan.py`

| Field | Type | Required | Default | Indexed |
|---|---|---|---|---|
| id | str | yes | uuid4() | idx_challans_id |
| challan_number | str | yes | — | idx_challans_number (unique, sparse) |
| challan_date | str | no | get_ist_now_isoformat() | — |
| consignor_name | str | no | "Navrang Jewellers" | — |
| consignor_gstin | str | no | "24AAKFN2459A1ZK" | — |
| consignor_address | str | no | (Junagadh) | — |
| supplier_id | Optional[str] | no | None | idx_challans_supplier (sparse) |
| consignee_name | str | yes | — | — |
| consignee_gstin | Optional[str] | no | None | — |
| consignee_address | Optional[str] | no | None | — |
| consignee_contact | Optional[str] | no | None | — |
| items | List[ChallanItem] | no | [] | — |
| purpose | str | no | "Job Work" | — |
| purpose_detail | Optional[str] | no | None | — |
| vehicle_number | Optional[str] | no | None | — |
| driver_name | Optional[str] | no | None | — |
| driver_id | Optional[str] | no | None | — |
| transporter_gstin | Optional[str] | no | None | — |
| security_seal | Optional[str] | no | None | — |
| place_of_supply | str | no | "Gujarat (24)" | — |
| expected_return_date | Optional[str] | no | None | — |
| status | str | no | "open" | idx_challans_status |
| delivery_token | Optional[str] | no | None | idx_challans_token (sparse) |
| delivery_status | str | no | "pending" | — |
| delivered_at | Optional[str] | no | None | — |
| delivery_confirmed_by | Optional[str] | no | None | — |
| return_date | Optional[str] | no | None | — |
| return_notes | Optional[str] | no | None | — |
| items_returned | List[ChallanItemReturned] | no | [] | — |
| issue_latitude | Optional[float] | no | None | — |
| issue_longitude | Optional[float] | no | None | — |
| issue_location_captured_at | Optional[str] | no | None | — |
| firm_id | str | no | "NJ" | idx_challans_firm_date |
| created_by | str | yes | — | — |
| created_at | str | no | get_ist_now_isoformat() | idx_challans_firm_date |
| updated_at | Optional[str] | no | None | — |
| deleted_at | Optional[str] | no | None | — |

**Notes:** Firm-scoped. Soft-delete via `deleted_at`.

---

### `audit_logs`
**Source model:** No Pydantic model — written via `app/utils/audit.py` → `create_audit_log()`
**Used by router:** All routers (via util)

| Field | Type | Required | Default | Indexed |
|---|---|---|---|---|
| id | str | yes | uuid4() | idx_audit_logs_id |
| user_id | str | yes | — | idx_audit_logs_user_id, idx_audit_logs_user_timeline |
| username | str | no | — | — |
| action | str | yes | — | idx_audit_logs_action, idx_audit_logs_action_timeline |
| resource_type | str | yes | — | idx_audit_logs_resource_type, idx_audit_logs_resource_timeline |
| resource_id | str | yes | — | idx_audit_logs_resource_id, idx_audit_logs_resource_timeline |
| timestamp | str | yes | get_ist_now_isoformat() | idx_audit_logs_timestamp, all *_timeline indexes |
| details | dict | no | {} | — |

**Notes:** Append-only — never updated/deleted by app code.

---

### `counters`
**Source model:** None — direct dict insert
**Used by router:** `app/routers/billing.py`, `app/routers/orders.py`

| Field | Type | Required | Default | Indexed |
|---|---|---|---|---|
| _id | str (e.g. "invoice_NJ", "invoice_IE1") | yes | — | idx_counters_id (unique) |
| seq | int | yes | 0 | — |

**Notes:** Per-firm sequential counter for invoice/order numbers. Atomic `$inc` used.

---

### `file_uploads`
**Source model:** None — direct dict insert
**Used by router:** `app/services/r2_service.py`, upload endpoints

| Field | Type | Required | Default | Indexed |
|---|---|---|---|---|
| key | str (R2 object key) | yes | — | idx_file_uploads_key (unique) |
| owner_id | str | yes | — | idx_file_uploads_owner_id |
| ... | various | | | — |

---

### `bulk_whatsapp_campaigns` / `bulk_whatsapp_recipients` / `bulk_whatsapp_logs`
**Source model:** None in models/ folder — defined inline in `app/routers/bulk_whatsapp.py`

Indexes (campaigns): idx_bulk_campaigns_id (unique), idx_bulk_campaigns_status, idx_bulk_campaigns_created_at, idx_bulk_campaigns_status_date.
Indexes (recipients): idx_bulk_recipients_id (unique), idx_bulk_recipients_campaign_id, idx_bulk_recipients_phone, idx_bulk_recipients_message_status, idx_bulk_recipients_campaign_status.
Indexes (logs): idx_bulk_logs_id (unique), idx_bulk_logs_campaign_id, idx_bulk_logs_created_at, idx_bulk_logs_campaign_date.

---

### `locations`
**Source model:** None — pincode/city reference data
**Used by router:** `app/routers/locations.py`

Indexes: idx_locations_city_pincode (compound: city, pincode).

---

### `reconciliation_periods` / `cash_deposits` / `supplier_purchases`
**Source model:** `app/models/gold_purchase.py` → `ReconciliationPeriod`, `CashDeposit`, `SupplierPurchase`
**Used by router:** `app/routers/gold_purchase.py`

No dedicated indexes in database.py. Fields:
- **ReconciliationPeriod**: id, name, start_invoice, end_invoice, start_date, end_date, buffer_percent, snapshot (nested PeriodSnapshot), status, excluded_invoice_ids, extra_invoice_ids, created_at, created_by, closed_at.
- **CashDeposit**: id, period_id, amount, deposit_date, bank_account, reference, notes, cash_flow_entry_id, created_at, created_by.
- **SupplierPurchase**: id, supplier_id, supplier_name, amount_paid, taxable_amount, cgst_amount, sgst_amount, total_gst, invoice_date, invoice_number, notes, period_id, created_at, created_by.

---

## Indexes Reference

Compound and partial indexes that don't map cleanly to a single field column above:

| Index Name | Collection | Definition |
|---|---|---|
| idx_invoices_number | invoices | `invoice_number` unique, partialFilterExpression={invoice_number: {$type: string}, status: {$ne: "Cancelled"}} — explicitly dropped+recreated on startup |
| idx_invoices_status_date | invoices | `[(status, 1), (created_at, -1)]` |
| idx_invoices_customer_active_date | invoices | `[(customer_id, 1), (deleted_at, 1), (created_at, -1)]` — Customer 360/ledger |
| idx_invoices_firm_created | invoices | `[(firm_id, 1), (created_at, -1)]` |
| idx_invoices_items_huid | invoices | `items.huid` sparse — HUID search |
| idx_customers_contact_unique | customers | `[(contact, 1), (deleted_at, 1)]` unique, partialFilterExpression={deleted_at: null} |
| idx_jewellery_supplier_date | jewellery_entries | `[(supplier_id, 1), (created_at, -1)]` |
| idx_settlements_supplier_date | settlements | `[(supplier_id, 1), (created_at, -1)]` |
| idx_customer_debits_status_due | customer_debits | `[(status, 1), (due_date, 1)]` |
| idx_installment_schedules_status_due | installment_schedules | `[(status, 1), (due_date, 1)]` |
| idx_orders_status_delivery | orders | `[(status, 1), (expected_delivery_date, 1)]` |
| idx_orders_firm_created | orders | `[(firm_id, 1), (created_at, -1)]` |
| idx_order_payments_idempotency | order_payments | `[(order_id, 1), (idempotency_key, 1)]` unique, sparse |
| idx_order_reminders_status_date | order_reminders | `[(status, 1), (reminder_date, 1)]` |
| idx_order_templates_category_active | order_templates | `[(category, 1), (is_active, 1)]` |
| idx_gold_rates_rate_date_desc | gold_rates | `[(rate_date, -1)]` |
| idx_bulk_campaigns_status_date | bulk_whatsapp_campaigns | `[(status, 1), (created_at, -1)]` |
| idx_bulk_recipients_campaign_status | bulk_whatsapp_recipients | `[(campaign_id, 1), (message_status, 1)]` |
| idx_bulk_logs_campaign_date | bulk_whatsapp_logs | `[(campaign_id, 1), (created_at, -1)]` |
| idx_supplier_returns_supplier_deleted | supplier_returns | `[(supplier_id, 1), (deleted_at, 1)]` |
| idx_inventory_transactions_purity_date | inventory_transactions | `[(purity, 1), (created_at, -1)]` |
| idx_stock_items_status_purity | stock_items | `[(status, 1), (purity, 1)]` |
| idx_stock_items_barcode | stock_items | `barcode` unique, sparse |
| idx_advances_firm_customer | advances | `[(firm_id, 1), (customer_id, 1)]` |
| advances_customer_status_idx | advances | `[(customer_id, 1), (status, 1)]` |
| idx_debits_firm_customer | customer_debits | `[(firm_id, 1), (customer_id, 1)]` |
| idx_installments_firm_customer | installment_plans | `[(firm_id, 1), (customer_id, 1)]` |
| idx_cashflow_firm_created | cash_flow_entries | `[(firm_id, 1), (created_at, -1)]` |
| idx_cash_flow_entries_user_status_deleted | cash_flow_entries | `[(user_id, 1), (status, 1), (deleted_at, 1)]` |
| idx_challans_firm_date | challans | `[(firm_id, 1), (created_at, -1)]` |
| idx_challans_number | challans | `challan_number` unique, sparse |
| idx_challans_supplier | challans | `supplier_id` sparse |
| idx_challans_token | challans | `delivery_token` sparse |
| idx_audit_logs_resource_timeline | audit_logs | `[(resource_type, 1), (resource_id, 1), (timestamp, -1)]` |
| idx_audit_logs_user_timeline | audit_logs | `[(user_id, 1), (timestamp, -1)]` |
| idx_audit_logs_action_timeline | audit_logs | `[(action, 1), (timestamp, -1)]` |
| idx_webauthn_challenges_ttl | webauthn_challenges | `created_at` with `expireAfterSeconds=600` (TTL) — drop+recreate on options change |
| idx_locations_city_pincode | locations | `[(city, 1), (pincode, 1)]` |

---

## Agent skills

### Issue tracker

Issues live in GitHub Issues; skills use the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default label vocabulary: needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout: one `CONTEXT.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
