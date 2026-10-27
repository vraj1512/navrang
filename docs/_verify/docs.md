# docs verification

HEAD: `395c454b` (working tree dirty; verification run on current tree, baseline counts cross-checked at HEAD test file set).

## OPEN

- [DOC-01] AiSensy webhook secret is an unset server-side prerequisite
  - Claim: AiSensy delivery status is dashboard-only and no webhook is built.
  - Source: `docs/AISENSY.md:29`, `docs/AISENSY.md:91`
  - Evidence: `backend/app/routers/aisensy_webhook.py:59` requires `AISENSY_WEBHOOK_SECRET`; `backend/app/config/__init__.py:196` defaults it to empty, so the endpoint returns 503 until the env var is set on the VPS.
  - Why still open: the endpoint exists but is disabled without a live secret, and the doc does not mention it.
  - Next action: confirm whether `AISENSY_WEBHOOK_SECRET` is set in the VPS `.env` and register the callback URL; update `AISENSY.md` either way.
  - Verification: external

- [DOC-02] Nightly 20:30 UTC backup and restore drill are asserted, not repo-enforced
  - Claim: a nightly 20:30 UTC backup exists and the restore path has been practised once.
  - Source: `docs/DEPLOYMENT_RUNBOOK.md:49`, `docs/DEPLOYMENT_RUNBOOK.md:139-142`
  - Evidence: `backend/scripts/backup_mongo.sh` exists and writes a status file, but no cron entry or schedule is in the repo; `CLAUDE.md:766` only states the root crontab time.
  - Why still open: crontab and restore-drill history live on the VPS, not in Git.
  - Next action: check `crontab -l` on the VPS and confirm `last_backup.json` is fresh; record the drill date in the runbook.
  - Verification: external

- [DOC-03] Cashfree approved-domain `/pay/{token}` route is still not live
  - Claim: `navrangjewellers.co.in/pay/test-token` returns 404 and Cashfree must stay disabled until that site ships the page and CSP.
  - Source: `docs/CASHFREE_GO_LIVE.md:66-68`
  - Evidence: repo has the route (`frontend/src/pages/PublicCashfreePayment.js`) and `docker-compose.yml:154` gates it behind `CASHFREE_UI_ENABLED`, but the public website build is not in this repo.
  - Why still open: depends on external website deployment and live HTTP checks.
  - Next action: re-run the 404/CSP check against the approved domain before enabling `CASHFREE_UI_ENABLED`.
  - Verification: external

- [DOC-04] "CASHFREE_UI_ENABLED=true is already set live"
  - Claim: the Cashfree panel and its WhatsApp button are visible in production today.
  - Source: `docs/AISENSY.md:71`
  - Evidence: `docker-compose.yml:154` maps `CASHFREE_UI_ENABLED` to `REACT_APP_CASHFREE_ENABLED` at frontend build time; the value is only knowable from the deployed image.
  - Why still open: build-time env on the VPS.
  - Next action: inspect the served JS or `.env` used for the live frontend build.
  - Verification: external

- [DOC-05] `barcode` vs `tag_number` identity audit still needs real invoice-line data
  - Claim: legacy `barcode` naming may be dangerous and must be checked against real invoice line data before changing code.
  - Source: `docs/APP_STUDY_A_TO_Z.md:353-364`
  - Evidence: still present at `backend/app/database.py:680` (sparse unique `barcode` index), `backend/app/routers/billing.py:1360` (sold/restore keyed on `item["barcode"]`), `frontend/src/pages/POSNew.js:115-120`.
  - Why still open: resolver is that `barcode` holds the tag number as a string; confirming it needs production data sampling.
  - Next action: read-only Mongo sample of `invoices.items.barcode` vs `stock_items.id` on the VPS.
  - Verification: external

- [DOC-06] `server.py` still advertises "74 endpoints / 15 router modules"
  - Claim: the header comment is stale and misleads future debugging.
  - Source: `docs/APP_STUDY_A_TO_Z.md:96`, `docs/APP_STUDY_A_TO_Z.md:381-383`
  - Evidence: `backend/server.py:5` still says it; the file imports far more routers (`backend/server.py:31-110`).
  - Why still open: comment not corrected at HEAD.
  - Next action: replace the sentence with a neutral "routers are registered in `app/routers/__init__.py`" line.
  - Verification: repo

- [DOC-07] Supplier-tag photo is not compulsory for staff stock entry
  - Claim: both the jewellery photo and the supplier-tag photo are compulsory for the operator (VIVEK) and optional for the owner (VRJA).
  - Source: `docs/plans/2026-07-21-stock-module-admin-staff-redesign.md:10-11`, `docs/plans/...:107`
  - Evidence: `backend/app/routers/stock.py:1019-1025` requires only `image_urls` (jewellery image) for non-admins; `supplier_tag_image_url` is optional at `backend/app/routers/stock.py:1053-1062`; `backend/tests/test_stock_import_workflow.py:125` covers only the jewellery photo.
  - Why still open: the plan's safety rule "VIVEK cannot finish an item without both photos" is only half enforced.
  - Next action: decide whether the supplier-tag photo stays optional; if not, add it to the non-admin `missing` check and a test.
  - Verification: repo

