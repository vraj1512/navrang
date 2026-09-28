# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Communication Style
Normal mode. Caveman compression is OFF for this project.

---

## ⚠️ MANDATORY DEPLOYMENT WORKFLOW — NEVER SKIP

**ALL code changes MUST follow this exact sequence:**

1. **Make changes locally** on Mac (repo root; e.g. `/Users/vrajanandpara/Downloads/navrang`)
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
   **Always follow a backend rebuild with `docker compose up -d` (no `--no-cache` needed).**
   `backend`, `scheduler` and `radhika-rates` share the single image `navrang-backend`, so a
   backend-only code change does NOT reach the background jobs unless the scheduler containers
   are recreated too. `up -d` recreates every service whose image changed — always let it run
   over all services so the scheduler keeps image parity with the API.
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
- [ ] If a new router/module was added, is it exported in `app/routers/__init__.py` AND included in `server.py`? (missing include = app fails to boot)
- [ ] If backend code changed, will the scheduler be recreated (`docker compose up -d`) so jobs use the new code?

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

For backend-only or frontend-only changes, build just that service (always finish with `up -d` for image parity across backend/scheduler/radhika-rates):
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
server.py                         # FastAPI entry point — registers all routers, middleware (CORS LAST = outermost),
                                  # startup hooks. Includes IE1FirmAccessMiddleware gating ?firm_id=IE1 by X-Firm-Token.
app/
  config/                         # Config class with env var validation + defaults
  database.py                     # MongoDB connect, ALL indexes (safe_create_index helper handles IndexOptionsConflict)
  dependencies.py                 # Auth: get_current_user, require_role, require_module_access, verify_firm_access
                                  # MODULE_* constants — use these, not raw strings
  models/                         # Pydantic models — READ models tolerant, CREATE models strict-validate
  routers/                        # 50+ routers, one per domain (see full list below)
  services/
    pdf_generator.py              # ReportLab PDFs (settlements, supplier returns, orders)
    r2_service.py                 # Cloudflare R2 upload/presign/delete
    cache_service.py              # Redis get/set/invalidate with key sanitization
    cashfree_service.py           # Cashfree PG client + webhook sig verify + token encrypt/decrypt
    stock_gallery_pricing.py      # Pricing profile snapshot + estimate calculator for gallery shares
    ai_provider_service.py        # effective_provider() — DB-first AI credentials (settings > env)
    rag_service.py                # Natural-language search index + answer synthesis (BM25 + LLM)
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
    push.py                       # send_web_push_to_user() — no-op if VAPID keys unset
    notify.py                     # notify_user() — writes notifications doc + fires push; fully swallowed
  templates/
    invoices/
      v1_editorial.html           # NJ firm invoice — cream/maroon/gold luxury, A4 single page
      v1_ie1.html                 # IE1 firm invoice — same look, Gujarati T&C, tax-free / no HSN
```

### All registered routers (backend)
Every router must be imported in `app/routers/__init__.py`, listed in its `__all__`, and included
in `server.py` via `app.include_router(...)`. Missing either step is an `ImportError`/boot failure.
```
auth, users, approvals, modules, customers, customer_crm, ai_safety
installments, debits, reminders, notifications, push, suppliers, files
jewellery, settlements, supplier_returns, ledger, analytics, health
exports, reports, purge, supplier_purge, gold_rates, orders, order_templates, inventory
customer_portal, ai, webauthn, delivery, sessions, stock, stock_report, stock_gallery
stock_tally, stock_import, cash_flow, billing, cashfree_payments, ai_agent
advance, gold_purchase, einvoice, challan, bring_back_challan, settings
insights, r2_images, huid_entries, api_credits, system_ops
rag (OPTIONAL — only imported/included if rag deps are installed; guarded by _RAG_AVAILABLE)
```

### Frontend (`frontend/src/`)
```
App.js                            # All routes with lazy imports + ProtectedRoute guards
auth/
  Login.js                        # Password + WebAuthn biometric + Remember-Me (30-day encrypted cookie)
  ProtectedRoute.js               # isAuthenticated + requiredRoles + requiredModules + panic mode
contexts/
  AuthContext.js                  # user state, hasModuleAccess(), idle timer (30min/8hr)
  PanicContext.js                 # "Ghost Mode" — hides sensitive routes on-demand
  SecondFirmContext.js            # IE1 firm activation/deactivation via SHA-256 passcode
utils/
  api.js                          # Axios + setApiFirmId/setApiFirmToken — auto-injects firm_id + X-Firm-Token
  webauthn.js                     # WebAuthn registration/authentication
hooks/
  useAutoDraft.js                 # Auto-save form state to localStorage every 10s
  useCanAccess.js                 # Centralized permission check
