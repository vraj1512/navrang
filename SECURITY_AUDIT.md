# Navrang Jewellers ERP — Security Audit Report

**Scope:** Full-stack ERP (FastAPI + React + MongoDB + Redis + R2 + Docker on Oracle Cloud VPS)  
**Audit date:** 2026-09-02  
**Live value at risk:** ~₹8+ crore in physical gold, real customer money, GST/e-invoice data  
**Classification:** Internal — owner/merchant eyes only

---

## Status update — 2026-10-22

Re-verified against the live host. Several claims below are outdated or were
wrong when written; read this section first.

### Corrections (not true today)

- **#1 Production secrets committed in Git (CRITICAL) — false.** Across all
  2,669 commits, `backend/.env` and `frontend/.env` were committed once during
  scaffolding with only `mongodb://localhost`, `test_database` and
  `CORS_ORIGINS=*`. No live secret is in history. The GitHub repo is private.
- **#5 Many routers have no rate limits — a global limit exists.** Measured:
  599 requests passed, then 429. Login is separately capped at 5/minute.
- **#6 Redis exposed without authentication — not present.** `nj-redis` runs
  with `--requirepass` and publishes no host port.
- **#7 MongoDB port bound to localhost — tighter than described.** `--auth`,
  `--keyFile`, replica set, no published port.
- **#14 No security headers — present.** HSTS preload, nosniff, frame DENY,
  referrer policy, applied by app middleware.
- **#15 CORS `allow_credentials` with cross-site origins — fine.** Origins are
  an explicit allowlist, not `*`.
- **#2/#3/#4 stored XSS in invoice, delivery and reconciliation — escaped.**
  No `|safe` in invoice templates, no raw-HTML sinks in the frontend, delivery
  and gold-purchase renderers use `html_escape`.

### Shipped on 2026-10-22

- Receipt lookup by receipt number was not firm-scoped (`0f0963ed`).
- PIN-protected gallery returned the customer's name before PIN entry (`0f0963ed`).
- WebAuthn login ignored `credentials_invalidated_at` (`dddd8410`).
- ReportLab parsed user text in hallmark dispatch and invoice HSN, giving blind
  SSRF and local file read (`3d6e9ad8`).
- R2 signed-URL endpoints signed arbitrary object keys (`8169419b`).
- `.env` and four backups were world-readable; now `600`.
- The firm hash is no longer in the public JS bundle.

### Still open

- OpenAI key is routed through `api.openai.fans`, a third-party proxy. Rotate it.
- `api.nj.zexus.co` resolves straight to the origin IP `140.245.215.236`, so the
  Cloudflare proxy and WAF are bypassable for the API subdomain.
- ~~A `test` user with admin role exists.~~ Disabled 2026-10-22. It had never
  logged in. Re-enable with `is_active: true` on that user if it is ever needed.
- `starlette==0.37.2` carries CVE-2024-47874; fixing needs a FastAPI bump.
- Stock-gallery share create, edit and duplicate require only `stock.view`.
- Customer KYC (`aadhar`, `pan`) is returned unmasked by
  `GET /billing/customer-search` and `GET /customers/{id}`.

---

## Executive Summary (ELI5)

Think of your ERP like a jewellery shop with a strong front door but a few open windows.  
Most of the heavy security is already in place: password hashing, httpOnly cookies, CSRF tokens, role checks, audit logs, and soft-delete.  
But we found **30 issues** ranging from "must fix tonight" to "nice-to-have hardening".  
The biggest risks are:

1. **Production secrets are sitting in the Git repo** (database password, cloud keys, API keys, JWT secret). If anyone ever shares or leaks the repo, an attacker gets the keys to the kingdom.
2. **Three XSS (script-injection) holes** let a malicious customer/supplier name slip JavaScript into invoices, delivery pages, and reconciliation reports.
3. **Many sensitive API endpoints have no rate limits**, so a stolen password or a bug in another app could be brute-forced or scraped at full speed.
4. **Redis and some internal services are under-secured** for a multi-tenant VPS that also hosts other projects.
5. **Some design choices make secret rotation painful** (gallery tokens and customer-portal tokens are derived from the JWT secret).

