# plans verification

HEAD `395c454b`. Group: `Plans/CUSTOMER_DIRECTORY_2.0_PLAN.md`, `Plans/CUSTOMER_IMPORT_FAMILY_PLAN.md`, `Plans/MUNIM_IMPORT_PLAN.md`, `Plans/RFID_BUILD_SESSION.md`, `Plans/SUPPLIER_LEDGER_2.0_PLAN.md`, `Plans/WHATSAPP_WACRM_PARITY.md`, `.notebook/atomic-money-ops.md`, `.notebook/INDEX.md`.

## OPEN
- [PLAN-01] DESIGN.md `ink-mute` token still fails WCAG AA
  - Claim: `#8A7565` in DESIGN.md is 4.37:1 and "should be updated there too".
  - Source: `Plans/SUPPLIER_LEDGER_2.0_PLAN.md:715`
  - Evidence: `DESIGN.md:31` still defines `ink-mute` as `#8A7565`; computed contrast on white is 4.36:1 (below 4.5), while the ledger ships `#7E6C5C` at 5.02:1.
  - Why still open: the plan asked for the shared token to be corrected, and only the ledger-local value was changed.
  - Next action: decide whether to change `DESIGN.md:31` to `#7E6C5C` (or note the deliberate deviation) and check other pages using ink-mute.
  - Verification: repo

- [PLAN-02] Supplier-ledger action #11 "Copy supplier link" is not implemented
  - Claim: the page-level action inventory requires a copy-link action; section 11.1 says "Every action in section 4 exists and is reachable".
  - Source: `Plans/SUPPLIER_LEDGER_2.0_PLAN.md:20` and `Plans/SUPPLIER_LEDGER_2.0_PLAN.md:241`
  - Evidence: overflow menu in `frontend/src/pages/LedgerViewV2.js:609-673` has Refresh, Print, Approvals, Expand all, Collapse all only; the single `navigator.clipboard` use is copy-row-id at `frontend/src/pages/LedgerViewV2.js:210`.
  - Why still open: no supplier-link copy handler exists anywhere in `frontend/src/features/ledger` or `LedgerViewV2.js`.
  - Next action: add the overflow item (`/ledger?supplier=<id>` clipboard write) or delete action #11 from the inventory.
  - Verification: repo

- [PLAN-03] RFID India region string never confirmed with SRK
  - Claim: "Must call `setRegion(...)` for India at app startup... CONFIRM exact string with SRK."
  - Source: `Plans/RFID_BUILD_SESSION.md:48`
  - Evidence: `android/utouch2-scanner/app/src/main/java/com/navrang/rfidscanner/scanner/RegionPolicy.kt:13-17` deliberately never calls `setRegion`; `android/utouch2-scanner/gradle.properties:7` sets `SEUIC_APPROVED_REGION=ETSI` and inventory is blocked unless the device reports that exact value.
  - Why still open: the code assumes ETSI fail-closed, but no repo record shows SRK confirming ETSI is the India-legal value for this firmware.
  - Next action: confirm ETSI in writing with SRK/Radical and record the confirmation in `docs/`.
  - Verification: external

- [PLAN-04] Day-one 5-tag encode/verify test and fixed printer IP
  - Claim: "Day-one test before any real tagging: print 5 tags, scan each" and the TH240R needs a fixed IP.
  - Source: `Plans/RFID_BUILD_SESSION.md:95` and `Plans/RFID_BUILD_SESSION.md:102`
  - Evidence: software path exists (`backend/app/routers/stock.py:1880` scan, `:2553` TSPL, `print_bridge/navrang_print_bridge.py:77-97` TCP transport) but there is no record of a hardware run; `printer_host` is deployment config.
  - Why still open: this is shop hardware behaviour and router configuration, not repo state.
  - Next action: run the 5-tag print/scan test on the bench and record printer host/IP + results in `docs/`.
  - Verification: external

- [PLAN-05] Customer-import decision items remain unresolved
  - Claim: "Known items for you to decide" lists Krisha Anandpara's invalid number, 22 mismatched invoice names, and 3 shared-phone pairs to fix before the first campaign.
  - Source: `Plans/CUSTOMER_IMPORT_FAMILY_PLAN.md:332-344`
  - Evidence: importer/rollback/verification scripts exist (`backend/scripts/import_munim_customers.py`, `rollback_munim_customers.py`, `verify_customer_families_e2e.py`), but the fixes are live-data edits with no repo-side change or completed flag.
  - Why still open: verifying or applying them requires the production customer collection.
  - Next action: query live customers for `contact='0848599339'`, the three shared-phone pairs, and the 22 name mismatches; fix or mark accepted.
  - Verification: external

