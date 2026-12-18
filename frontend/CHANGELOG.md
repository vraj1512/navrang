# Changelog

## Unreleased - Indian number grouping on invoice and quotation prints

NJ and IE1 invoice and quotation print amounts use Indian comma grouping, such as ₹2,34,60,334.46. Only presentation changes, not stored values.

## Unreleased - IE1 quotation printing and resume safety

IE1 quotation printing uses the IE1 layout and shows previous outstanding (udhar) when it is included in the total. Resuming a quotation is protected from unrelated saved POS drafts.

## Unreleased - Supplier Ledger: Settlements stop refusing valid amounts

### A settlement bigger than what is owed is an advance, not an error

**ELI5:** The settlement form used to shout "Amount exceeds fine payable (28.972g)" and refuse to save whenever the entered grams were more than the ledger said the supplier owed. That was wrong twice over: a supplier may have been paid cash ahead, or may already be holding metal for us, so the true amount owed is not what the card shows. Overshooting is now accepted and the surplus is simply recorded as metal the supplier holds for us.

**Real example:** A karigar's card reads 28.972g fine payable, but he has already been advanced metal and cash. Entering a rate cut of 28.972g (or any larger figure) now saves instead of being blocked. The form also stops reading balances aloud as minus signs: a negative figure shows as "Advance Metal With Supplier" or "Advance With Supplier" with a plain number, matching how the Balance Tracker already labels it as "Excess Paid".

## Unreleased - Public Track Order: AI-resistant security check (ALTCHA)

### Self-hosted proof-of-work captcha on the public order-tracking page

**ELI5:** The public "Track Order" page now asks the visitor's browser to solve a small math puzzle before looking up an order. Real customers wait about a second and never see a picture puzzle. Bots and AI scripts have to burn real computing time on every single lookup, so mass-scraping order numbers stops being cheap. Nothing leaves our servers: no Google, no Cloudflare, no tracking.

**Real example:** A customer opens `/track`, types order number and phone, ticks the security check (it solves itself in ~1 second), and sees the order. A script trying 10,000 order numbers must solve 10,000 puzzles, each single-use and expiring after 5 minutes, on top of the existing 10-per-minute IP limit. Turned on by setting `ALTCHA_HMAC_SECRET` in the backend `.env`; with it empty, the page behaves exactly as before. Staff pages are untouched.

## Unreleased - IE1 Admin: Clear AND Delete

### Admin gets both cleanup actions on finalized IE1 bills

**ELI5:** On an IE1 bill, the owner now has two buttons: **Delete** cancels the bill and gives the advance money back (pieces can go back to stock), while **Clear** wipes the bill forever and keeps everything as sold. Before, IE1 only had Clear.

**Real example:** A finalized IE1 bill used a ₹5,000 advance but the sale fell through. Admin taps **Delete**, chooses "put pieces back in stock", and the ₹5,000 advance balance returns. If instead the sale was real and only the paper bill should vanish, admin taps **Clear**: stock stays sold, advance stays deducted. Staff see neither button; NJ bills are unchanged.

## Unreleased - Diamond (Nang Setting) Supplier Mode

### Entry form and ledger for diamond setting work

**ELI5:** For Haydarbhai and Sefudinbhai, the entry page counts stones instead of weighing gold. Each stone costs a small labour rate (₹6 per piece) plus pota, and the ledger shows only cash owed.

**Real example:** Open New Entry and pick Haydarbhai Nang Sitting. The gold fields and bulk grid disappear. Type 398 Swarovski pieces at ₹6 with ₹0 pota and the live total reads ₹2,388. A goods/moti sale line (qty × rate, or a typed amount) rides on the same voucher. Save: gold is pinned to 0 and the money lands in charges. The supplier ledger shows piece counts and "Cash payable" with no fine-gold card. Editing an old voucher from these suppliers upgrades it to the new format automatically. Gold suppliers are untouched.

## Unreleased - 2026-08-17

### Stock Batch Draft Choice and Item Removal

#### Staff choose whether to restore an unfinished batch

