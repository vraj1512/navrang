# Changelog

## Unreleased - 2026-08-11

### Security and Reliability Remediation

#### Account sessions are checked on every protected request

**ELI5:** Logging out or disabling a user now actually turns off their key card straight away.

**Real example:** If an administrator disables a staff account at 2:00 PM, an open browser session from that account is rejected on its next protected API call instead of continuing to read or change data. Expired, revoked, and deleted-user sessions are handled the same way.

#### Biometric login sessions can be revoked

**ELI5:** A fingerprint login is now a normal, controllable login rather than an untracked shortcut.

**Real example:** When a user signs in with WebAuthn, the server stores a session record. An administrator can revoke it, and the next request from that browser is denied.

#### Firm access no longer exposes a master secret to the browser

**ELI5:** The browser receives a temporary visitor pass, not the master key to another firm.

**Real example:** Opening browser developer tools no longer reveals the IE1 master hash. Firm switching uses a short-lived server-issued token that can be checked and expires.

#### File links no longer reveal whether unknown images exist

**ELI5:** Guessing a photo name cannot be used to ask the system, "Is this a real private file?"

**Real example:** A request for a signed URL for an unknown R2 image key now returns `404`; it does not issue a signed link or disclose storage behavior for that guessed key.

#### Inventory changes require write access

**ELI5:** Looking at stock does not also give permission to change stock.

**Real example:** A user with inventory read access can view items, but calling an inventory transaction endpoint without write permission is rejected.

#### Supplier-return approvals are accepted correctly

**ELI5:** A valid supplier-return approval is no longer rejected just because its label was missing from the allowed list.

**Real example:** Creating `PendingApproval(type="supplier_return", ...)` now passes model validation and can continue through the approval workflow.

#### Delivery vouchers use QR access only

**ELI5:** A voucher number is not a password anymore.

**Real example:** The old public delivery lookup by voucher number or UUID suffix returns `410 Gone`. Customers should scan the QR code printed on the voucher, which carries the required bearer token.

#### The public biometric-user list was removed

**ELI5:** Visitors cannot ask the login page for a list of staff names.

**Real example:** `GET /api/auth/webauthn/users` is no longer public or available. The login screen uses discoverable WebAuthn credentials instead.

#### Browser draft recovery no longer stores customer or payment details

**ELI5:** Recovering an unfinished sale should restore the cart, not a customer's identity documents or payment notes.

**Real example:** POS drafts keep items, discounts, and workflow state, but do not keep Aadhaar/PAN values, customer selections, payment references, advances, notes, or special instructions in browser storage. Order drafts follow the same rule.

#### Debit and installment money updates are all-or-nothing

**ELI5:** The balance, payment receipt, and schedule are stapled together: either all pages are saved or none are.

**Real example:** If the database accepts an installment balance change but fails while inserting the payment row or updating its schedule, the transaction rolls back the balance change. Editing or deleting an installment payment updates the plan total and its linked schedule in that same transaction. Reusing the same retry key returns the original matching payment without deducting money twice; reusing it with different payment details is rejected.

#### Installment plans and regenerated schedules are all-or-nothing

**ELI5:** A plan cannot be saved without the calendar it promises, and the calendar cannot be replaced halfway.

**Real example:** Creating a plan inserts both the plan and its generated schedules in one MongoDB transaction. Updating schedule-affecting settings regenerates unpaid schedules in that same transaction, and the total cannot be reduced below payments already recorded.

### Technical Before and After

This section records the implementation-level behavior behind each release note. It is intentionally concise; the linked source files and tests are the complete code record.

| Area | Before | After |
| --- | --- | --- |
| Protected API sessions | A valid JWT could continue to work after the backing session was revoked, expired, or the user was disabled/deleted. | Shared session validation checks the session record and current user state on protected requests. Invalid sessions return an authentication failure. |
| WebAuthn login | A WebAuthn login could create a JWT without durable session tracking. | WebAuthn creates a server-side session so normal logout and admin revocation work. |
| IE1 firm access | Browser code contained the IE1 master-hash mechanism. | Browser code requests a short-lived server-issued firm token; the master secret is server-only. |
| Signed file URLs | A caller could ask the signing route about arbitrary storage keys. | The API verifies the requested key belongs to a known accessible record; unknown keys return `404`. |
| Inventory transactions | The transaction route accepted a user with inventory read access. | The route requires inventory write permission before changing stock. |
| Supplier-return approval type | `supplier_return` was absent from the approval model's allowed type list. | `supplier_return` is a valid `PendingApproval` type and can be materialized by the existing workflow. |
| Delivery discovery | Public voucher-number/UUID-suffix lookup returned a bearer-token URL. | The lookup endpoint returns `410 Gone`; QR voucher URLs remain the supported public access path. |
| Biometric user discovery | Public `GET /api/auth/webauthn/users` exposed enrolled staff identities. | The endpoint and client helper are removed; discoverable WebAuthn credentials are used instead. |
| POS and order auto-drafts | Broad component state was stored in browser storage, including customer identity and payment/KYC data. | `useAutoDraft` accepts a serializer; POS/order pages persist only the cart and non-sensitive workflow state. |
| Debit payment write | Debit balance, payment insert, and status update were separate writes. | One Mongo transaction writes all three; a failed insert or status write rolls back the balance. |
| Installment payment write | Plan total, payment ledger row, schedule, and remaining balance used separate writes plus manual compensation. | One Mongo transaction updates all related records. Create, edit, and delete share guarded balance logic. |
| Payment retry keys | Debit/installment retry checks were race-prone and had no database uniqueness constraint. | Partial unique indexes enforce string retry-key uniqueness; request fingerprints replay only an identical payment and reject changed details. |
| Installment plan creation | Schedules were inserted before the plan, then manually deleted if the plan insert failed. | Plan and schedules are inserted in one transaction. Audit logging is best-effort after commit so an audit outage cannot prompt a duplicate retry. |
| Installment schedule regeneration | Plan changes, unpaid-schedule deletion, and regenerated-schedule insertion could partially complete. | The optimistic plan update and schedule replacement run in one transaction. Reducing a total below already-paid money is rejected. |

### Production Release Gate

- MongoDB must be running as replica set `rs0`. The Oracle `docker-compose.yml` already starts MongoDB with `--replSet rs0`; verify it is initialized and has a PRIMARY member before deploying.
- Deploy the backend and frontend together. The QR-only delivery change, server-issued firm token, and draft serializer depend on the matching API and UI versions.
- Database startup must complete the new partial unique indexes before accepting traffic. Existing payments without retry keys are supported by the partial indexes.
- Run the full backend and frontend test suites from the deployment commit. Passing tests validate the covered behavior; they cannot prove that no undiscovered defect or production configuration issue exists.

### Compatibility Notes

- Existing QR delivery links continue to work. Manual voucher-number lookup is intentionally retired.
- Users whose accounts are disabled, deleted, revoked, or expired must sign in again; this is expected security behavior.
- Saved POS and order drafts now contain less recoverable information by design. The cart and workflow state remain available, but customer and payment fields must be entered again.