## FIXED
- [PLAN-06] Ledger forms did not read the `?supplier=` query param
  - Claim: "/settlement, /jewellery-entry and /supplier-returns do not read a `?supplier=` query param... Recorded as a follow-up."
  - Source: `Plans/SUPPLIER_LEDGER_2.0_PLAN.md:248-254`
  - Verified by: commit `c24a8270` ("feat(ledger): carry the supplier into the three forms the ledger links to") and current code `frontend/src/pages/JewelleryEntry.js:82`, `frontend/src/pages/SettlementForm.js:69`, `frontend/src/pages/SupplierReturnForm.js:76`.
  - Test: no dedicated test; `SettlementForm.test.js` exists but does not cover the supplier param.

- [PLAN-07] Supplier-return date editing
  - Claim: "Return date is not editable. `SupplierReturnUpdate` only allows status, tracking, acknowledged, notes."
  - Source: `Plans/SUPPLIER_LEDGER_2.0_PLAN.md:65`
  - Verified by: `backend/app/models/supplier_return.py:148` now has `return_date`; `backend/app/routers/supplier_returns.py:341-410` handles the date change with audit fields; the page writes it via `frontend/src/pages/LedgerViewV2.js:337`.
  - Test: `backend/tests/test_ledger_order_and_dates.py` (22 passed locally).

- [PLAN-08] Notebook BUG-002 / BUG-003 atomic fixes
  - Claim: debit payments update `paid_amount` and `remaining_amount` in one guarded `$inc`, and the advance restore bug is fixed.
  - Source: `.notebook/atomic-money-ops.md:24-32`
  - Verified by: `backend/app/routers/debits.py:157-166` (guarded `$inc` of both fields) and `backend/app/routers/billing.py:1706-1710` (guarded `$inc` of `remaining_amount` and `used_amount`); advance restore rewritten in `backend/app/routers/billing.py:1441-1550`.
  - Test: no direct unit test found for BUG-003 race; billing/debit suites cover happy paths.

- [PLAN-09] Munim "Import Old Stock" screen and prefill flow
  - Claim: build order requires an old-stock list/search whose Add pre-fills the normal stock form and marks the old piece done on save.
  - Source: `Plans/MUNIM_IMPORT_PLAN.md:83-88`
  - Verified by: `frontend/src/pages/StockImport.js`, `frontend/src/pages/StockImportCatalog.js`, `frontend/src/App.js:110-111`, `backend/app/routers/stock_import.py` (`/queue`, `/{munim_ref}`, `/{munim_ref}/imported`, `/{munim_ref}/skip`, seed endpoints), and prefill via `frontend/src/pages/StockEntry.js:197-203` plus mark-done at `:727`.
  - Test: `backend/tests/test_stock_import_workflow.py`.

## STALE
- [PLAN-10] "Unrelated pre-existing failure" in scheduler heartbeat
  - Claim: `tests/test_scheduler_heartbeat.py::test_every_worker_job_has_a_max_age_entry` fails at HEAD because `refresh_rag_index` is missing from `JOB_MAX_AGE_SECONDS`.
  - Source: `Plans/SUPPLIER_LEDGER_2.0_PLAN.md:319-324`
  - What is true now: the table moved to `backend/app/scheduler/heartbeat.py:40-59` and includes `refresh_rag_index` (10h); `python -m pytest tests/test_scheduler_heartbeat.py` gives 8 passed.

- [PLAN-11] RFID EPC encoding scheme
  - Claim: EPC is `format(tag_number, '024X')`, a 24-hex-character reversible encoding.
  - Source: `Plans/RFID_BUILD_SESSION.md:39`
  - What is true now: `backend/app/routers/stock.py:343-349` uses `4E4A` + eight-digit decimal for new tags (tag >= 14,000) and 12-hex for legacy tags, with 24-char reader padding accepted only in `normalize_epc` (`:357-373`).

- [PLAN-12] Supplier-ledger file map and component names
  - Claim: section 6/21 file layout (`ledgerTokens.js`, `LedgerTopBar.js`, `RowActions.js`, `useLedgerFilters.js`, `useLedgerOrder.js`, `VoucherStrip.js`, `derive.js` absent).
  - Source: `Plans/SUPPLIER_LEDGER_2.0_PLAN.md:122-137` and `Plans/SUPPLIER_LEDGER_2.0_PLAN.md:144-153`
  - What is true now: actual files are `frontend/src/features/ledger/{atoms.js,derive.js,format.js,ledger.css,BalanceBridge.js,CalculationDrawer.js,EditDialogs.js,EntryRow.js,LedgerColumn.js,SettlementRow.js,useSupplierLedger.js}`; tokens live in `ledger.css` and `atoms.js`, and date editing is inline in `SettlementRow.js`/`LedgerViewV2.js`.

