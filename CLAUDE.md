# CLAUDE.md

Guidance for Claude Code, Codex, Jcode and any other AI agent working in this repository.

Last rewritten **2026-09-29** against commit `f9e02bb2`, from a fresh read of the code,
the git history and the live server. It had drifted: whole feature areas shipped after the
previous version (tags and label printing, market rates, home-screen widgets, orders,
Copper Core, stock sets) were missing, and several facts were wrong.

**Current live snapshot (2026-10-07):**

- Public frontend `/VERSION` is `1943d20` (`https://nj.zexus.co/VERSION`). Origin `e95e784a` (IE1 melting) is **not live** until `deploy.sh`. What’s New shows the git timeline newest-first; old v1.x cards sit below. Confirm live with `/VERSION`, not git push.
- Public API health is `ok` / scheduler `healthy` (`https://api.nj.zexus.co/health`).
- Latest gun work is `8ec2ff49` (`fix(android): show product image on locate, raise batch tally to 5000`). After any gun commit: install the APK, then point this snapshot and What’s New at that commit. Confirm live site with `/VERSION`, not git push.
- The handheld is a **SEUIC CRUISE2 / UTouch2**, package `com.navrang.rfidscanner.debug`, source `android/utouch2-scanner/`.
- The gun does **not** add stock. Home is verify, batch verify, name location, tally, find tag, diagnostics.
- Tally does **not** auto-create a whole-shop snapshot on open. Resume an active tally or tap Start new daily tally.
- Find My must search one tag/HUID/name. Do not load the whole tagged catalog into LinearLayouts.
- Find My locate is RSSI beep only. No maps, no compass, no last-box name on screen. Copy is stacked-box: COLD = next stack, HOT = open this box.
- OEM UHF lives in `/system/framework/uhf.jar`. `UHFService.close()` and `registerReadTags()` are **void**, not boolean. `app/libs/uhf.jar` is a compile-only stub. Never inline `PARAMETER_*` ints; keep them runtime fields so the device library supplies IDs.
- Vendor ZIP is not in git. Stub sources are `android/utouch2-scanner/app/libs/seuic-stub/`. Rebuild `uhf.jar` from those sources before assemble.
- Production VPS: `ubuntu@140.245.215.236` or Tailscale `ubuntu@vraj-network.tailb9491f.ts.net`, key `~/Downloads/ssh-key-2026-03-22.key`, repo `~/navrang`. CI does **not** deploy. Confirm live with `/VERSION`, not git push.
- Supplier tag photos are optional, 0–2 (front plus back). First photo stays on `supplier_tag_image_url`; extras in `supplier_tag_image_urls`. Rotate and Retake work on jewellery and tag photos. Retake deletes the old upload.
- **Firm visibility:** NJ sees NJ only. **Invoices and advances are strict both ways**: IE1 never shows an NJ bill and cannot open one by UUID. Debits, orders, settlements, challans, ledger, jewellery and analytics use `firm_scope_filter`, where IE1 is the owner-wide view and includes NJ rows; every such mixed list labels each row `NJ`/`IE1`. Mutations stay firm-locked, with **one exception**: an admin in IE1 may write the supplier books across firms. `firm_document_guard(..., allow_admin_cross_firm=True)` is set on exactly three routers — `settlements.py`, `jewellery.py`, `supplier_returns.py`. Each such write logs `CROSS-FIRM WRITE` and carries a `cross_firm_write` block in its audit details. Invoices and advances stay strict both ways. `firm_scope_filter` in `app/dependencies.py` is the one predicate to reuse.
- **Firm switch security:** `/auth/verify-firm` is rate-limited (3/min per IP) and locks that user for 15 minutes after 5 wrong codes. The counter lives in Mongo (`firm_failures`) so all workers share it. The passcode hash never reaches the browser; only an 8-hour signed firm token does.
- **Cross-firm writes:** `firm_document_guard(collection, id_param)` in `app/dependencies.py` is a one-line FastAPI dependency that 404s when a write targets the other firm's document. Wired into settlements, approvals, cash flow, supplier returns, reminders, orders (via `_scoped_order_or_404`) and jewellery deletes. Reuse it on any new by-id mutation.
- **Firm-labelled rows:** `FirmBadge` (`frontend/src/components/FirmBadge.js`) renders the NJ/IE1 chip only in IE1 mode. Activity, delivery, notifications, insights search and duplicate invoices now include `firm_id`.
- **IE1 melting** lives at `/ie1/melting`, admin only, sidebar entry only while IE1 is active. `POST /stock/{tag}/melt` marks the tag `melted` (it then disappears from Stock Items, like a sale), moves its HUIDs to the HUID Manager with an `Auto-added from IE1 melt` note, and clears them off the piece. `POST /stock/{tag}/unmelt` undoes it and pulls the HUIDs back. The HUID note is hidden in NJ mode. Stock list hides `melted` unless `status=melted` is asked for.

**Read these three together:**

| File | What it is |
|---|---|
| [`MASTER.md`](MASTER.md) | The single list of unresolved work. Start here. |
| `CLAUDE.md` (this file) | How the app is built, how to change it safely, what exists |
| [`BUSINESS_RULES.md`](BUSINESS_RULES.md) | The domain rules encoded in code, with `file:line` citations, plus the open contradictions |
| [`docs/TESTING.md`](docs/TESTING.md) | How to run the suites, the measured baseline, the known failures |

## Communication Style

Normal mode. Caveman compression is OFF for this project. The owner is a merchant, not a
coder: give plain-English explanations, state uncertainties honestly, and never pad.

---

## ⚠️ PRODUCTION SAFETY — READ BEFORE EVERY CHANGE

**This app is LIVE and holds real gold stock and real customer money.** The owner quotes
roughly ₹20 crore of value, and there is **no staging environment**. Every push is a
production change.

### Before making ANY code change

1. **Understand the blast radius.** Ask: "what is the worst thing that happens if this is
   wrong?" Financial mutations (invoices, advances, settlements) are real-world irreversible
   even when soft-deleted in the database.
2. **Never drop, overwrite or unset financial fields.** Treat `invoice_number`,
   `grand_total`, `balance_due`, `advance_breakdown` and `payments` as sacred. Append or
   correct, never clear.
3. **Validate Python syntax before you claim done:**
   `python3 -c "import ast; ast.parse(open('backend/app/routers/FILE.py').read()); print('ok')"`
4. **Validate JS brace balance before you claim done:**
   `node -e "const c=require('fs').readFileSync('frontend/src/path.js','utf8'); const o=(c.match(/\{/g)||[]).length,cl=(c.match(/\}/g)||[]).length; console.log(Math.abs(o-cl)<=5?'ok':o+'/'+cl);"`
5. **Run the suites** (they are fast: ~7.5s backend, ~3s frontend). See `docs/TESTING.md`.
   The backend and frontend suites are green as of 2026-10-27 (backend: 1503 passed, 16 skipped; frontend: all suites pass). Add zero new failures.
6. **Spawn review agents before deploying multi-file changes.** Check for off-by-one errors in
   financial maths, missing rollbacks on database mutations, unhandled exceptions that could
   corrupt state, JSX nesting errors, and missing dependency-array entries.

### Deploy checklist (run mentally before every deploy)

