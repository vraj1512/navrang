# Navrang Master Open-Items Ledger

**Verified:** 2026-10-27 against HEAD `395c454b`.
**Scope:** all 66 tracked markdown files in `downloads/navrang`.
**Method:** six verification agents (core docs, bug and security reports, `docs/`, `Plans/`, `personal md/`, READMEs and skills) plus manual checks. Every claim was checked against current code, tests, and git history. A commit message alone was not accepted as proof.
**What this file is:** the single list of unresolved work. Fixed, stale, duplicate, and non-actionable claims were cleared. Historical detail stays in the original files and in `docs/_verify/`.
**Open items:** 50. Everything here is unresolved. Resolved history is deliberately absent.
**Deleted sources:** 18 old status reports were removed after consolidation at the owner's request. Citations to them remain as provenance; the distilled evidence is in `docs/_verify/`. They are recoverable from git history before this deletion commit.
**How to use:** pick an ID, do the next action, then delete the entry. Do not add resolved history here.

## Priority board

| Priority | IDs | Why first |
|---|---|---|
| P0 | SEC-01, SEC-03, SEC-04, SEC-07, SEC-15, DEC-04, OPS-01 | Security exposure or money/data integrity |
| P1 | DEC-01 to DEC-03, DEC-05 to DEC-08, SEC-05, SEC-08 to SEC-14, OPS-02 to OPS-09, DOC-01 to DOC-04 | Owner decisions, live-data checks, small repo fixes |
| P2 | DOC-05, DOC-07 to DOC-10, DOC-14 to DOC-19, PERS-01 to PERS-03 | Documentation drift and personal planning |

---

## A. Owner decisions

- **[DEC-01] Staff pricing-field restriction.** Staff can no longer edit `making_charges`, `wastage_percent` or `diamond_charges`; only admin can. Confirm this matches the shop workflow, or add a permission flag. Evidence: `INVENTORY_STOCK_BUG_REPORT.md:286-302`, `backend/app/routers/stock.py` pricing guards. Type: decision.
- **[DEC-02] Public gallery live pricing.** `price_mode` defaults to `hidden`. Decide whether customers may ever see live gold rate plus making-charge breakdown, and whether `live` mode should stay. Evidence: `INVENTORY_STOCK_BUG_REPORT.md:304-320`, `backend/app/routers/stock_gallery.py`. Type: decision.
- **[DEC-03] Supplier-tag photo compulsory?** The stock plan says staff must attach both the jewellery photo and the supplier-tag photo. The code requires only the jewellery photo for non-admins; `supplier_tag_image_url` stays optional. Decide whether to enforce the second photo and add a test. Evidence: `docs/plans/2026-07-21-stock-module-admin-staff-redesign.md:10-11`, `backend/app/routers/stock.py:1019-1025`, `:1053-1062`. Type: decision.
- **[DEC-04] Tag 14153 orphan.** Stock tag 14153 is marked sold against invoice `IE1/0191`, which does not exist. The nightly consistency check now detects this, but the old record still needs a decision: recreate the invoice from audit trail or un-sell the piece. Evidence: `VERIFIED_ISSUES_REPORT.md:107-126`, commit `d767b834`. Type: external data.
- **[DEC-05] Tag 14726 and 14727-14755 gap.** The stock feature doc says tag 14726 exists and 29 tags are missing after a deletion. Check live `stock_items`, then either recover the range or record the gap as accepted. Evidence: `STOCK_SYSTEM_FEATURES.md:84-110`, `:139-158`. Type: external data.
- **[DEC-06] KYC unmasked in billing search.** `GET /billing/customer-search` returns full Aadhaar and PAN by explicit owner directive so staff can pre-fill bills. The security audit still lists this as open. Confirm it is an accepted risk, or mask it and require an admin reveal. Evidence: `backend/app/routers/billing.py:971-1005`, `SECURITY_AUDIT.md:54-56`. Type: decision.
- **[DEC-07] Cashfree campaign cap is monitoring only.** The tracker reports `monthly_cap_exceeded` but does not refuse a payment over the ₹20L monthly cap. Decide whether to hard-block or keep it as a dashboard warning. Evidence: `backend/app/routers/cashfree_payments.py:60`, `:358`, `:400`, `BUSINESS_RULES.md:613-615`. Type: decision.
- **[DEC-08] Hub dashboards are admin-locked.** `/orders/hub-dashboard`, `/operations/hub-dashboard` and `/analytics/hub-dashboard` require `admin`, while sidebar links use modules. Decide whether to keep admin-only or move to module access. Evidence: `frontend/src/App.js` hub routes, `ROUTING_ISSUES_QUICK_REF.md:96-105`. Type: decision.