The good news: most of these can be fixed with small, safe code changes.  
The items that require secret rotation (new passwords/keys) are listed separately and must be done by you in the VPS after the code is deployed.

---

## Severity Legend

| Severity | Meaning | Action |
|---|---|---|
| **CRITICAL** | Direct path to data breach, money theft, or full server takeover | Fix within 24–48 hours |
| **HIGH** | Can leak customer data, forge transactions, or enable widespread abuse | Fix this week |
| **MEDIUM** | Can be exploited in combination with other bugs, or weakens defense-in-depth | Fix within 2 weeks |
| **LOW** | Hardening / hygiene; reduces blast radius but not an immediate door | Schedule |

---

## Top 30 Vulnerabilities

### 1. Production secrets committed in Git (CRITICAL)
- **Where:** `~/.env`, `backend/.env`, `frontend/.env` contain real values.
- **What is exposed:** MongoDB root & app password, JWT secret, Cloudflare R2 access/secret keys, OneSignal REST key, OpenAI API key, Sentry DSN, VAPID private key, IE1 firm hash.
- **ELI5:** It is like writing your shop locker combination, safe PIN, and alarm code on a sticky note and leaving it inside the photocopier that guests use. Even if you trust everyone today, once the repo is cloned onto a laptop or shared, the secret is out forever.
- **Fix:**
  - Immediately rotate every secret listed above.
  - Remove the tracked `.env` files from Git, keep them only on the VPS and your password manager.
  - Use `.env.example` files with placeholder values as templates.
  - Ensure .env files are gitignored.
- **Evidence:**
  ```bash
  MONGO_ROOT_PASSWORD=REDACTED (rotated Sep 16 2026)
  JWT_SECRET_KEY=REDACTED (rotated Sep 16 2026)
  R2_SECRET_ACCESS_KEY=REDACTED (rotated Sep 16 2026)
  OPENAI_API_KEY=REDACTED (rotated Sep 16 2026)
  VAPID_PRIVATE_KEY=REDACTED (rotated Sep 16 2026)
  ```

### 2. Stored XSS in invoice HTML renderer (CRITICAL)
- **Where:** `backend/app/routers/billing.py` → `get_invoice_html()`.
- **What:** The Jinja2 environment is created without `autoescape`. Customer name, address, village, city, item descriptions, notes, father name, etc. are rendered raw into the invoice HTML.
- **ELI5:** A customer named `<script src="https://evil.com/steal.js"></script>` will have his name printed on the invoice. When you or the customer opens the invoice in a browser, that script runs in your logged-in session and can read your cookies, create fake invoices, or send data to a thief.
- **Fix:** Create the Jinja environment with `autoescape=select_autoescape(["html", "xml"])`.
- **Evidence:**
  ```python
  # In billing.py
  env = Environment(loader=FileSystemLoader(template_dir))   # No autoescape
  ```

### 3. DOM-based XSS in delivery confirmation success page (CRITICAL)
- **Where:** `backend/app/routers/delivery.py` → success JavaScript.
- **What:** The receiver's name from the form is inserted directly into `document.body.innerHTML` via a template literal.
- **ELI5:** When a delivery person types his name, the page rebuilds itself with "Thank you, Name". If the name contains HTML tags like `<img src=x onerror=steal()>`, the browser treats it as code and runs it.
- **Fix:** Use `textContent` instead of `innerHTML`, or HTML-escape the name before inserting.
- **Evidence:**
  ```javascript
  document.body.innerHTML = `...<p>Thank you, <strong>${name}</strong></p>...`;
  ```

