# Customer Directory 2.0: design and build contract

Status: built and deployed behind `/customers` at commit `9c720cb3`.
Scope: the customer directory and every flow reachable from it. Billing, stock,
WhatsApp sending, and the Families & Communities page are unchanged.

---

## 1. Design read

**Reading this as:** an internal, daily-use customer ledger for a jewellery shop
owner and counter staff, with a warm atelier / paper-ledger language, leaning
toward a custom Tailwind system built on the existing Navrang tokens: paper
`#F7F4EF`, ink, wine as the single interactive accent, gold only for Omunim
source data, Space Grotesk for display, JetBrains Mono for numbers.

This is product UI, not a landing page. The design-taste skill is used for its
anti-slop rules: no fake data, no generic card grid, no decorative tells, no
em dashes, no nested cards just to look designed. The high-end visual skill is
used for material discipline: one canvas, one ledger surface, soft warm
shadows, hairline sections, deliberate whitespace, and state transitions that
communicate change rather than decorate it.

**Dials:** DESIGN_VARIANCE 5 (asymmetric rail + ledger + drawer), MOTION 3
(feedback only), VISUAL_DENSITY 7 (data-dense, hairline rows).

**Palette (one interactive accent):**
- Canvas `#F7F4EF`, surface `#FFFFFF`, sunken `#FBF8F1`
- Ink `#1F1612`, soft `#5C4A3F`, mute `#7E6C5C`
- Rule `#E7DCC6`, soft `#F0E8D6`
- Accent wine `#5C0E1B` for every interactive state: buttons, active filters,
  links, focus. Wine hover `#7A1F2E`.
- Gold `#B58A3A` only as a data accent for the Omunim source and legacy money.
- Red `#8A1414` only for unsafe / conflicting records. Green `#1F6A3F` only for
  a completed, positive state. No other hues on this page.

**Type:** Space Grotesk for page title, section headings, table headers, and
the big directory count. Inter Tight inherits for body. JetBrains Mono for
phones, money, dates, Munim ids, and page counts. All three are already loaded.

**Shape:** 18px surface radius, 12px controls, 999px chips. Hairlines separate
sections inside the drawer. No nested cards, no side-tab borders, no
decorative dots, no em dashes.

---

## 2. Source semantics

The two customer sources are now explicit:

| Tag | Meaning | Rule |
|---|---|---|
| Omunim | The old shop software. | `munim_user_id` exists. |
| Navrang | A customer created in the new ERP. | No `munim_user_id`, or created before the import day. |
| Both | A customer existed in both systems. | `munim_user_id` exists and `created_at < 2026-10-25`. |
| Merged | A reviewed duplicate was folded into this profile. | The profile is the keeper of a soft-deleted duplicate. |

The UI shows "Omunim" and "Navrang" as source chips, never "Old ERP" and
"New ERP" in the main table. Tooltips spell out the full meaning. A customer
may show both source chips. A merged keeper gets a small "Merged" chip and a
"1 review" note in the detail drawer.

Mapping is visible where it matters:
- The table shows the source chips.
- The left rail has a source map with counts for Omunim, Navrang, Both, Merged.
- The detail drawer has a "Legacy mapping" section: Munim id, old name note,
  old bill count, old spend, last old bill, and the import note.
- The duplicate review compares source and legacy fields side by side.

---

## 3. Information architecture

Desktop (>= 1024px):

```
paper canvas
  compact masthead
    kicker: Navrang / Customer ledger
    title: Customers
    live subtitle: active count, Omunim count, household count
    search, New customer, More menu
  summary strip
    Total relationships | Omunim | Navrang | Households | Needs review
  grid: [220px index rail] [ledger surface]
    index rail
      Saved views with counts
      Source map
      Manual tags with counts
    ledger surface
      filter row: source, city, tag, sort, clear
      sortable table
      selection checkbox column
      pagination footer
  right detail drawer (480px) slides over when a row opens
```

Saved views:
- All customers
- Omunim customers
- Navrang customers
- Households
- No phone number
- Review duplicates

