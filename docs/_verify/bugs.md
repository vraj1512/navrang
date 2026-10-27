# bug and security reports verification

Verified against HEAD `395c454b` (2026-10-27). Group: `VERIFIED_ISSUES_REPORT.md`, `SECURITY_AUDIT.md`, `INVENTORY_STOCK_BUG_REPORT.md`, `ROUTING_ANALYSIS.md`, `ROUTING_ISSUES_QUICK_REF.md`, `GST_BUG_ANALYSIS.md`, `GST_BUG_FIXED.md`, `GST_DELIVERY_LOCATION_FIX.md`, `FRONTEND_BUG_AUDIT_REPORT.md`, `FRONTEND_BUG_REPORT.md`, `FRONTEND_FINAL_REPORT.md`, `FRONTEND_FIXES_ELI5.md`.

## OPEN

- [BUG-01] Starlette CVE-2024-47874
  - Claim: `starlette==0.37.2` carries a known denial-of-service CVE.
  - Source: `SECURITY_AUDIT.md:53`
  - Evidence: `backend/requirements.txt:123` still pins `0.37.2`; `fastapi==0.110.1` at `:27`.
  - Why still open: the dependency was not bumped.
  - Next action: bump FastAPI and Starlette, then rerun the backend suite.
  - Verification: repo

- [BUG-02] Gallery share write actions use view permission
  - Claim: create, update and duplicate of stock-gallery shares require only `stock.view`.
  - Source: `SECURITY_AUDIT.md:54`
  - Evidence: `backend/app/routers/stock_gallery.py:656` (`create_gallery_share`), `:744` (`update_gallery_share`), `:836` (`duplicate_gallery_share`) all use `Depends(require_stock_view)`.
  - Why still open: a view-only user can create or duplicate a public share.
  - Next action: move the three endpoints to `require_stock_edit` or an admin guard.
  - Verification: repo

- [BUG-03] OpenAI key through a third-party proxy
  - Claim: the key is routed through `api.openai.fans`.
  - Source: `SECURITY_AUDIT.md:48`
  - Evidence: `backend/app/config/ai_config.py:30` and `backend/app/services/ai_provider_service.py:62-81` honour `OPENAI_BASE_URL`; the live value is on the VPS.
  - Why still open: the proxy value and key rotation are host state.
  - Next action: rotate the key, remove the proxy, or document the accepted risk.
  - Verification: external

- [BUG-04] API subdomain bypasses Cloudflare
  - Claim: `api.nj.zexus.co` resolves to the origin IP.
  - Source: `SECURITY_AUDIT.md:49-50`
  - Evidence: DNS and WAF state, not repo state.
  - Why still open: needs a DNS and edge check.
  - Next action: move the API DNS behind Cloudflare or restrict the origin to Cloudflare IPs.
  - Verification: external

- [BUG-05] Scheduler containers lack healthchecks
  - Claim: a silent scheduler outage is invisible.
  - Source: `CLAUDE.md:843`
  - Evidence: `docker-compose.yml:116-140` defines `scheduler` and `radhika-rates` without a `healthcheck`.
  - Why still open: no healthcheck or lock-age alert.
  - Next action: add a heartbeat or container healthcheck.
  - Verification: repo

- [BUG-06] Tag 14153 orphan
  - Claim: a sold stock item points at a missing invoice.
  - Source: `VERIFIED_ISSUES_REPORT.md:107-126`
  - Evidence: the nightly consistency check and atomic IE1 clear shipped in `d767b834`, but the data was not healed.
  - Why still open: reproducing or un-selling the record needs live data.
  - Next action: owner decision on invoice restore versus un-sell.
  - Verification: external

- [BUG-07] Cashfree campaign cap is not enforced
  - Claim: the monthly ₹20L cap is monitored but not blocked.
  - Source: `BUSINESS_RULES.md:613-615`
  - Evidence: `backend/app/routers/cashfree_payments.py:60` defines the cap; `:358` and `:400` only report `monthly_cap_exceeded`; no refuse path.
  - Why still open: it is a dashboard warning only.
  - Next action: decide whether to hard-block or accept monitoring.
  - Verification: repo and decision

## FIXED

- [BUG-08] Issue 3 transactions
  - Claim: settlements and supplier returns were not atomic.
  - Source: `VERIFIED_ISSUES_REPORT.md:107-129`
  - Verified by: `backend/app/routers/settlements.py:260-283` and `backend/app/routers/supplier_returns.py:188-189` use `session.with_transaction`; commit `e8d7fc40`.
  - Test: backend suite green

