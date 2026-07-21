# Stock module redesign and implementation plan

**Date:** 2026-07-21  
**Status:** Product decision pending, implementation not started  
**Scope:** Responsive web stock workspace for admin and staff, connected to the existing FastAPI, MongoDB, TH240R print bridge, and UTouch2 RFID app

## Design read

Reading this as: a responsive jewellery inventory operations product for the owner and floor staff, with a trust-first modern-luxe language, leaning on the existing Navrang Tailwind, shadcn, and Radix component system.

- Design variance: 4/10. Structured and calm, with selective asymmetry in overview layouts.
- Motion intensity: 3/10. Tactile feedback and state transitions only.
- Visual density: 7/10 on desktop, 5/10 on phones. Desktop supports fast comparison; mobile prioritizes one action at a time.
- Redesign mode: targeted overhaul of the stock module. Preserve backend behavior, existing route compatibility, brand tokens, and RFID safety rules.

## Existing foundation to preserve

### Frontend

- React 19 with React Router.
- Tailwind 3.4.
- Existing shadcn-style components backed by Radix primitives.
- Existing authentication, module access, app layout, sidebar, mobile bottom navigation, Sonner notifications, and responsive utilities.
- Existing stock routes:
  - `/stock`
  - `/stock/new`
  - `/stock/:tagNumber/edit`
- Existing pages:
  - `frontend/src/pages/StockList.js`
  - `frontend/src/pages/StockEntry.js`
  - `frontend/src/pages/HUIDManager.js`

### Backend

- FastAPI and MongoDB.
- Stock create, recover by idempotency key, list, search, summary, detail, update, soft delete, and status endpoints.
- TH240R TSPL generation and durable print queue lifecycle.
- RFID scan proof and exact EPC/TID verification.
- Persistent append-only RFID tally sessions and reports.
- Audit logging on stock, printing, verification, and tally mutations.
- Existing `inventory_read` and `inventory_write` permissions.
- More granular stock permission constants already declared:
  - `stock_read`
  - `stock_write`
  - `stock_audit`
  - `stock_import`
  - `stock_print`
  - `stock_delete`

### Brand system

- Background: `#F7F4EF`
- Surface: `#FFFFFF`
- Sunken surface: `#F1ECE3`
- Ink: `#1F1612`
- Gold accent: `#B58A3A`
- Wine action color: `#5C0E1B`
- Paid/success: `#1F6A3F`
- Owed/destructive: `#8A1414`
- Space Grotesk or Inter Tight for headings.
- JetBrains Mono with tabular figures for tag numbers, HUID, EPC/TID, weights, rates, and monetary values.

## Product model

The UI must keep two lifecycles visually separate.

### Jewellery lifecycle

`pending_hallmark -> sent_for_hallmarking -> in_stock -> reserved | on_approval | sold | damaged | melted`

`returned` is a transitional state.

### Physical RFID tag lifecycle

`product_added -> print_queued -> printing -> tag_printed -> attached_tallied`

Failure branches:

- `print_failed`
- `print_unknown`
- reasoned reprint
- RFID mismatch
- TID mismatch

The jewellery status must never imply that RFID attachment is complete. The RFID workflow must never change jewellery status automatically.

## Recommended role model

Pending owner confirmation.

### Admin

- View all stock, commercial fields, costs, history, and audit records.
- Create and edit all stock fields.
- Change any valid status or location.
- Queue print and approve reasoned reprints.
- Delete eligible unsold stock.
- Import and export stock.
- Run, complete, and review tallies.
- Resolve print failures and data corrections.
- Manage staff permissions.

### Staff

- View stock required for daily operations.
- Create stock and correct it before sale.
- Queue first print and view print status.
- Search by tag, HUID, name, category, shelf, and supplier batch.
- Update operational status and location through allowed transitions.
- Run RFID attachment, verification, and tally workflows.
- Cannot delete stock.
- Cannot bulk import.
- Cannot alter protected commercial fields after RFID verification or sale.
- Cannot force a reprint without an admin-approved reason.
- Cannot view margin, sensitive valuation, or full audit data unless explicitly granted.

