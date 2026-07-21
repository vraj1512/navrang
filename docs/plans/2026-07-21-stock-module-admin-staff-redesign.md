# Stock module plan in simple language

**Date:** 21 July 2026
**People in the examples:**

- `VRJA` is the admin and shop owner.
- `VIVEK` is a staff user.

This plan explains what the new Stock module will do on computers, tablets, phones, the TH240R printer, and the UTouch2 RFID gun.

## The simple goal

Imagine one real item:

- Tag number: `#14027`
- Item: `22K Necklace Set`
- Gross weight: `18.420 g`
- Less weight: `0.620 g`
- Net weight: `17.800 g`
- HUID: `AB12CD`
- Location: `Showroom, shelf A-15`

The system must safely take this item through these steps:

1. VRJA or VIVEK enters the item.
2. The system creates tag number `#14027` only once.
3. The TH240R prints the physical label and writes the Navrang RFID EPC.
4. VIVEK attaches that exact label to that exact necklace.
5. The UTouch2 gun reads both EPC and TID.
6. The server confirms that the tag belongs to `#14027`.
7. The item becomes ready for stock counting and billing.
8. Later, the UTouch2 gun can find it during a whole-shop tally.

The system must not silently skip a step, create a duplicate, or connect the wrong label to the wrong jewellery item.

## What is already working

We are not starting from zero.

The backend already knows how to:

- Create a stock item.
- Generate the next tag number.
- Prevent duplicate stock creation when a response is lost.
- Search and list stock.
- Edit stock.
- Soft-delete eligible unsold stock.
- Change stock status and location.
- Create TH240R print jobs.
- Track queued, printing, printed, failed, and uncertain print jobs.
- Generate the TH240R TSPL label data.
- Verify the exact EPC and TID scanned by UTouch2.
- Save RFID tally sessions.
- Report present, missing, unexpected, duplicate, and invalid tags.
- Write audit records showing who changed what.

The UTouch2 Android app already reads fresh blank tags correctly and can read the TID during inventory.

The frontend currently has only a basic stock list and one long stock form. We will turn these into a complete Stock workspace.

## The two separate journeys

Every jewellery item has two different journeys. The screen must never mix them.

### Journey 1: What is happening to the jewellery?

Example with tag `#14027`:

1. `Pending hallmark`
2. `Sent for hallmarking`
3. `In stock`
4. It may become `Reserved` or `On approval`
5. It may become `Sold`, `Damaged`, or `Melted`

The billing system owns the real sale. VIVEK must not manually mark an item as sold from the Stock screen.

### Journey 2: What is happening to the physical RFID label?

Example with tag `#14027`:

1. Product added
2. Print queued
3. Printer writing the label
4. Label printed
5. Label attached and verified

Possible problems:

- Printer failed.
- Printer result is uncertain.
- The wrong label was scanned.
- More than one label was near the gun.
- EPC is wrong.
- TID is missing or different.

An item may be `In stock` but still have an unfinished RFID label. The screen must show both facts separately.

## Who can do what

This is the recommended starting rule. VRJA must confirm it before coding permissions.

### VRJA, admin

VRJA can:

- See every stock field.
- See buying cost, making information, charges, valuation, and audit history.
- Create and edit stock.
- Change allowed status and location.
- Print and reprint RFID labels.
- Approve a dangerous reprint when the first printer result is uncertain.
- Delete an eligible unsold item.
- Import many stock items.
- Export stock and audit reports.
- Review and close tally differences.
- Correct protected data when there is a genuine mistake.
- Decide what VIVEK may access.

Example:

The printer says it does not know whether `#14027` printed. VRJA first looks at the printer and checks whether a label came out. If a new label is genuinely needed, VRJA gives a reason such as `Label jammed inside printer` and starts the reprint.

### VIVEK, staff

Recommended permissions for VIVEK:

- Search and view stock needed for daily shop work.
- Create a new item.
- Correct normal fields before the label is finally attached.
- Queue the first RFID print.
- See whether the printer finished.
- Attach the printed label and verify it using UTouch2.
- Move an item between safe locations, such as Showroom to Vault.
- Use safe working statuses, such as Reserved or On approval.
- Start or continue a stock tally.
- Submit UTouch2 scan batches.
- See the tally result needed to find missing items.

Recommended restrictions for VIVEK:

- Cannot delete stock.
- Cannot bulk import stock.
- Cannot manually mark stock as Sold or Melted.
- Cannot change protected commercial data after RFID verification or sale.
- Cannot directly edit RFID EPC or TID.
- Cannot force a reprint after an uncertain printer result without admin approval.
- Cannot see sensitive buying cost or margin unless VRJA grants it.