Manual tags are below the views, with counts. Clicking a tag filters the
ledger. The active view is a wine-tinted row, not a card.

Table columns, in order:
1. Select checkbox
2. Customer: name, father, city/village
3. Source: Omunim / Navrang / Merged chips
4. Phone: mono, with "No number" in mute
5. Household: "3 linked" or "Not linked"
6. Omunim spend: mono, right aligned
7. Last bill: mono date or "No purchase"
8. Tags: up to two manual tags, plus overflow count
9. Open chevron

Sortable headers: Customer, Omunim spend, Last bill, Newest. Direction toggles
on the active header. Default is Customer A-Z.

Mobile (< 768px):
- compact masthead with back, title, search
- source and view chips scroll horizontally
- customer cards instead of a table
- card shows name, city, source chips, phone, old spend, household
- tap opens a full-height drawer
- selection bar is a bottom sheet above the tab bar
- no horizontal scroll

---

## 4. Flows

### 4.1 Find and filter

1. Type in search. The request is debounced 280ms and is abortable.
2. Choose a saved view, source, city, or manual tag. Filters are additive.
3. Clear all resets the view to All, the query to empty, and the page to 1.
4. Result count reads "X of Y customers". Y is the active view total, not the
   whole database.
5. Stale responses cannot overwrite a newer search: every request carries a
   sequence ticket.

### 4.2 Open a customer

1. Click a row or press Enter.
2. The drawer opens with the row data immediately, then fetches the full
   customer record and household members.
3. Focus moves into the drawer. Escape closes it. Focus returns to the row.
4. Drawer actions: Edit, Open 360, WhatsApp (only with a valid number),
   Add to household, Review duplicates, Add or remove tags.

### 4.3 Create and edit

1. "New customer" opens a dialog with required name first.
2. Phone is validated as an Indian mobile. A duplicate phone is refused by the
   server with a clear message.
3. Identity fields: prefix, name, father, phone, address, village, city, state,
   PIN, religion, caste, business name, GSTIN, Aadhar, PAN.
4. Tags are editable in the same dialog.
5. Edit sends the full editable form. Masked Aadhar and PAN values are never
   sent back. The server is the final validator.
6. The list reloads after save. No optimistic row that can drift from the DB.

### 4.4 Tag

1. Single customer: the drawer tag editor adds or removes one tag at a time.
2. Bulk: select rows, choose "Tag", pick a suggested or custom tag, add or
   remove. The endpoint is `/customers/tags`.
3. Reserved source tags are blocked by the server. Invalid tags are explained
   inline.
4. After a tag change, the list reloads so counts stay honest.

### 4.5 Join household

1. Select two or more customers, choose "Join household".
2. The dialog lists every selected person and warns that WhatsApp campaigns
   will send one message per household.
3. Confirm calls `/customers/families/link`. The server reuses an existing
   family id if one is already in the selection.
4. From a detail drawer, "Add to household" searches for one other customer,
   then calls the same endpoint with both ids.
5. Unlink is available from the drawer when the customer already has a
   household, and from the Families page for larger edits.

### 4.6 Review and merge duplicates

1. "Review duplicates" loads candidate groups from `/customers/duplicates`.
   This is never automatic and never writes.
2. A group card shows the evidence: same phone, same father, same address,
   same full name, same middle name, same city. Confidence is high or medium.
3. Open review shows both records side by side. Each column has source chips,
   phone, father, address, city, household, old bills, old spend, last bill,
   and import note.
4. The operator chooses the keeper. The dialog shows exactly what will move:
   filled fields, summed old bills and spend, latest old bill, union of tags,
   and moved reference counts after the server responds.
5. If both records have different valid phones, merge is blocked until the
   operator ticks "I checked both numbers. They belong to the same person."
6. The server repeats the same-person check. Different fathers, different
   first names, or already-deleted records are refused.
7. After merge, the list reloads and the keeper shows a Merged chip.
8. No hard delete. The duplicate is soft-deleted with `merged_into`.