## Information architecture

Existing route compatibility is retained.

### Shared admin and staff routes

- `/stock`: stock workspace with summary, saved views, filters, and responsive item results.
- `/stock/new`: create stock.
- `/stock/:tagNumber`: stock item detail.
- `/stock/:tagNumber/edit`: edit stock, retained for existing links.
- `/stock/print-queue`: print queue and exception recovery.
- `/stock/tallies`: tally sessions and reports.

### Admin routes

- `/stock/import`: validated bulk import and dry-run review.
- `/stock/audit`: stock changes, print events, RFID events, and corrections.
- `/stock/settings`: categories, shelves, workflow policy, and printer defaults if these settings are approved for this module.

### Route compatibility

- Existing links to `/stock` remain valid.
- Existing edit links remain valid.
- Add `/stock/:tagNumber` without removing `/stock/:tagNumber/edit`.
- Avoid changing primary navigation labels until the owner approves the final IA.

## Screen inventory

### 1. Stock workspace

Desktop:

- Page title, global stock search, Add stock action.
- Compact operational metrics:
  - Ready for sale
  - Tag work pending
  - Print exceptions
  - Active tally variance
- Saved views:
  - Ready
  - Needs hallmark
  - Needs printing
  - Needs attachment
  - Print problem
  - Reserved or approval
  - Damaged
- Filter rail or popover for status, location, category, purity, supplier, shelf, hallmark, tag workflow, and date.
- Sort by tag number, newest, gross weight, net weight, location, or workflow urgency.
- Responsive data table with row selection and role-safe bulk actions.

Mobile:

- Search first.
- Filter drawer.
- Saved-view chips.
- Stock results as stacked rows, not a horizontally scrolling table.
- Sticky Add stock action for users with write permission.
- Each row exposes one primary action based on current workflow.

### 2. Create stock

Desktop:

- One-page grouped form with sticky summary and actions.
- Sections:
  - Item identity
  - Weights
  - Making and charges
  - Addons
  - Hallmark and HUID
  - Location and supplier
  - Images and notes
- Live net-weight calculation.
- Clear field-level validation.
- Save draft only if a backend draft contract is added; otherwise do not imply draft persistence.
- Primary action: Create and queue tag.
- Secondary action: Create without print only when policy allows it.

Mobile:

- Progressive grouped sections with a visible completion summary.
- Large numeric inputs suitable for scale-side entry.
- Sticky bottom action area above the safe area.
- Preserve entered values after a retryable network error.
- Idempotency key survives request uncertainty.

### 3. Stock item detail

- Hero identity: image, tag number, item name, status, location, weight, HUID.
- Primary next action derived from state, such as Print tag, Attach tag, Fix print issue, Move item, or View invoice.
- Tabs or sections:
  - Overview
  - Weights and charges
  - Images
  - RFID and print
  - History
- RFID section shows EPC, TID, print job, printed time, verified time, and safe recovery actions.
- Sold or invoiced items become read-only except for explicitly allowed corrections.
- Staff sees only fields allowed by permission policy.

### 4. Edit stock

- Same field system as create.
- Show a before/after change summary for sensitive edits.
- Lock RFID fields from direct editing.
- Lock sold/invoiced fields according to backend policy.
- Require a reason for sensitive corrections if audit policy demands it.

### 5. Print queue

- Current printer and bridge status.
- Queued, printing, printed, failed, and unknown jobs.
- Link each job to the stock item.
- Clear recovery copy for `print_unknown`.
- Reasoned reprint flow with physical-inspection confirmation.
- No duplicate active job action.
- Admin can resolve exceptions; staff can retry only within approved policy.

### 6. RFID attachment handoff

The web app does not pretend to read the UTouch2 radio directly.

- Web shows the expected tag and print-confirmed state.
- UTouch2 performs physical EPC/TID scan and verification.
- Web polls or refreshes the stock record and shows completion.
- Optional deep link or QR handoff can be added only if Android route support is implemented and tested.
- Manual EPC/TID entry remains a guarded diagnostics fallback, not the primary production UI.