Example:

VIVEK accidentally enters `18.240 g` instead of `18.420 g` before the label is attached. VIVEK can correct it. If the item is already verified or sold, the system asks VRJA to make the protected correction and records the reason.

## The new Stock workspace

### Screen 1: Stock home and list

URL: `/stock`

This is where VRJA and VIVEK search and understand stock.

At the top, show useful numbers:

- Ready for sale
- Needs hallmark work
- Needs RFID printing
- Needs label attachment
- Printer problems
- Current tally differences

Example:

VRJA sees:

- `1,846 ready for sale`
- `17 need label attachment`
- `2 print problems`
- `4 missing in today's tally`

The numbers must come from the real server. We will not invent fake dashboard numbers.

Useful ready-made views:

- Ready for sale
- Needs hallmark
- Needs printing
- Needs attachment
- Print problem
- Reserved
- On approval
- Damaged

Search examples:

- `14027`
- `AB12CD`
- `Necklace`
- `A-15`
- Supplier batch number

Filters:

- Jewellery status
- RFID label stage
- Location
- Shelf
- Category
- Purity
- Supplier
- Hallmark state
- Date added

Desktop behavior:

- Use a clear data table.
- Let VRJA compare several items quickly.
- Keep important numbers in a mono font so weights and tag numbers line up.
- Show only actions the logged-in user is allowed to use.

Phone behavior:

- Do not squeeze the desktop table sideways.
- Show each item as a readable stacked row.
- Put the most important next action on the row.
- Example: if printing is done, VIVEK sees `Attach tag` as the main action.

### Screen 2: Add stock

URL: `/stock/new`

The form will be divided into simple groups:

1. Item name and category
2. Weight
3. Making and charges
4. Stones and other addons
5. HUID and hallmark
6. Location and supplier
7. Images and notes

Example:

VIVEK enters:

- Item name: `22K Necklace Set`
- Category: `Necklace Set`
- Purity: `22K`
- Touch: `916`
- Gross: `18.420`
- Less: `0.620`
- Packaging: `0.000`
- Melting ghat: `0.000`

The screen calculates:

`18.420 - 0.620 - 0.000 - 0.000 = 17.800 g net`

The main button says `Create and print tag`.

When VIVEK taps it:

1. The button locks so a double tap cannot create two items.
2. The server creates `#14027` using an idempotency key.
3. The system queues the TH240R job.
4. The screen moves to the item detail.
5. It shows the real printer state.

If the internet response is lost, the system checks the saved operation ID. It must find the same `#14027`, not create `#14028` by mistake.

Phone form rules:

- Large inputs that are easy to use beside the weighing scale.
- Numeric keyboard for weights and charges.
- Labels stay above fields.
- Errors appear below the exact field.
- The action button stays visible above the phone safe area.
- Entered information remains on screen after a retryable network problem.

### Screen 3: Stock item detail

New URL: `/stock/:tagNumber`

Example: `/stock/14027`

The top area shows:

- Product image
- `#14027`
- `22K Necklace Set`
- `17.800 g net`
- HUID `AB12CD`
- Showroom, shelf A-15
- Jewellery status
- RFID label status

The main action changes according to the real situation:

- `Print tag`
- `Waiting for printer`
- `Attach tag`
- `Fix print problem`
- `Move item`
- `View invoice`

Detail sections:

- Overview
- Weights and charges
- Images
- RFID and printer
- History

The RFID section shows:

- Expected EPC
- Saved TID
- Print job number
- When it printed
- When VIVEK attached it
- Whether a reprint happened
- Any mismatch or failure

VIVEK sees only permitted fields. VRJA sees the full commercial and audit detail.

### Screen 4: Edit stock

Existing URL stays: `/stock/:tagNumber/edit`

We keep this URL so old links do not break.

Safe editing example:

- VIVEK may change shelf `A-15` to `A-16`.
- VIVEK may correct a spelling mistake before verification.
- VIVEK cannot type a different EPC or TID.
- VIVEK cannot change a sold necklace back to In stock.
- VRJA can make a protected correction with a recorded reason.

Before a sensitive save, VRJA sees a simple change summary:

- Old gross weight: `18.420 g`
- New gross weight: `18.520 g`
- Reason: `Scale entry corrected from supplier slip`

### Screen 5: Printer queue

URL: `/stock/print-queue`

Show:

- TH240R connection state
- Queued jobs
- Job currently printing
- Successful jobs
- Failed jobs
- Jobs where the result is unknown