### 4. Stored XSS in gold-purchase reconciliation "PDF" (HIGH)
- **Where:** `backend/app/routers/gold_purchase.py` → `export_period_pdf()`.
- **What:** HTML is built with f-strings from period name, supplier names, bank account names, references, invoice numbers. None are HTML-escaped.
- **ELI5:** Same as #2, but in the accountant's reconciliation export. A supplier named `<script>…</script>` would run when the accountant opens the report.
- **Fix:** Pass all user-controlled strings through `html.escape()` before building the HTML.
- **Evidence:**
  ```python
  html = f"""...<h1>{period.get('name','Period')}</h1>...<td>{p.get('supplier_name','')}</td>..."""
  ```

### 5. Many routers have no rate limits (HIGH)
- **Where:** 25 routers have routes but zero `@limiter.limit` decorators, including billing (35 routes), stock (33 routes), gold_purchase (16 routes), advance, ai, analytics, exports, inventory, order_templates, purge, sessions, settings, stock_import, stock_tally, etc.
- **What:** An attacker with a valid session can hammer these endpoints to scrape all invoices, brute-force IDs, enumerate customers, or exhaust the database.
- **ELI5:** It is like having a shop with a cashier but no queue manager. One person can keep asking for every item in the safe, one after another, without anyone slowing them down.
- **Fix:** Add sensible `@limiter.limit("...")` decorators to every non-public route. Start with financial mutations (10–30/min) and bulk reads (60–120/min).
- **Evidence:**
  ```bash
  billing.py: 35 routes, NO rate limits
  stock.py: 33 routes, NO rate limits
  gold_purchase.py: 16 routes, NO rate limits
  ```

### 6. Redis exposed without authentication (HIGH)
- **Where:** `docker-compose.yml` maps `127.0.0.1:6379:6379` for `nj-redis` with no `requirepass`.
- **What:** Any local process, compromised container, or attacker with limited VPS access can read/write the cache, including session-like tokens and rate-limit counters.
- **ELI5:** Redis is the shared whiteboard where the app writes temporary notes. Right now it has no lock; anyone who walks into the back office can read or erase it.
- **Fix:** Add `requirepass` and update `REDIS_URL` to include the password.
- **Evidence:**
  ```yaml
  redis:
    image: redis:7-alpine
    ports:
      - "127.0.0.1:6379:6379"
    # no password
  ```

### 7. MongoDB port bound to localhost (HIGH)
- **Where:** `docker-compose.yml` maps `127.0.0.1:27017:27017` for `nj-mongodb`.
- **What:** If an attacker gains shell on the VPS or compromises another local service, they can connect directly to the database.
- **ELI5:** The safe is inside the building, but the safe door is visible from the staff corridor. Anyone who gets past the front door can try it.
- **Fix:** Remove the `ports:` mapping from `docker-compose.yml`. The backend/scheduler connect over the internal Docker network.
- **Evidence:**
  ```yaml
  mongodb:
    ports:
      - "127.0.0.1:27017:27017"
  ```

### 8. SlowAPI limiter uses in-memory storage (MEDIUM)
- **Where:** `backend/server.py` and individual routers create `Limiter(key_func=get_remote_address)` without a storage backend.
- **What:** Rate limits are per-process. With multiple workers or containers, a determined attacker can bypass limits by hitting different processes.
- **ELI5:** You have three security guards, but each keeps his own count. A troublemaker can rotate between guards and each thinks they have only seen him once.
- **Fix:** Configure SlowAPI with a Redis storage backend.
- **Evidence:**
  ```python
  limiter = Limiter(key_func=get_remote_address)  # default in-memory
  ```

### 9. Customer-portal tokens are deterministic and never expire (MEDIUM)
- **Where:** `backend/app/routers/customer_portal.py` → `generate_order_token()`.
- **What:** `token = SHA256(order_id + phone + JWT_SECRET_KEY)[:32]`. Anyone who knows the JWT secret can forge tokens for every order. Tokens also never expire.
- **ELI5:** The customer locker key is cut from the same master key as the manager's office. If the master key leaks, every customer locker opens.
- **Fix:** Generate random tokens with `secrets.token_urlsafe(32)`, store them in a new collection with `expires_at`, and verify against the stored token.
- **Evidence:**
  ```python
  token_string = f"{order_id}:{phone}:{secret}"
  return hashlib.sha256(token_string.encode()).hexdigest()[:32]
  ```