- [ ] Does this touch financial records? If yes, is there a rollback path?
- [ ] Does every new MongoDB query carry the correct `deleted_at` / `firm_id` filter?
- [ ] Could a new index fail on existing data and block startup?
- [ ] If a cleanup or delete job changed, could it delete live data? (see §Delivery cleanup)
- [ ] Was `ast.parse` run on every modified `.py`?
- [ ] Was brace balance checked on every modified `.js`?
- [ ] If it spans backend and frontend, did review agents check the integration points?
- [ ] If a new router was added, is it exported in `app/routers/__init__.py` **and** included
      in `server.py`? (missing either is a boot failure)
- [ ] If backend code changed, will `scheduler` and `radhika-rates` be recreated too?
      They share the `navrang-backend` image. `deploy.sh` handles this.

### Data-loss red flags — NEVER without explicit owner confirmation

- `delete_many` with a broad filter, especially on `settlements` or `supplier_returns`
  without both `delivery_token` **and** `is_manual_delivery: True` guards
- Removing `deleted_at` filters from queries (exposes soft-deleted records)
- Changing unique index options on `invoices.invoice_number` (breaks finalization for all firms)
- Resetting counter collections (duplicates invoice numbers)
- `update_many` with `$unset` on financial fields
- Removing `is_manual_delivery: True` from delivery cleanup. Real settlement and return
  records also carry a `delivery_token` after their PDF is downloaded; only
  `is_manual_delivery` separates lightweight stubs from live records
- **`docker compose down -v`**, or deleting the `mongodb-data` volume. This is how you lose
  the business. There is no scenario where it is the right move.

---

## ⚠️ DEPLOYMENT — one command

```bash
ssh -i ~/Downloads/ssh-key-2026-03-22.key ubuntu@vraj-network.tailb9491f.ts.net
cd ~/navrang && bash deploy.sh
```

`deploy.sh` lives in this repo. It is deliberately conservative and **aborts** on anything
ambiguous rather than "fixing" it:

| Flag | Does |
|---|---|
| *(none)* | Preflight → tag rollback point → pull → build → switch → verify |
| `--dry-run` | Prints every command, changes nothing |
| `--verify-only` | Re-runs the post-deploy health checks |
| `--rollback` | Re-tags the previous images and recreates. **No rebuild** |
| `--allow-dirty-version-file` | Discards only `frontend/public/VERSION`, then proceeds |

It refuses to run when: tracked working-tree changes exist, the branch has diverged from
`origin/main`, the host has under 500 MB available, or MongoDB or Redis is unhealthy.
The full reasoning, including the incident that shaped each rule, is in
[`docs/DEPLOYMENT_RUNBOOK.md`](docs/DEPLOYMENT_RUNBOOK.md).

### The five things that make deploys dangerous here

1. **Never build both services with `--no-cache` at once.** The Aug 28 incident: that starved
   the host of memory, mongod's healthcheck could not spawn, and the recovery attempt
   destroyed the data volume. Build one service at a time.
2. **`restart` is not `recreate`.** `docker compose restart backend` keeps running the old
   image ID. Only `up -d` recreates against a new image. This is exactly how the scheduler
   once crash-looped on an `ImportError` while the API served new code.
3. **`backend`, `scheduler` and `radhika-rates` share one image.** A subset
   `docker compose up -d backend` leaves the workers on the previous build.
4. **Export `GIT_SHA` before building the frontend**, or the served `/VERSION` is a build
   timestamp and "which commit is live?" becomes unanswerable. `deploy.sh` does this.
5. **The scheduler cannot release its own Redis lock on SIGTERM.** It holds
   `scheduler:global_lock` for up to 60 s, so a forced recreate makes it exit and
   `restart: always` loops it until the TTL expires. `deploy.sh` stops the workers and clears
   the lock *while nothing can contend*.

`deploy.sh --rollback` is the fastest way out of a bad deploy. Tagged images
(`navrang-backend:deploy-YYYYMMDD-HHMM`) capture any historical point.

### Verification commands (run even if the script passed)

```bash
cd ~/navrang
docker compose ps
docker inspect -f '{{.State.Health.Status}}' nj-backend nj-frontend nj-mongodb nj-redis
curl -s http://127.0.0.1:8000/health
curl -s https://api.nj.zexus.co/health
curl -s http://127.0.0.1:3000/VERSION; echo      # must equal git rev-parse --short HEAD
docker logs nj-scheduler --tail=50 2>&1 | grep -E "Scheduler started|lock not acquired"
docker inspect -f 'restarts={{.RestartCount}}' nj-scheduler nj-radhika-rates
```

`scheduler` and `radhika-rates` have **no healthcheck**, so `docker compose ps` cannot tell
you they are broken. Judge them by logs and restart count.

`/health` may legitimately report `"scheduler": "unknown"` for up to about 15 minutes after a
restart, because heartbeats only exist once jobs run. `"stale"` is never acceptable.

**VPS SSH:** `ubuntu@vraj-network.tailb9491f.ts.net` (also reachable as `140.245.215.236`).
**MongoDB container:** `nj-mongodb`. **Database name:** `navratna_production`.

---

## Project Overview

**Navrang Jewellers ERP** — full-stack jewellery business management system.
Owner: Vraj Anandpara, a merchant rather than a coder. 5–6 staff on a mobile PWA plus
iMac, iPad and a SEUIC Android RFID handheld.

**Stack:** FastAPI (Python 3.11) + React 19 (CRA/CRACO) + MongoDB 8 (single-node replica set
`rs0`) + Redis + Cloudflare R2 + Docker Compose on an Oracle Cloud Ubuntu VPS, behind a host
nginx. Roughly 57 routers and 511 API operations, 79 frontend pages, 27 services,
72 backend test files and 29 frontend test files.

**Two firms:** NJ (Navrang Jewellers, primary, GST-registered) and IE1 (a hidden second firm).
Customers and suppliers are shared across both.

The host also runs unrelated stacks (`gattuwala-*`, `yugm-*`, `navrang1-*`, `auraportal-*`,
`strixlab-*`). Never touch them.

---

## Development Commands

### Local backend (from `backend/`)
```bash
python server.py                          # API on :8000
python -m app.scheduler.worker            # Background jobs
../.venv311/bin/python -m pytest -q       # Full suite, ~7.5s, no DB or Docker needed
```

### Local frontend (from `frontend/`)
```bash
npm start                                 # Dev server on :3000
npm run build                             # Production build
CI=true REACT_APP_BACKEND_URL=http://localhost:8000 npx craco test --watchAll=false --ci
```

`REACT_APP_BACKEND_URL` is **mandatory** for frontend tests; without it two extra suites
hard-fail at import. Details and the measured baseline: [`docs/TESTING.md`](docs/TESTING.md).

### Watch logs
```bash
docker compose logs -f backend
docker compose logs --tail=150 backend
```

### Validate before you claim done
```bash
python3 -c "import ast; ast.parse(open('backend/app/routers/FILENAME.py').read()); print('ok')"
node -e "const c=require('fs').readFileSync('frontend/src/path.js','utf8'); const o=(c.match(/\{/g)||[]).length,cl=(c.match(/\}/g)||[]).length; console.log(Math.abs(o-cl)<=5?'ok':o+'/'+cl);"
```

---

## Architecture

