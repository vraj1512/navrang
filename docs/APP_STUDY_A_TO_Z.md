# Navrang App Study A-to-Z

Date: 2026-07-17

Scope: local repository study of the full Navrang jewellery ERP. Production Oracle server and live MongoDB data were not accessed for this pass.

## Executive Map

Navrang is a jewellery ERP split into:

- React frontend in `frontend/src`, routed from `frontend/src/App.js`.
- FastAPI backend in `backend/server.py`, with business modules in `backend/app/routers`.
- MongoDB as the main system of record, Redis for cache/rate-limit support, Cloudflare R2 for images/files, PDF/HTML invoice rendering, AI voice/vision/RAG features, and Docker Compose deployment.

The app is not one linear flow. It is a set of operational flows around jewellery retail:

- Supplier accounting: Supplier Master, Jewellery Entry, supplier ledger, settlements, supplier returns.
- Physical inventory: Stock Item creation, HUID, tag labels, stock status lifecycle.
- Sales: POS, draft invoice, estimate/quotation queue, invoice finalisation, GST/e-invoice, PDFs.
- Customer finance: customers, Customer 360, advances, customer debits, installments, reminders.
- Orders: custom orders, karigar assignment, payments, templates, customer tracking.
- Operations: challans, parcel/delivery confirmation, cash flow, reports, exports, trash/purge.
- Platform/admin: auth, users, module permissions, sessions, WebAuthn, notifications, update gate, R2 manager, settings, health.

## Domain Rules That Matter

The source of truth for domain language is `CONTEXT.md`.

Important rules:

- A Jewellery Entry is a supplier accounting document.
- A Stock Item is one physical jewellery piece.
- Jewellery Entry and Stock Item are intentionally independent workflows.
- Stock IN is manual Stock Item creation, never automatic Jewellery Entry approval.
- Stock OUT happens when an invoice containing the Stock Item is finalised.
- POS primary lookup is the physical `tag_number`.
- Gold rate is not stored on a Stock Item. POS calculates price using current gold rate.
- NJ and IE1 are separate firms. IE1 is protected by a firm token.
- HUID library is a helper/manual reuse tool, not an automatic hard validator.

## Frontend Routing And Roles

Entry point: `frontend/src/App.js`.

Top-level providers:

- `AuthProvider`
- `PanicProvider`
- `SecondFirmProvider`
- `ModalProvider`
- global update/notification runtimes

Primary role routing:

- Admin `/` redirects to `/command-center`.
- Staff `/` redirects to `/staff-dashboard`.
- Karigar `/` redirects to `/karigar-dashboard`.

Main protected surfaces:

- Admin command/dashboard: `/command-center`, `/admin`, `/reports`, `/users`, `/data-management`, `/r2-images`, `/export-center`, `/gold-rates`, `/gold-purchase`, `/trash`.
- Staff/admin operations: `/staff-dashboard`, `/pos`, `/invoices`, `/gst-queue`, `/challan`, `/parcel-delivery`, `/payment-reminders`, `/supplier-returns`.
- Supplier accounting: `/suppliers`, `/supplier-master`, `/jewellery-entry`, `/ledger`, `/settlement`.
- Stock/inventory: `/inventory`, `/stock`, `/stock/new`, `/huid-manager`.
- Customer finance: `/customers`, `/customer/:customerId`, `/advance-money`, `/customer-installments`, `/customer-debits`.
- Orders: `/orders`, `/orders/new`, `/orders/:id`, `/orders/dashboard`, `/orders/voice`, `/orders/scan`, `/orders/templates`, `/orders/karigar`, `/orders/reports`.
- Public: `/login`, `/track-order`, `/v`.

Access control is a mix of role checks and module permissions through `ProtectedRoute`.

## Backend Architecture

Entry point: `backend/server.py`.

Middleware stack includes:

- gzip
- request ID
- authentication
- IE1 firm access gate
- CSRF protection for cookie-authenticated mutating requests
- CORS
- global validation/error handlers
- rate limiting through SlowAPI, with Redis if configured
- security headers and CSP