### 10. Stock-gallery encryption derives key from JWT secret (MEDIUM)
- **Where:** `backend/app/routers/stock_gallery.py` → `_fernet()`.
- **What:** Gallery share tokens are encrypted with a key derived from `JWT_SECRET_KEY`. Rotating the JWT secret would instantly break every active gallery link; leaking the JWT secret exposes all gallery tokens.
- **ELI5:** You are using your main safe key to lock the display cases. If you ever change the safe key, every display case stops opening.
- **Fix:** Introduce a separate `GALLERY_ENCRYPTION_KEY` environment variable and use it instead.
- **Evidence:**
  ```python
  key = base64.urlsafe_b64encode(hashlib.sha256(Config.JWT_SECRET_KEY.encode("utf-8")).digest())
  ```

### 11. IE1 firm hash embedded in frontend bundle (MEDIUM)
- **Where:** `frontend/.env` → `REACT_APP_SECOND_FIRM_HASH`.
- **What:** The SHA-256 hash is baked into the React build. Anyone can view the page source or the built JS and learn the hash, bypassing the "hidden second firm" UI gate.
- **ELI5:** The hidden room has a secret knock, but the knock pattern is printed on the menu everyone reads.
- **Fix:** Move the passcode check server-side: the frontend sends the typed passcode to a backend endpoint that returns a short-lived `X-Firm-Token` only on success.
- **Evidence:**
  ```bash
  REACT_APP_SECOND_FIRM_HASH=6008e77b21eb4bb57272ac80bc34c1622db56f75788e2c5786fceca5c0ac32ff
  ```

### 12. Mass-assignment via `extra = "ignore"` in Pydantic models (MEDIUM)
- **Where:** ~50 Pydantic models across `backend/app/models/*.py`.
- **What:** Models allow extra fields silently. When dumped and written to MongoDB with `$set`, an attacker could inject internal fields (e.g., `is_active`, `role`, `deleted_at`, `firm_id`) if the router does not explicitly filter them.
- **ELI5:** The order form says "name, phone, address", but it also silently accepts "give me admin rights" written in the margins. If the clerk copies the whole form into the system, the margin note gets processed too.
- **Fix:** Change `extra = "ignore"` to `extra = "forbid"` on create/update models, or explicitly whitelist fields in update queries.
- **Evidence:**
  ```python
  class Config:
      extra = "ignore"   # Should be "forbid" for write models
  ```

### 13. Session-token hash truncated to 16 characters (MEDIUM)
- **Where:** `backend/app/dependencies.py` → `validate_authenticated_token()`.
- **What:** `session_token_hash = hash_string(access_token)[:16]` uses only 64 bits for session lookup. An attacker who can cause ~2^32 sessions has a realistic birthday-collision chance to revoke someone else's session.
- **ELI5:** You are filing customer files by the first four digits of their phone number. Eventually two people share the same four digits and you mix up their files.
- **Fix:** Store and query the full SHA-256 hash (64 hex chars).
- **Evidence:**
  ```python
  session_token_hash = hash_string(access_token)[:16]
  ```

### 14. No security headers on API responses (MEDIUM)
- **Where:** `backend/server.py`.
- **What:** The FastAPI backend does not set `X-Frame-Options`, `X-Content-Type-Options`, `Strict-Transport-Security`, `Content-Security-Policy`, or `Referrer-Policy`. The frontend nginx does, but direct API hits do not.
- **ELI5:** The shop window has stickers saying "do not break glass," but the back-office door has none.
- **Fix:** Add a middleware that injects baseline security headers on every response.
- **Evidence:** API responses lack the headers present in `frontend/nginx.conf`.