**ELI5:** An old batch waits safely until you choose Continue or Start clean.

**Real example:** Opening `/stock/new?mode=batch` with an unfinished batch now shows a persistent choice: **Restore draft** or **Start without draft**. The ERP no longer restores automatically, and background autosave cannot replace the old draft with a blank batch while that choice is waiting.

#### Unsaved items can be removed from a batch

**ELI5:** A wrong ring or tops line can be removed without throwing away the whole batch.

**Real example:** Open any unsaved item and use the delete icon. After confirmation, the item is removed, its unsaved uploaded photos are cleaned up, and the correct neighboring item stays selected. Clearing the only item leaves one fresh blank item. A row that already created live stock is protected and must be managed from Stock Items instead.

### Add Stock Batch Page Restored

#### Old failed drafts no longer crash the batch entry screen

**ELI5:** A saved error is now turned back into normal text before the page tries to show it.

**Real example:** Opening `/stock/new?mode=batch` after an earlier stock validation failure no longer shows an error page with React error `#31`. Existing batch details are restored, the failed item shows a clear retry message, and an item left in the middle of saving returns to an editable draft. HUID Manager lookup failures are also displayed as safe text instead of a server object.

### Hallmark Dispatch, HUID Export, and Centre Processing

#### Imported HUID products can be dispatched for printing and centre work

**ELI5:** Jewellery that already has its HUID can now travel through the same centre list as jewellery waiting for a new HUID.

**Real example:** Select batches such as `NJ-260816-01`, `NJ-260816-02`, and `NJ-260816-03`. Products whose HUIDs were imported from HUID Manager appear in a separate **HUID ready for print** section. Staff explicitly select those products and choose VAB, Shreeji, or another centre for each tag before confirming the dispatch.

One dispatch can contain products for multiple centres. The selected centre is saved against each product and is the centre shown in the PDF and Excel export, even when the imported HUID originally came from a different centre.

#### Every imported HUID is exported with its original weight

**ELI5:** A three-piece item gets three clear lines, so no HUID or weight is hidden inside one product row.

**Real example:** If tag `14472` has three imported HUIDs, the export contains three rows for that tag. Every row shows its own six-character HUID and original gram weight, plus the ERP tag, selected centre, category, BIS issue date, dispatch date, gross weight, and net weight. This still works when an older stock record incorrectly says the product has only one piece.

Imported HUID codes and original weights are locked during the return step. Sending the product through centre processing does not create duplicate HUID claims or replace its imported weights.

#### PDF and Excel exports include large jewellery photos

**ELI5:** The centre receives the product picture inside the list instead of having to open a tiny link.

**Real example:** The PDF embeds the jewellery image in a dedicated large photo column, and Excel embeds a larger image in a taller row. The image keeps its proportions so rings, pendants, tops, and other products remain recognizable when the list is printed or shared.

#### Untouched dispatch lists can be deleted safely

**ELI5:** A dispatch made by mistake can be removed before any product is marked returned.

**Real example:** Open a dispatch that has no returned products and use **Delete dispatch**. The dispatch is permanently removed and every product returns to the stock status it had before dispatch. A partially returned or completed dispatch cannot be deleted.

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

### Finalized Invoice Correction and Splitting

#### Administrators can edit a finalized NJ or IE1 invoice in the normal POS

**ELI5:** A finalized invoice is no longer a sealed box. An administrator can reopen it in the same three-step POS, fix the contents, and close the same box again without changing its invoice number.

**Real example:** An administrator opens invoice history, clicks **Edit Invoice** on NJ invoice `82`, reviews the customer and items in POS Steps 1 and 2, then uses **Update Finalized Invoice** in Step 3. The server updates invoice `82`; it does not create invoice `83` just because a correction was needed.

The correction screen restores the existing customer, item photos and stock links, metal and making details, ghat, add-ons, other charges, GST mode, discount, payment rows, advance, old-gold exchange, notes, due date, community, and original invoice date. Net Banking and Wallet payments are supported alongside the existing payment methods.