- [BUG-09] Issue 4 money math
  - Claim: invoice money used floats and two rounding helpers.
  - Source: `VERIFIED_ISSUES_REPORT.md:133-153`
  - Verified by: `backend/app/routers/billing.py:46` imports `money_utils`; `:269-312` uses Decimal HALF_UP; `backend/app/routers/cashfree_payments.py:86-95` also uses Decimal HALF_UP; commit `e8d7fc40`.
  - Test: `backend/tests/test_money_utils.py`

- [BUG-10] Issue 5 firm-scoped stock
  - Claim: stock items lack `firm_id`.
  - Source: `VERIFIED_ISSUES_REPORT.md:156-177`
  - Verified by: `backend/app/routers/stock.py:1365-1366` states stock is shared by owner decision; no `firm_id` filter is intended.
  - Test: n/a

- [BUG-11] Secrets in git
  - Claim: live secrets were committed.
  - Source: `SECURITY_AUDIT.md:17-20`
  - Verified by: the audit's own 2026-10-22 update says only scaffold `.env` values were committed; `git ls-files` has no `.env`; `SECURITY_AUDIT.md:102-106` shows redacted values.
  - Test: n/a

- [BUG-12] XSS and autoescape
  - Claim: invoice, delivery and gold-purchase renderers had stored XSS.
  - Source: `SECURITY_AUDIT.md:31-33`
  - Verified by: `backend/app/routers/billing.py:6316-6318` and `backend/app/services/invoice_renderer.py:295-297` use `select_autoescape`.
  - Test: backend suite green

- [BUG-13] Global rate limit
  - Claim: many routers had no rate limits.
  - Source: `SECURITY_AUDIT.md:21-22`
  - Verified by: the audit measured 599 requests then 429; `backend/server.py:358-372` wires SlowAPI; `auth.py:54` and `webauthn.py:364,559` add tighter limits.
  - Test: `backend/tests/conftest.py` resets rate-limit state

- [BUG-14] Frontend AppLayout and CI
  - Claim: 42 pages lacked navigation and CI skipped frontend tests.
  - Source: `FRONTEND_BUG_REPORT.md:76-90`, `docs/TESTING.md:67-69`
  - Verified by: commit `395c454b` wrapped 27 routes and added the frontend test step; `AnalyticsHubDashboard` and `Updates` remain as DOC-03 in `MASTER.md`.
  - Test: frontend tests and build pass

- [BUG-15] GST and inventory bug reports
  - Claim: GST tax override, stock validation, inventory race and audit gaps.
  - Source: `GST_BUG_FIXED.md`, `GST_DELIVERY_LOCATION_FIX.md`, `INVENTORY_STOCK_BUG_REPORT.md`
  - Verified by: the inventory report says 19/19 fixed; the GST fixes are in `backend/app/routers/billing.py` and the stock guards are in `backend/app/routers/stock.py` and `inventory.py`.
  - Test: backend suite green

## STALE

- [BUG-16] VERIFIED_ISSUES_REPORT says backups are broken
  - Claim: 19 consecutive backup failures and no alert.
  - Source: `VERIFIED_ISSUES_REPORT.md:24-73`
  - What is true now: the same file's status block says `backup_mongo.sh` v2 is deployed and the restore drill passed; commit `4267ecac` repaired backups and backup health.

- [BUG-17] ROUTING reports say module IDs mismatch
  - Claim: frontend `billing.create`/`billing.view` do not match backend constants.
  - Source: `ROUTING_ISSUES_QUICK_REF.md:44-90`
  - What is true now: `backend/app/permissions.py:41-42` defines both action IDs and `frontend/src/App.js:898-928` uses them.

- [BUG-18] FRONTEND_FINAL_REPORT pending decisions
  - Claim: 29 pages lack AppLayout and Challan/Reminders routes mismatch.
  - Source: `FRONTEND_FINAL_REPORT.md:81-115`
  - What is true now: commit `395c454b` wrapped the list; Challan and Payment Reminders routes already carry `requiredModules` at `frontend/src/App.js:965-1010` and `:665`.

## DUPLICATE

- [BUG-19] Three frontend reports repeat the same AppLayout finding
  - Duplicate of: [BUG-14]
  - Source: `FRONTEND_BUG_AUDIT_REPORT.md:255`, `FRONTEND_BUG_REPORT.md:76`, `ROUTING_ISSUES_QUICK_REF.md:5`

## NON-ACTIONABLE

- [BUG-20] FRONTEND_FIXES_ELI5 narrative
  - Source: `FRONTEND_FIXES_ELI5.md:1-170`
  - Reason: historical explanation of fixed bugs

- [BUG-21] GST bug narratives
  - Source: `GST_BUG_ANALYSIS.md`, `GST_BUG_FIXED.md`, `GST_DELIVERY_LOCATION_FIX.md`
  - Reason: historical fix records