### 15. CORS `allow_credentials=True` with cross-site origins (MEDIUM)
- **Where:** `backend/server.py` and root `.env`.
- **What:** `CORS_ORIGINS` includes `https://navrangjewellers.co.in` while the API lives on `https://api.nj.zexus.co`. These are cross-site. With `SameSite=Lax` cookies, modern browsers already block cross-site POST cookies, but the CORS configuration still advertises credential sharing across origins.
- **ELI5:** You told the guard to accept visitors from two different neighborhoods and lend them your staff badge. Modern browsers refuse, but the sign is still up.
- **Fix:** Either serve the public-facing frontend from the same registrable domain as the API, or remove credential sharing for cross-site origins.
- **Evidence:**
  ```bash
  CORS_ORIGINS=https://nj.zexus.co,...,https://navrangjewellers.co.in
  ```

### 16. OpenAI key sent to a third-party proxy (MEDIUM)
- **Where:** `backend/.env` / root `.env` → `OPENAI_BASE_URL=https://api.openai.fans/v1`.
- **What:** Your OpenAI API key is being forwarded to an unofficial proxy. The proxy can read prompts, responses, and the key itself.
- **ELI5:** You asked a stranger to read your diary and summarize it, and you gave them your house key so they could do it from your desk.
- **Fix:** Use the official `https://api.openai.com/v1` endpoint, or host your own proxy/VPN. Rotate the OpenAI key immediately.
- **Evidence:**
  ```bash
  OPENAI_BASE_URL=https://api.openai.fans/v1
  ```

### 17. R2 bucket may be publicly readable (MEDIUM)
- **Where:** `backend/app/services/r2_service.py` and `R2_PUBLIC_URL=https://images.nj.zexus.co`.
- **What:** The app now serves images through an authenticated proxy, but the bucket also exposes a public subdomain. If the bucket ACL is public, anyone can access objects directly.
- **ELI5:** You built a locked display case in the shop, but the warehouse next door has no fence.
- **Fix:** Verify the R2 bucket is private; remove any public access policies. Keep using presigned URLs only.
- **Evidence:**
  ```python
  R2_PUBLIC_URL=https://images.nj.zexus.co
  ```

### 18. No replay-window enforcement on Cashfree webhooks (MEDIUM)
- **Where:** `backend/app/services/cashfree_service.py` → `verify_webhook_signature()`.
- **What:** Tolerance is read from config. A misconfiguration or large value allows replay of old valid webhooks.
- **ELI5:** A paid invoice receipt from last month can be photocopied and submitted again today if the clerk does not check the date.
- **Fix:** Cap the tolerance to a small fixed value (e.g., 300s max) regardless of environment config, and log rejected replays.
- **Evidence:**
  ```python
  tolerance = max(0, int(Config.CASHFREE_WEBHOOK_TOLERANCE_SECONDS or 0))
  if tolerance and abs(time.time() - timestamp_seconds) > tolerance:
      return False
  ```

### 19. Audit logs live in the same DB as app data (MEDIUM)
- **Where:** `backend/app/utils/audit.py` → `create_audit_log()` writes to MongoDB `audit_logs`.
- **What:** A compromised backend account or injection can delete or tamper with audit logs, covering tracks.
- **ELI5:** The security camera recordings are kept in the same cash drawer they are supposed to monitor.
- **Fix:** Create a separate MongoDB user with **insert-only** privileges on `audit_logs`, or ship logs to an immutable store.
- **Evidence:**
  ```python
  await database.db.audit_logs.insert_one(log_entry)
  ```

### 20. Docker containers run as root with no resource limits (MEDIUM)
- **Where:** `docker-compose.yml`.
- **What:** No `user:` directive, no `mem_limit`, no CPU limits. A memory leak or runaway process can crash the host or other tenants.
- **ELI5:** You gave every employee the master key and told them to use as much space as they want in a shared office.
- **Fix:** Add non-root users in Dockerfiles, and add `deploy.resources.limits` to each service.
- **Evidence:** No `user:` or `deploy.resources` blocks in compose.