```
Request ─ CORS ─ security-headers ─ CSRF ─ IE1 firm gate ─ Authentication ─ RequestID
        ─ SimpleRateLimit ─ SlowAPI ─ GZip ─ Router (FastAPI dependencies)
```
Starlette wraps middleware inside-out: **the last `add_middleware` call is the outermost
layer.** Note that the comment above `add_middleware` in `server.py` claims CORS is
outermost, but `add_security_headers` (`@app.middleware("http")`, registered later) actually
wraps it. Do not "fix" one without checking the other.

### Backend (`backend/`)

```
server.py                      # Assembly: middleware, exception handlers, router includes, startup
app/
  config/__init__.py           # Config class + validate(); ai_config.py; seller.py
  database.py                  # Motor client, create_database_indexes(), init_default_users()
  dependencies.py              # Auth + authorization dependencies; ALL_MODULE_IDS
  permissions.py               # Permission catalog + resolution
  middleware/                  # auth_middleware.py, request_id.py
  models/                      # Pydantic schemas (validation only, no ORM)
  routers/                     # HTTP layer, 57 modules
  services/                    # Business logic
  scheduler/                   # worker.py, radhika_worker.py, jobs.py, heartbeat.py
  utils/                       # security, audit, transactions, money_utils, push, notify, datetime_utils
  templates/invoices/          # v1_editorial.html (NJ), v1_ie1.html (IE1)
```

**There is no ORM and no repository layer.** Routers import `from app import database` and
query `database.db.<collection>` directly. Models are Pydantic validation only. Documents
carry a `uuid4` string `id`.

**New routers must be registered in TWO places**, or the app fails to boot:
1. `app/routers/__init__.py` — `from .my_module import router as my_module_router`, and add
   `"my_module_router"` to `__all__`.
2. `server.py` — add it to the `from app.routers import (...)` block and call
   `app.include_router(my_module_router, prefix="/api")`.

Prefixes are applied at include time. Most get `/api`; exceptions include `delivery_router`
(no prefix; paths already start with `/api/delivery/`), `ai_agent_router` → `/api/ai-agent`,
`r2_images_router` → `/api/r2`, `huid_router` → `/api/huid-entries`, `system_ops_router` →
`/api/system-ops`. Two routers break the pattern: `stock_tally` and `stock_import` are
imported directly in `server.py` and are absent from `routers/__init__.py`. The `rag` router
is optional and guarded by `_RAG_AVAILABLE`.

### Frontend (`frontend/src/`)

```
App.js                         # Routes (lazy imports) + provider tree + ProtectedRoute guards
auth/Login.js, ProtectedRoute.js
contexts/                      # AuthContext, PanicContext, SecondFirmContext, ModalContext
utils/api.js                   # The axios client: firm_id + X-Firm-Token injection
hooks/                         # useCanAccess, useAutoDraft
features/<domain>/             # Newer convention: customers, installments, debits, stock, vouchers, reminders
pages/                         # 79 screens, plus hubs/ (6) and orders/
components/                    # Shared UI, plus components/ui/ (shadcn/Radix kit, 67 files)
```

- **Routing:** `App.js` has ~94 `<Route>` entries with `React.lazy`. Providers wrap in order:
  `ErrorBoundary → PanicProvider → SecondFirmProvider → ModalProvider → AuthProvider`.
- **ProtectedRoute** accepts `requiredRoles` and `requiredModules`. `requiredModules` is an
  **OR** (`some`), not an AND. `manager` is normalised to `staff` for route-role checks.
- **Public routes:** `/login`, `/track-order`, `/stock-gallery/s/:token`, `/pay/:token`, `/v`.
- **Data fetching:** manual `useEffect` plus `apiCall`. There is **no React Query or SWR**.
  Some domains use Zustand stores under `features/*/store/`.
- **Styling:** Tailwind CSS plus design tokens. No CSS-in-JS. Dark mode is class-based.
- **Motion:** one system, two files. `styles/motion.css` owns the curves, durations and
  utilities (`m-page`, `m-enter`, `m-pop`, `m-sheet`, `m-stagger`, `m-press`, `m-lift`,
  `m-backdrop`); `lib/motion.js` mirrors them for framer-motion callers. Never type a
  `cubic-bezier` or a duration into a component — import it. Rules: transform/opacity only,
  ease-out on entrances, 80–200ms for UI, never `scale(0)`, never `transition: all`, hover
  motion behind `@media (hover: hover) and (pointer: fine)`, and `prefers-reduced-motion`
  keeps the fade but drops the movement. Tailwind's `duration-[var(--…)]` and
  `ease-[var(--…)]` are **not emitted** by this build (tailwindcss-animate makes them
  ambiguous); use `[transition-duration:var(--…)]` / `[transition-timing-function:var(--…)]`
  instead. Route-level page enter lives in `components/RouteTransition.js`.
- **`get/post/put` return the axios response**, so read `res.data`. Show
  `err.sanitizedMessage`, never a raw `detail`.
- **Adding a page is two edits:** a route in `App.js` and an entry in `Sidebar.js`
  `navConfig`. API paths omit the `/api` prefix; the client adds it.
- **Pages needing the shell wrap in `<AppLayout>`.**

### Docker topology

| Service | Image | Ports | Healthcheck |
|---|---|---|---|
| `mongodb` (`nj-mongodb`) | `mongo:8.0` | none (internal) | `mongosh ping`, start_period 300s |
| `redis` (`nj-redis`) | `redis:7-alpine` | none (internal) | `redis-cli ping` |
| `backend` (`nj-backend`) | `navrang-backend` | `127.0.0.1:8000` | `curl /health` |
| `scheduler` (`nj-scheduler`) | `navrang-backend` **(shared)** | none | **none** |
| `radhika-rates` (`nj-radhika-rates`) | `navrang-backend` **(shared)** | none | **none** |
| `frontend` (`nj-frontend`) | `navrang-frontend` | `127.0.0.1:3000` | `wget --spider /` |

MongoDB is a single-node replica set (transactions need `rs0`; there is no second vote).
`frontend/public/VERSION` is **tracked in git but overwritten inside the image** by the build
arg `GIT_SHA`, so editing it in the working tree has no effect and only dirties the repo.
Frontend `REACT_APP_*` values are baked at build time; changing one needs a rebuild, not a
restart. `print_bridge/` is in the repo but is not a compose service.

### Config

`backend/app/config/__init__.py` is the source of truth. It runs
`load_dotenv(ROOT_DIR / '.env')` at import and reads `os.getenv(...)` into class attributes.
`Config.validate()` runs twice (module import and again in `server.py`) and hard-fails on a
weak `JWT_SECRET_KEY`, bad R2 config, empty or wildcard `CORS_ORIGINS`, and Cashfree
production invariants.

**Env-first, with one DB-first exception:** the AI provider. `ai_provider_service.py` reads
`db.settings` key `ai_provider` and lets it override `OPENAI_*`, so the owner can switch
provider or model without a redeploy. See the AI/RAG section.

Secrets live in the root `.env` (gitignored). Never print, log, commit or echo a secret value.
Refer to keys by name only.

---

## Key Patterns

### Authentication and session

- **Cookie-only.** JWT in an httpOnly cookie. There is no Authorization-header fallback; it
  was deliberately removed. Do not add one without touching `dependencies.py` and
  `auth_middleware.py`.