Startup does:

- MongoDB connection
- replica set verification
- database index creation
- default user initialisation
- Redis connection
- optional RAG initial index task

The comment at the top of `server.py` is stale. The code wires a much larger API surface than the old "15 routers / 74 endpoints" description.

## Backend Router Map

Core/platform:

- `auth.py`: login, current user, logout, firm verification.
- `users.py`: user CRUD, permissions, password management, active state.
- `modules.py`: module access settings.
- `sessions.py`: user sessions and revocation.
- `webauthn.py`: biometric credential registration/login.
- `health.py`: health/version/system checks, backup trigger.
- `settings.py`: invoice theme setting.
- `push.py`, `notifications.py`: push subscriptions, notification feed, notification reset/refresh.

Supplier/accounting:

- `suppliers.py`: supplier master.
- `jewellery.py`: Jewellery Entry create/list/update/delete, with approval support.
- `ledger.py`: supplier ledger and statement PDF.
- `settlements.py`: supplier settlements, lock/unlock, approval support.
- `supplier_returns.py`: faulty item returns to supplier.
- `purge.py`: purge/trash/data integrity flows.

Sales/billing:

- `billing.py`: POS support, invoice drafts, search/queue/list, edit/delete, finalise, convert to estimate, convert firm, finalized-to-estimate, connected invoices, PDFs/HTML/certificates, repair tools.
- `gold_rates.py`: gold rates and tax config.
- `einvoice.py`: GST IRP JSON/submit/cancel.
- `advance.py`: customer advances and receipts.
- `challan.py`: digital delivery challans.
- `delivery.py`: public delivery confirmation and internal delivery management.

Inventory/stock:

- `stock.py`: Stock Item tag generation, create/list/read/update/delete, status changes, stats, ZPL label output.
- `huid.py`: HUID library entries and category/check helpers.
- `inventory.py`: gold inventory balances, transactions, order allocation/release, rate sync.
- `gold_purchase.py`: period reconciliation, supplier purchases, cash deposits, PDFs.

Customers/finance:

- `customers.py`: customers, sales entries, Customer 360, customer balance.
- `debits.py`: customer debits, payments, overdue updates.
- `installments.py`: installment plans, schedules, payments.
- `reminders.py`: payment reminders and sending.
- `cash_flow.py`: cash flow users, entries, approvals, summary.

Orders:

- `orders.py`: order CRUD, items, payments, status, PDF, delivery confirmation, analytics, changes, karigar assignment/completion, templates.
- `order_templates.py`: newer standalone template CRUD.
- `customer_portal.py`: public/customer-facing tracking/order endpoints.

AI/files/reporting:

- `ai.py`: voice transcription, order extraction, vision scan/detect/text extraction.
- `ai_agent.py`: chat endpoint.
- `rag.py`: optional natural-language search/indexing.
- `files.py`: uploads, R2 image access, signed URLs.
- `r2_images.py`: R2 galleries, duplicate/orphan checks.
- `exports.py`: CSV/Excel/PDF/zip exports.
- `reports.py`: monthly, supplier, overdue, collection, staff invoice reports.
- `analytics.py`: dashboard metrics and hub metrics.

## Core Business Flows

### 1. Supplier Accounting Flow

User path:

`Supplier Master` -> `Jewellery Entry` -> optional approval -> `Ledger` -> `Settlement` -> exports/PDF/delivery confirmation.

Backend:

- suppliers in `suppliers`
- entries in `jewellery_entries`
- approvals in `pending_approvals`
- settlements in `settlements`
- ledgers assembled by `ledger.py`

Critical rule: Jewellery Entry does not create Stock Items. It is supplier accounting only.

### 2. Stock Item Flow

User path:

`Stock List` -> `Add Stock Item` -> auto tag number -> label/ZPL print -> status updates -> HUID assignment/reuse -> available for POS.

Backend:

- `POST /api/stock` creates one physical piece.
- `GET /api/stock/tag/next` previews next tag.
- `GET /api/stock/{tag_number}` reads by physical tag number.
- `POST /api/stock/{tag_number}/status` changes lifecycle status.
- `GET /api/stock/{tag_number}/zpl` generates Zebra label data.

Stock status lifecycle:

`pending_hallmark` -> `sent_for_hallmarking` -> `in_stock` -> `sold` / `reserved` / `on_approval` / `damaged`.

### 3. POS And Invoice Flow

User path:

`POS` -> select/customer create -> scan/type tag number -> calculate line pricing -> draft invoice -> finalise or save estimate -> invoice PDF/GST queue.

Backend:

- `POST /api/invoices/draft`
- `PUT /api/invoices/{invoice_id}/finalize`
- `PUT /api/invoices/{invoice_id}/to-estimate`
- `GET /api/invoices/queue`
- `GET /api/invoices/{invoice_id}/pdf`
- e-invoice routes under `/api/einvoice`

Finalisation currently does:

- verifies firm isolation
- rejects already finalised or empty invoices
- atomically locks invoice as `Finalizing`
- increments firm-specific invoice counter
- writes final invoice number
- marks stocked invoice items sold
- deducts or auto-creates customer advances
- recalculates balance due after advance deduction
- writes audit log

This is the most important transactional business path in the app.

### 4. Estimate / GST Queue Flow

Draft invoices can become estimates. Estimates live in the invoice queue and can later be finalised. There are also admin tools for converting finalised invoices back to estimates, repairing counters, resetting counters, and swapping invoice numbers.

These are high-risk admin flows because invoice numbers and GST/legal history are involved.

### 5. Customer Finance Flow

User path:

`Customers` -> `Customer 360` -> advances/debits/installments/reminders -> reports.

Backend modules:

- customers
- advances
- customer debits
- installments
- reminders
- billing customer mini-360

Customer state is spread across invoices, advances, debits, installments, and reminders. Customer 360 is the natural audit view.

### 6. Custom Order / Karigar Flow

User path:

`Orders Hub/List/New` -> order items -> karigar assignment -> item completion -> payment collection -> delivery confirmation -> customer tracking.

Backend:

- orders and order payments in `orders.py`
- order templates in both `orders.py` legacy template endpoints and `order_templates.py`
- public tracking in `customer_portal.py`
- AI input through voice/scan pages using `ai.py`

Domain rule: made-to-order pieces may never enter `stock_items`; speculative karigar pieces do enter Stock Items; paid-now-deliver-later pieces can become `reserved` stock linked to an order.

### 7. Delivery / Challan Flow

Digital challans are internal documents for delivery/movement. Delivery routes also expose public confirmation pages by token. This is separate from invoice finalisation and should not be treated as Stock OUT unless billing finalisation happens.

### 8. Gold Purchase / Inventory Reconciliation

Gold purchase and inventory modules handle balance snapshots, supplier purchases, cash deposits, allocation/release for orders, and period reconciliation. This is adjacent to, but not identical with, piece-level Stock Items.

## Shared Collections And State

Observed collection names from models/routers include:

- `users`, `sessions`, `webauthn_credentials`, challenges
- `suppliers`
- `jewellery_entries`
- `settlements`
- `supplier_returns`
- `pending_approvals`
- `customers`
- `sales_entries`
- `invoices`
- `advances`
- `customer_debits`, debit payments
- `installment_plans`, schedules, payments
- `stock_items`
- `huid_entries`
- `orders`, order payments/changes/templates
- `inventory_transactions`, balances/snapshots
- `gold_rates`
- `gold_purchase` period/purchase/deposit records
- `challans`
- `cash_flow` users/entries
- `notifications`, push subscriptions
- `file_uploads` / R2 object references
- `audit_logs`
- `counters`

The `counters` collection is business-critical for invoice numbers, tag numbers, settlement numbers, and other sequential IDs.

## Security And Access Notes