Normal example:

1. `#14027` is queued.
2. Print Bridge claims it.
3. TH240R prints and writes EPC.
4. Print Bridge reports success.
5. Stock item changes to `Tag printed`.

Failure example:

The printer reports `RFID encoding failed`. The product record remains safe. The screen shows a clear retry action.

Unknown example:

The computer loses connection after sending the print command. The system does not immediately print another label. It tells VRJA to physically inspect the printer. A reprint needs a reason.

### Screen 6: Attach and verify RFID

The UTouch2 gun remains the main production scanner.

Example:

1. VIVEK sees that `#14027` has printed.
2. VIVEK attaches the label to the necklace.
3. VIVEK keeps other RFID labels away.
4. VIVEK opens `Attach and verify` on UTouch2.
5. VIVEK enters `14027` or its HUID.
6. The gun reads EPC and TID.
7. The server checks the exact expected EPC and the chip TID.
8. The server marks it `Attached and tallied`.
9. The web page refreshes and shows the completed state.

Important:

- A fresh blank tag has a factory EPC and TID.
- That does not mean it belongs to `#14027`.
- The TH240R must first write the Navrang EPC.
- The server accepts RFID only after exact scan proof.

The current web form that manually types EPC and TID will become a protected diagnostics fallback. It will not be the normal shop workflow.

### Screen 7: Stock tally

URL: `/stock/tallies`

Example:

VIVEK starts a Showroom tally.

The server freezes a list of all eligible Showroom RFID stock at that moment. Suppose it expects `1,846` items.

VIVEK walks around with UTouch2 and saves scan batches.

The screen shows:

- Expected: `1,846`
- Counted: `1,842`
- Missing: `4`
- Unexpected: `1`
- Duplicate scans: `0`
- Invalid tags: `0`

VIVEK can continue the scan later without losing saved batches.

VRJA reviews the final four missing items:

- `#14027` expected at Showroom A-15
- `#14611` expected at Vault V-03
- and so on

The screen helps VRJA decide whether an item moved, was sold incorrectly, has a damaged tag, or is genuinely missing.

### Screen 8: Import stock

URL: `/stock/import`

Admin only.

Example:

VRJA uploads a sheet containing 300 old items.

Before saving anything, the system shows:

- 287 valid rows
- 8 missing weights
- 3 duplicate HUID values
- 2 unknown categories

VRJA corrects the errors and runs validation again.

The system does not quietly import a broken half of the file unless VRJA explicitly approves a partial-import policy.

### Screen 9: Audit history

URL: `/stock/audit`

Admin only by default.

Example history for `#14027`:

- 10:14 - VIVEK created the item.
- 10:15 - VIVEK queued the first print.
- 10:16 - Print Bridge reported printed.
- 10:20 - VIVEK verified EPC and TID using UTouch2.
- 16:42 - VIVEK moved it from Showroom to Vault.
- 17:10 - VRJA corrected shelf from V-03 to V-04 with a reason.

VRJA can filter history by:

- User
- Tag number
- Event type
- Date
- Printer job
- Tally session

## Web design rules

The module uses the existing Navrang design system.

- Warm cream background: `#F7F4EF`
- White cards
- Gold highlight: `#B58A3A`
- Wine primary action: `#5C0E1B`
- Warm dark text: `#1F1612`
- Green only for real success
- Red only for real danger or loss
- No blue/purple AI gradients
- No glass effects
- No emoji icons in the product UI
- Use the existing shadcn and Radix components
- Do not add Fluent, Carbon, or another second component system

Numbers such as `#14027`, `17.800 g`, HUID, EPC, TID, and money use JetBrains Mono with tabular figures.

Desktop:

- Fast searching and comparison.
- Maximum content width around 1,400 px.
- Clear table or split detail layouts.

Phone:

- One main task at a time.
- At least 44 px touch targets.
- Bottom navigation stays usable.
- No sideways stock table.
- Safe-area support.
- Works with the keyboard open.

Motion:

- Small button press feedback.
- Smooth drawer and status changes.
- No decorative animation that slows shop work.
- Respect reduced-motion settings.

## What happens when things go wrong

### Internet fails while creating stock

VIVEK taps Create. The server creates `#14027`, but the phone never receives the answer.

Correct behavior:

- The screen keeps the same operation ID.
- Retry asks the server what happened.
- The server returns `#14027`.
- The system does not create a duplicate.

### Printer fails

Correct behavior:

- Product stays saved.
- Print job shows Failed.
- VIVEK or VRJA sees the printer message.
- A safe retry is offered.

### Printer result is unknown