- `withCredentials: true` on every axios call.
- **CSRF:** every mutating request must send `X-Requested-With: XMLHttpRequest` (set in
  `api.js`). Exempt: `/api/auth/login`, `/api/auth/webauthn`.
- A request is valid only if the token is decodable, **not blacklisted**, the user exists and
  is active and not deleted, **and** there is a live non-revoked row in `db.sessions`.
  Sessions are created by `session_service.create_authenticated_session`.
- Logout must call `setLoggingOut(true)` before the POST, to suppress the 401 redirect.
- WebAuthn biometric is enrolled per device. Remember-Me is a 30-day AES-256 cookie that
  enables auto-login; the JWT itself stays 8h.
- **Public allow-list** (`auth_middleware.py`): exact paths `/`, `/health`,
  `/api/health/version`, `/api/ping`, the auth and webauthn endpoints, `/api/delivery`,
  `/api/cashfree/webhooks`. Prefixes `/api/customer-portal/`, `/api/stock-gallery/public/`,
  `/api/cashfree/public/`, `/delivery`, `/api/delivery/`.

### IE1 multi-firm mode

A hidden second firm running parallel data series (its own invoice numbers, orders, advances).
Customers and suppliers are shared.

**Activation:** triple-click the `v2.1 · NJ` badge in the sidebar within one second →
passcode modal → frontend SHA-256s it and compares to `REACT_APP_SECOND_FIRM_HASH` → on match
sets `setApiFirmId('IE1')` and `setApiFirmToken(...)`, which the axios interceptor attaches to
every request. `localStorage._ie1` persists it.

**Backend gate, defence in depth:**
1. `IE1FirmAccessMiddleware` (`server.py`) intercepts requests whose query param
   `firm_id == "IE1"`. Exempt prefixes: `("/api/delivery/", "/api/auth/", "/health")`. It
   reads the token from the `X-Firm-Token` header **or** the `firm_token` query param (the
   query param exists for `window.open` print flows). The token must decode to
   `type == "firm_access"`, `firm_id == "IE1"`, and a `firm_username` matching the
   `access_token` cookie's `sub`. Minted by `POST /api/auth/verify-firm`, which is rate
   limited to 3/minute and compares `sha256(passcode)` against `IE1_FIRM_HASH` with
   `hmac.compare_digest`. The passcode hash never reaches the browser.
2. `verify_firm_access()` and `firm_scope_filter()` in `dependencies.py`.

**Two different scoping semantics. Do not mix them up:**
- **Invoices are STRICT.** IE1 sees only `firm_id:"IE1"`. NJ sees NJ plus legacy rows with no
  `firm_id`.
- **Other firm-scoped collections are owner-wide.** `firm_scope_filter("IE1")` deliberately
  includes IE1, NJ, None and missing, because the owner runs IE1 as a "see everything" mode
  for ledger and settlements.

Firm-scoped collections (carry `firm_id`): `invoices`, `orders`, `advances`, `customer_debits`,
`cash_flow_entries`. Shared: `customers`, `suppliers`, `installment_plans`, `stock_items`,
`gold_rates`, `notifications`.

**Advances are usable ACROSS firms** (owner decision 2026-09-29). An advance carries its
own `firm_id` as its source, but it may settle an invoice of either firm. The caller must
still be in the invoice's firm, and the advance must still belong to the same customer.
Do not re-add a firm filter to advance allocation or settlement.

**Cashfree is NJ-only** and rejected at the router level for IE1. Do not add IE1 Cashfree.

### Permission system (two layers)

```python
# Layer 1 — role (coarse)
async def fn(user = Depends(require_role([UserRole.ADMIN]))): ...

# Layer 2 — module/action (fine-grained)
# Use the named constants in dependencies.py, never raw strings:
MODULE_POS = "pos"; MODULE_BILLING = "billing"
MODULE_STOCK_READ = "stock_read"; MODULE_STOCK_WRITE = "stock_write"
# ... 27+ total. See ALL_MODULE_IDS.
```

`require_module_access(module_id, fallback_roles)` is aliased as
`require_permission(permission_id, fallback_roles)`. `fallback_roles=[UserRole.ADMIN]` lets
admins bypass. Dotted action IDs (`billing.finalize`, `stock.delete`) exist so that a broad
module never implies delete or finalize power (`COARSE_PERMISSION_GRANTS` in `permissions.py`).

`ALL_MODULE_IDS` must stay in sync with the frontend `UserManagement.js` `MODULE_GROUPS`, and
`PERMISSION_GROUPS` in `permissions.py` is the server catalog mirrored by the admin UI.

### Data safety

**Soft delete (mandatory for financial records):**
```python
await db.invoices.update_one({"id": id}, {"$set": {
    "status": "Cancelled", "deleted_at": get_ist_now_isoformat(),
    "deleted_by": user.get("username")}})
query["$or"] = [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]
```

**Audit every financial mutation:**
```python
await create_audit_log(action="finalize", resource_type="invoice",
    resource_id=invoice_id, user=current_user,
    details={"invoice_number": inv_num, "grand_total": total})
```
A post-commit audit failure is logged, never fatal: it must not fail committed money.

**Atomic money:**
```python
result = await db.advances.find_one_and_update(
    {"id": adv_id, "status": "Active", "remaining_amount": {"$gte": deduct}},
    {"$inc": {"remaining_amount": -deduct, "used_amount": deduct}}, return_document=True)
if not result: raise HTTPException(400, "Insufficient balance")
```

**Rollback-safe finalize:** lock with `find_one_and_update` from
`status in [Draft, Estimate]` to `"Finalizing"` (the lock query **must exclude `Finalizing`**),
run everything in one transaction, and on any exception reset the invoice to its previous
status and return 500.

### Money and rounding

See [`BUSINESS_RULES.md`](BUSINESS_RULES.md) §1 for the full set. The essentials:
rupees are `Decimal` HALF-UP to 2 dp via `money_round()` (`round()` is banned for money),
weights are 3 dp, `grand_total` is a whole rupee, and the server always recomputes line money
rather than trusting the client.

### Timestamps

All timestamps use `get_ist_now_isoformat()` (IST, Asia/Kolkata). Never `datetime.utcnow()`,
except in WebAuthn challenge fields where MongoDB TTL indexes require UTC.

### Caching

Redis via `cache_service.py`. Always invalidate `"ledger:*"` after any settlement or
jewellery-entry mutation (the ledger is cached 30 minutes). Analytics and dashboard endpoints
cache 60–300s. Firm-scoped endpoints must include `firm_id` in the cache key.

### HUID Manager

BIS hallmark HUID registry. Collection `huid_entries`, routes prefix `/api/huid-entries`.
A HUID's uniqueness is a **partial index on non-deleted rows**, so a code from a melted piece
can be re-registered. Purity is a closed `Literal["916","833","750"]`; 21K/875 maps to 833.

**One HUID lives in exactly one place.** An IE1 sale *moves* the code into the Manager (clears
it off the piece and records it in `released_huids`); cancelling a restored bill pulls it back
but skips any code another product has already taken. NJ sales keep the HUID on the piece
because an NJ bill prints it. Full rules: [`BUSINESS_RULES.md`](BUSINESS_RULES.md) §3.

### RFID stock, tags and label printing

- **Hardware:** Zebra TH340 (RFID thermal, USB to the VPS), Zebra ZD220 (81×12mm labels),
  SEUIC Android UHF handheld.