pages/
  POS.js / POSNew.js              # 3-step billing: Customer → Items → Payment → Finalize
                                  # POSNew includes Cashfree UPI/card payment link generation (NJ only)
  InvoiceList.js / InvoiceListV2.js  # Invoice search/filter/paginate; Missing HUID compliance filter
  GSTQueue.js                     # Pending estimates queue, reorderable
  AdvanceMoney.js                 # Customer advance create/use/receipt
  Customer360.js                  # Customer detail: invoices, advances, debits, installments tabs
  StockEntry.js                   # Unified single + batch stock entry with per-piece HUID capture
  StockList.js                    # Stock list with RFID/barcode search + status filters
  StockGallery.js                 # Browse gallery shares; customer-facing PublicStockGallery.js
  StockGalleryManager.js          # Admin: create/manage expiring stock gallery share links
  StockImport.js                  # Legacy Online Munim data import + batch seeding
  HUIDManager.js                  # BIS hallmark HUID registry with category management
  AISafetyPage.js                 # Read-only AI safety policy status + decision event log (admin)
  CustomerSegmentsPage.js         # Customer CRM segments + AI-proposed interaction actions
  ApiCredits.js                   # AI provider credit usage dashboard (admin only)
  BusinessInsights.js             # Owner analytics hub (/insights): data-health, stock-ageing,
                                  # duplicate-invoices, supplier-performance, cash-reconciliation,
                                  # global-search, audit-log (admin only)
  GoldInventory.js                # Gold inventory balance + transaction ledger
  GoldPurchase.js                 # Reconciliation periods + cash deposits + supplier purchases
  CommandCenter.js                # Admin command center
  DataManagement.js               # Data management utilities
  AdminControlPanel.js            # Admin control panel
  CashFlow.js                     # Cash flow entries + approval workflow
  LedgerView.js / MasterLedgerAnalytics.js  # Supplier ledger + analytics
  JewelleryEntry.js / JewelleryCard.js      # Jewellery entry form + card component
  SettlementForm.js               # Settlement create/edit
  SupplierMaster.js / SupplierReturnForm.js # Supplier management
  Dashboard.js / StaffDashboard.js / KarigarDashboard.js
  Module1Dashboard.js             # Hub dashboard variant
  Trash.js                        # Admin: soft-delete viewer + purge
  ParcelDelivery.js               # QR-code parcel delivery + token-based confirmation
  PaymentReminders.js             # Customer payment reminders
  NotificationCenter.js           # In-app notification feed
  ExportCenterPage.js             # CSV/PDF exports
  ReportsPage.js / StaffInvoiceReport.js
  UserManagement.js / SettingsPage.js
  PublicCashfreePayment.js        # Public Cashfree payment page (no auth required, token-gated)
  TrackOrder.js                   # Customer-facing order tracking
  PanicLock.js / PurgeModule.js / R2ImageManager.js
  Updates.js                      # In-app changelog — ALWAYS add entry on commit; NEVER mention IE1
  hubs/                           # 6 hub dashboards (Admin/Analytics/Finance/Operations/Order/System)
  orders/                         # Full order management (form, list, detail, templates, karigar view)