## B. Security and data integrity

- **[SEC-01] Starlette CVE-2024-47874.** `starlette==0.37.2` is pinned with a known denial-of-service CVE. Bump FastAPI and Starlette to a supported pair, then rerun the backend suite. Evidence: `backend/requirements.txt:27,123`, `SECURITY_AUDIT.md:53`. Type: repo.
- **[SEC-03] OpenAI key goes through a third-party proxy.** The audit says the key is routed through `api.openai.fans`. Rotate the key and remove the proxy base URL, or document the proxy as accepted. Evidence: `SECURITY_AUDIT.md:48`, `backend/app/config/ai_config.py:30`, `backend/app/services/ai_provider_service.py:62-81`. Type: external and repo.
- **[SEC-04] API subdomain bypasses Cloudflare.** `api.nj.zexus.co` resolves straight to the origin IP `140.245.215.236`, so the WAF and proxy can be bypassed. Move the API DNS behind Cloudflare or restrict the origin to Cloudflare IPs. Evidence: `SECURITY_AUDIT.md:49-50`. Type: external.
- **[SEC-05] Scheduler containers have no healthcheck.** `scheduler` and `radhika-rates` run without a healthcheck, so a silent job outage is invisible. Add a lock-age or heartbeat check, or a container healthcheck. Evidence: `docker-compose.yml:116-140`, `CLAUDE.md:843`. Type: repo.
- **[SEC-07] Inventory balances still lack firm isolation.** The inventory report claims 19/19 fixed, but `inventory_balances` and `inventory_transactions` have no `firm_id` in the models, queries or indexes. NJ and IE1 still share one gold balance pool. Implement the migration or mark the report unapplied. Evidence: `backend/app/models/inventory.py:39-105`, `backend/app/routers/inventory.py`, `backend/app/database.py:448-456`. Type: repo.
- **[SEC-08] Customer-portal token is deterministic and never expires.** The token is `SHA256(order_id + phone + JWT_SECRET)[:32]`; anyone with the JWT secret can forge it, and links never expire. Use a random stored token with `expires_at`. Evidence: `backend/app/routers/customer_portal.py:52-64`, `SECURITY_AUDIT.md:188-197`. Type: repo.
- **[SEC-09] Gallery encryption falls back to the JWT secret.** `Config.GALLERY_ENCRYPTION_KEY or Config.JWT_SECRET_KEY` keeps gallery links coupled to the JWT secret when the dedicated key is unset. Fail closed in production. Evidence: `backend/app/routers/stock_gallery.py:66`, `SECURITY_AUDIT.md:199-207`. Type: repo.
- **[SEC-10] Pydantic models still allow mass assignment.** 70 write models use `extra = "ignore"` and only 5 use `extra = "forbid"`, so safety depends on each router whitelisting fields. Move create/update models to `forbid` or a shared base. Evidence: `backend/app/models`, `SECURITY_AUDIT.md:219-228`. Type: repo.
- **[SEC-11] Audit logs share the application database.** `audit_logs` is written with the app's own Mongo credentials, so a compromised backend can tamper with it. Use an insert-only user or an append-only sink. Evidence: `backend/app/utils/audit.py:68`, `SECURITY_AUDIT.md:289-297`. Type: repo.
- **[SEC-12] Containers run as root with no resource limits.** `docker-compose.yml` has no `user:` and no memory/CPU limits for mongodb, redis, backend, scheduler or frontend. Add non-root users and limits, especially after the Aug 28 memory incident. Evidence: `docker-compose.yml:12-160`, `SECURITY_AUDIT.md:299-304`. Type: repo.
- **[SEC-13] No dependency vulnerability scanning.** CI runs tests and a build, but no `pip-audit`, `safety`, `npm audit`, Dependabot or Renovate. Add a scan gate. Evidence: `.github/workflows/ci.yml`, `SECURITY_AUDIT.md:318-323`. Type: repo.
- **[SEC-14] CSP still allows `unsafe-inline` scripts.** `frontend/nginx.conf:24,83` keeps `script-src 'self' 'unsafe-inline'`. Move inline scripts out or add nonces/hashes, then drop `unsafe-inline`. Evidence: `frontend/nginx.conf:24,83`, `SECURITY_AUDIT.md:354-363`. Type: repo.
- **[SEC-15] Rotate the IE1 firm hash.** `SECURITY_AUDIT.md` has been deleted, so the hash is no longer in a tracked document, but it remains in git history. Rotate `IE1_FIRM_HASH` if it matches production. Evidence: git history before `c8d97405`. Type: external.