### 4.7 Export

1. Export uses the active query, view, source, city, tag, and sort.
2. It fetches pages of 100 until the view is exhausted, capped at 5,000 rows.
3. CSV columns: name, father, phone, city, village, address, source, Munim id,
   household size, Omunim spend, old bills, last old bill, tags, created date.
4. The file name includes the view and date. Export is client-side, no server
   job, no stored file.

---

## 5. API contract

All endpoints require customer access and exclude soft-deleted customers.

`GET /customers/directory`
Query: `q, view, city, tag, sort, direction, page, page_size`.
Views: `all | old | new | family | no_phone`.
Sorts: `name | created | spend | last_bill | bills`.
Returns:
- `items`: customer fields plus `auto_tags`, `tags`, `family_size`,
  `last_purchase_at`, `total_purchases`, `total_invoices`, `phone_valid`,
  `merged_count`
- `facets`: `all`, `old`, `new`, `both`, `family`, `families`, `no_phone`,
  `merged`, `tagged`
- `tag_facets`: top manual tags with counts
- `city_facets`: top cities or villages with counts
- `total`, `page`, `page_size`, `total_pages`

`GET /customers/duplicates`
Returns up to 50 groups with `confidence`, `score`, `reasons`,
`keeper_suggestion`, `already_family`, and the comparison fields for each
member.

`POST /customers/merge`
Body: `keeper_id`, `duplicate_ids`, `allow_different_phones`.
Returns moved reference counts and the keeper. 400 with a reason when unsafe.

`POST /customers/tags`
Body: `customer_ids`, `add`, `remove`. Returns updated count.

`GET /customers/families?family_id=...`
Returns all linked families, or one family when `family_id` is supplied.
Used by the drawer to show household members without loading every customer.

`POST /customers/families/link` and `/unlink`
Reused unchanged.

`POST /customers` and `PUT /customers/{id}`
Reused unchanged. The editor is the only new caller.

---

## 6. Duplicate rules

Detection runs on the server over active customers, grouped by surname. A
pair is suggested only when all of these are true:
- The first name matches exactly, by honorific-stripped spelling, by a
  similarity ratio of at least 0.86, or by a shared prefix of at least 4 chars.
- Two different fathers are not present.
- At least one corroborating signal exists: same phone, same father, same
  address, or a fuzzy address match of at least 0.82 after noise removal.
- The score is at least 30.

Scoring:
- Same phone: +50, "same phone number"
- Same father: +20, "same father name"
- Same address: +15, "same address"
- Same full name: +15, "same full name"
- Same middle name: +10, "same middle name"
- Same middle initial or one side missing a middle name: +5, "middle name
  matches"
- Same city or village: +5, "same city"

Siblings with the same father and surname but different first names are not
suggestions. They belong in a household. The 57 Divraniya customers in one
village are a clan, not a duplicate cluster. A group is never merged
automatically.

Merge safety:
- Names must describe the same person.
- Different fathers are refused.
- Different valid phones require explicit operator confirmation.
- Already-deleted records are refused.
- No hard delete. All references move inside a transaction when Mongo
  supports one, otherwise the same operations run in order and are audited.

---

## 7. Components

```
frontend/src/features/customers2/
  CustomerDirectoryPage.js
  theme.js                     shared class strings and token names
  hooks/useDirectory.js        paged list, debounce, abort, stale guard
  hooks/useDuplicates.js       review groups, loading, error
  lib/format.js                money, date, phone, initials, CSV
  lib/tags.js                  source labels, suggested tags, normalise
  components/
    DirectoryMasthead.js
    DirectorySummary.js
    DirectoryIndexRail.js
    DirectoryFilters.js
    DirectoryTable.js
    DirectoryPagination.js
    DirectoryMobileCards.js
    DirectoryBulkBar.js
    DirectoryDetailDrawer.js
    CustomerEditorDialog.js
    TagEditor.js
    TagPickerDialog.js
    HouseholdDialog.js
    DuplicateReviewDialog.js
    DuplicateGroupList.js
    EmptyState.js
    SkeletonRows.js
```