```

---

## Key Patterns

### Authentication & Session
- JWT in **httpOnly cookie** only — never localStorage, never Authorization header
- `withCredentials: true` on every axios call
- CSRF: every mutating request must include `X-Requested-With: XMLHttpRequest` header (set in `api.js` defaults)
- Logout must call `setLoggingOut(true)` before the POST to suppress 401-redirect during logout window
- WebAuthn (biometric): enrolled per-device, uses `device_lock_registered` localStorage flag
- Remember-Me: 30-day encrypted cookie (AES-256), stored in `remember_me_token` cookie

### IE1 Multi-Firm Mode

A second hidden firm running parallel data series (separate invoice numbers, orders, advances). Customers and suppliers are SHARED across firms.

**Activation flow:**
1. User triple-clicks the `v2.1 · NJ` badge at the bottom of the sidebar within 1 second
2. `SecondFirmModal` opens for passcode entry
3. Frontend SHA-256 hashes the input, compares to `process.env.REACT_APP_SECOND_FIRM_HASH`
4. On match: `setApiFirmId('IE1')` + `setApiFirmToken(FIRM_HASH)` — axios interceptor auto-includes both on every request
5. localStorage flag `_ie1` persists the active state across reloads

**Backend gate:** `IE1FirmAccessMiddleware` (in `server.py`) intercepts `?firm_id=IE1` requests. It
requires a matching `X-Firm-Token` header whenever `IE1_FIRM_HASH` is configured. Empty/unset
`IE1_FIRM_HASH` means IE1 is allowed without a token check (dev only — never leave it unset in prod).

**Data scoping:**
- **Firm-scoped** (have `firm_id` field): `invoices`, `orders`, `advances`, `customer_debits`, `cash_flow_entries`
- **Shared across firms** (no `firm_id`): `customers`, `suppliers`, `installment_plans`, `stock_items`, `gold_rates`, `notifications`
- For NJ queries include legacy docs without `firm_id`:
  ```python
  {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
  ```

**IMPORTANT — Cashfree payments are NJ-only.** The cashfree router explicitly rejects `firm_id=IE1` requests. Do not attempt to add IE1 Cashfree support.

**IMPORTANT — `CASHFREE_UI_ENABLED` is a build-time frontend switch (root `.env`, compose passes it as `REACT_APP_CASHFREE_ENABLED`).** With `false`, webpack dead-code-eliminates every Cashfree button from the bundle — the app builds fine but the feature is invisible (bit us 2026-09-23; strings missing from chunks was the tell). The AiSensy "Send on WhatsApp" button additionally requires `AISENSY_ENABLED=true` + `AISENSY_API_KEY` at runtime (backend returns 503 with guidance until configured; button hides itself via the `whatsapp_enabled` flag).

**Split collection (`SplitCollectionModal.js`, wired into `InvoiceCard.js` as the "Split Pay" button).** Record part payments (Cash/UPI/Card/Bank/Cheque, UTR mandatory for non-cash) on a finalized NJ invoice, then one Cashfree link is minted for exactly the server-reported remainder — shareable via WhatsApp (when AiSensy is on), native share, or copy-paste. Safety model: the link amount is ALWAYS the server's `balance_due` after the manual rows are recorded (never client arithmetic); per-row Idempotency-Keys persist across retries so the server's replay guard blocks any ambiguous double-record; recorded rows lock; link creation is blocked while any Cashfree request is pending; UPI/Card/Bank/Cheque rows require a reference; a leftover below ₹1 aborts with guidance (links can't be sub-₹1). The gateway payment itself reduces `balance_due` only after admin posts a settled, re-verified payment — over-funded links are refused at posting with a refund instruction.

**Advances are deliberately CROSS-FIRM (owner decision).** An advance may be used in either firm's billing. Customer-360 shows ALL of a customer's advances regardless of firm. Do NOT add `firm_id` filter to advance reads — it breaks the owner's workflow. (2026-09-24: the /advances LIST endpoint was made fully firm-agnostic for the same reason — a firm filter there made fresh advances invisible whenever the owner toggled NJ↔IE1 mode; cards carry an NJ/IE1 badge instead.)

**Advances are HARD-PURGED when fully consumed (owner decision 2026-09-24).** All consumption paths (`use` endpoint + both finalize-time allocations) `delete_one` the advance when `remaining_amount` hits 0 — no archive, no "Used" rows lingering. Safety net: `_restore_one_advance_in_session` recreates (or tops up) a purged advance with the original id if a consuming bill is later cancelled, so cancellation never breaks and money always returns. Never "re-add" an archive flow or block these deletes — the owner explicitly rejected archiving. A one-time migration purged 114 legacy zero-balance advances (full records in `advance_purge_log/purge-2026-09-24`). Admin-only permanent delete: `DELETE /advances/{id}/permanent` (audited; UI requires typing the remaining amount).

### Permission System (two layers)
```python
# Layer 1: Role-based (coarse)
@router.get("/endpoint")
async def fn(user = Depends(require_role([UserRole.ADMIN]))):
    ...

# Layer 2: Module-based (fine-grained)
# Named constants in dependencies.py — use these, not raw strings:
MODULE_POS = "pos"
MODULE_BILLING = "billing"
MODULE_INVENTORY_READ = "inventory_read"
MODULE_INVENTORY_WRITE = "inventory_write"
MODULE_STOCK_READ = "stock_read"
MODULE_STOCK_WRITE = "stock_write"
MODULE_STOCK_AUDIT = "stock_audit"
# ... 27+ total — see dependencies.py ALL_MODULE_IDS frozenset
```

### Data Safety Patterns

**Soft-delete (MANDATORY for financial records):**
```python
await db.invoices.update_one({"id": id}, {"$set": {
    "status": "Cancelled", "deleted_at": get_ist_now_isoformat(),
    "deleted_by": user.get("username")
}})
query["$or"] = [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]
```

**Audit logs (MANDATORY after every financial mutation):**
```python
await create_audit_log(action="finalize", resource_type="invoice",
    resource_id=invoice_id, user=current_user,
    details={"invoice_number": inv_num, "grand_total": total})
```

**Atomic money operations:**
```python
result = await db.advances.find_one_and_update(
    {"id": adv_id, "status": "Active", "remaining_amount": {"$gte": deduct}},
    {"$inc": {"remaining_amount": -deduct, "used_amount": deduct}},
    return_document=True
)
if not result: raise HTTPException(400, "Insufficient balance")
```

**Finalize endpoint pattern (rollback-safe):**
```python
lock = await db.invoices.find_one_and_update(
    {"id": id, "status": {"$nin": [InvoiceStatus.FINALIZED.value, "Finalizing"]}},
    {"$set": {"status": "Finalizing"}}, return_document=True)
if not lock: raise HTTPException(409, "Already being finalized — refresh.")
try:
    # ... counter increment, invoice number assign, stock mark, advance deduct, audit ...
    return result
except Exception:
    await db.invoices.update_one({"id": id}, {"$set": {"status": existing["status"]}})
    raise HTTPException(500, "Failed — invoice reset to Draft. Try again.")
```

### Cashfree Payments (NJ-only)

UPI/card payment link collection for finalized NJ invoices. Active Cashfree campaign: 2026-06-12 → 2026-08-31 (₹20L/month GTV cap, 40% UPI share requirement).

**Collections:** `cashfree_payment_requests`, `cashfree_payment_attempts`, `cashfree_webhook_events`, `cashfree_refunds`

**Flow:** Admin creates payment request → encrypted public token generated → customer opens `/pay/<token>` (no auth) → Cashfree order created → webhook updates attempt status → admin verifies + posts to cash flow.

**Critical rules:**
- NJ invoices only — IE1 rejected at router level
- One active slot per invoice at a time (lock enforced via `idx_cashfree_attempts_active_slot`)
- Webhook signature must be verified via `verify_webhook_signature()` before processing
- Terminal attempt states: `POSTED`, `FAILED`, `TERMINATED`, `EXPIRED`, `USER_DROPPED`
- Campaign GTV cap tracked per calendar month in `cashfree_payment_requests.campaign_month`

### RFID Stock System

**Hardware:**
- **Printer:** Zebra TH340 (RFID-capable thermal), connected via USB to VPS
- **Handheld:** SEUIC Android device with UHF RFID reader — runs the mobile tally app
- **EPC encoding:** `NAV-26-XXXXXXXX` → 48-bit hex EPC, barcode `NAV-26-XXXXXXXX`, barcode_short `26XXXXXXXX`
- **Label:** 103×36mm TSPL, dual-pad layout (barcode + RFID EPC write in one print job)

**Stock entry flow:** Fill batch form → server assigns barcodes → per-piece HUID capture → print RFID label → item goes to shelf.

**Tally flow (RFID inventory count):**
1. Admin creates a tally session (location or whole-shop) — eligibility snapshot frozen at creation
2. Handheld scans continuously via SEUIC SDK, batches EPCs to `POST /stock-tallies/{id}/scans`
3. Tally shows found/missing/unexpected in real time
4. Cannot complete tally with unresolved RFID exceptions (enforced server-side)
5. Append-only — scan batches idempotent via `idx_stock_tallies_creator_idempotency`

**Eligibility rule:** Non-deleted, non-invoiced, RFID-bound stock in `in_stock` or `reserved` status at the tally's recorded location.

### Stock Gallery

Customer-safe photo gallery. Admin creates a share with pricing profile + expiry → Fernet-encrypted token → customer opens `/gallery/<token>` (no auth required, optional PIN).

**Collections:** `stock_gallery_shares`
**Key constraints:**
- Max 200 items per share, max 1000 in preview
- Price modes: `hidden` | `live` | `locked`
- Share tokens are Fernet-encrypted — NOT plain UUIDs. Use `decrypt_public_token()` to read them.
- Images served via R2 presigned URLs (900s TTL) to avoid direct bucket exposure
- Share history retained 90 days, expired shares purged via TTL index

### HUID Manager

BIS hallmark HUID (Hallmark Unique Identification) registry. Tracks individual HUID codes issued to pieces, with category management and automatic slot synchronisation to stock items.

**Collection:** `huid_entries`
**Routes prefix:** `/api/huid-entries`
**Key fields:** `huid` (unique, partial filter on non-deleted), `purity`, `category`, `issue_date`
**Category sync:** When a HUID category is renamed/created, the router pushes the update to matching `stock_items.huid_category` via `update_many`.

### MongoDB Indexes — Key Notes

All indexes go through `safe_create_index()` which:
- Catches `OperationFailure` code 85 (`IndexOptionsConflict`) → drops and recreates
- Catches codes 86/68 (already exists same options) → silently skips

**Critical: `idx_invoices_number`** uses `partialFilterExpression` (NOT plain `sparse`):
```python
partialFilterExpression={
    "invoice_number": {"$type": "string"},
    "status": {"$ne": "Cancelled"},
}
```
Drafts must NOT store `invoice_number: null` — pop the field before insert.

### Mobile Navigation
- **BottomNavigation** (`md:hidden`): 5 tabs — Home / POS / Customers / Reports / Menu
- Menu tab dispatches `window.dispatchEvent(new CustomEvent('navrang:open-sidebar'))`
- **AppLayout** listens for that event and toggles `sidebarOpen` state
- IE1 indicator: amber dot + "IE1" label on Menu tab when IE1 active
- IE1 firm switch triggered by triple-clicking `v2.1 · NJ` version badge in sidebar only

### Timestamps
All timestamps: `get_ist_now_isoformat()` from `app/utils/datetime_utils.py` — IST (Asia/Kolkata). Never use `datetime.utcnow()` except in WebAuthn challenges (MongoDB TTL indexes require UTC).

### Caching
Redis cache via `cache_service.py`. Always invalidate `"ledger:*"` after any settlement/jewellery-entry mutation. Analytics/dashboard endpoints cached 60–300s. Firm-scoped endpoints MUST include `firm_id` in the cache key.

### PWA & Web Push
- Service worker: cache-first ONLY for immutable content-hashed build assets. NEVER caches HTML or API responses.
- Self-hosted VAPID push via `pywebpush`. No-op if VAPID keys unset.
- `NotificationsRuntime.js` polls `/notifications/feed` every 20s, plays WebAudio ting on new items.
- `UpdateGate.js` polls `/VERSION` every 60s; shows manual "Update" toast on new build — never auto-reloads.
- iOS: web push only works when PWA is installed to Home Screen.

---

## AI / RAG Assistant

Natural-language search + answer synthesis over live ERP data (admin-only, read-only).

**Credentials resolve DB-first via `app/services/ai_provider_service.effective_provider()`.** Saved
UI settings (`db.settings` key `ai_provider`) take precedence over env vars, so the owner can switch
provider/model without a redeploy. It returns `{'api_key', 'base_url', 'model', 'source', 'configured'}`
with a 30s in-process cache. Call `invalidate_ai_provider_cache()` after writing provider settings.

- **NEVER gate an AI feature on `Config.OPENAI_API_KEY` alone** — the key may be set only in the DB
  settings. Check the `configured` flag (or the effective provider) instead.
- The LLM call goes through **`client.chat.completions.create(...)`** (`_openai_text` in
  `rag_service.py`) because every OpenAI-compatible provider implements it. Do NOT switch to the
  `/responses` API — that is OpenAI-only and breaks alternate providers.
- `base_url` is normalised to an `/v1` root (`_normalize_base_url` handles bare hosts and full
  endpoint URLs).
- A scheduler job **`refresh_rag_index`** rebuilds the index (`rag_service.run_initial_index(force=True)`)
  **every 4 hours** so answers are grounded in current data instead of a stale snapshot.
- The answer prompt includes a live **`--- [SYSTEM TOTALS: exact live counts from the database] ---`**
  block (`_live_totals_block`) so count questions ("how many customers") answer from truth, not from
  the small retrieved sample.
- The `rag` router is OPTIONAL: `server.py` guards its import with `_RAG_AVAILABLE` and only includes
  it if the rag deps import cleanly. Do not make it a hard import.

---

## Business Insights (Owner Analytics)

`backend/app/routers/insights.py` (prefix `/api/insights`, admin-only, **read-only — never mutates
business data**) backs the `/insights` page `frontend/src/pages/BusinessInsights.js`.

| Endpoint | Purpose |
|---|---|
| `/api/insights/data-health` | consistency checks + orphan counts + AI index status |
| `/api/insights/stock-ageing` | age buckets (0-30 / 31-90 / 91-180 / 180+) for unsold stock |
| `/api/insights/duplicate-invoices` | possible double billing (same customer + amount + day) |
| `/api/insights/supplier-performance` | pending fine/cash + settlement activity per supplier |
| `/api/insights/cash-reconciliation` | collections by payment method vs recorded deposits |
| `/api/insights/global-search` | one box across customers, invoices and stock tags |
| `/api/insights/audit-log` | recent who-did-what activity |

The module also implements a `dead-stock` helper. Keep these endpoints strictly read-only and keep
`_NOT_DELETED` / firm scoping consistent when adding queries.

---

## Known Bug Classes — DO NOT REINTRODUCE

These are real production incidents/footguns. Each rule is a hard "do not" unless a reviewed change
explicitly supersedes it.

### 1. `get_ledger(request, current_user, firm_id)` contract
Defined in `app/routers/ledger.py`. It is a route handler reused as a function by other routers.
- **Internal callers MUST pass a real `Request` object as the first positional arg** (exports
  `exports.py` CSV/Excel, `purge.py` data-integrity, `reports.py`). `verify_firm_access()` and
  `request.client` are used inside; passing `None` breaks firm verification and audit IP logging.
- **Return type is unstable:** it returns a list of Pydantic `LedgerSummary` models on a cache MISS
  and plain `dict`s on a cache HIT (the fresh result is cached as `.dict()`). Consumers MUST handle
  both — use an `isinstance(item, dict)` branch (see `exports.py` / `purge.py` / `reports.py`).
  Never assume `.get()` or attribute access only.
- **Never annotate a FastAPI endpoint parameter as `Optional[Request]`** (e.g. `request: Optional[Request] = None`).
  FastAPI cannot treat `Request` as a body/query param and the app fails to boot. `Optional[Request]`
  is only acceptable on an internal *helper* function (e.g. `_audit_access_denied` in `dependencies.py`).
  Route handlers must declare `request: Request`.

### 2. `stock_items.invoice_id` carries TWO dialects
The column is an untyped string holding either:
- the invoice **UUID** (written by the finalize flow), or
- the human-readable **invoice number** (written by the admin "link existing invoice" and IE1-clear flows).

Any filter or lookup on `invoice_id` must accept **both**. Examples to copy:
- Stock list firm scoping (`stock.py` ~line 1301): builds `sold_refs` from both `id` and `invoice_number`.
- Nightly orphan checker (`find_sold_stock_orphans` in `scheduler/jobs.py`): builds `valid_invoice_ids`
  **and** `valid_invoice_numbers` sets, and skips items whose audit trail shows `ie1_bill_cleared`
  (IE1-cleared bills are legitimately deleted by design — stock stays sold).
Filtering on only one dialect makes sold items vanish or produces false orphan alarms.

### 3. Invoice status values are Capitalized enum values
`InvoiceStatus` (`models/billing.py`): `"Draft"`, `"Estimate"`, `"Finalized"`, `"Cancelled"`.
Queries, updates, status checks and UI filters must use these exact Capitalized strings (prefer
`InvoiceStatus.FINALIZED.value`). Never write `"draft"`, `"finalized"`, `"cancelled"` lowercase —
they silently fail every match. (`"Finalizing"` is a transient lock value used during finalize.)

### 4. AI credentials are DB-first (see AI / RAG section)
Never gate AI features on `Config.OPENAI_API_KEY` alone; use `effective_provider()`. Never replace
`chat.completions` with the OpenAI-only `/responses` API.

### 5. New routers must be registered twice
Import + `__all__` in `app/routers/__init__.py` AND `app.include_router(...)` in `server.py`.
Missing either is an `ImportError` at boot (the whole API goes down). Optional/dep-guarded routers
(e.g. `rag`) must follow the `server.py` guarded-import pattern.

---

## Trash / Soft-Delete Module

Admin-only `/trash` page at `frontend/src/pages/Trash.js`, backed by `backend/app/routers/purge.py`.

**Collections in the trash system** (`ALLOWED_TRASH_COLLECTIONS`):
`invoices`, `users`, `customers`, `suppliers`, `orders`, `cash_flow_entries`, `order_templates`, `supplier_returns`

**Firm-scoped in trash view:** `invoices`, `orders`, `cash_flow_entries`. Others are tenant-global.

**Empty-trash flow:** `DELETE /trash/empty?firm_id=NJ` permanently removes all soft-deleted records in scope. Writes an `empty_trash` audit log entry with deletion counts. Admin role required.

---

## Delivery / Parcel Cleanup Safety

**Both cleanup paths must filter on:**
```python
{
    "delivery_status": "delivered",
    "delivered_at": {"$lte": cutoff_72hr_ago},
    "delivery_token": {"$ne": None},
    "is_manual_delivery": True,   # CRITICAL
}
```
`is_manual_delivery: True` is set ONLY on lightweight stubs created via `POST /delivery/settlements` and `POST /delivery/supplier-returns`. Real settlement/supplier_return records have `delivery_token` set when their PDF is downloaded but lack `is_manual_delivery`. Removing this filter would permanently delete live financial records.

---

## Environment Variables

**Backend** (`backend/.env`):
```
# Core
MONGO_URL=...
DB_NAME=navratna_production
JWT_SECRET_KEY=...
CORS_ORIGINS=...

# Cloudflare R2
R2_BUCKET=...
R2_ACCOUNT_ID=...
R2_ACCESS_KEY=...
R2_SECRET_KEY=...
R2_PUBLIC_URL=...

# IE1 second firm
IE1_FIRM_HASH=<raw SHA-256 hex>   # If empty/unset, IE1 allowed without token check (dev only)

# Web Push (VAPID) — reuse gattuwala keypair on same VPS
VAPID_PUBLIC_KEY=...
VAPID_PRIVATE_KEY=...
VAPID_SUBJECT=mailto:...

# Delivery
DELIVERY_BASE_URL=https://nj.zexus.co

# Cashfree (NJ only)
CASHFREE_CLIENT_ID=...
CASHFREE_CLIENT_SECRET=...
CASHFREE_WEBHOOK_SECRET=...
CASHFREE_ENV=PROD   # or TEST
CASHFREE_UI_ENABLED=true   # MUST be true for Cashfree buttons to exist in the frontend build.
                           # false triggers webpack dead-code elimination: ALL Cashfree UI
                           # (panel button, finalize prompt) silently vanishes from the bundle.
                           # REACT_APP_CASHFREE_ENABLED is injected from this var at build time.

# AiSensy WhatsApp (payment link delivery, NJ invoices). Full setup guide in backend/.env.example.
AISENSY_ENABLED=true          # flip on only AFTER the API key below is set
AISENSY_API_KEY=...           # from AiSensy dashboard > Manage > API Key
AISENSY_PAYMENT_LINK_CAMPAIGN=navrang_invoice_payment_link   # name of the Live API campaign
# Template param order used by the ERP: [payment link, invoice number, amount].
# Template wording that matches: "Navrang Jewellers: Pay {{1}} for invoice {{2}} securely here: {{3}}"
AISENSY_SENDER_NAME=Navrang Jewellers

# Stock Gallery encryption (Fernet key)
GALLERY_ENCRYPTION_KEY=...   # base64 Fernet key

# AI / OpenAI-compatible
OPENAI_API_KEY=...
OPENAI_BASE_URL=...
OPENAI_COMPATIBLE_BASE_URL_ENABLED=true
OPENAI_RAG_FAST_MODEL=...    # default gpt-5.5
OPENAI_RAG_MODEL=...
RAG_ENABLED=true             # compose default true

# API Credits tracker
API_CREDITS_BASE_URL=...   # provider root for usage polling

# Optional
REDIS_URL=...
SENTRY_DSN=...
```

**Frontend** (`frontend/.env` / build args):
```
REACT_APP_BACKEND_URL=https://api.nj.zexus.co
REACT_APP_SECOND_FIRM_HASH=<same hex as IE1_FIRM_HASH>
REACT_APP_PANIC_CODE=NAVRANG2026
REACT_APP_CASHFREE_ENABLED=<injected from CASHFREE_UI_ENABLED at build time>
```

**Never print, log, commit, or echo secret values.** Refer to keys by name only.

---

## Production Notes

- **MongoDB**: Replica set `rs0` on Oracle VPS — transactions available
- **WebAuthn TTL**: 10 minutes for challenge expiry
- **Remember-Me**: 30-day encrypted cookie (`remember_me_token`), AES-256. Access token itself stays 8h (JWT 480min default); the 30-day cookie enables auto-login, it does not extend the JWT.
- **Backup**: Nightly at 20:30 UTC via root crontab (`backup_mongo.sh`, no `--oplog` with `--db`), uploads to R2, writes `/var/backups/navrang/last_backup.json`, Telegram alert on failure, snapshot collector cron every 5 min. Restore drill passed Sep 16 (29,490 docs, 0 failures). Status visible at `/system-ops`. **VERIFIED WORKING Sep 20, 2026.**
- **CSRF middleware**: Fires on POST/PUT/PATCH/DELETE when `access_token` cookie is present. Exempt paths: `/api/auth/login`, `/api/auth/webauthn` (Cashfree webhook and delivery are public paths handled by the auth middleware allowlist instead)
- **Barcode format**: `NAV-26-XXXXXXXX` (8-digit padded sequential per year); `barcode_short` = `26XXXXXXXX`
- **Invoice series**: NJ: `NJ/1/INV/XXXX` (4-digit padded). IE1: `IE1/XXXX`. Counter in `counters` collection per firm.
- **CORS order CRITICAL**: `CORSMiddleware` MUST be the LAST `add_middleware` call (outermost layer). Early-return 403s from IE1/CSRF middleware need CORS headers to reach the browser.
- **Docker image parity CRITICAL**: `backend`, `scheduler` and `radhika-rates` all run the single
  image `navrang-backend` (see `docker-compose.yml`). Any backend code change must be followed by
  `docker compose up -d` so the two worker containers are recreated with the new image, otherwise
  the API and its background jobs run different code.
- **Gunicorn**: 4 Uvicorn workers. Consequence: the in-memory `SimpleRateLimitMiddleware` is per-worker (4× its nominal limit) and the token blacklist Redis fallback is per-worker. The `slowapi` Limiter is wired in `server.py` but has NO `@limiter.limit` decorators anywhere — endpoint-level rate limits documented in docstrings (e.g. verify-firm "3/minute") are NOT actually enforced (known gap, Sep 21 review).
- **Jinja invoice templates render with autoescape OFF** (`Environment(loader=...)` at billing.py ~line 5660). Until fixed, treat all invoice-template user fields as untrusted HTML (known gap, Sep 21 review).

---

## Changelog Convention (MANDATORY)

After every commit, add entries to `frontend/src/pages/Updates.js` → `UPDATES` array:
```js
{ type: 'feat'|'fix'|'infra', title: '...', desc: '...plain language for shop owner...', commit: 'abc1234' }
```
**Important:** Do NOT mention IE1 / second firm / firm switching in any user-facing changelog entry.

---

## Current Module Status

### ✅ Production-Ready
- **POS / Billing** — 3-step, GST, addons, advance, multi-payment, B2B/IGST, IE1 tax-free mode
- **Cashfree Payments** — UPI/card payment links for NJ finalized invoices (campaign live until 2026-08-31)
- **Invoices** — search, filter, print HTML, cert, edit, admin swap/reset, Missing HUID compliance filter (NJ-only)
- **Pending Bills** — estimates queue, reorderable, finalize
- **Advance Money** — atomic double-spend protection, receipt PDF
- **Customer 360** — invoices, advances, debits, installments tabs
- **Customers, Debits, Installments** — PII-masked for non-admin, audit-logged
- **Jewellery Entry, Settlements, Ledger, Supplier Returns** — audit trail, cache invalidation
- **Orders** — full pipeline: form, list, detail, templates, karigar view, reports, clone
- **Gold Rates, Cash Flow, Approvals, Notifications, Reminders**
- **Delivery / Parcel Tracking** — QR code, token-based, hourly auto-cleanup of stubs only
- **User Management** — 27+ modules, biometric, Remember-Me, session management
- **Reports, Export Center** — CSV/PDF, streaming for large datasets
- **WebAuthn / Device Lock** — Google Pay-style biometric, per-device enrollment
- **Panic Mode** (`/v` secret URL) — passcode `NAVRANG2026`
- **Trash / Soft-Delete Viewer** — admin-only, 8 collections, audit-logged
- **IE1 Multi-Firm** — full firm isolation for invoices/orders/advances, shared customers
- **Stock Module** — entry (single + batch), list, RFID label printing (TH340), HUID capture
- **RFID Stock Tally** — continuous UHF scan via SEUIC handheld, append-only sessions
- **Stock Gallery** — expiring share links, pricing profiles, PIN-protected, Fernet-encrypted tokens
- **Stock Import** — Online Munim legacy data import + batch seeding workflow
- **HUID Manager** — BIS hallmark HUID registry with category management
- **Customer CRM Segments** — staff interaction log, AI-proposed actions with safety review, customer segmentation
- **AI Safety Service** — deterministic policy ledger that evaluates + records every assisted ERP action; read-only status/events via `/api/ai-safety`
- **AI / RAG Assistant** — DB-first provider resolution, 4-hourly index refresh, live system totals
- **API Credits** — AI provider credit usage tracker (admin only)
- **Business Insights** — read-only owner analytics (`/insights`)
- **System Ops** — real server/backup telemetry for admins (`/api/system-ops`)
- **Challans** — CGST Rule 55 delivery challans with delivery token + QR
- **Gold Inventory** — balance tracking, transaction ledger
- **Gold Purchase / Reconciliation** — period reconciliation, cash deposits, supplier purchases

### 🔨 In Progress / Pending
1. **Barcode Scan → POS** — Zebra ZD220 label printing, scan-to-add-item in billing
2. **Old Gold Exchange** — hallmark testing, exchange value calculation
3. **Online Munim Migration** — import script done; actual data migration from 10kg live stock pending
4. **Backup cron** — not yet enabled; critical before full stock handover (see `BACKUP_NOTE.md`)
5. **Permission coverage audit** — some coarse role-only APIs still need action capabilities

---

## Open Decisions (Owner Choice — NOT Auto-Applied)

| Issue | Recommended Fix | Impact |
|---|---|---|
| ~~Backup cron not running~~ | ✅ RESOLVED Sep 2026 — nightly 20:30 UTC cron live, R2 upload, Telegram alerts, restore drill passed | — |
| ~~Cashfree campaign ends 2026-08-31~~ | Renegotiate or switch to standard rates | Current cashback/discount terms expired; confirm active terms |
| Hub dashboards visible to staff with module flags | Change to admin-only | Staff using `/finance/hub-dashboard` would lose access |
| Audit log collection not write-protected at DB level | Create MongoDB write-only user for `audit_logs` | Requires DBA action on Oracle VPS |
| Stock gallery encryption key not in `.env.example` | Document GALLERY_ENCRYPTION_KEY generation | New deploys will fail without it |
| Invoice-template XSS (autoescape off) — Sep 21 review #1 | Add `autoescape=True` to Jinja env in billing.py | Staff-session script execution via invoice text fields |
| Rate limits not enforced (no @limiter.limit) — Sep 21 review #2 | Add decorators on login/verify-firm/webauthn + SlowAPIMiddleware | Password & IE1 passcode brute force |
| Approvals not transactional — Sep 21 review #4 | Wrap insert + approval flip in with_transaction | Stuck approved-no-settlement states |
| Scheduler containers have no healthcheck — Sep 21 review #6 | Lock-age heartbeat + alert | Silent job outages (recurred once via Redis password) |
| 0.875 (21K) multiplier duplicated 5+ places — Sep 21 review #7 | Central purity-rate helper | Cross-module price drift |
| Invoice INV/0044 grand_total float dust (185118.72164) | One-time scrub + shared money path in cashfree | Book precision |
| 12 pending Dependabot PRs | Review + merge batch after tests | Security patches accumulating |
| Known dirty-data orphan: sold-stock tag 14153 | Heal after owner decision (see VERIFIED_ISSUES_REPORT.md) | Book consistency |

---

## Sep 21, 2026 Architecture Review — Key Findings

Full report in session panel. Ranked problems (do NOT fix without owner approval):

1. **CRITICAL — Invoice HTML XSS**: Jinja `Environment()` at `billing.py:5660` has no autoescape; only 1 of 58 template interpolations is escaped. One-line fix.
2. **CRITICAL — Rate limiting decorative**: slowapi Limiter configured but zero `@limiter.limit` decorators; SimpleRateLimitMiddleware is per-worker ×4. Login and verify-firm brute-forceable.
3. **CRITICAL — No staging**: deploys go straight to production; Aug 28 incident (documented in docker-compose.yml) nearly destroyed the data volume during a rebuild.
4. **HIGH — Approvals race**: `approve_entry` flips to approved BEFORE inserting the settlement outside any transaction; manual rollback can fail (approvals.py:269, :457).
5. **HIGH — God files**: billing.py 5,818 lines with no service layer; extract incrementally behind existing tests.
6. **HIGH — Scheduler SPOF**: no healthcheck on scheduler/radhika-rates containers; Redis-unavailable jobs skip silently.
7. **HIGH — 0.875 21K multiplier** hand-copied in POSNew.js:741, stockToPosItem.js:73, orders.py:206, gold_rates.py:733, gold_rate.py:173, stock_gallery_pricing.py:49.
8. **MEDIUM — Float money + dirty INV/0044**; cashfree still has independent rounding paths.

Verified-healthy as of Sep 21: backups, transactions on all major money paths, session enforcement, IE1 server-side verification, delivery XSS fix, print-bridge pull model, all 6 containers healthy.

---

## Business Context

- **Owner**: Vraj Anandpara — merchant, not a coder. Explanations in plain business-owner terms.
- **Devices**: iMac (admin), MacBook, 5-6 Android phones (staff PWA), iPad, SEUIC Android RFID handheld
- **Printers**: Zebra ZD220 (81mm×12mm labels), Zebra TH340 (103mm×36mm RFID labels, USB)
- **Invoice series**: `NJ/1/INV/XXXXXX` (NJ) and `IE1/XXXX` (IE1)
- **Key fears**: Stock theft, billing errors, data loss, IT raid (Panic Mode covers the last)
- **Payment types**: Cash, UPI, Card, Bank Transfer, Old Gold Exchange, Advance adjustment, Cashfree payment link

---

## Known Gotchas (Past Pain Points — Don't Re-Trigger)

1. **`inv.items` in Jinja templates** — never use; resolves to Python `dict.items()` method. Use `inv.line_items`.
2. **Sparse index alone doesn't skip null in MongoDB 8** — must use `partialFilterExpression`.
3. **CORS middleware ordering** — must be added LAST (outermost) for early-return 403s to carry CORS headers.
4. **Drafts must NOT store `invoice_number: null`** — pop the field before insert; partial filter excludes absent fields.
5. **Finalize lock must use `$nin: [Finalized, Finalizing]`** — `$ne: Finalized` lets stuck `Finalizing` records re-increment the counter.
6. **Installments are NOT firm-scoped at query level** — model carries `firm_id` for create-source tracking only.
7. **Advances are deliberately cross-firm** — do NOT add `firm_id` filter to advance reads or deductions.
8. **Delivery cleanup needs `is_manual_delivery: True`** — without it, real settlement/return records get deleted.
9. **`safe_create_index` swallows IndexOptionsConflict** — when changing index options, prefer explicit `drop_index` first.
10. **eslint-disable comments referencing unknown rules break the build** — only use configured rule names.
11. **JSX `&&` short-circuits return a single child** — wrap two siblings in a fragment or it won't compile.
12. **Cashfree is NJ-only** — the router rejects `firm_id=IE1` at the top-level guard. Don't attempt IE1 Cashfree.
13. **Stock gallery share tokens are Fernet-encrypted** — NOT plain UUIDs. Always use `decrypt_public_token()`. Direct DB lookups by token require hashing first (`token_hash` field).
14. **RFID tally eligibility is frozen at creation** — the snapshot is taken when the tally session is created, not at scan time. Adding new stock mid-tally doesn't change the expected set.
15. **Cashfree webhook path is CSRF-exempt** — `/api/cashfree/webhook` must stay in the CSRF middleware exemptions list or Cashfree callbacks will 403.
16. **HUID unique index uses partialFilterExpression on `deleted_at: None`** — a deleted HUID can be re-registered for a new piece; don't change this to a plain unique index.
17. **`safe_create_index` has a critical-failure path** — `critical_index_failures` list is checked after all indexes; startup raises `RuntimeError` if any critical index failed. Non-critical failures are warnings only.
18. **AI Safety service gates all assisted ERP proposals** — `evaluate_assisted_action()` must be called before any AI-generated mutation. It returns `blocked` for sensitive operations (financial writes, bulk deletes, firm switching). The service has no autonomous agent; it is a deterministic policy ledger only.
19. **Customer CRM does NOT duplicate ERP data** — `customer_crm` router only records staff interactions and reviewable AI proposals. Customer, invoice, order, payment, and stock records stay in their own collections as the source of truth. Never write financial data into CRM collections.

<!-- code-review-graph MCP tools -->
## MCP Tools: code-review-graph

**IMPORTANT: This project has a knowledge graph. ALWAYS use the
code-review-graph MCP tools BEFORE using Grep/Glob/Read to explore
the codebase.** The graph is faster, cheaper (fewer tokens), and gives
you structural context (callers, dependents, test coverage) that file
scanning cannot.

### When to use graph tools FIRST

- **Exploring code**: `semantic_search_nodes_tool` or `query_graph_tool` instead of Grep
- **Understanding impact**: `get_impact_radius_tool` instead of manually tracing imports
- **Code review**: `detect_changes_tool` + `get_review_context_tool` instead of reading entire files
- **Finding relationships**: `query_graph_tool` with callers_of/callees_of/imports_of/tests_for
- **Architecture questions**: `get_architecture_overview_tool` + `list_communities_tool`

Fall back to Grep/Glob/Read **only** when the graph doesn't cover what you need.

### Key Tools

| Tool | Use when |
| ------ | ---------- |
| `detect_changes_tool` | Reviewing code changes — gives risk-scored analysis |
| `get_review_context_tool` | Need source snippets for review — token-efficient |
| `get_impact_radius_tool` | Understanding blast radius of a change |
| `get_affected_flows_tool` | Finding which execution paths are impacted |
| `query_graph_tool` | Tracing callers, callees, imports, tests, dependencies |
| `semantic_search_nodes_tool` | Finding functions/classes by name or keyword |
| `get_architecture_overview_tool` | Understanding high-level codebase structure |
| `refactor_tool` | Planning renames, finding dead code |

### Workflow

1. The graph auto-updates on file changes (via hooks).
2. Use `detect_changes_tool` for code review.
3. Use `get_affected_flows_tool` to understand impact.
4. Use `query_graph_tool` pattern="tests_for" to check coverage.