## FIXED

- [DOC-08] 37 failing tests are fixed
  - Claim: the 37 pre-existing failures (35 backend, 2 frontend) on a clean HEAD are fixed.
  - Source: `docs/TESTING.md:3-6`, `docs/TESTING.md:77-128`
  - Verified by: current code; ran `backend/.venv/bin/python -m pytest -q` -> `1518 passed, 16 skipped` (working tree; 1503 at HEAD plus 15 new untracked tests), and frontend `craco test --ci` -> `48 suites / 288 tests passed`.
  - Test: `backend/tests/test_billing_finalize_transaction.py`, `backend/tests/test_rag_openai.py`, `frontend/src/components/Sidebar.test.js`, `frontend/src/pages/AdvanceMoney.test.js`

- [DOC-09] CI now runs the frontend test suite
  - Claim: CI runs frontend tests, not just a build.
  - Source: `docs/TESTING.md:5`, `docs/TESTING.md:67-69`
  - Verified by: `.github/workflows/ci.yml:75-80` ("Run frontend tests": `npx craco test --watchAll=false --ci`), followed by the build gate.
  - Test: n/a

- [DOC-10] `refresh_rag_index` now has a scheduler max-age entry
  - Claim: `refresh_rag_index` had no `JOB_MAX_AGE_SECONDS` entry, so staleness was unmonitored.
  - Source: `docs/TESTING.md:115-117`
  - Verified by: `backend/app/scheduler/heartbeat.py:57` (`"refresh_rag_index": 10 * 3600`).
  - Test: `backend/tests/test_scheduler_heartbeat.py`

- [DOC-11] Payment reminders read `contact` and show a specific 503
  - Claim: reminders read the customer `contact` field and a 503 shows "WhatsApp is not switched on yet".
  - Source: `docs/AISENSY.md:15-18`
  - Verified by: `backend/app/routers/reminders.py:298-301`, `frontend/src/pages/PaymentReminders.js:102`, `frontend/src/components/billing/SplitCollectionModal.js:239`.
  - Test: `backend/tests/test_aisensy_service.py`

- [DOC-12] Per-device session revocation is enforced
  - Claim: revocation is enforced during authentication by checking the current cookie's session hash.
  - Source: `docs/USER_ACCESS_SYSTEM_V2.md:112-114`
  - Verified by: `backend/app/dependencies.py:119-126` (session record `is_active`/`revoked`/`expires_at` check, 401 on revoked).
  - Test: `backend/tests/` session/permission suites (full suite green)

- [DOC-13] Access System v2 catalog, legacy aliases and audit event are present
  - Claim: legacy module IDs resolve at read time, five profiles are server-owned, and denied requests write an `access_denied` audit event with user/method/path/permission/IP.
  - Source: `docs/USER_ACCESS_SYSTEM_V2.md:45-80`, `docs/USER_ACCESS_SYSTEM_V2.md:94-95`
  - Verified by: `backend/app/permissions.py:14-22` (aliases), `:195-248` (5 profiles), `backend/app/routers/users.py:228-233` (catalog endpoint), `backend/app/dependencies.py:23-47` (audit event fields), `backend/app/routers/users.py:492` (activity endpoint).
  - Test: backend suite green

## STALE

- [DOC-14] AiSensy webhook "not built"
  - Claim: no webhook endpoint exists; delivery status is dashboard-only.
  - Source: `docs/AISENSY.md:93-95`
  - What is true now: `backend/app/routers/aisensy_webhook.py:63` implements `POST /api/webhooks/aisensy` with an `x-aisensy-secret` HMAC check, mounted at `backend/server.py:455` (commit `c6707fa8`).

- [DOC-15] Scenario 28 "Feedback / review request" listed as template-needed
  - Claim: review/feedback requests are not wired.
  - Source: `docs/AISENSY.md:131`
  - What is true now: `backend/app/routers/billing.py:2470` exposes `POST /invoices/{invoice_id}/review-request`, and `backend/app/services/aisensy_service.py:61-67` gates it on `AISENSY_REVIEW_ENGLISH_CAMPAIGN` / `AISENSY_REVIEW_GUJARATI_CAMPAIGN`.

- [DOC-16] "3 campaigns cover 21 rows"
  - Claim: three campaigns cover all wired WhatsApp scenarios.
  - Source: `docs/AISENSY.md:135`
  - What is true now: five campaign slots exist: payment link, reminder, order (`backend/app/config/__init__.py:192`), review EN and review GU (`:199-208`).

- [DOC-17] TESTING headline still says 37 tests fail and CI ignores frontend
  - Claim: "37 tests fail on a clean HEAD" and "CI never runs the frontend suite at all".
  - Source: `docs/TESTING.md:63-75`, `docs/TESTING.md:36` ("729 tests, 72 files"), `docs/TESTING.md:49` ("154 tests, 29 files")
  - What is true now: `1518 passed, 16 skipped` backend and `48 suites / 288 tests` frontend today; `.github/workflows/ci.yml:75-80` runs the frontend tests. The status update at `docs/TESTING.md:3-6` corrects it, but the body still reads as current.