#### Corrections recalculate the complete invoice instead of trusting browser totals

**ELI5:** The browser writes the shopping list, but the server checks the maths before saving the bill.

**Real example:** If an administrator changes an item's making charge from `₹500` to `₹450`, adds `₹100` of other charges, and changes a discount, MongoDB receives server-calculated metal value, making, ghat, add-ons, other charges, GST, discount, old-gold deduction, payments, advance, and balance. A stale screen cannot silently overwrite a newer invoice change.

Each successful correction stores a revision snapshot of the previous invoice. Stock claims/releases and customer advances are reconciled in the same MongoDB transaction. Retry keys are tied to the request contents, so retrying the same save is safe while reusing the key for different values is rejected.

#### A finalized invoice can be split into two invoices

**ELI5:** Items can move into a second bill without copying them, losing them, or changing the first bill's number.

**Real example:** NJ invoice `82` for **Rajabhai Muliyasiya** has three displayed items. In **Split Invoice**, selecting displayed items `2` and `3` sends item indexes `[1, 2]`. Invoice `82` keeps displayed item `1` and keeps invoice number `82`. The new invoice receives displayed items `2` and `3` and the next available NJ invoice number. Payment rows, discount, and advance can be allocated between the two invoices before confirming.

Each moved item carries its stock link, metal value, making charge, ghat, add-ons, other charges, and tax calculation. The source and new invoice totals are recalculated independently. A failed split rolls back the invoices, stock, payment allocation, advance allocation, and invoice-number reservation together.

#### Unsafe automatic splits are blocked

**ELI5:** If a bill has paperwork or money history that cannot be divided reliably, the Split button stops instead of guessing.

**Real example:** An invoice with an issued IRN, old-gold exchange, verified or review-pending Cashfree payment, or refunded payment cannot be split automatically. The administrator must first resolve or manually account for that special case.

#### Finalized payment collection uses the transactional backend path

**ELI5:** Recording a payment and changing the invoice balance now happen as one action.

**Real example:** When GST Queue records a manual `₹5,000` payment, the payment row and recalculated balance are committed together. Repeating the same request cannot add the payment twice, and changing the amount while reusing the same retry key is rejected.

#### Edit Invoice no longer crashes after the finalized invoice loads

**ELI5:** The POS now keeps the same internal checklist while the invoice is loading and after it opens, so React does not lose its place and close the screen.

**Real example:** Clicking **Edit Invoice** on invoice `82` first shows **Opening finalized invoice...** and then opens the item step for `82`. Previously that transition changed the order of React hooks and produced React error `#310` instead of the POS.

#### Split payments and advances auto-balance against rounded totals

**ELI5:** The split screen now checks how much money each finished bill can actually hold, instead of dividing money by a rough item ratio that could leave a few extra paise on one side.

**Real example:** If a fully paid `₹201` invoice splits into a `₹101` original invoice and a `₹100` new invoice, the payment automatically becomes `₹101` and `₹100`. It no longer tries `₹100.50` on both sides and incorrectly says one invoice is overpaid. The **Auto balance** button restores a safe allocation after manual changes.

#### Stale invoice counters no longer crash finalization or splitting

**ELI5:** Before writing a new invoice number, the server now checks whether that number is already on another bill. If it is, the server moves to the next number instead of trying to reuse it.

**Real example:** Production had NJ counter `100`, but finalized invoice `NJ/1/INV/0101` already existed. The old split of invoice `82` tried to create another `0101`, MongoDB rejected the duplicate, and the whole transaction safely rolled back. The corrected allocator skips occupied `0101` and reserves `NJ/1/INV/0102`; invoice `82` keeps its original number and items until the split commits. The same check is used when finalizing a normal draft invoice.

The occupied-number check and counter increments run inside the existing MongoDB transaction. If a later stock, payment, advance, revision, or invoice write fails, every skipped/reserved counter change rolls back with the rest of the operation.

#### Production weather requests match the browser security policy

**ELI5:** The weather widget is now allowed to call the weather service it was already designed to use.