- **EPC encoding:** `NAV-26-XXXXXXXX` → 48-bit hex, barcode `NAV-26-XXXXXXXX`,
  `barcode_short` `26XXXXXXXX`.
- **Label profiles** are per-printer geometry (size plus X/Y offsets), stored and selectable,
  with a live preview. See [`docs/TAG_PROFILES.md`](docs/TAG_PROFILES.md).
- Print jobs go through a **print queue** and a local print bridge
  (`print_bridge/navrang_print_bridge.py`), not a direct socket from the browser.
- **Tally (RFID inventory count):** the eligibility set is **frozen when the session is
  created**, not at scan time; scan batches are append-only and idempotent; a tally cannot be
  completed with unresolved RFID exceptions (enforced server-side).
- **Tag facts** (chip, TID, memory) and notes are recorded per tag for printer diagnostics.

### Stock sets

`set-link` combines 2–10 tags into an informational "sold together" group (for example a half
set plus tops). Members stay individually sellable and the link never blocks billing. The
group dissolves automatically when fewer than two live unsold members remain.

### Stock Gallery

Customer-safe photo gallery. Fernet-encrypted share tokens (not UUIDs; use
`decrypt_public_token()`), pricing modes `hidden | live | locked`, max 200 items per share,
R2 presigned URLs with 900s TTL, history retained 90 days.

### Cashfree payments (NJ only)

Collections: `cashfree_payment_requests`, `cashfree_payment_attempts`,
`cashfree_webhook_events`, `cashfree_refunds`.

Flow: admin creates a request → encrypted public token → customer opens `/pay/<token>` (no
auth) → Cashfree order → webhook updates the attempt → admin verifies and posts to cash flow.

- Webhook signatures must be verified with `verify_webhook_signature()` before processing.
- One active slot per invoice (enforced by `idx_cashfree_attempts_active_slot`).
- Terminal attempt states: `POSTED`, `FAILED`, `TERMINATED`, `EXPIRED`, `USER_DROPPED`.
- **`CASHFREE_UI_ENABLED` is a build-time switch.** With `false`, webpack dead-code-eliminates
  every Cashfree button: the app builds fine and the feature is simply invisible. The tell is
  missing strings in the chunks.
- **Split collection:** record part payments (cash/UPI/card/bank/cheque, UTR mandatory for
  non-cash) on a finalized NJ invoice, then mint one link for exactly the server's
  `balance_due`. Idempotency keys persist across retries, rows lock once recorded, link
  creation is blocked while a request is pending, and a leftover below ₹1 aborts.
- AiSensy WhatsApp link delivery additionally needs `AISENSY_ENABLED` plus a campaign.

### AI / RAG Assistant

Natural-language search and answer synthesis over live ERP data (`rag_service.py`, ~2000 lines;
BM25 retrieval over Mongo `rag_embeddings`, no neural vector store). Admin-only, read-only.

- **Credentials resolve DB-first** via `ai_provider_service.effective_provider()`. Never gate
  an AI feature on `Config.OPENAI_API_KEY` alone: check the `configured` flag. Call
  `invalidate_ai_provider_cache()` after writing provider settings.
- The model call goes through `client.chat.completions.create(...)`. Do **not** switch to the
  `/responses` API: it is OpenAI-only and breaks alternate providers.
- A scheduler job rebuilds the index every 4 hours.
- The prompt includes a live `--- [SYSTEM TOTALS] ---` block so count questions answer from
  truth, not from the retrieved sample.
- The index covers six collections: invoices, customers, jewellery_entries, settlements,
  advances, suppliers. It has Gujarati word normalisation and PII masking.
- The router is optional (`_RAG_AVAILABLE`), so keep the import guarded.

### PWA and web push

- The service worker caches **only** content-hashed immutable assets. Never HTML, never API
  responses.
- Self-hosted VAPID push via `pywebpush`; a no-op when keys are unset.
- `NotificationsRuntime.js` polls the feed every 20s. `UpdateGate.js` polls `/VERSION` every
  60s and shows a manual "Update" toast; it never auto-reloads.
- iOS web push works only when the PWA is installed to the Home Screen.

### Mobile navigation

`BottomNavigation` (`md:hidden`) has 5 tabs. The Menu tab dispatches a
`navrang:open-sidebar` CustomEvent that `AppLayout` listens for. The IE1 indicator is an amber
dot on the Menu tab.

---

## Feature Map

What the app does today, by area. This replaced a stale list that had missed whole features.

| Area | Highlights |
|---|---|
| **Billing & Invoices** | 3-step POS (customer → items → payment → finalize), GST/IGST/B2B and IE1 tax-free modes, split-rate billing, estimates queue, invoice edit/correct/split/swap, HTML/PDF print plus per-item certificates, delete with **stock-fate choice** and restore, payment due dates, manual payments, split collection, image attach, linked invoices, admin repair endpoints, idempotent drafts |
| **Stock & Tags** | Single and batch entry with per-piece HUID capture, silver entry (tags 11001+), RFID label printing (TSPL/ZPL) with label profiles, RFID write/verify, print queue and print bridge, stock sets, no-tag sale, admin invoice linking, photos and R2 image management, gallery shares, stock report with CA warnings, tally via UHF handheld, Online Munim import |
| **HUID & Hallmarking** | HUID registry with categories and Manager picker, hallmark states with a "needs hallmarking" list, hallmark dispatch workflow with multi-centre assignment, PDF/Excel dispatch sheets, ₹75-per-piece charge (see contradictions), batch exclusion control |
| **Customers & CRM** | Directory with PII masking and restore, Customer 360, sales entries, debits (udhaar) with payments and overdue, installment plans, payment reminders (manual and scheduled), CRM segments, interaction log, AI-proposed actions with safety review, public order tracking |
| **Orders** | Full custom-order pipeline: form, list, detail, templates, karigar assignment and completion, payments, changes, clone, reports, hub dashboard, **voice order entry** and **scan order entry** (AI transcription/vision) |
| **Payments** | Cashfree requests, public tokenised pay page, webhooks, refunds, post-payment settlement, AiSensy WhatsApp delivery, split collection, cash flow entries with approval, supplier settlements with voucher images and locking, supplier returns, gold purchase and reconciliation |
| **WhatsApp (own module)** | Direct Meta Cloud API lane at `/whatsapp`: Insights (quota, funnel, 14-day bars, per-template rates, needs-attention alerts, this-week strip with activity feed), Inbox (24h window, photos/videos/audio/documents with download, AI draft, assignment/status/notes, unread), Contacts (invoice-derived, tags, custom fields, CSV import with phone dedupe), Campaigns (quota block, CSV paste check, test send, saved segments, per-recipient variables), Pipelines (six-stage deal kanban in rupees), Templates (studio, live preview, duplicate-name guard), Automations (keyword rules: reply/tag/assign/webhook with opt-out, 6h cooldown, 50/h budget), Flows (menu chatbots, 15-min state), Festivals (17 events, gu+en, prefill), Status (config, template lifecycle events, Public API keys). Public read-only API under `/api/v1` with hashed, revocable keys |
| **Delivery & Parcels** | QR plus token parcel delivery portal, expiring tokens (90 days), challans (CGST Rule 55) with QR and PDF, bring-back challans, order delivery confirmation |
| **Gold Rates & Market Data** | Daily rates CRUD with history, purity rate resolution, Radhika live market rates with snapshots and history, POS rate-source setting, tax-rate config, scheduled market snapshot job, native home-screen widgets |
| **Reports & Analytics** | Dashboard metrics and hubs, monthly/overdue/collection reports, staff invoice report, **Business Insights** (data health, stock ageing, duplicate invoices, supplier performance, cash reconciliation, global search, audit log), master ledger analytics, Export Center (CSV/Excel/PDF/bulk ZIP) |
| **AI** | RAG search, assistant chat widget, pluggable OpenAI-compatible provider with model picker and connection test, voice transcription, vision order scanning, AI Safety policy ledger, API credits tracker |
| **Admin, Users & Permissions** | User CRUD and restore, 27+ module permissions with a permission catalog, activity tracking, password change and reset, WebAuthn, Remember-Me, revocable sessions, module toggles, approvals workflow, Panic/Ghost mode, notifications, settings, trash, data management |
| **Mobile & PWA** | Installable PWA, service worker, bottom navigation, web push, versioned What's New changelog, biometric login, Android SEUIC scanner app, print bridge |
| **Ops & Maintenance** | Health endpoints, System Ops telemetry, nightly backups with R2 upload and Telegram alerts, scheduler with job locks/heartbeat/watchdog, book consistency check, purge tooling, R2 image manager, voucher cleanup |