- Auth uses JWT/httpOnly cookie patterns.
- CSRF protection checks `X-Requested-With` for cookie-authenticated mutating requests.
- IE1 firm access is enforced server-side by `IE1FirmAccessMiddleware`.
- Frontend also has second firm handling through `SecondFirmProvider`.
- Production disables FastAPI docs/openapi.
- Security headers are added globally.
- Admin-only operations exist for purge, users, reports, R2, gold purchase, invoice counter tools, and system functions.

## Deployment Shape

`docker-compose.yml` runs:

- MongoDB 8 with auth and replica set `rs0`.
- Redis 7.
- FastAPI backend on localhost `8000`.
- Nginx-served React frontend on localhost `3000`.

Frontend Docker build bakes:

- `REACT_APP_BACKEND_URL=https://api.nj.zexus.co`
- `REACT_APP_SECOND_FIRM_HASH`
- optional `GIT_SHA` for update detection.

Backend depends on healthy MongoDB and Redis. MongoDB replica set is required for transaction-capable behavior and is verified on startup.

## Verification From Local Repo Pass

Already checked:

- frontend build passed with `npm run build`.
- working tree stayed clean after restoring generated `frontend/public/VERSION`.
- `git diff --check` clean.

Not completed locally:

- backend pytest could not run because `pytest` was not installed on the active shell Python path.
- no production server or live database was accessed.

Test coverage is small compared to app size:

- `backend/tests/test_gst_state_codes.py`
- `backend/tests/test_jewellery_validation.py`
- `backend/tests/test_money_utils.py`

No frontend test files were found.

## Important Gaps And Risks

### 1. Stock identity mismatch needs audit

Current glossary/model says Stock Item identity is `tag_number`, with `id = str(tag_number)` and no `barcode` field.

Observed code still has legacy barcode terminology:

- `backend/app/database.py` creates a sparse unique `barcode` index.
- `frontend/src/pages/POSNew.js` stores scanned tag into invoice item field named `barcode`.
- `backend/app/routers/billing.py` finalisation marks stock sold with `{"id": str(item["barcode"]), "status": "in_stock"}`.
- POS scan placeholder still says `NAV-26-xxxxxxxx`, while current label rule says scanner returns a plain tag number like `1058`.

This may still work if `barcode` in invoice line means "tag number as string", but the vocabulary is dangerous. It should be checked against real invoice line data before changing code.

### 2. Automated tests are too thin for the app size

Billing finalisation, finalized-to-estimate, stock sold/restored behavior, advance deduction/restoration, invoice counter repair, IE1 firm isolation, and Jewellery Entry vs Stock Item independence should have focused regression tests.

### 3. Very large modules carry maintenance risk

High-risk large files:

- `backend/app/routers/billing.py`
- `backend/app/routers/orders.py`
- `backend/app/services/pdf_generator.py`
- several large frontend page components

These are not automatically wrong, but they make behavior harder to reason about and test.

### 4. Stale architecture comments

`backend/server.py` still says 15 routers and 74 endpoints in places. The actual app is much larger. This can mislead future debugging.

### 5. Production data should be inspected read-only first

The Oracle server contains live business data. Any production study should begin with read-only commands:

- `docker ps`
- `docker compose ps`
- `docker compose logs --tail`
- Mongo collection counts/indexes
- sampled anonymised document shapes only where needed

No restarts, migrations, writes, or exports should happen without explicit approval.

## Suggested Next Study Passes

1. Production read-only reality check:
   - container health
   - current image/build versions
   - Mongo collection counts
   - sample invoice line shape for `barcode` vs `tag_number`
   - sample stock item identity fields

2. Billing/stock correctness audit:
   - POS scan
   - draft save
   - finalise
   - Stock OUT
   - delete finalised invoice
   - finalized-to-estimate
   - advance deduction/restoration

3. Supplier accounting audit:
   - Jewellery Entry approval
   - ledger calculation
   - settlement lock/unlock
   - supplier return effect

4. Role/module permission audit:
   - admin/staff/karigar access from frontend and backend
   - IE1 firm isolation
   - dangerous admin repair endpoints

5. Test plan:
   - add backend tests around the flows above before large refactors.