### 7. Tally workspace

- Active tally summary by location.
- Start or resume tally.
- Expected, counted, missing, unexpected, duplicate, and invalid counts.
- Completed report with searchable discrepancy rows.
- Web provides review and reporting.
- UTouch2 remains the primary physical scan interface.
- Admin can close and resolve discrepancies; staff can scan and submit batches.

### 8. Import and audit

Admin only.

- Upload, map fields, validate, dry run, error review, and commit.
- Do not partially import an invalid batch unless the product policy explicitly permits it.
- Audit timeline filters by user, tag, event type, date, print job, and tally.
- Export audit results through an existing or approved export mechanism.

## Component architecture

Create a stock feature area instead of expanding the current page files indefinitely.

```text
frontend/src/features/stock/
  api/
    stockApi.js
    stockQueries.js
  components/
    StockModuleShell.jsx
    StockMetrics.jsx
    StockFilters.jsx
    StockSavedViews.jsx
    StockTable.jsx
    StockMobileList.jsx
    StockRowActions.jsx
    StockStatusBadge.jsx
    TagWorkflowBadge.jsx
    StockForm.jsx
    WeightFields.jsx
    ChargeFields.jsx
    AddonEditor.jsx
    HallmarkFields.jsx
    LocationFields.jsx
    StockHero.jsx
    StockHistory.jsx
    PrintQueuePanel.jsx
    RfidWorkflowPanel.jsx
    TallySummary.jsx
    PermissionGate.jsx
  hooks/
    useStockList.js
    useStockItem.js
    useStockPermissions.js
    usePrintQueue.js
    useTally.js
  model/
    stockConstants.js
    stockSchemas.js
    stockViewState.js
  pages/
    StockWorkspacePage.jsx
    StockCreatePage.jsx
    StockDetailPage.jsx
    StockEditPage.jsx
    StockPrintQueuePage.jsx
    StockTalliesPage.jsx
    StockImportPage.jsx
    StockAuditPage.jsx
```

Do not introduce a second global UI library. Reuse the current Tailwind, shadcn, and Radix foundation.

## Frontend data behavior

- Use a single API adapter for stock contracts.
- Preserve server responses as the source of truth.
- Debounce search and cancel stale requests.
- Keep filters in the URL so desktop links are shareable and browser back works.
- Retain form input after retryable failures.
- Continue to use durable idempotency keys for create.
- Poll only active print jobs, and stop polling at a terminal state.
- Avoid optimistic updates for RFID, delete, print completion, and tally completion.
- Allow optimistic location or status changes only if rollback is explicit and backend transitions are validated.
- Provide shaped loading skeletons, useful empty states, inline form errors, permission-denied states, offline states, and recoverable print states.

## Backend work

Reuse existing endpoints first. Add only contracts that remove real frontend duplication or close safety gaps.

### Permission hardening

- Activate the declared stock permissions or document why inventory permissions remain canonical.
- Recommended mapping:
  - Read stock: `stock_read`
  - Create/update stock: `stock_write`
  - Print and reprint: `stock_print`
  - Delete: `stock_delete`
  - Import: `stock_import`
  - Full history and audit: `stock_audit`
- Admin retains fallback access.
- Apply field-level and transition-level policy on the backend, not only in React.
- Separate print-bridge authentication from ordinary staff permissions if the bridge currently uses a user token.

### Candidate API additions

- `GET /stock/dashboard`
  - Combined operational metrics and exception counts.
- `GET /stock/filter-options`
  - Real categories, subcategories, suppliers, locations, and shelves.
- `GET /stock/{tag_number}/history`
  - Stock audit events, print jobs, RFID verification, and tally appearances.
- `GET /stock/print-jobs`
  - Paginated operator-facing print queue.
- `POST /stock/bulk/status`
- `POST /stock/bulk/location`
- `POST /stock/import/validate`
- `POST /stock/import/commit`
- `GET /stock/export`