Correct behavior:

- Do not print again automatically.
- Ask for physical printer inspection.
- Require an approved reason for reprint.

### Wrong tag is scanned

VIVEK loads `#14027` but scans the label for `#14028`.

Correct behavior:

- Server rejects it.
- No RFID data is saved.
- Screen says that the scanned label does not match the selected product.

### Two tags are near the gun

Correct behavior:

- Verification stops.
- VIVEK is asked to move other tags away and scan again.

### Staff has no permission

Example:

VIVEK opens the Import page.

Correct behavior:

- The button should normally be hidden.
- If VIVEK opens the URL manually, the frontend blocks it.
- The backend also returns `403 Forbidden`.
- Security never depends only on hiding a button.

## Frontend code plan

Instead of keeping all logic inside two large page files, create a Stock feature folder.

```text
frontend/src/features/stock/
  api/          server calls
  components/   reusable stock screen pieces
  hooks/        loading, search, printer and tally behavior
  model/        statuses, validation and screen rules
  pages/        complete Stock pages
```

Important reusable pieces:

- Stock search and filters
- Desktop stock table
- Mobile stock list
- Jewellery status badge
- RFID workflow badge
- Shared create/edit form
- Weight calculator
- Charge and addon editor
- Item detail header
- Printer panel
- RFID panel
- Tally summary
- Permission checks

The old URLs continue working while the new pages are rolled out.

## Backend work in simple language

The frontend will reuse existing APIs first. We add a new API only when the existing backend cannot safely provide the screen data.

### Permission upgrade

The backend already has names for these smaller permissions:

- `stock_read`
- `stock_write`
- `stock_print`
- `stock_delete`
- `stock_import`
- `stock_audit`

Example:

- VIVEK receives `stock_read`, `stock_write`, and `stock_print`.
- VIVEK does not receive `stock_delete`, `stock_import`, or `stock_audit`.
- VRJA can use all stock permissions because VRJA is admin.

The frontend and backend must use the same rule.

### Likely new API calls

These will be added only if the audit confirms they are missing.

#### Stock dashboard

`GET /api/stock/dashboard`

Returns real counts such as ready items, label work, print failures, and tally exceptions.

#### Filter choices

`GET /api/stock/filter-options`

Returns real categories, shelves, suppliers, locations, and purities instead of hard-coding them in the browser.

#### Item history

`GET /api/stock/14027/history`

Returns stock edits, print jobs, RFID verification, and tally appearances for `#14027`.

#### Print queue list

`GET /api/stock/print-jobs`

Lets VRJA and VIVEK see real printer jobs.

#### Safe bulk work

- `POST /api/stock/bulk/status`
- `POST /api/stock/bulk/location`

Only allowed actions and allowed users are accepted.

#### Import

- `POST /api/stock/import/validate`
- `POST /api/stock/import/commit`

Validation happens before database changes.

#### Export

`GET /api/stock/export`

Admin-only unless VRJA grants a smaller export permission later.

### Backend safety rules

- VIVEK cannot set Sold from the Stock screen.
- Only billing can mark a genuine sale.
- Melted requires admin permission and a safe confirmation flow.
- Delete requires `stock_delete`.
- Import requires `stock_import`.
- Force reprint requires the correct permission and a reason.
- EPC and TID can only change through verified RFID APIs.
- Sensitive changes are written to audit history.
- Sold or invoiced items cannot be deleted.
- Every stats query must ignore deleted stock consistently.
- Add indexes so stock search, RFID lookup, printing, and tally stay fast.
- Remove the duplicate `addons` declaration currently present in the stock update model.

## Work order

### Part 1: Answer the owner questions

VRJA confirms what VIVEK may do and see.

### Part 2: OpenDesign screens

Create the complete responsive design in OpenDesign using the real Navrang colors and real examples such as `#14027`.

Design these states:

- Desktop stock list
- Phone stock list
- Admin item detail
- Staff item detail
- Desktop create form
- Phone create form
- Printer queue
- Printer failed
- Printer unknown
- Tally progress
- Tally discrepancy report
- Import validation
- Loading
- Empty
- Offline
- Error
- Permission denied
- Delete confirmation

### Part 3: Backend safety

- Activate granular stock permissions.
- Add missing read APIs.
- Add safe status-transition rules.
- Add history and print-queue reads.
- Add tests before wiring dangerous actions.

### Part 4: Stock home and item detail

- Build responsive list.
- Build search, filters, and ready-made views.
- Build role-aware detail screen.
- Keep old links working.

### Part 5: Add and edit stock