**Real example:** Dashboard, Command Center, and The Counter can call `api.open-meteo.com`, and browser geolocation is allowed for the Navrang page while camera and microphone remain disabled by policy.

#### Production fonts match the browser security policy

**ELI5:** The app and its security gate now agree about where the chosen fonts come from.

**Real example:** Invoice History previously requested three Google Fonts stylesheets while Nginx allowed only same-origin styles, so Chrome blocked Poppins, Playfair Display, Inter, Space Grotesk, Cormorant Garamond, Inter Tight, and JetBrains Mono. The duplicate CSS imports are removed, one consolidated stylesheet remains, and CSP permits only `fonts.googleapis.com` for that stylesheet and `fonts.gstatic.com` for the font files.

#### Invoice History no longer encourages a dangerous backward counter reset

**ELI5:** The admin screen keeps the safe “find the right next number” tool and removes the “force the number backward” button.

**Real example:** Calling `reset-counter?new_start=99` while NJ already has finalized invoices correctly returned `400`. The active Invoice History page no longer follows that response with a **Force reset anyway** prompt. Administrators use **Fix missing invoice #**, while normal finalization and splitting also skip occupied numbers automatically.

#### RFID printer padding no longer changes the ERP EPC identity

**ELI5:** The printer receives the longer code it requires, while the app keeps using the same short identity everywhere else.

**Real example:** Tag `14001` remains canonical EPC `4E4A00014001` in MongoDB, scan matching, verification proofs, and stock tally. Only the TH340 TSPL command writes `4E4A00014001000000000000`, which is the required 12-byte payload. This preserves the printer-length fix without breaking RFID scans or comparisons.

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
| Finalized invoice editing | The finalized-invoice action did not reopen the complete invoice in POS, and the generic update route was not suitable for financial corrections. | Admin-only **Edit Invoice** opens `/pos?resume=<invoice-id>&mode=correction`; POS Step 3 calls `PUT /invoices/<invoice-id>/correction` and keeps the same invoice number. |
| Correction calculations | A browser-side edit could risk omitting legacy charges or sending totals that no longer matched the item/payment data. | The server recalculates item totals, rounded line taxes, invoice taxes, discounts, old gold, net payments, advance, and balance before committing. |
| Correction concurrency | A stale edit or repeated request could overwrite newer data or repeat a financial action. | `expected_updated_at` is required, invoice writes use compare-and-swap protection, and fingerprinted idempotency keys distinguish identical retries from changed payloads. |
| Correction history | A finalized financial edit had no dedicated previous-version record. | A MongoDB invoice revision snapshot is written transactionally and protected by a startup-critical unique idempotency index. |
| Stock and advance correction | Item edits, stock links, customer identity, and advance allocation could become inconsistent if handled as independent updates. | Correction releases and claims stock as needed, restores/reallocates advance against the selected customer, and commits those changes with the invoice. |
| Finalized invoice splitting | Staff had to recreate a second invoice manually, risking duplicated items, lost charges, incorrect payments, and numbering mistakes. | One transaction moves selected items to a new invoice, recalculates both invoices, moves stock links, reallocates discount/payment/advance, retains the source number, and consumes exactly one new firm number. |
| Manual finalized payment | Some UI paths updated finalized payment state without using the dedicated transactional payment contract. | GST Queue and finalized-invoice collection call the guarded payment endpoint with a stable, fingerprinted idempotency key. |
| Generic finalized update route | A broad update could be mistaken for a safe way to change finalized financial data. | The generic route permits only photo/HUID metadata updates; item, charge, discount, or payment corrections must use **Edit Invoice**. |
| Correction loading | The loading screen returned before later `useMemo` hooks, so loading a finalized invoice changed the hook order and crashed with React error `#310`. | All POS hooks execute in a stable order; the loading screen is returned only after the memo hooks are registered. |
| Split auto-allocation | Payment and advance were divided by raw item-value ratio, which ignored per-invoice rupee rounding and the preserved-total adjustment. | Allocation uses the rounded payable capacity of both invoices, preserves the original combined total, and offers **Auto balance** after manual edits. |
| Invoice-number allocation | Finalization and splitting trusted the counter value immediately, so a stale counter could select an invoice number that already existed and trigger MongoDB duplicate-key error `11000`. | Both transactional paths advance the firm counter until they find an unissued invoice number. The unique index remains the final database guard, and failed transactions roll back the counter reservation. |
| Weather browser policy | Frontend pages called Open-Meteo and requested geolocation while Nginx blocked both. | Nginx permits `api.open-meteo.com` in `connect-src` and allows same-origin geolocation; microphone and camera remain blocked. |
| Google Fonts browser policy | The frontend requested three Google Fonts stylesheets while CSP allowed only same-origin styles and fonts. | Font requests are consolidated; CSP permits the Google stylesheet and font origins without broadening script or API access. |
| Counter maintenance UI | Invoice History offered a force-reset prompt after the backend safely rejected resetting a counter with finalized invoices. | The active page exposes only the audited **Fix missing invoice #** repair action; automatic allocation also skips occupied numbers. |
| RFID EPC padding | Padding the shared EPC generator to 24 characters satisfied the printer command but changed the identity used by scans, proofs, verification, and stock tally. | The ERP keeps its canonical 12-character EPC; only the TH340 TSPL wire payload is right-padded to 24 hex characters. |