Reuse: `AppLayout`, `BottomNavigation`, Radix Dialog, sonner toasts,
`lucide-react` icons, existing API helpers. No new dependency.

---

## 8. Edge cases and guards

- 469 customers have no usable phone. Show "No number" in mute. Never render a
  WhatsApp link for an invalid number.
- 135 customers have no city. Show "Unknown" in mute. The city filter has an
  explicit Unknown option.
- 445 customers have no address, 862 have no father. Empty fields are muted,
  not blank rows.
- A customer with no household shows "Not linked" plus an "Add to household"
  action.
- A duplicate group already in one household shows "Already a household" and
  disables merge. The operator can still review the records.
- Merge with two different phones is blocked until the confirmation checkbox.
- Merge with more than one duplicate is allowed, but the review dialog names
  every duplicate.
- Empty search, empty view, load failure, and stale response all have explicit
  states.
- Row keyboard: Tab reaches the row, Enter opens, Space selects.
- Focus returns to the row when the drawer closes.
- No destructive action without a confirmation that names the keeper.
- Reduced motion: every transition collapses to instant. No scroll listeners.
- Mobile drawer is full height and scrolls inside its own body.

---

## 9. Acceptance checks

Backend:
- Unit tests for source tags, tag normalisation, duplicate grouping, middle-name
  evidence, address evidence, sibling rejection, conflicting phones, and merge
  update.
- Directory response includes source, city, tag, and merged facets.
- `last_bill` and `bills` sorting are accepted and invalid sorts fall back.
- The duplicate endpoint still returns only genuine groups on a production
  copy. Real data currently yields three candidate pairs:
  Hasinaben Seta / Hasinaben A. Seta, Munjabhai Hun / Munjabhai Vastabhai Hun,
  and Yogeshbhai Sagathiya / Yogeshbhai Bhupatbhai Sagathiya. All three have
  the same father and a middle-name difference, and all three have different
  phone numbers. They are review suggestions only; merge is blocked until the
  operator confirms both phone numbers belong to one person.

Frontend:
- Production build succeeds.
- Impeccable detector has no primary findings in the new feature files.
- Manual check at 1440, 1024, 768, and 390 widths.
- Create, edit, tag, join household, duplicate review, merge, and export each
  complete against a staging copy of the live database.
- A customer edit with only a few fields present preserves `family_id`, `tags`,
  `default_wastage`, `aadhar`, `pan`, and `community`. Verified on a scratch
  copy, not on the live database.
- No customer, invoice, or stock count changes during UI-only verification.

Deploy:
- Backend tests pass.
- Frontend build passes.
- `/customers` serves the new directory and `/customers/classic` serves the old
  page for one release.
- The old page is unlinked from the sidebar but still reachable.

---

## 10. Verification log

2026-10-26, deploy `d3595f82`, final UI follow-up `9c720cb3`:
- Full backend suite: 1340 passed, 16 skipped (tesseract and a no-Mongo
  environment skip).
- Frontend production build: exit 0.
- Fresh MongoDB backup before deploy: 4.68 MB, `status: success`, uploaded to
  R2.
- Live `/health`: `{"status":"ok","scheduler":"healthy"}`.
- Live `/VERSION`: `9c720cb3`.
- `GET /api/customers/directory`, `/duplicates`, `/merge`, and `/tags` all
  answer `401` without a session, proving the routes are mounted.
- Read-only probe against the live database through the deployed router:
  1,619 active customers, facets `all 1619, old 1379, new 321, both 81,
  family 38, families 19, no_phone 469, merged 7`, and 3 duplicate candidate
  pairs.
- Playwright smoke test on the live URL with a mocked authenticated API:
  the directory and detail drawer render with no console or page errors.
- Scratch-DB acceptance through the deployed merge router: a no-phone keeper
  kept the duplicate's phone, the duplicate was soft-deleted and pointed at the
  keeper, and a bare same-name pair with no corroborating evidence was refused.