## C. External verification

- **[OPS-01] Backups and restore drill.** The nightly backup script exists, but cron, `last_backup.json` freshness, R2 upload and the restore-drill date live on the VPS. Check them and record the drill date in one place. Evidence: `docs/DEPLOYMENT_RUNBOOK.md:49`, `docs/DEPLOYMENT_RUNBOOK.md:139-142`, `BACKUP_NOTE.md`. Type: external.
- **[OPS-02] AiSensy webhook is dead by default.** `POST /api/webhooks/aisensy` returns 503 until `AISENSY_WEBHOOK_SECRET` is set. Register the callback URL and confirm delivery verdicts reach the ERP. Evidence: `backend/app/routers/aisensy_webhook.py:59`, `backend/app/config/__init__.py:196`, `docs/AISENSY.md:29`, `:91`. Type: external.
- **[OPS-03] Cashfree public pay page.** The repo has `/pay/:token`, but the approved public site `navrangjewellers.co.in/pay/...` still needs the page and CSP. Keep `CASHFREE_UI_ENABLED` off until the live check passes. Evidence: `docs/CASHFREE_GO_LIVE.md:66-68`, `docker-compose.yml:154`, `frontend/src/pages/PublicCashfreePayment.js`. Type: external.
- **[OPS-04] Online Munim live migration.** The import and rollback scripts are built, but the live customer migration is not. Resolve the three known data decisions first: Krisha Anandpara's invalid number, 22 mismatched invoice names, and 3 shared-phone pairs. Evidence: `CLAUDE.md:826`, `Plans/CUSTOMER_IMPORT_FAMILY_PLAN.md:332-344`, `backend/scripts/import_munim_customers.py`. Type: external.
- **[OPS-05] Invoice `NJ/1/INV/0044` float dust.** The code now uses Decimal for new money math, but the existing `grand_total = 185118.72164` still needs a one-time scrub or an explicit accept. Evidence: `VERIFIED_ISSUES_REPORT.md:133-153`, `backend/app/routers/billing.py:269-312`. Type: external data.
- **[OPS-06] RFID India region and bench test.** Confirm in writing with SRK that `ETSI` is the legal region for this firmware, then run the five-tag print and scan test and record the printer IP. Evidence: `Plans/RFID_BUILD_SESSION.md:48`, `:95`, `:102`, `android/utouch2-scanner/app/src/main/java/com/navrang/rfidscanner/scanner/RegionPolicy.kt:13-17`. Type: external hardware.
- **[OPS-07] Market-rate widget endpoint.** The Android and iOS widgets call `https://navrangjewellers.co.in/api/rates`, not this backend. Confirm the public endpoint is live and returns the expected `rates` and `market` shapes, or point the widgets at a real backend route. Evidence: `widgets/README.md:20`, `widgets/android/app/src/main/java/ai/navrang/widget/GoldRatesWidget.kt:72`, `widgets/ios/navrang-gold.js:14`. Type: external.
- **[OPS-08] Live deployment snapshot.** `CLAUDE.md` claims `/VERSION` is `1943d20` and the API health is `ok`, but that is older than HEAD. Fetch both and record the current live value. Evidence: `CLAUDE.md:12-14`. Type: external.
- **[OPS-09] Confirm the five secrets were rotated on the VPS.** The audit's current rotation section still lists JWT, Mongo, R2, OpenAI/VAPID and Redis, while its 2026-10-22 update says no live secret was ever in history. Check the live `.env` and confirm the old values fail. Evidence: `SECURITY_AUDIT.md:17-20`, `:411-426`. Type: external.
- **[OPS-10] The Counter is marked "implemented, pending deploy".** `/command-center` and the rollback `/command-center-old` exist in the router, but the live build state is unverified. Check the deployed frontend hash and update the note. Evidence: `design/README.md:27`, `frontend/src/App.js:201`, `:211`. Type: external.
- **[OPS-11] iOS widget output table is a dated live observation.** The medium/small/failure figures were recorded on 2026-09-28. Rerun `node widgets/ios/test-harness.mjs` against the production feed and refresh or drop the table. Evidence: `widgets/README.md:104-110`, `widgets/ios/test-harness.mjs`. Type: external.
- **[OPS-12] BIS verification production smoke.** F1-F10 live BIS verification (`backend/app/services/bis_huid_service.py`, HUID Manager badges, stock-tag verify, hallmark-return precheck, nightly recheck) shipped 2026-11-20. After deploy: verify one real HUID through the UI, confirm the 4:00 IST `huid_nightly_recheck` job registers in scheduler logs, and watch the first nightly run for BIS rate-limit errors. Evidence: `Plans/HUID_BIS_VERIFICATION_PLAN.md`, commit `2b5da94f`. Type: external.
- **[OPS-13] BIS credential lifecycle decision.** The BIS Care API login currently uses the public app credentials (defaults in `bis_huid_service.py`, overridable via `BIS_API_EMAIL`/`BIS_API_PASSWORD`). BIS could rotate or revoke them at any time; verification then degrades to "check failed" without blocking workflows. Decide whether to create a dedicated account and set the env vars on the VPS, and whether a login-failure alert should notify the owner. Evidence: `backend/app/services/bis_huid_service.py`, `backend/app/config/__init__.py`. Type: decision.
- **[OPS-14] HUID sweep exceptions need physical review.** The 2026-11-20 full BIS sweep found 5 HUID codes recorded on two different in-stock tags each, 12 codes absent from BIS, and ~60 issue_date/weight mismatches on stock pieces. The 5 duplicate-code pairs need the physical pieces checked; then decide whether to bulk-correct stock issue_dates to BIS values. Evidence: `docs/HUID_BIS_SWEEP_20261120.md`, VPS `~/backups/huid-stock-sweep-20261120.log`. Type: external data.