### Production Release Gate

- MongoDB must be running as replica set `rs0`. The Oracle `docker-compose.yml` already starts MongoDB with `--replSet rs0`; verify it is initialized and has a PRIMARY member before deploying.
- Deploy the backend and frontend together. The QR-only delivery change, server-issued firm token, and draft serializer depend on the matching API and UI versions.
- Database startup must complete the new partial unique indexes before accepting traffic. Existing payments without retry keys are supported by the partial indexes.
- Run the full backend and frontend test suites from the deployment commit. Passing tests validate the covered behavior; they cannot prove that no undiscovered defect or production configuration issue exists.
- Take and verify a fresh MongoDB backup before enabling finalized-invoice correction or split in production.
- Before splitting a real legacy invoice, open **Edit Invoice**, verify every restored value, and save only after the POS totals match the printed invoice. Legacy invoices whose totals cannot be reconstructed are rejected from automatic splitting.
- For NJ invoice `82`, inspect the live displayed item order before selecting anything. Select displayed items `2` and `3` only after confirming they are the intended items; the backend receives zero-based indexes `[1, 2]`.
- After the split, verify that invoice `82` still contains displayed item `1`, the new invoice contains displayed items `2` and `3`, stock tags point to the correct invoice, allocated payments/advance match the chosen values, and both printed totals match MongoDB.
- The observed Oracle counter mismatch (`sequence_value: 100` while `NJ/1/INV/0101` already existed) no longer requires a manual MongoDB counter edit for this split. After deploying the backend fix, the allocator should skip `0101` and create `0102`. Keep the unique invoice-number index enabled and verify the returned number before printing.
- Do not split IRN-issued, old-gold, refunded-payment, or Cashfree-locked invoices through a manual database workaround. The application blocks these cases because they require explicit accounting review.

### Compatibility Notes

- Existing QR delivery links continue to work. Manual voucher-number lookup is intentionally retired.
- Users whose accounts are disabled, deleted, revoked, or expired must sign in again; this is expected security behavior.
- Saved POS and order drafts now contain less recoverable information by design. The cart and workflow state remain available, but customer and payment fields must be entered again.
- Finalized invoice financial changes are admin-only. Non-admin users do not receive the correction or split controls.
- Editing a finalized invoice preserves its invoice number and original timestamp when the date is unchanged. Splitting preserves the source number and assigns the new invoice the next number for that firm.
- Correction mode does not delete an unrelated saved POS draft. If the finalized invoice cannot be loaded, POS returns to invoice history instead of falling back to new-invoice creation.
- Existing IRN, old-gold, refunded-payment, and Cashfree restrictions intentionally remain stricter than normal invoice editing.