- [PLAN-13] RFID field line references in stock model
  - Claim: `rfid_epc` / `rfid_tid` / `rfid_encoded_at` are at `models/stock.py` lines ~112-114 and ~205-207.
  - Source: `Plans/RFID_BUILD_SESSION.md:57`
  - What is true now: the fields are at `backend/app/models/stock.py:350-352` and `:502-504`.

- [PLAN-14] Munim plan's tag-number format
  - Claim: saving an imported piece yields a tag `NAV-26-XXXXXXXX`.
  - Source: `Plans/MUNIM_IMPORT_PLAN.md:47`
  - What is true now: stock tags are numeric counters (`backend/app/routers/stock.py:232`, `:295-304`); no `NAV-` prefix exists anywhere in `backend/app` or `frontend/src`.

- [PLAN-15] Customer-import runbook paths
  - Claim: apply/rollback are run from `/tmp/import_munim_customers.py` and `docker cp backend/scripts/rollback_munim_customers.py`.
  - Source: `Plans/CUSTOMER_IMPORT_FAMILY_PLAN.md:146-183`
  - What is true now: the importer ships at `backend/scripts/import_munim_customers.py` and its own docstring uses `/app/scripts/import_munim_customers.py` (`backend/scripts/import_munim_customers.py:18`).

- [PLAN-16] WhatsApp "Deferred" list includes API keys
  - Claim: "Public REST API keys + MCP server" are deferred, not in this phase.
  - Source: `Plans/WHATSAPP_WACRM_PARITY.md:87-89`
  - What is true now: keys are built and shipped as Lane G (`backend/app/routers/public_api.py:34-37`, `frontend/src/components/WhatsAppApiKeys.js`); only the MCP server remains deliberately out of scope.

- [PLAN-17] Ledger "no backend changes" non-goal
  - Claim: "No backend changes. The API already returns what this screen needs."
  - Source: `Plans/SUPPLIER_LEDGER_2.0_PLAN.md:263`
  - What is true now: Revision 2 adds `display_order` (`backend/app/models/jewellery.py:138`, `settlement.py:43`, `supplier_return.py:62`), `PATCH /ledger/supplier/{id}/order` (`backend/app/routers/ledger.py:720`), and date endpoints (`settlements.py:903`, `jewellery.py:615`).

- [PLAN-18] Notebook line references
  - Claim: BUG-002 at `billing.py:732` and BUG-003 at `debits.py:239`.
  - Source: `.notebook/atomic-money-ops.md:31-32`
  - What is true now: the relevant logic is `backend/app/routers/billing.py:1441-1550` and `backend/app/routers/debits.py:157-195`.

## DUPLICATE
- none

## NON-ACTIONABLE
- [PLAN-19] Supplier ledger Q4-Q7 "questions for you"
  - Source: `Plans/SUPPLIER_LEDGER_2.0_PLAN.md:520-536`
  - Reason: background (each question carries the chosen default, and the shipped code already implements them: admin guard at `backend/app/routers/ledger.py:720`, inline date at `SettlementRow.js:98-101`)
- [PLAN-20] RFID hardware prices, vendor and 5-year cost table
  - Source: `Plans/RFID_BUILD_SESSION.md:13-21`, `:108-114`
  - Reason: background

- [PLAN-21] WhatsApp "Still out of scope" MCP server
  - Source: `Plans/WHATSAPP_WACRM_PARITY.md:120-122`
  - Reason: background (deliberate scope decision, no unresolved action)

- [PLAN-22] Notebook INDEX table
  - Source: `.notebook/INDEX.md:1-5`
  - Reason: background (index of one note, no claims beyond the note)

- [PLAN-23] Customer-directory verification log
  - Source: `Plans/CUSTOMER_DIRECTORY_2.0_PLAN.md:392-412`
  - Reason: changelog (historical run record; counts are live-data snapshots that cannot be re-derived from the repo)

- [PLAN-24] Customer-import validation narrative
  - Source: `Plans/CUSTOMER_IMPORT_FAMILY_PLAN.md:205-319`
  - Reason: changelog (historical one-off import evidence; scripts and tests that can be re-run were verified separately)