## D. Repo and documentation cleanup

- **[DOC-01] DESIGN `ink-mute` fails WCAG AA.** `DESIGN.md:31` uses `#8A7565` at 4.36:1. The ledger already uses `#7E6C5C` at 5.02:1. Change the shared token or record the exception. Evidence: `DESIGN.md:31`, `frontend/src/features/ledger/ledger.css:20`. Type: repo.
- **[DOC-04] Supplier-ledger "Copy supplier link" action is missing.** The plan's action inventory requires it and the definition of done says every action must be reachable. Add `/ledger?supplier=<id>` clipboard copy or delete the action from the plan. Evidence: `Plans/SUPPLIER_LEDGER_2.0_PLAN.md:20`, `:241`, `frontend/src/pages/LedgerViewV2.js:609-673`. Type: repo.
- **[DOC-05] `docs/AISENSY.md` is stale.** It says no webhook exists, review requests are not wired, and three campaigns cover all scenarios. Current code has the webhook, the review-request endpoint, and five campaign slots. Update or supersede the file. Evidence: `docs/AISENSY.md:29`, `:93-95`, `:131-135`, `backend/app/routers/aisensy_webhook.py:63`, `backend/app/config/__init__.py:192-208`. Type: repo.
- **[DOC-07] `docs/DEPLOYMENT_RUNBOOK.md` image-tag claim is wrong.** It says every image is tagged with its git SHA; `deploy.sh` tags images `deploy-YYYYMMDD-HHMM`. Correct the rollback explanation. Evidence: `docs/DEPLOYMENT_RUNBOOK.md:14`, `deploy.sh:314-316`. Type: repo.
- **[DOC-08] `docs/TESTING.md` body still describes 37 failures.** The new status block is correct, but the body still reads as current. Rewrite the measured baseline or clearly mark the old section historical. Evidence: `docs/TESTING.md:3-6`, `:31-128`. Type: repo.
- **[DOC-09] `NAVRANG_COLOR_PALETTE.md` contradicts `DESIGN.md`.** The palette doc says emerald brand and amber accent; `DESIGN.md` specifies cream, gold and wine and forbids the emerald scheme. Add a superseded banner or merge the useful parts. Evidence: `NAVRANG_COLOR_PALETTE.md:10-15`, `DESIGN.md:24-45`. Type: repo.
- **[DOC-10] `CONTEXT.md` has three contradictions.** It says the `barcode` field was removed while billing still reads it; it says `stock_items` are firm-scoped while `CLAUDE.md` lists them as shared; it says silver is undesigned while silver import tooling exists. Reconcile each with the code. Evidence: `CONTEXT.md:15`, `:76`, `:151`, `:152`, `:164`, `backend/app/database.py:680`, `backend/app/routers/billing.py:227`, `backend/scripts/import_silver_items.py`. Type: repo.
- **[DOC-14] Backlog items not yet scheduled.** 69 native `window.confirm()` calls, an async-button loading-state audit, and the permission coverage audit are all open backlog. Evidence: `FRONTEND_BUG_REPORT.md:120-160`, `frontend/src`, `CLAUDE.md:823-830`. Type: repo.
- **[DOC-15] Customer-advances endpoint has no caller.** `GET /advances/customer/{customer_id}` exists but no frontend caller was found. Delete it or add the screen that uses it. Evidence: `backend/app/routers/advance.py:260`, `frontend/src`. Type: repo.
- **[DOC-17] `.claude` skills call graph tools that do not exist.** The four skills start with `get_minimal_context` and name `semantic_search_nodes_tool`, `query_graph_tool`, `refactor_tool` and similar tools. This repo exposes the `graphify` CLI and MCP server instead, so the skills fail on their first step. Rewrite them against `graphify query`, `graphify path`, `graphify explain` and the graphify MCP tools. Evidence: `.claude/skills/debug-issue/SKILL.md:12-25`, `.claude/skills/explore-codebase/SKILL.md:12-26`, `.claude/skills/refactor-safely/SKILL.md:12-16`, `.claude/skills/review-changes/SKILL.md:12-15`. Type: repo.
- **[DOC-18] Silver master import is never read by the app.** The silver guide promises item-name suggestions and melting/touch auto-fill, but `silver_item_master` is written by the import script and read nowhere in `backend/` or `frontend/`. The Stock Entry field is a plain text input. Either wire the lookup or mark the import as catalog-only. Evidence: `backend/scripts/README_SILVER_IMPORT.md:90-95`, `backend/scripts/import_silver_items.py:101-126`, `frontend/src/pages/StockEntry.js:907`. Type: repo.
- **[DOC-19] Silver import README uses a dead path.** It tells the operator to `cd /Users/vrajanandpara/documents/github/navrang/backend/scripts`, but that checkout does not exist. Use a repo-relative `cd backend/scripts`. Evidence: `backend/scripts/README_SILVER_IMPORT.md:63`. Type: repo.