### Known gaps in the feature map

- **Market-rate widgets are not wired to this backend.** `widgets/README.md` documents a
  public `GET /api/rates`, and the marketing host answers on that path, but **no such route
  exists in this backend** (only `/gold-rates/*` and `/inventory/sync-rates`). Verify before
  relying on it.
- **E-invoicing is manual.** `einvoice.py` generates IRP-compliant JSON and stores pasted-back
  IRN/Ack/QR. There is no GSP/ASP auto-submission.
- **The Android scanner app is a validation build**, not approved for live inventory.
- **Several features are inert without env config:** Cashfree needs `CASHFREE_*` and
  `CASHFREE_UI_ENABLED`; AiSensy needs `AISENSY_ENABLED` plus a campaign; web push needs VAPID
  keys; the gallery needs `GALLERY_ENCRYPTION_KEY`.
- **Not yet shipped:** barcode scan → POS, old-gold exchange, the full Online Munim data
  migration, and a permission-coverage audit for role-only endpoints.

---

## Known Bug Classes — DO NOT REINTRODUCE

Real production incidents. Each is a hard "do not" unless a reviewed change supersedes it.

### 1. `get_ledger(request, current_user, firm_id)` contract

Defined in `routers/ledger.py` and reused as a function by other routers.
- **Internal callers must pass a real `Request` as the first positional argument** (exports,
  purge, reports). `verify_firm_access()` and `request.client` are used inside; passing `None`
  breaks firm verification and audit IP logging.
- **The return type is unstable:** a list of Pydantic models on a cache MISS, plain dicts on a
  cache HIT. Consumers must branch on `isinstance(item, dict)`.
- **Never annotate a route parameter as `Optional[Request]`.** FastAPI cannot treat `Request`
  as a body or query param and the app fails to boot. `Optional[Request]` is only acceptable
  on an internal helper.

### 2. `stock_items.invoice_id` carries TWO dialects

It holds either the invoice **UUID** (written by finalize) or the human **invoice number**
(written by admin "link invoice" and the IE1-clear flow). Every filter must accept both.
Copy the pattern in the stock list firm scoping (`stock.py` builds `sold_refs` from `id` and
`invoice_number`) and in `find_sold_stock_orphans` (`scheduler/jobs.py`), which also skips
items whose audit trail shows `ie1_bill_cleared` because those bills are legitimately deleted.
Filtering on one dialect makes sold items vanish or produces false orphan alarms.

### 3. Invoice status values are Capitalized enum values

`InvoiceStatus` (`models/billing.py`): `"Draft"`, `"Estimate"`, `"Finalized"`, `"Cancelled"`.
Use these exact strings, preferably `InvoiceStatus.FINALIZED.value`. Lowercase silently
matches nothing. `"Finalizing"` is a transient lock value used only during finalize.

### 4. AI credentials are DB-first

Never gate an AI feature on `Config.OPENAI_API_KEY` alone; use `effective_provider()`. Never
replace `chat.completions` with the OpenAI-only `/responses` API.

### 5. New routers must be registered twice

See the Architecture section. Missing either step is an `ImportError` at boot, which takes the
whole API down.

### 6. Deploy hazards are a bug class too

Running `docker compose restart` instead of `up -d`, building both services with `--no-cache`
at once, or `up -d` on a subset of the shared-image services have each caused a real incident.
Use `deploy.sh`.

---

## Trash / Soft-Delete Module

Admin-only `/trash` page (`frontend/src/pages/Trash.js`), backed by `routers/purge.py`.

**15 allow-listed collections** (`ALLOWED_TRASH_COLLECTIONS`): `invoices`, `users`,
`customers`, `suppliers`, `orders`, `cash_flow_entries`, `order_templates`,
`supplier_returns`, `bring_back_challans`, `stock_items`, `jewellery_entries`,
`huid_entries`, `settlements`, `cash_deposits`, `installment_plans`.

**Six are firm-scoped in the trash view:** `invoices`, `orders`, `cash_flow_entries`,
`bring_back_challans`, `installment_plans`, `settlements`.

Restore and permanent-delete re-check that the record is still soft-deleted (a race guard), and
every permanent delete is audited. Restore refuses to revive sold or invoiced stock.

> An earlier version of this file said 8 collections and 3 firm-scoped. That was stale; the
> code is authoritative.

---

## Delivery / Parcel Cleanup Safety

**Both cleanup paths must filter on all four of:**
```python
{
    "delivery_status": "delivered",
    "delivered_at": {"$lte": cutoff_72hr_ago},
    "delivery_token": {"$ne": None},
    "is_manual_delivery": True,   # CRITICAL
}
```
`is_manual_delivery: True` is set **only** on lightweight stubs created by
`POST /delivery/settlements` and `POST /delivery/supplier-returns`. Real settlement and
supplier-return records get a `delivery_token` when their PDF is downloaded but **lack**
`is_manual_delivery`. Removing this filter permanently deletes live financial records.
**This is the single most destructive mistake available in this codebase.**

---

## Test Suite

Fast and self-contained: **~7.5s backend, ~3s frontend, no database or Docker required.**

```bash
cd backend  && ../.venv311/bin/python -m pytest -q
cd frontend && CI=true REACT_APP_BACKEND_URL=http://localhost:8000 npx craco test --watchAll=false --ci
```

Measured at `f9e02bb2`: backend **694 passed / 35 failed** of 729; frontend **152 passed /
2 failed** of 154. All 37 are pre-existing test drift, documented with causes in
[`docs/TESTING.md`](docs/TESTING.md). **CI does not run the frontend tests at all**, so a green
build does not mean the tests pass. Your obligation is zero *new* failures.

One of those 37 is real source drift worth fixing: `refresh_rag_index` is registered in
`worker.py` but has no `JOB_MAX_AGE_SECONDS` entry, so its staleness is never monitored.

---

## Environment Variables

