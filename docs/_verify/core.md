# core docs verification

Verified against HEAD `395c454b` (2026-10-27). Group: `AGENTS.md`, `CLAUDE.md`, `CONTEXT.md`, `BUSINESS_RULES.md`, `DESIGN.md`, `NAVRANG_COLOR_PALETTE.md`, `STOCK_SYSTEM_FEATURES.md`, `BACKUP_NOTE.md`.

## OPEN

- [CORE-01] CLAUDE.md still lists three engineering pendings
  - Claim: permission coverage audit, market-rate widget endpoint, and GST auto-submission are still pending.
  - Source: `CLAUDE.md:823-830`
  - Evidence: only `auth.py` and `webauthn.py` carry `@limiter.limit`; the widget calls an external `https://navrangjewellers.co.in/api/rates`; `backend/app/routers/einvoice.py:233` only stores a pasted IRN.
  - Why still open: none of the three is completed in this repo.
  - Next action: decide priority; the permission audit is the security-relevant one.
  - Verification: repo

- [CORE-02] DESIGN.md `ink-mute` fails WCAG AA
  - Claim: the shared token should be corrected after the ledger shipped a darker value.
  - Source: `DESIGN.md:31`
  - Evidence: `#8A7565` is 4.36:1 on white; `frontend/src/features/ledger/ledger.css:20` uses `#7e6c5c` at 5.02:1.
  - Why still open: only the ledger-local token changed.
  - Next action: change `DESIGN.md:31` to `#7E6C5C` or record a deliberate exception.
  - Verification: repo

- [CORE-03] server.py header advertises 74 endpoints and 15 routers
  - Claim: the file header is stale.
  - Source: `backend/server.py:5`
  - Evidence: `backend/server.py:31-110` imports far more than 15 routers.
  - Why still open: the comment was not updated.
  - Next action: replace it with a neutral pointer to `app/routers/__init__.py`.
  - Verification: repo

- [CORE-04] CONTEXT.md says the barcode field was removed, but billing still uses it
  - Claim: "The `barcode` field has been removed from the data model; `id` and `tag_number` are the only identity fields."
  - Source: `CONTEXT.md:151`
  - Evidence: `backend/app/database.py:680` creates a unique sparse `barcode` index; `backend/app/routers/billing.py:227` and `:1360` read `item["barcode"]`.
  - Why still open: the doc and code disagree, and the code treats barcode as the stock identity.
  - Next action: decide whether `barcode` is a legacy alias for `tag_number`; document it or migrate it.
  - Verification: repo

- [CORE-05] STOCK_SYSTEM_FEATURES tag-recovery state is live data
  - Claim: tag 14726 exists and tags 14727-14755 are missing.
  - Source: `STOCK_SYSTEM_FEATURES.md:84-90`
  - Evidence: this is a database state, not repo state.
  - Why still open: it needs a live stock check.
  - Next action: query `stock_items` for 14726-14755 and either recover or accept the gap.
  - Verification: external

- [CORE-06] BACKUP_NOTE and backup health are host state
  - Claim: the nightly backup and restore drill exist.
  - Source: `BACKUP_NOTE.md:1-120`
  - Evidence: `backend/scripts/backup_mongo.sh` exists, but cron and restore history live on the VPS.
  - Why still open: not repo-enforced.
  - Next action: check `crontab -l` and the freshness of `last_backup.json`.
  - Verification: external

## FIXED

- [CORE-07] Old gold exchange is shipped
  - Claim: old gold exchange was listed as in progress.
  - Source: `CLAUDE.md:825`
  - Verified by: `frontend/src/pages/POSNew.js:570` state and `:1313` payload, plus `:108` payment method.
  - Test: frontend build passes

- [CORE-08] Barcode scan to POS is shipped
  - Claim: scan-to-add-item was listed as in progress.
  - Source: `CLAUDE.md:824`
  - Verified by: `frontend/src/pages/POSNew.js:1081` `scanBarcode` and `:1993` scan form.
  - Test: frontend build passes

- [CORE-09] 21K factor is centralized
  - Claim: the `0.875` multiplier might remain in frontend copies.
  - Source: `CLAUDE.md:830`
  - Verified by: `backend/app/utils/gold_rates.py:31` `GOLD_21K_FACTOR = Decimal("0.875")`.
  - Test: `backend/tests/test_money_utils.py`

- [CORE-10] Approvals are transactional
  - Claim: approval insert and status flip were not atomic.
  - Source: `CLAUDE.md:829`
  - Verified by: `backend/app/routers/approvals.py:406-425` `_apply_approval(session)` inside a transaction.
  - Test: `backend/tests/test_supplier_return_approvals.py`

- [CORE-11] Jinja autoescape and XSS holes are fixed
  - Claim: invoice templates had autoescape off.
  - Source: `CLAUDE.md:827`
  - Verified by: `backend/app/routers/billing.py:6316-6318` and `backend/app/services/invoice_renderer.py:295-297` use `select_autoescape`.
  - Test: backend suite green

- [CORE-12] Secrets, Redis, MongoDB and `.env` hygiene are fixed
  - Claim: `.env` was tracked, Redis had no password, MongoDB was published.
  - Source: `SECURITY_AUDIT.md:17-33`
  - Verified by: `git ls-files` has no `.env`; `docker-compose.yml:62` uses `--requirepass`; no `27017` host mapping.
  - Test: n/a

## STALE

- [CORE-13] CONTEXT says the Munim import script is not built
  - Claim: "Import is done via a one-time CSV script (not yet built)."
  - Source: `CONTEXT.md:152`
  - What is true now: `backend/scripts/import_munim_customers.py` and `rollback_munim_customers.py` exist.

- [CORE-14] CONTEXT says no damaged-status UI exists
  - Claim: "No UI workflow for `damaged` is implemented yet."
  - Source: `CONTEXT.md:134`
  - What is true now: `frontend/src/pages/StockList.js:22` and `frontend/src/pages/StockEntry.js:26` expose `damaged` in the status controls. There is still no dedicated repair workflow, but the status can be set.

## DUPLICATE

- [CORE-15] DESIGN token issue duplicates PLAN-01
  - Duplicate of: [PLAN-01]
  - Source: `DESIGN.md:31`

## NON-ACTIONABLE

- [CORE-16] AGENTS.md graphify instructions
  - Source: `AGENTS.md:1-16`
  - Reason: skill/instructions

- [CORE-17] NAVRANG_COLOR_PALETTE reference table
  - Source: `NAVRANG_COLOR_PALETTE.md:1-200`
  - Reason: reference

- [CORE-18] BUSINESS_RULES domain model
  - Source: `BUSINESS_RULES.md:1-650`
  - Reason: reference; the only actionable gap is that some owner decisions live only in commit messages, recorded at `BUSINESS_RULES.md:616`.