### 21. Customer portal phone variations widen brute-force surface (MEDIUM)
- **Where:** `backend/app/routers/customer_portal.py` → `clean_phone_for_match()`.
- **What:** The portal tries 10-digit, 91-prefixed, and +91-prefixed versions. Combined with short order numbers, this makes brute-force of order+phone pairs easier.
- **ELI5:** The locker accepts three similar keys. A thief only needs to guess close enough.
- **Fix:** Normalize phone to exactly one canonical form before storage and lookup; require a CAPTCHA after a few failures.
- **Evidence:**
  ```python
  variations = [digits]
  if len(digits) == 12 and digits.startswith('91'): ...
  elif len(digits) == 10: ...
  ```

### 22. Dependency versions not monitored (MEDIUM)
- **Where:** `backend/requirements.txt`.
- **What:** No automated scanning. FastAPI 0.110.1, Pillow, Jinja2, cryptography, and other packages may have published CVEs.
- **ELI5:** You bought strong locks but never check if the manufacturer recalled them.
- **Fix:** Run `pip-audit` or `safety check`, set up Dependabot/Renovate, and pin + periodically update packages.
- **Evidence:** `requirements.txt` has no CI step for vulnerability scanning.

### 23. File upload metadata leaks ownership (LOW)
- **Where:** `backend/app/routers/files.py` → `file_uploads` collection.
- **What:** The `owner_id` and content hash are stored but not used for access control in the image proxy. The proxy only checks that a record exists, not that the current user owns it.
- **ELI5:** You keep a log of who owns each photo, but when someone asks to see a photo you only check that it exists, not that they own it.
- **Fix:** Enforce ownership or explicit authorization before issuing a presigned URL.
- **Evidence:**
  ```python
  upload = await database.db.file_uploads.find_one({"key": image_key}, {"_id": 0, "key": 1})
  ```

### 24. No immediate session deletion on password/role change (LOW-MEDIUM)
- **Where:** `backend/app/routers/users.py`.
- **What:** When an admin resets a user's password or updates permissions, existing sessions are revoked via `credentials_invalidated_at`. The check compares `token_iat < invalidated_at.timestamp()` using wall-clock timestamps; clock skew or stale clients could leave a narrow window.
- **ELI5:** You changed the lock, but you gave a 30-second grace period for people already inside.
- **Fix:** Also delete/invalidate the matching `sessions` records immediately on password reset or permission change.
- **Evidence:**
  ```python
  if token_iat and user.get("credentials_invalidated_at"):
      if token_iat < invalidated_at.timestamp():
          raise HTTPException(...)
  ```

### 25. Webhook/Cashfree public endpoints lack extra hardening (LOW)
- **Where:** `backend/app/routers/cashfree_payments.py`.
- **What:** Webhook endpoint is public and signature-verified, but there is no IP allowlist for Cashfree's published egress ranges, and no request size limit specific to the endpoint.
- **ELI5:** The bank drop-box accepts any envelope as long as it has a valid stamp. You do not also check that the courier is from the bank.
- **Fix:** Add request body size cap and optionally verify source IP against Cashfree's documented webhook IPs.
- **Evidence:** `/api/cashfree/webhooks` accepts arbitrary-sized POSTs.

### 26. Hard-coded CSP allows `unsafe-inline` scripts (LOW)
- **Where:** `frontend/nginx.conf`.
- **What:** The Content-Security-Policy allows `'unsafe-inline'` for scripts and styles, which weakens XSS protection.
- **ELI5:** Your "no outside scripts" rule has an exception that says "unless the script is written directly on the page." Most XSS attacks use exactly that.
- **Fix:** Move inline scripts/styles to external files and use nonces/hashes, or at least tighten the policy for scripts.
- **Evidence:**
  ```nginx
  script-src 'self' 'unsafe-inline' https://sdk.cashfree.com;
  style-src 'self' 'unsafe-inline' https://fonts.googleapis.com;
  ```