**Backend** (`backend/.env`):
```
# Core
MONGO_URL=...          DB_NAME=navratna_production
JWT_SECRET_KEY=...     CORS_ORIGINS=...

# Cloudflare R2
R2_BUCKET=...  R2_ACCOUNT_ID=...  R2_ACCESS_KEY=...  R2_SECRET_KEY=...  R2_PUBLIC_URL=...

# IE1 second firm (empty = IE1 allowed without a token check; dev only, never in prod)
IE1_FIRM_HASH=<raw SHA-256 hex>

# Web Push (VAPID)
VAPID_PUBLIC_KEY=...  VAPID_PRIVATE_KEY=...  VAPID_SUBJECT=mailto:...

# Delivery
DELIVERY_BASE_URL=https://nj.zexus.co
DELIVERY_TOKEN_TTL_DAYS=90

# Cashfree (NJ only)
CASHFREE_CLIENT_ID=...  CASHFREE_CLIENT_SECRET=...  CASHFREE_WEBHOOK_SECRET=...
CASHFREE_ENV=PROD
CASHFREE_UI_ENABLED=true    # false => webpack REMOVES all Cashfree UI from the bundle

# AiSensy WhatsApp
AISENSY_ENABLED=true  AISENSY_API_KEY=...
AISENSY_PAYMENT_LINK_CAMPAIGN=navrang_invoice_payment_link
AISENSY_SENDER_NAME=Navrang Jewellers

# Direct Meta WhatsApp lane (in-house module at /whatsapp)
META_ACCESS_TOKEN=...  META_APP_SECRET=...  META_WEBHOOK_VERIFY_TOKEN=...
META_PHONE_NUMBER_ID=...  META_BUSINESS_ACCOUNT_ID=...
META_MM_API_ENABLED=false   # flip only after the owner accepts Meta's MM terms

# Stock Gallery (base64 Fernet key)
GALLERY_ENCRYPTION_KEY=...

# AI / OpenAI-compatible
OPENAI_API_KEY=...  OPENAI_BASE_URL=...  OPENAI_COMPATIBLE_BASE_URL_ENABLED=true
OPENAI_RAG_FAST_MODEL=...  OPENAI_RAG_MODEL=...  RAG_ENABLED=true

# Optional
API_CREDITS_BASE_URL=...  REDIS_URL=...  SENTRY_DSN=...
```

**Frontend** (build args):
```
REACT_APP_BACKEND_URL=https://api.nj.zexus.co
REACT_APP_SECOND_FIRM_HASH=<same hex as IE1_FIRM_HASH>
REACT_APP_PANIC_CODE=NAVRANG2026
REACT_APP_CASHFREE_ENABLED=<injected from CASHFREE_UI_ENABLED at build time>
GIT_SHA=<exported by deploy.sh; stamps /VERSION>
```

**Never print, log, commit or echo secret values.** Refer to keys by name only.

---

## Production Notes

- **MongoDB:** single-node replica set `rs0`, transactions available, no second vote.
  Keep a keyfile at `./mongo-keyfile` and run `rs.initiate()` once.
- **Backup:** nightly at 20:30 UTC via root crontab (`backup_mongo.sh`, no `--oplog` with
  `--db`), uploaded to R2, state at `/var/backups/navrang/last_backup.json`, Telegram alert on
  failure. A restore drill passed on Sep 16 (29,490 docs, 0 failures). Status is visible at
  `/system-ops`. **This is the data-loss boundary: practice the restore path calmly, once.**
- **WebAuthn challenge TTL:** 10 minutes.
- **Remember-Me:** 30-day AES-256 cookie enabling auto-login; the JWT itself stays 8h.
- **CSRF middleware** fires on POST/PUT/PATCH/DELETE when an `access_token` cookie is present.
- **Barcode format:** `NAV-26-XXXXXXXX` (8-digit padded, per year); `barcode_short` `26XXXXXXXX`.
- **Invoice series:** NJ `NJ/1/INV/XXXX`, IE1 `IE1/XXXX`, estimates `.../QUO/XXXX`.
  Counters live in the `counters` collection, per firm.
- **CORS ordering is critical:** `CORSMiddleware` must be added last so early-return 403s from
  the IE1 and CSRF middleware still carry CORS headers to the browser. Note the security-headers
  decorator registered after it (see Architecture).
- **Gunicorn runs 4 Uvicorn workers.** Consequences: the in-memory `SimpleRateLimitMiddleware`
  is effectively 4× its nominal limit, and the token-blacklist Redis fallback is per worker.
  The `slowapi` Limiter is wired in `server.py` but **has no `@limiter.limit` decorators
  anywhere**, so endpoint-level limits mentioned in docstrings (for example verify-firm
  "3/minute") are **not actually enforced**. This is a known gap.
- **Jinja invoice templates render with autoescape OFF** (`billing.py`, the `Environment(...)`
  near the template loader). Until that is fixed, treat user-supplied invoice text fields as
  untrusted HTML. Known gap.
- **`frontend/public/VERSION` is generated**, not hand-edited: the `prebuild`/`prestart` npm
  scripts write `git rev-parse --short HEAD` into it, and the Docker build overwrites it from
  `GIT_SHA`. Ignore it in diffs.

---

## Changelog Convention (MANDATORY)

After every user-visible commit, add an entry to the versioned changelog so the shop sees it:

1. Append a new version to `frontend/src/CHANGELOG_FRONTEND.js` (**at the bottom**; the page
   reverses the list and tags the last entry `LATEST`).
2. Each entry carries emoji, a short title, and a plain-English `eli5` line.

**Do not mention IE1, the second firm, or firm switching in any user-facing changelog entry.**

---

## Module Status

### Production-ready

POS/billing with GST, B2B and IE1 modes · invoices (search, print, certificates, compliance
filters) · estimates queue · advances · Customer 360 · customers, debits, installments ·
jewellery entry, settlements, ledger, supplier returns · **orders** (full pipeline plus voice
and vision entry) · gold rates, Radhika market data, cash flow, approvals, notifications,
reminders · delivery and parcel tracking · user management with 27+ modules, biometrics and
Remember-Me · reports and Export Center · WebAuthn · Panic mode · trash/soft-delete ·
IE1 multi-firm · stock entry, list, RFID label printing with label profiles, HUID capture ·
RFID tally · stock gallery · stock import · HUID Manager · hallmark dispatch · customer CRM
segments and AI proposals · AI Safety ledger · AI/RAG assistant · API credits ·
Business Insights · System Ops · challans and bring-back challans · gold inventory ·
gold purchase and reconciliation · Cashfree payments and split collection.
Direct Meta WhatsApp module (inbox, campaigns, pipelines, automations, flows, templates,
festivals, alerts, public read-only API).

### In progress or pending

1. **Barcode scan → POS** (scan-to-add-item in billing)
2. **Old gold exchange** (hallmark testing, exchange value calculation)
3. **Online Munim migration** — the import tooling is done; the live data migration is not
4. **Permission coverage audit** — some coarse role-only endpoints need action capabilities
5. **Wiring the market-rate widgets** to a real endpoint in this backend
6. **GST auto-submission for e-invoicing** (currently manual IRN paste-back)

---

## Open Decisions (owner's call, do NOT auto-apply)