- Build one shared form.
- Cover every backend stock field.
- Keep idempotent creation.
- Connect create to print queue.

### Part 6: Printer, RFID and tally

- Build printer queue UI.
- Connect web status to UTouch2 workflow.
- Build tally review and discrepancy pages.
- Test failure recovery.

### Part 7: Admin tools

- Import
- Audit
- Bulk location and status work
- Export

### Part 8: Test with one real item

Use a real jewellery item and complete:

1. VIVEK enters the item.
2. Server creates one tag number.
3. TH240R prints and encodes.
4. VIVEK attaches the label.
5. UTouch2 reads EPC and TID.
6. Server verifies it.
7. UTouch2 finds it in a tally.
8. Web shows the correct history.
9. POS can use the item when eligible.

Only after this passes should bulk stock entry begin.

## Testing checklist

### VRJA tests

- Can see all allowed fields.
- Can import and export.
- Can delete only eligible items.
- Can resolve print exceptions.
- Can see audit history.
- Can review tally differences.

### VIVEK tests

- Can see only permitted pages and fields.
- Can create without creating duplicates.
- Can print the first tag.
- Can attach and verify using UTouch2.
- Can update only safe fields.
- Cannot delete or import.
- Cannot manually mark an item Sold.
- Cannot directly change EPC or TID.

### Screen-size tests

- 375 px phone
- 390 px phone
- 428 px phone
- 768 px tablet
- 1,024 px small desktop
- 1,280 px desktop
- 1,440 px large desktop

### Safety tests

- Double tap Create
- Lost create response
- Printer failure
- Unknown printer result
- Wrong EPC
- Missing TID
- Different TID after reprint
- Two nearby tags
- Staff opening an admin URL
- Sold item edit
- Sold item delete
- Interrupted tally
- Duplicate tally scan
- Deleted item appearing in stats

## Definition of finished

The module is finished when:

- VRJA and VIVEK see the correct pages and fields.
- Stock creation cannot duplicate because of retries or double taps.
- Printing cannot accidentally create duplicate labels.
- Unknown print results require physical inspection.
- RFID cannot save without exact EPC and required TID proof.
- Staff cannot bypass admin rules by typing an API URL.
- Product status and RFID status remain separate and clear.
- All screens work on phone, tablet, and desktop.
- Loading, empty, offline, error, and permission states are designed and built.
- One real jewellery item passes the complete print, attach, verify, tally, and POS-readiness journey.

## Questions for VRJA in simple language

Please answer these before permissions and OpenDesign screens are locked.

### Question 1: Can VIVEK create new stock?

Example: A new necklace arrives while VRJA is busy. Should VIVEK be able to weigh it, enter it, create `#14027`, and send its first tag to the printer?

Recommended answer: Yes. VIVEK can create and print the first tag, while VRJA keeps dangerous correction and deletion powers.

### Question 2: What money information may VIVEK see?

Example: Should VIVEK see supplier cost, making rate, wastage, full valuation, and profit margin, or only the information needed to enter and sell the item?

Recommended answer: VIVEK sees operational charges needed for entry and POS, but only VRJA sees buying cost, valuation, and margin reports.

### Question 3: Can VIVEK change weight after RFID verification?

Example: `#14027` is already attached and verified. VIVEK notices gross weight should be `18.520 g`, not `18.420 g`. Should VIVEK change it directly, or should VRJA approve and record the reason?

Recommended answer: VRJA approval is required after RFID verification or sale readiness.

### Question 4: Who can reprint when the printer result is uncertain?

Example: The system sent `#14027` to TH240R but lost the printer response. A label may already exist. Can VIVEK inspect and reprint with a reason, or must VRJA approve it?

Recommended answer: VRJA approves uncertain reprints. VIVEK may retry a clear printer failure that definitely produced no label.

### Question 5: Can VIVEK delete an unsold mistake?

Example: VIVEK creates the wrong item and notices before printing. Should VIVEK delete it, or send it to VRJA for deletion?

Recommended answer: VRJA performs all stock deletion. VIVEK can mark the entry as needing admin correction.

### Question 6: Who finishes a tally with missing items?

Example: VIVEK counts `1,842` of `1,846` expected items. Should VIVEK be allowed to close the tally with four missing items, or should VRJA review and close it?

Recommended answer: VIVEK can scan and save batches. VRJA reviews and closes a tally that has differences.

## OpenDesign connection note

The OpenDesign desktop app is running, but its MCP calls currently return `Transport closed`. After VRJA answers the questions, reconnect the OpenDesign helper and generate the full desktop and mobile screen family from this plan.