These are candidates. Each is added only after confirming no existing endpoint or report already satisfies it.

### Backend policy gaps to close

- Validate allowed status transitions.
- Prevent direct movement to `sold` when billing owns the sale transition.
- Restrict `melted`, delete, force reprint, and protected financial corrections.
- Decide when verified RFID stock becomes immutable.
- Remove the duplicate `addons` field declaration in `StockItemUpdate`.
- Define consistent deleted-item filtering for every stats and location query.
- Add pagination and operator-safe filtering to print jobs and audit history.
- Add request/response models for new bulk and dashboard contracts.
- Ensure indexes support tag workflow, status, location, category, HUID, RFID EPC/TID, print jobs, and tally queries.

## OpenDesign deliverables

Create one dedicated OpenDesign project for this module after the role decision is confirmed.

Required frames and states:

- Stock workspace desktop, tablet, and phone.
- Admin stock item detail desktop and phone.
- Staff stock item detail phone.
- Create stock desktop and phone.
- Print queue normal, failed, and unknown states.
- Tally dashboard and discrepancy report.
- Import validation screen.
- Loading, empty, error, permission denied, offline, and destructive-confirmation states.

OpenDesign output must use the existing `DESIGN.md` tokens and real stock data shapes. It must not invent metrics that lack backend support.

## Delivery phases

### Phase 0: Contract and permission lock

- Confirm staff capabilities.
- Confirm which commercial fields staff may see.
- Confirm whether staff can force reprint or only request admin approval.
- Freeze route and API compatibility requirements.

### Phase 1: OpenDesign and UI system

- Generate the responsive screen family.
- Review desktop and phone flows.
- Extract reusable stock tokens and component specifications.
- Approve one design direction before implementation.

### Phase 2: Backend safety and read APIs

- Permission dependencies.
- Transition validation.
- Dashboard, filter options, history, and print-job reads as required.
- Backend tests.

### Phase 3: Stock workspace and detail

- Responsive list, saved views, filters, item detail, and permission-aware actions.
- Preserve existing routes.
- Frontend tests and accessibility checks.

### Phase 4: Create and edit

- Shared form architecture.
- Full schema coverage, including piece count, making type/rate, wastage, addons, images, supplier references, and notes.
- Idempotent create and print queue handoff.

### Phase 5: Print, RFID, and tally operations

- Print queue UI.
- Web-to-UTouch2 handoff.
- Tally review and discrepancy reporting.
- Recovery states for failed and unknown printing.

### Phase 6: Admin import, audit, and bulk actions

- Validated import.
- Audit history.
- Role-safe bulk operations.
- Export where approved.

### Phase 7: Verification and rollout

- Responsive checks at 375, 390, 428, 768, 1024, 1280, and 1440 widths.
- Keyboard and screen-reader checks.
- WCAG AA contrast.
- Role and module-permission matrix tests.
- Backend contract and security tests.
- E2E tests for create, print, attach, verify, tally, sell, and exception recovery.
- One real item through the complete TH240R and UTouch2 workflow.
- Ship behind a rollback-safe route or feature flag until accepted.

## Acceptance criteria

- Admin and staff see only authorized data and actions.
- Existing stock URLs and API consumers continue working.
- A new stock record cannot duplicate because of a lost response or repeated tap.
- A print job cannot be duplicated accidentally.
- `print_unknown` always requires physical inspection and a reason before reprint.
- RFID cannot be saved without exact EPC proof and required TID.
- Product and tag lifecycles remain independent and understandable.
- Mobile forms remain usable with the keyboard open and safe-area padding.
- Desktop stock comparison is fast without forcing mobile horizontal scrolling.
- Every view has loading, empty, error, permission, and recovery states.
- One real product completes create, print, attach, verify, tally, and sale readiness successfully.

## Current blocker

OpenDesign MCP is registered and the desktop app is running, but calls currently return `Transport closed`. The design generation step starts after the role decision and after the MCP transport reconnects.