## E. Personal and business

- **[PERS-01] Personal identifiers are in git history.** Phone numbers, date and time of birth, and device details are in `personal md/` and were committed. The GitHub repo API returns 404, so it is probably private, but visibility is unconfirmed. Confirm private, then decide whether to purge history with `git filter-repo`. Evidence: `personal md/About_Vraj_Anandpara.md:255-257`, `:337-339`, `personal md/Health_Lifestyle_Goals.md:6-8`. Type: external.
- **[PERS-02] White-label launch window has passed.** The plan targets April to August 2026 for the first external customers, but there is no tenant or organisation model in the backend. Decide whether to build tenancy, re-date, or drop the plan. Evidence: `personal md/SaaS_Projects.md:18`, `:68-70`, `backend/app`. Type: decision.
- **[PERS-03] Client-acquisition goal is expired and unmeasured.** The plan targets one paying client by 20 March 2026, and the leads tracker is still an empty template. Close it as missed or re-date it and fill the tracker. Evidence: `personal md/CLIENT_ACQUISITION_MASTERPLAN.md:3`, `personal md/LEADS_TRACKER.md:10-21`. Type: external.

---

## Working tree note

An unrequested customer-feature change set is present in the working tree. It is not part of this ledger. A snapshot from an earlier pass is in `stash@{0}`. The live files were left untouched because a separate session may be actively editing them. Do not commit them with documentation work.

## Coverage

All 66 tracked markdown files were triaged. The full file list is in `docs/_verify/MANIFEST.md`.

| Group | Files | Verification detail |
|---|---|---|
| Core | 6 remaining; 2 old status notes deleted | `docs/_verify/core.md` |
| Bug and security reports | 12 reports deleted after consolidation | `docs/_verify/bugs.md`, `docs/_verify/bugs_validation.md`, `docs/_verify/bugs_coverage_matrix.md` |
| `docs/` | 10 remaining; 3 old reports deleted | `docs/_verify/docs.md` |
| Plans and notebook | 5 plans plus 2 notebook files remain; 1 old plan deleted | `docs/_verify/plans.md` |
| Personal | 12 files remain | `docs/_verify/personal.md` |
| READMEs, skills, changelog | 13 files remain | `docs/_verify/readmes.md` |

Everything not listed above was cleared after code, test, or commit verification. Classification detail is in `docs/_verify/`.