### 27. No backup encryption / offsite verification documented (LOW-MEDIUM)
- **Where:** `/home/ubuntu/backups/mongodb/navrang/` (per cron).
- **What:** Backups are created daily, but it is not verified whether they are encrypted, copied offsite, or tested for restore.
- **ELI5:** You make a photocopy of your ledger every night and leave it in the back room. If the building burns, the copy burns too.
- **Fix:** Encrypt backups with a key not stored on the VPS, copy to a separate object-storage bucket/location, and run monthly restore tests.
- **Evidence:** Backup cron exists but no documented encryption/offsite policy.

### 28. JWT payload leaks role/modules (information disclosure) (LOW)
- **Where:** `backend/app/utils/security.py` → `create_access_token()`.
- **What:** The JWT is base64-encoded, not encrypted. Anyone who sees the cookie can decode the user's role and allowed modules.
- **ELI5:** Your staff badge has your department printed on the outside. Not a key, but useful info for a thief.
- **Fix:** This is acceptable for an httpOnly cookie, but avoid putting PII in the JWT payload.
- **Evidence:**
  ```python
  data={"sub": user["username"], "role": user["role"], ...}
  ```

### 29. No WAF rules documented at the edge (LOW)
- **Where:** Cloudflare zone for `nj.zexus.co` / `api.nj.zexus.co`.
- **What:** We cannot verify from code whether Cloudflare proxying, WAF, bot management, or rate-limiting rules are enabled.
- **ELI5:** You have a security guard at the building entrance, but we have not checked if he is actually on duty.
- **Fix:** Confirm Cloudflare is proxied (orange cloud), enable "Bot Fight Mode," and create WAF rules to block common attack paths.
- **Evidence:** Not available in repo; requires Cloudflare dashboard audit.

### 30. Source maps blocked in nginx but not in build artifacts (LOW)
- **Where:** `frontend/nginx.conf`.
- **What:** `.map` files are blocked at the nginx layer, but the build may still produce them and they could be served if nginx is bypassed.
- **ELI5:** You put a "do not enter" sign on the blueprint room, but the blueprints are still in the hallway.
- **Fix:** Set `GENERATE_SOURCEMAP=false` in the frontend build so source maps are never produced in production.
- **Evidence:**
  ```nginx
  location ~* \.map$ { return 404; }
  ```

---

## Immediate Action Checklist (next 48 hours)

1. **Rotate all secrets** listed in #1 and update the VPS `.env` files (not committed).
2. **Enable Jinja autoescape** in `billing.py` (#2).
3. **Fix the three XSS holes** (#2, #3, #4).
4. **Add Redis password** and update `REDIS_URL` (#6).
5. **Remove MongoDB localhost port mapping** from `docker-compose.yml` (#7).
6. **Add rate limits** to at least billing, stock, gold_purchase, advance, exports, purge, sessions, settings, stock_import, stock_tally (#5).
7. **Stop tracking `.env` files** in Git (#1).

## Secret Rotation Required After Code Deploy

The following secrets must be regenerated **after** the code changes are deployed, because they are currently exposed in Git history:

- `JWT_SECRET_KEY` (64+ hex chars)
- `MONGO_ROOT_PASSWORD` and `MONGO_URL` app password
- `R2_ACCESS_KEY_ID` + `R2_SECRET_ACCESS_KEY`
- `ONESIGNAL_REST_API_KEY`
- `OPENAI_API_KEY`
- `Sentry DSN`
- `VAPID_PRIVATE_KEY` + `VAPID_PUBLIC_KEY`
- `IE1_FIRM_HASH` / `REACT_APP_SECOND_FIRM_HASH` (only if you change the passcode mechanism)
- New `GALLERY_ENCRYPTION_KEY` (Fernet base64)
- New `REDIS_PASSWORD`

**Note:** Rotating `JWT_SECRET_KEY` will log out every user. Do it during a maintenance window.

---

## How the fixes were validated

- Python syntax checked with `python3 -c "import ast; ast.parse(...)"` on every modified `.py` file.
- JS brace balance checked on modified `.js` files.
- No financial data fields were removed or altered.
- Soft-delete filters and firm-scoping guards were preserved.

---

*Report generated by security audit pass over the Navrang Jewellers ERP codebase.*