- [DOC-18] "Every deployed image is tagged with its git SHA"
  - Claim: image rollback works by re-tagging the previous git SHA.
  - Source: `docs/DEPLOYMENT_RUNBOOK.md:14`
  - What is true now: images are tagged `deploy-YYYYMMDD-HHMM` (`deploy.sh:314-316`); `GIT_SHA` is only baked into the frontend `/VERSION` (`docker-compose.yml:157`, `deploy.sh:326`).

- [DOC-19] "No frontend test files were found"
  - Claim: the repo has no frontend tests.
  - Source: `docs/APP_STUDY_A_TO_Z.md:349`
  - What is true now: 48 frontend suites / 288 tests pass (e.g. `frontend/src/components/TagProfileSettings.test.js`, `frontend/src/pages/StockList.printflow.test.js`).

- [DOC-20] "Test coverage is small" (3 backend files)
  - Claim: only `test_gst_state_codes.py`, `test_jewellery_validation.py`, `test_money_utils.py` exist.
  - Source: `docs/APP_STUDY_A_TO_Z.md:343-347`
  - What is true now: 136 files under `backend/tests/`, 1518 passing tests.

- [DOC-21] POS scan placeholder "NAV-26-xxxxxxxx"
  - Claim: the POS scan field still shows the legacy `NAV-26-xxxxxxxx` placeholder.
  - Source: `docs/APP_STUDY_A_TO_Z.md:362`
  - What is true now: no `NAV-26` string exists in `frontend/src`; `POSNew.js:1110` posts the scanned tag to `/stock/pos/{tag}`.

- [DOC-22] Online Munim customer records "have not been written to MongoDB"
  - Claim: the 1,382 mapped customers are review artifacts only and were never imported.
  - Source: `docs/ONLINE_MUNIM_MIGRATION_REPORT_2026-07-18.md:80-83`
  - What is true now: `backend/scripts/import_munim_customers.py` (commits `96d81f25`, `9aa2c440`, `36c7f7ba`) imports them with `--stage`/`--commit`, and `backend/scripts/rollback_munim_customers.py` exists for rollback.

- [DOC-23] Stock plan's "One answer needed" is resolved in code
  - Claim: it is still undecided whether the operator attaches every label and scans all attached items together before bulk verification.
  - Source: `docs/plans/2026-07-21-stock-module-admin-staff-redesign.md:120-122`
  - What is true now: `android/utouch2-scanner/app/src/main/java/com/navrang/rfidscanner/ui/batch/VerifyBatchActivity.kt:138-141` loads a batch, shows expected/found/missing and posts verification; `frontend/src/features/stock/StockBatchDetail.js:317` instructs "Print and attach ... attach every label to the matching item".

## DUPLICATE

- [DOC-24] Duplicate statement of the stale webhook gap
  - Duplicate of: [DOC-14]
  - Source: `docs/AISENSY.md:29`

## NON-ACTIONABLE

- [DOC-25] Order module changelog
  - Source: `docs/ORDER_MODULE_UPDATE_2026-04-30.md:1-192`
  - Reason: changelog (spot-checked claims hold: `OrderPipeline.js`, `KarigarDashboard.js`, `OrderReports.js`, `OrderTemplates.js` exist; `orders.py:2892` today-stats, `:2959` clone, `:3097` templates; `OrderForm.js:126` 10s autosave, `:39-43` HSN map).

- [DOC-26] WisprFlow product recommendation
  - Source: `docs/ORDER_MODULE_UPDATE_2026-04-30.md:146-168`
  - Reason: background/personal

- [DOC-27] Tag & label profile guide
  - Source: `docs/TAG_PROFILES.md:1-112`
  - Reason: README-style reference; spot-checked accurate (`backend/app/label_profiles/srk_tags.json` size_mm 103, barcode height 34, density 12, speed 3; API table matches `backend/app/routers/stock.py:2880-4672`; tests exist).

- [DOC-28] App study maps, flows and architecture prose
  - Source: `docs/APP_STUDY_A_TO_Z.md:7-330`
  - Reason: background; checked items hold (`backend/server.py:175-292` middleware, `backend/server.py:147-149` docs disabled in production, `frontend/src/App.js:148-150` role redirects, `docker-compose.yml:80-81,161-162` localhost ports).

- [DOC-29] Agent skill configuration docs
  - Source: `docs/agents/domain.md:1-35`, `docs/agents/issue-tracker.md:1-22`, `docs/agents/triage-labels.md:1-15`
  - Reason: skill; `CONTEXT.md` exists and `docs/adr/` is intentionally lazy, remote is `github.com/vraj1512/navrang` so the `gh` convention is plausible.

- [DOC-30] Cashfree release policy and sandbox acceptance checklist
  - Source: `docs/CASHFREE_GO_LIVE.md:7-41`, `docs/CASHFREE_GO_LIVE.md:70-94`
  - Reason: README-style policy; defaults match `backend/app/config/__init__.py:135-240` (`settled`, posting/refunds false, postable groups upi/net_banking/bank_transfer), with production guards at `:356-383`.