| Issue | Recommended fix | Impact |
|---|---|---|
| ~~Hallmark charge ₹75 vs ₹45~~ | ✅ RESOLVED 2026-09-29 — owner ruled **₹75**. Now one constant in `app/utils/gold_rates.py`; charged, advertised and printed from it, pinned by `test_hallmark_rate_consistency.py` | — |
| ~~Advances: cross-firm or firm-scoped~~ | ✅ RESOLVED 2026-09-29 — owner ruled **cross-firm**. Firm comparison removed from settlement and finalize; restore now keeps the advance's original firm | — |
| Invoice-template XSS (autoescape off) | Add `autoescape=True` to the Jinja env | Script execution via invoice text fields |
| Rate limits not enforced (no `@limiter.limit`) | Add decorators on login, verify-firm, webauthn | Password and passcode brute force |
| Approvals not transactional | Wrap insert and approval flip in `with_transaction` | Stuck approved-without-settlement states |
| Scheduler containers have no healthcheck | Add a lock-age heartbeat alert | Silent job outages |
| `0.875` (21K) multiplier may remain in frontend copies | Centralise with a purity-rate helper | Cross-module price drift |
| INV/0044 grand_total float dust (`185118.72164`) | One-time scrub, shared money path | Book precision |
| Audit log collection is not write-protected at database level | Create a write-only MongoDB user | Tamper resistance |
| `GALLERY_ENCRYPTION_KEY` is not in `.env.example` | Document its generation | New deploys fail without it |

---

## Business Context

- **Owner:** Vraj Anandpara — merchant, not a coder. Explain in plain business terms.
- **Devices:** iMac (admin), MacBook, 5–6 Android staff phones (PWA), iPad, SEUIC RFID handheld.
- **Printers:** Zebra TH340 (103×36mm RFID labels, USB), Zebra ZD220 (81×12mm labels).
- **Payment types:** cash, UPI, card, bank transfer, old-gold exchange, advance adjustment,
  Cashfree payment link.
- **What the owner fears most:** stock theft, billing errors, data loss, and an IT raid
  (Panic mode covers the last).

---

## Known Gotchas (past pain — do not re-trigger)

1. **`inv.items` in Jinja templates** resolves to the Python `dict.items` method. Use `inv.line_items`.
2. **A sparse index alone does not skip nulls in MongoDB 8.** Use `partialFilterExpression`.
3. **CORS middleware must be added last** so early-return 403s carry CORS headers.
4. **Drafts must not store `invoice_number: null`.** Pop the field before insert.
5. **The finalize lock must use `$nin: [Finalized, Finalizing]`.** `$ne: Finalized` lets a
   stuck `Finalizing` record re-increment the counter.
6. **Installments are not firm-scoped at query level.** `firm_id` is create-source metadata only.
7. **Advances are usable across firms** (owner decision 2026-09-29). Do not re-add a firm
   filter to advance settlement or finalize allocation. Single-advance reads stay
   firm-scoped to protect the hidden IE1 firm. See `BUSINESS_RULES.md` §5.7 and §5.8 -
   including the restore-firm rule, which a cross-firm use makes load-bearing.
8. **Delivery cleanup needs `is_manual_delivery: True`**, or real settlement and return records
   are deleted.
9. **`safe_create_index` swallows `IndexOptionsConflict`.** When changing index options, prefer
   an explicit `drop_index` first.
10. **eslint-disable comments referencing unknown rules break the build.** Only use configured names.
11. **JSX `&&` short-circuits return a single child.** Wrap two siblings in a fragment.
12. **Cashfree is NJ-only**, rejected at the router level. Do not attempt IE1 Cashfree.
13. **Gallery share tokens are Fernet-encrypted, not UUIDs.** Use `decrypt_public_token()`;
    direct database lookups need `token_hash`.
14. **RFID tally eligibility is frozen at session creation**, not at scan time.
15. **The Cashfree webhook path must stay CSRF-exempt**, or callbacks 403.
16. **The HUID unique index is partial on `deleted_at: None`** so deleted codes can be reissued.
    Do not make it a plain unique index.
17. **`safe_create_index` has a critical-failure path:** `critical_index_failures` is checked
    after all indexes and startup raises `RuntimeError` if any critical index failed. Non-critical
    failures are warnings only.
18. **The AI Safety service gates every assisted ERP proposal.** `evaluate_assisted_action()`
    must run before any AI-generated mutation; it returns `blocked` for sensitive operations.
    It is a deterministic policy ledger, not an autonomous agent.
19. **Customer CRM does not duplicate ERP data.** It stores staff interactions and reviewable AI
    proposals only. Never write financial data into CRM collections.
20. **`docker compose restart` does not pick up a new image**, and the scheduler and
    radhika-rates containers have no healthcheck. Use `deploy.sh`.
21. **Meta media has two hops and both need the bearer token.** `/media-id` returns a URL, and
    downloading that URL WITHOUT `Authorization` answers 401, which fails silently. Also every
    inbound upload must be registered in `file_uploads`, because `/api/images/...` only signs
    registered keys. `whatsapp_events` rows that predate media capture have no media id and are
    unrecoverable; the UI says "not saved" rather than pretending.
22. **Template lifecycle webhooks carry no phone.** `message_template_status_update`,
    `template_category_update`, `message_template_quality_update` must be parsed into
    `kind: template_status`, or they land as "No number / Unknown" noise rows.
23. **The token blacklist lives in Redis and the app runs 4 gunicorn workers.** Ad-hoc
    `docker exec python -` scripts skip `connect_redis()` and report "Redis unavailable"; that
    warning is a script artifact. Real revocation is the sessions-row delete plus the Redis
    blacklist. Do not trust an in-memory blacklist here.

<!-- code-review-graph MCP tools -->
## MCP Tools: code-review-graph

**This project has a knowledge graph. Prefer the code-review-graph MCP tools over
Grep/Glob/Read for exploration.** The graph is faster, cheaper in tokens, and gives structural
context (callers, dependents, test coverage) that file scanning cannot.

### When to use the graph first

- **Exploring code:** `semantic_search_nodes_tool` or `query_graph_tool` instead of Grep
- **Understanding impact:** `get_impact_radius_tool` instead of tracing imports by hand
- **Code review:** `detect_changes_tool` + `get_review_context_tool` instead of reading whole files
- **Finding relationships:** `query_graph_tool` with callers_of / callees_of / imports_of / tests_for
- **Architecture questions:** `get_architecture_overview_tool` + `list_communities_tool`

Fall back to Grep/Glob/Read only when the graph does not cover what you need.

### Key tools

| Tool | Use when |
| --- | --- |
| `detect_changes_tool` | Reviewing changes — risk-scored analysis |
| `get_review_context_tool` | Need source snippets for review — token-efficient |
| `get_impact_radius_tool` | Understanding the blast radius of a change |
| `get_affected_flows_tool` | Finding which execution paths are impacted |
| `query_graph_tool` | Tracing callers, callees, imports, tests, dependencies |
| `semantic_search_nodes_tool` | Finding functions or classes by name or keyword |
| `get_architecture_overview_tool` | Understanding high-level structure |
| `refactor_tool` | Planning renames, finding dead code |

### Workflow

1. The graph auto-updates on file changes (via hooks).
2. Use `detect_changes_tool` for code review.
3. Use `get_affected_flows_tool` to understand impact.
4. Use `query_graph_tool` with `pattern="tests_for"` to check coverage.
