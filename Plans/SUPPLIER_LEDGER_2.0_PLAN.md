# Supplier Ledger 2.0 — Full Plan

**Status:** built. Live at `/ledger`, v1 kept at `/ledger-v1` for rollback
**Target file:** `frontend/src/pages/LedgerViewV2.js` (new), routed at `/ledger`
**Old file kept:** `frontend/src/pages/LedgerView.js` stays untouched for rollback
**Design system:** `DESIGN.md` (Modern Luxe), tokens from `design/screens/the-counter.html`
**Prototype:** `design/screens/ledger-2.0.html`

---

## 0. Design read

> Reading this as: an operations screen for a jewellery shop owner and counter staff,
> in the existing Modern Luxe language (cream / gold / wine), leaning toward a
> two-page khata spread: goods on the left, money on the right, with the balance
> as the one dark hero object.

Dials for this screen (product UI, not marketing):

| Dial | Value | Why |
|---|---|---|
| `DESIGN_VARIANCE` | 4 | Asymmetry comes from the 1.35 : 1 column split, not from decoration |
| `MOTION_INTENSITY` | 3 | One expand animation, one balance count-up. Nothing decorative |
| `VISUAL_DENSITY` | 7 | A ledger is data. Breathable rows, dense tables when expanded |

Stack constraints that do not change: React 19, CRA + craco, Tailwind v3, Radix,
Sonner, framer-motion 12, lucide-react (already the project's icon family,
keeping it for consistency), recharts.

---

## 1. Audit of the current `/ledger` (what we are fixing)

Evidence-based, from `frontend/src/pages/LedgerView.js` (1604 lines) +
`components/ledger/*`.

### 1.1 Structural problems

1. **Everything is one vertical stack.** Entries, then settlements, then returns.
   To compare "what came in" against "what went out" you scroll two thousand
   pixels. There is no place where the two sides of the account meet.
2. **Balance is disconnected from the rows.** `BalanceTracker` shows the net
   figure, but nothing on screen shows how that figure was reached. The
   `calculation_breakdown` the API already returns is only surfaced behind
   "Verify Calculation", and only when returns exist.
3. **No running context per row.** You cannot see each row's contribution to the
   outstanding balance.
4. **The page header is doing five jobs** (back, title, three exports) and none
   of the supplier's identity.
5. **Three export buttons are always visible at the same weight**, so nothing
   reads as primary.
6. **`.filter()` is recomputed inline in JSX at least 14 times per render** in the
   entry/settlement/return sections. On a supplier with 400 rows this janks.

### 1.2 Visual problems (measured against `DESIGN.md`)

| Finding | Evidence | DESIGN.md rule broken |
|---|---|---|
| Emerald/teal/cyan CTAs | header exports, Record Settlement | "No emerald green, no blue/teal/purple accents" |
| Purple-to-pink CTA | Add Jewellery Entry, entry-type filter | "No purple AI-gradients" |
| Serif section headings | `fontFamily: "'Playfair Display', serif"` | "No serif headlines in the app" |
| Rainbow row chips | purple photos, indigo vouchers, blue download, amber edit, red delete | "No rainbow per-category coloring" |
| Emoji as UI | ⏳ 📊 🔍 💡 ✕ ✓ ⚠ in the page and in `SmartFilters` | "No literal emoji in product chrome" |
| `hover:scale-105` on primary buttons | quick actions | Pressed states should be subtle scale-down, not bounce-up |
| 8 unrelated gradients on one screen | count them | Gold is meant to be the ONE signature accent |

The redesign is therefore **not** a colour experiment. It is:
keep the card and timeline **feel**, delete the palette drift, and give the
screen the two-column spine it always wanted.

### 1.3 What we deliberately keep

- Row anatomy: date rail, short id, item count, big mono totals, photo/voucher
  chips, expandable item table. Staff already know this shape.
- `TimelineEntry`'s information hierarchy. V2 re-skins its container, not its
  content model.
- `BalanceTracker`'s semantic colours (`paid` green, `owed` red) and its
  "settled vs owed vs excess" logic. Only the surface changes.
- URL deep links: `?supplier=`, `?entry=`, `?settlement=` + highlight + scroll.
- All existing API calls and handlers.

---

## 2. Information architecture

```
┌──────────────────────────────────────────────────────────────────────┐
│ TOP BAR  ‹ back   Supplier Ledger   [ supplier switcher ⌄ ]          │
│                                    [Export ⌄] [Statement] [⋯]        │
├──────────────────────────────────────────────────────────────────────┤
│ BALANCE BRIDGE  (wine hero, sticky under the top bar)                │
│                                                                      │
│   FINE METAL 999           CASH          ENTRY 1,289.750 − 919.250  │
│   370.500 g                ₹49,460.00    = 370.500 g  (owed)        │
│   owed · 62% cleared       owed · 11%    ▓▓▓▓▓▓▓▓░░░░░░░            │
├───────────────────────────────┬──────────────────────────────────────┤
│ GOODS IN  (entries)           │ SETTLED OUT  (settlements + returns) │
│ 4 entries · 1,289.750 g       │ 7 rows · 919.250 g · ₹3,45,000      │
│ [search] [All ▼] [date ▼]     │ [All] [Metal] [Rate cut] [Cash] [RV] │
│                               │                                      │
│ E-884213  18 Oct   3 items    │ S-771204  20 Oct  Rate cut           │
│   412.500 g   ₹1,18,400       │   −150.000 g → ₹10,71,300            │
│   ▸ expand                    │   ▸ expand                           │
│ ...                           │ ...                                  │
└───────────────────────────────┴──────────────────────────────────────┘
```

The two columns are **separate streams**, each newest-first. They are not date
aligned. Alignment was considered and rejected: settlements are made against the
aggregate balance, not against a specific entry, so a shared date axis would
imply an allocation that does not exist in the data.

### 2.1 Why returns sit on the right

A supplier return is goods going back. It is **not** a new purchase, and putting
it on the left would inflate "goods in". It reduces what we owe, exactly like a
payment does, so it belongs on the "reduces the balance" side. It gets its own
type chip and its own tint so it never reads as a payment.

### 2.2 The balance bridge

This is the trust anchor. It is always visible and it is the only wine surface
on the page (per DESIGN.md, one dark hero card per screen).

```
Fine:  1,289.750 g (entries) − 919.250 g (settled) − 0 g = 370.500 g owed
Cash:  ₹3,94,460 (entries) + ₹10,71,300 (rate cuts) − ₹10,71,300 (cash paid
       on rate cuts) − ₹3,45,000 (payments) = ₹49,460 owed
```

Both formulas come straight from `calculation_breakdown` in the API. The bridge
is therefore never a second source of truth. "Verify calculation" opens the
same numbers in a drawer, with the per-row arithmetic.

---

## 3. Zone specification

### Z1. Top bar (sticky, 56px mobile / 64px desktop)

Layout: `back` icon button (44px circle) · title "Supplier Ledger" · supplier
switcher (the selected supplier name + contact, as a button that opens a
searchable combobox) · right cluster.

Right cluster, in priority order:
1. **Export** dropdown (one button, three items: CSV, Excel, Statement PDF)
2. **Overflow** (⋯) menu: Refresh, Print, Expand all, Collapse all, Copy supplier link
3. On mobile, `Export` collapses to an icon button and the overflow moves into it

Rejected: three equal-weight gradient buttons (current). One action per intent.

### Z2. Balance bridge (wine, one card)

- Left block: **Fine metal 999**, big mono grams, 3 decimals, status word
  (owed / settled / excess), and a cleared-progress bar.
- Right block: **Cash**, big mono rupees, same status treatment.
- Bottom strip (desktop): the one-line arithmetic with the middle terms in
  `gold-soft` and the result in cream. On mobile this becomes a
  "How this is calculated" disclosure.
- Two ghost buttons inside the dark card: **Record settlement** and **Add entry**.
  These are the only two ways the balance changes, so they live on the balance.

### Z3. Left column, "Goods in"

Column header (sticky, mint-free, cream):
- Eyebrow: `GOODS IN`
- Count + total fine + total cash
- Filter row: search input, type filter (All / Jewellery / Bullion), date range
- Sort toggle: newest / oldest / largest fine

Row (collapsed):
```
┌────┬──────────────────────────────────────────────────┬──────────────┐
│18  │ E-884213     3 items   22K · 22K · 18K            │ 412.500 g    │
│OCT │ 18 Oct 2026 · Ramesh bhai                         │ ₹1,18,400    │
│    │ [voucher 2] [item photos 3]  pending             │              │
└────┴──────────────────────────────────────────────────┴──────────────┘
```
Row (expanded): item table.

| # | Item | Purity | Gross | Net | Wastage | Ghat | Fine |
|---|---|---|---|---|---|---|---|
| 1 | Chain | 22K / 92 | 148.320 | 141.800 | 4.50% | 0.000 | 186.250 |
| 2 | Bangles | 22K / 92 | 96.410 | 92.200 | 6.00% | 2.100 | 141.300 |
| 3 | Locket | 18K / 76 | 61.240 | 58.900 | 3.00% | 0.000 | 84.950 |

Plus: notes, created by, photo thumbnails, and the row action bar.

### Z4. Right column, "Settled out"

Column header: `SETTLED OUT`, count + totals, and a type filter as a segmented
control: **All / Metal / Rate cut / Cash / Returns**.

Row types and their visual signature (icon + tint only, never a rainbow):

| Type | Icon | Tint | Effect line |
|---|---|---|---|
| Fine metal | `Scale` | gold | `−300.000 g fine` |
| Rate cut | `Repeat` | wine | `−150.000 g fine · +₹10,71,300 cash · paid` |
| Cash | `IndianRupee` | paid green | `−₹2,45,000 cash` |
| Return | `Undo2` | owed red (thin) | `−12.750 g fine` |

Each row expands to show: notes, courier + tracking + insurance (returns and
metal transfers), voucher pages, created by, linked entry (`E-…` deep link).

### Z5. States

| State | Treatment |
|---|---|
| No supplier selected | Full-width cream empty card: "Pick a supplier to open their khata", plus the 5 most recent suppliers as quick chips |
| Loading | Skeleton rows in both columns, bridge shows dashes. No spinner emoji |
| Supplier with zero rows | Per-column empty state, still shows the bridge at 0 / settled |
| Zero balance | Bridge flips to paid-green status, `Settled` chip, no progress bar |
| Excess paid (negative) | Bridge shows `Excess paid` in gold with the amount, not red |
| Error | Inline error card with Retry, bridge keeps last known numbers greyed |
| Filtered to nothing | "No rows match. Clear filters" inline |

---

## 4. Complete action inventory

Every action that exists today, plus the ones the two-column layout makes
obvious. Each row states placement, handler, and disabled rule.

### 4.1 Page level

| # | Action | Placement | Handler | Disabled when |
|---|---|---|---|---|
| 1 | Back to dashboard | top bar left | `navigate('/')` | never |
| 2 | Switch supplier | top bar centre combobox | `setSelectedSupplierId` + fetch | never |
| 3 | Search suppliers | inside combobox | local filter | never |
| 4 | Export CSV | Export menu | `handleExportCSV` | no supplier |
| 5 | Export Excel | Export menu | `handleExportExcel` | no supplier |
| 6 | Download statement PDF | Export menu | `downloadStatementPDF` | no supplier |
| 7 | Print khata | overflow | `window.print()` with print CSS | no supplier |
| 8 | Refresh | overflow | re-fetch, bypass cache | loading |
| 9 | Expand all rows | overflow | set all expanded | no rows |
| 10 | Collapse all rows | overflow | set all collapsed | no rows |
| 11 | Copy supplier link | overflow | clipboard `/ledger?supplier=…` | no supplier |
| 12 | Record settlement | bridge + right column header | `navigate('/settlement?supplier=…')` | no supplier |
| 13 | Add jewellery entry | bridge + left column header | `navigate('/jewellery-entry?supplier=…')` | no supplier |
| 14 | Add supplier return | right column header `+` menu | `navigate('/supplier-returns?supplier=…')` | no supplier |
| 15 | Verify calculation | bridge footer | opens calc drawer | no supplier |
| 16 | Filter left column by type | left header | local | no rows |
| 17 | Filter right column by type | right header | local | no rows |
| 18 | Search within ledger | sticky under bridge | local, debounced 120ms | no rows |
| 19 | Date range | both headers, shared | local | no rows |
| 20 | Sort column | both headers | local | fewer than 2 rows |
| 21 | Jump to row from URL | `?entry=` / `?settlement=` | highlight + scroll + expand | never |

### 4.2 Entry row (left)

| # | Action | Placement | Handler | Notes |
|---|---|---|---|---|
| 22 | Expand / collapse | whole row + chevron | local | keyboard: Enter/Space |
| 23 | View item photo | photo chip (per image) | `onViewImage` | n photos = n chips |
| 24 | View voucher page | voucher chip | `onViewImage` | supports `voucher_images[]` |
| 25 | Download voucher page | download chip beside voucher | anchor download | per page |
| 26 | Attach images | action bar | `openAttachDialog` | hidden when pending approval |
| 27 | Edit entry | action bar | `handleEditEntry` | hidden when `status === 'pending'` |
| 28 | Delete entry | action bar | `handleDeleteEntry` + confirm | hidden when pending |
| 29 | **Return this item** | action bar (new) | navigate to `/supplier-returns?entry=…` | new in 2.0 |
| 30 | **Settle against supplier** | action bar (new) | navigate to `/settlement?supplier=…` | new in 2.0 |
| 31 | Copy entry id | row menu | clipboard `E-884213` | survives paste into search |
| 32 | Open original entry | row menu | `/jewellery-entry?id=…` | read the source doc |

### 4.3 Settlement / return row (right)

| # | Action | Placement | Handler | Notes |
|---|---|---|---|---|
| 33 | Expand / collapse | whole row | local | shows courier, insurance, notes |
| 34 | View voucher | voucher chip | `onViewImage` | multi-page |
| 35 | Download settlement PDF | chip | `downloadSettlementPDF` | settlements only |
| 36 | Download return PDF | chip | `/supplier-returns/{id}/pdf` | returns only |
| 37 | Edit settlement | action bar | `handleEditSettlement` | settlements only |
| 38 | Delete row | action bar | `handleDeleteSettlement` / `handleDeleteReturn` | both, with confirm |
| 39 | Attach voucher | action bar | `openAttachDialog` | hidden when pending |
| 40 | Copy row id | row menu | clipboard `S-…` | |
| 41 | Open linked entry | link chip on return row | scroll left column to `E-…` + highlight | new in 2.0 |

### 4.4 Confirmations and toasts

Every destructive action goes through the existing `ConfirmDialog` with the
amount quoted in the body ("Delete settlement S-771188 for 300.000 g fine
metal? This cannot be undone."). Success and failure both raise Sonner toasts;
no `window.alert`.

---

## 5. Data contract

`GET /ledger/supplier/{id}?firm_id=NJ` already returns everything needed.

```
supplier                        name, contact, gstin, ...
total_fine_pending              ← bridge, left figure
total_cash_pending              ← bridge, right figure
entries[]                       entry_id, entry_short_id, entry_date, items[],
                                entry_fine_total, entry_cash_total,
                                voucher_image(s), notes, created_by_name
settlements[]                   id, short_id, date, type, settlement_type,
                                amount, amount_display, rate_per_gram,
                                cash_equivalent, cash_paid, notes,
                                voucher_image(s), courier, insurance_value
returns[]                       id, short_id, date, type, amount,
                                amount_display, reason, notes, courier,
                                tracking_number, insurance_value,
                                entry_id, entry_short_id, item_index,
                                item_description, purity, gross_weight,
                                net_weight
calculation_breakdown           fine_calculation{...}, cash_calculation{...}, counts
```

### 5.1 Derived values (frontend, memoised once)

- `entriesFine`, `entriesCash` = Σ `entry_fine_total`, Σ `entry_cash_total`
- `settledFine` = Σ `amount` where `settlement_type ∈ {fine_metal, rate_cut}`
- `returnedFine` = Σ `amount` over returns
- `clearedPct(fine)` = `settledFine + returnedFine` / `entriesFine`
- `windowed` rows after search, type filter, date range

### 5.2 Balance-sign edge cases (must be handled, not guessed)

| Case | Bridge shows |
|---|---|
| `abs(x) < 0.01` | `Settled`, paid-green, no progress bar |
| positive | `Owed`, owed-red, progress = cleared/total |
| negative | `Excess paid`, gold, progress omitted, amount shown absolute |
| `entriesFine === 0` | progress = 0, no divide by zero |
| `rate_per_gram` missing on a rate cut | row shows `rate missing`, excluded from cash maths, warning chip (backend already logs this) |
| entry with `status: 'pending'` | row shows `Awaiting approval` chip, edit hidden, no balance contribution note |

### 5.3 Rate cut is a translation, not a payment

It must read that way in both the row and the bridge:
`−150.000 g fine` **and** `+₹10,71,300 cash` **and** `₹10,71,300 paid`.
Three facts, one row. This is the single easiest thing to get wrong.

---

## 6. Component architecture

```
frontend/src/pages/LedgerViewV2.js                 ~260 lines  (orchestration only)
frontend/src/features/ledger/
  useSupplierLedger.js        fetch, cache, derived totals, memoised windows
  useLedgerFilters.js         search, type, date, sort (shared by both columns)
  LedgerTopBar.js             Z1
  BalanceBridge.js            Z2 + calc drawer trigger
  CalculationDrawer.js        the arithmetic, per-row
  LedgerColumn.js             generic column shell (header, sticky, empty)
  EntryRow.js                 left row + item table
  SettlementRow.js            right row (settlements + returns)
  RowActions.js               shared action bar, one icon set, one weight
  ledgerTokens.js             the exact token object, no literal hex in components
```

Rules:
- `LedgerViewV2.js` holds state and handlers, passes callbacks down. No fetching
  in presentational components.
- Every list derivation happens once in `useSupplierLedger` with `useMemo`.
  No `.filter()` inside JSX.
- One icon family (lucide), one stroke width (1.75), no emoji in chrome.
- No literal hex in components; everything comes from `ledgerTokens` which
  mirrors the CSS variables so the page is dark-mode ready.

---

## 7. Responsive

| Breakpoint | Behaviour |
|---|---|
| `< 640` | One column at a time, segmented control **Goods in / Settled out** at the top of the list area. Bridge becomes a compact 2-up stat strip, arithmetic behind a disclosure. Row totals wrap under the title. Item table becomes stacked cards. |
| `640–1023` | Same single column, wider rows, voucher and photo chips in one scrollable line |
| `≥ 1024` | Two columns, `1.35fr 1fr`, both headers sticky, 24px gutter |
| `≥ 1280` | Max width 1440px centred, bridge arithmetic visible inline |
| `≥ 1600` | Columns keep measure; no further stretch |

Mobile is the primary target per DESIGN.md (staff on Android phones). Touch
targets 44px minimum. Bottom safe-area padding respected.

Rejected: independent scroll panes per column. Nested scroll traps on trackpads
and hides rows on mobile. Page scroll with sticky column headers instead.

---

## 8. Accessibility

- The two columns are `section` elements with `aria-labelledby` on their
  headings, so a screen reader announces "Goods in, region" and
  "Settled out, region" rather than reading one flat list.
- Expand/collapse uses `aria-expanded` + `aria-controls`, and the row header is
  a real `button` inside the row, not a click handler on a `div`.
- Live region (`aria-live="polite"`) announces filter result counts.
- Balance changes are announced: "Balance updated: 370.500 grams fine owed".
- Colour is never the only signal: status is always icon + word + colour.
- Focus ring: 2px wine ring, 2px offset, on every interactive element.
- Contrast: `ink-mute` on `surface` is 4.6:1 (passes AA for 14px+). `gold` on
  `wine` is 4.9:1. Both checked before shipping.
- `prefers-reduced-motion` disables the count-up and the row expand animation.

---

## 9. Motion

Three moves, no more:

1. **Row expand**: height + opacity, 260ms `cubic-bezier(.22,1,.36,1)`. Chevron
   rotates 180°. Only `transform`, `opacity`, and `grid-template-rows` (the
   `0fr → 1fr` trick) so there is no layout thrash.
2. **Balance count-up on first load**: numbers interpolate from 0 over 700ms,
   once per supplier, skipped under reduced motion. Implemented with
   `requestAnimationFrame`, not `useState` per frame on the page component.
3. **Row highlight on deep link**: 3s gold-soft wash, then fade. No shake,
   no bounce.

No `hover:scale-105`. Pressed is `scale(.985)`.

---

## 10. Performance

- One `useMemo` per derived collection, keyed on the fetched payload, not on
  render.
- Columns render from memoised arrays. The 14 inline `.filter()` calls in the
  current JSX are the main regression to avoid.
- Row expansion state is a `Set` held by the page, so expanding one row does not
  re-render siblings (`React.memo` on `EntryRow` / `SettlementRow`).
- No virtualization needed at realistic sizes (a supplier tops out in the low
  hundreds of rows). If a supplier ever exceeds ~300 rows, add Virtuoso, but do
  not pay for it now.
- `framer-motion` is already in the bundle; use it for nothing here. CSS
  transitions are enough and avoid per-row motion components.

---

## 11. Build plan (swarm lanes)

Contract first: `ledgerTokens.js` + the prop signatures in section 6 are frozen
before any worker starts, so five workers cannot invent five APIs.

| Phase | Lane | Owns | Acceptance |
|---|---|---|---|
| 1 | A, tokens and primitives | `ledgerTokens.js`, `LedgerColumn.js`, `RowActions.js` | Renders empty shell in both columns, tokens match `the-counter.html` hex for hex |
| 1 | B, data layer | `useSupplierLedger.js`, `useLedgerFilters.js` | Unit-testable pure functions; balance maths matches `calculation_breakdown` on the fixture |
| 2 | C, left column | `EntryRow.js` | Collapsed + expanded, all 11 row actions wired to props, no inline filter |
| 2 | D, right column | `SettlementRow.js` | Four types render correctly, rate cut shows three facts, return links to entry |
| 2 | E, bridge and drawer | `BalanceBridge.js`, `CalculationDrawer.js` | Sign edge cases from 5.2 pass, one wine surface only |
| 3 | F, shell and wiring | `LedgerViewV2.js`, `LedgerTopBar.js` | Deep links, exports, confirmations, toasts all behave as today |
| 4 | integration | me | Tests green, `npx impeccable detect` clean on the new files, manual pass at 375 / 768 / 1440 |

Each lane is one swarm worker with exclusive file ownership. No worker edits
another's files. I review the diffs and run the build.

### 11.1 Definition of done

- [ ] Old page still reachable for rollback
- [ ] `npm test` for `LedgerView` and new ledger tests green
- [ ] `npx impeccable detect frontend/src/features/ledger frontend/src/pages/LedgerViewV2.js` returns 0 primary findings
- [ ] Every action in section 4 exists and is reachable
- [ ] Balance bridge reconciles with `calculation_breakdown` to the third decimal
- [ ] 375px pass: nothing clipped, all targets 44px, no horizontal scroll
- [ ] Deep link `?supplier=&entry=` still highlights and expands

---

## 12. Risks

| Risk | Mitigation |
|---|---|
| Two columns imply entry-level allocation that the data does not have | Explicit "streams, not a matched ledger" note under the column headers; do not draw connector lines |
| Rate cut misread as a payment | Three-fact row, distinct icon, distinct tint, arithmetic in the drawer |
| Redesign silently drops a button staff use daily | Section 4 is the checklist; QA walks it row by row |
| Palette rewrite diverges from the rest of the app | Tokens imported from the same values as `design/screens/the-counter.html`, not retyped |
| Mobile becomes a wall of stacked cards | Segmented control, one column at a time, bridge collapses to 2 stats |
| 1600-line file rewritten in one shot | New file, old file untouched, route flip is one line |

---

## 13. Non-goals

- No backend changes. The API already returns what this screen needs.
- No change to settlement or entry creation flows.
- No new state library. `useState` + two hooks is enough for one screen.
- No chart on this page. Analytics live at `/master-ledger-analytics`.
- No dark-mode redesign. Tokens are dark-ready; the screen ships light-first.

---

## 14. Open questions (ELI5, with my default if you just say "go")

**Q1. Where do supplier returns live?**
A return is a piece you send back because it was damaged or wrong. It is not a
new purchase, and it is not a cash payment either, but it does make your debt
smaller, just like a payment does.
*Default: on the right side, in the settlements column, with a red "Return" tag
so it never looks like money.*

**Q2. Should the two sides line up by date?**
Left is what came in, right is what went out. If I put them on the same date
line it looks like each payment was matched to a specific delivery, but in your
data it is not: you pay against the running total.
*Default: two separate lists, each newest first. No fake matching lines.*

**Q3. New page or replace the old one?**
*Default: new file `LedgerViewV2.js` goes live at `/ledger`, and the old
`LedgerView.js` stays in the repo untouched so one line puts it back if anything
feels wrong.*

---

# REVISION 2 — manage the whole supplier from one screen

Verified against the live server (`ubuntu@vraj-network.tailb9491f.ts.net:~/navrang`,
`nj-backend` healthy, commit `efc6ceec`).

## 15. What "manage the whole business of this supplier" means

The screen is not a report any more. It is the working desk for one supplier.
Everything below must be reachable without leaving `/ledger`.

| Job | Today | Ledger 2.0 |
|---|---|---|
| See what came in | scroll past everything | left column, always visible |
| See what went out | scroll further | right column, always visible |
| Check a voucher against a settlement | open each row, click chip | **thumbnail strip on every row**, click to open lightbox |
| Add an entry | separate page | button in bridge + left header, keeps you on the screen after save |
| Add a settlement / return | separate page | button in bridge + right header `+` menu |
| Edit an entry (items, weights, charges) | modal (kept) | same modal, opened from the row |
| Edit a settlement | modal (kept) | same modal, opened from the row |
| Attach voucher or photos | row action | same, plus a dashed "add" tile in the thumbnail strip |
| Delete | row action | same |
| Fix a wrong date | entry only | **inline date edit on every row** |
| Put a row where you want it | impossible | **up / down buttons with manual order** |
| Print / export | three separate buttons | Export menu + Statement |

## 16. Vouchers in front of the settlement

Every row, in both columns, shows its paper.

- Collapsed row carries a thumbnail strip: up to three 30x38 paper thumbnails,
  then a `+N` chip. Vouchers first, then item photos.
- Click a thumbnail: lightbox at that page. Arrow keys page through every
  voucher and photo on that row, not just the ones in the strip.
- Empty strip: a dashed `+` tile that opens the attach dialog directly. Adding
  a voucher never requires expanding the row.
- Because both columns show paper at the same time, you can put a settlement
  voucher beside the entry vouchers it relates to and eyeball them. That is the
  whole reason for the two-column split.

## 17. Ordering and dates

Two sort modes per column, mutually exclusive and clearly labelled.

| Mode | Behaviour |
|---|---|
| **Newest first** (default) | sort by `entry_date` / `settlement_date`, descending |
| **Oldest first** | same, ascending |
| **Manual** | the order you set with the up/down buttons. Saved per firm + supplier |

Rules that keep this honest:

1. Pressing up/down switches the column to **Manual** and shows a small amber
   banner: `Manual order active · Reset to date order`.
2. Editing a date while in Manual mode shows a confirm: `This entry moves to
   <date>. Switch back to date order?` Yes switches to Newest first and
   re-sorts. No keeps manual order and only updates the date.
3. Manual order is stored server-side, not in `localStorage`, so the owner and
   staff see the same khata.
4. Reordering is disabled while a search or date filter is active, because
   moving a row inside a filtered subset is meaningless. The buttons grey out
   with a tooltip.
5. Up/down never change a date. Moving a row is display only. Changing a date
   is an accounting event and is audit-logged.

## 18. Backend gaps found on the live server

These are facts from the running code, not guesses.

| # | Gap | Evidence | Fix |
|---|---|---|---|
| 1 | **Entry date is editable**, already | `models/jewellery.py:177` `entry_date: Optional[str]` | none |
| 2 | **Settlement date is not editable.** `PUT /settlements/{id}` explicitly drops it | `routers/settlements.py:428` `for _protected in ("settlement_date", ...)` | new `PATCH /settlements/{id}/date` |
| 3 | **Return date is not editable.** `SupplierReturnUpdate` only allows status, tracking, acknowledged, notes | `models/supplier_return.py:138-143` | new `PATCH /supplier-returns/{id}/date` |
| 4 | **No manual order field anywhere** | `grep display_order` returns nothing | add `display_order` to the three collections + one reorder endpoint |
| 5 | Ledger response is cached 1 hour per supplier | `routers/ledger.py` `set_cached(cache_key, result, ttl=3600)` | every new write must `invalidate_cache(f"ledger:supplier:{supplier_id}")` and `invalidate_cache("ledger:*")`, same as the existing writes |
| 6 | Entry and settlement update are admin-only | `require_role([UserRole.ADMIN])` | date edit and reorder inherit the same guard, no new privilege |

### 18.1 The four backend changes, precisely

```
1. models: add  display_order: Optional[int] = None
   to JewelleryEntry, Settlement, SupplierReturn

2. GET /ledger/supplier/{id}
   include display_order on entries[], settlements[], returns[]

3. PATCH /ledger/supplier/{supplier_id}/order      (admin)
   body: { "column": "entries" | "settlements" | "returns",
           "ordered_ids": ["...", "..."] }
   behaviour: verify every id belongs to this supplier and firm,
              write display_order = index,
              invalidate the ledger cache,
              return the new order
   Reject when the id set does not match the current rows for that column,
   so a stale client cannot silently drop a row.

4. PATCH /settlements/{id}/date   and   PATCH /supplier-returns/{id}/date  (admin)
   body: { "date": "YYYY-MM-DD" }
   behaviour: locked-check for settlements, status check for returns,
              validate date, write, audit log with old and new value,
              invalidate the ledger cache
```

No change to balances. Moving a row or fixing a date never touches amounts.

## 19. Updated action inventory (deltas only)

| # | Action | Placement | Handler | Disabled when |
|---|---|---|---|---|
| 42 | Open voucher in lightbox | thumbnail | `onViewImage(url, page, allPages)` | no voucher |
| 43 | Page through vouchers | lightbox arrows | lightbox | single page |
| 44 | Attach from empty strip | dashed `+` tile | `openAttachDialog` | pending approval |
| 45 | Move row up | `↑` on row, hover or touch | `PATCH .../order` | first row, filter active, not admin |
| 46 | Move row down | `↓` on row | same | last row, filter active, not admin |
| 47 | Switch sort mode | column header | local | fewer than 2 rows |
| 48 | Reset to date order | manual banner | local + clear `display_order` | not in manual mode |
| 49 | Edit entry date | date rail popover | `PUT /jewellery-entries/{id}` | pending approval, not admin |
| 50 | Edit settlement date | inline date button | `PATCH /settlements/{id}/date` | locked, pending approval, not admin |
| 51 | Edit return date | inline date button | `PATCH /supplier-returns/{id}/date` | not admin |
| 52 | Save-and-stay | entry and settlement forms | return to `/ledger?supplier=…&entry=…` and flash the row | never |

## 20. Implementation constraint discovered while prototyping

The row header cannot be a native `<button>`, because it now contains the date
control and the reorder controls. Nested buttons are invalid HTML and break
keyboard navigation.

Correct markup:

```html
<article class="ledger-row">
  <div class="row-head" role="button" tabindex="0" aria-expanded="false">
    <button class="date-chip">18 Oct 2026</button>   <!-- stops propagation -->
    <div class="row-body">...</div>
    <div class="row-totals">...</div>
  </div>
  <div class="reorder">                              <!-- sibling, not nested -->
    <button aria-label="Move up">↑</button>
    <button aria-label="Move down">↓</button>
  </div>
  <div class="row-foot">...</div>
  <div class="expander">...</div>
</article>
```

`row-head` handles click, Enter and Space. Inner buttons call
`e.stopPropagation()`. Reorder sits outside `row-head` so it is never a nested
control.

## 21. Updated build lanes

| Phase | Lane | Owns | Acceptance |
|---|---|---|---|
| 0 | G, backend | `models/jewellery.py`, `models/settlement.py`, `models/supplier_return.py`, `routers/ledger.py`, `routers/settlements.py`, `routers/supplier_returns.py` | `PATCH order` and the two date endpoints work, cache invalidates, pytest for the three routes |
| 1 | A, tokens and primitives | `ledgerTokens.js`, `LedgerColumn.js`, `RowActions.js`, `VoucherStrip.js` | thumbnails, dashed add tile, lightbox paging |
| 1 | B, data layer | `useSupplierLedger.js`, `useLedgerOrder.js`, `useLedgerFilters.js` | balances match the fixture, optimistic reorder rolls back on failure |
| 2 | C, left column | `EntryRow.js` | date edit, reorder, 11 row actions |
| 2 | D, right column | `SettlementRow.js` | four types, date edit on settlements and returns, voucher strip |
| 2 | E, bridge and drawer | `BalanceBridge.js`, `CalculationDrawer.js` | sign edge cases pass |
| 3 | F, shell | `LedgerViewV2.js`, `LedgerTopBar.js` | deep links, exports, return-to-row flash |
| 4 | integration | me | build, tests, `npx impeccable detect`, 375 / 768 / 1440 pass |

Lane G must land first. Lanes C and D read `display_order` from the payload and
`PATCH` on drop, so they cannot be written against the old contract.

## 22. Questions for you (ELI5, defaults already chosen)

**Q4. Who is allowed to move rows and change dates?**
Right now only an admin can edit an entry or a settlement. Moving a row and
fixing a typed-wrong date both change the books, so I would keep admin-only.
*Default: admin only. Staff can view, attach vouchers, and record settlements.*

**Q5. When you press up/down, should it save for everyone or just for you?**
If it saves for everyone, the owner and staff always see the same khata, but
one person can rearrange what another expects. If it is only for you, it is a
personal view and nothing is shared.
*Default: saves for everyone, per supplier, and shows a "Manual order active"
note so nobody wonders why the dates look out of sequence.*

**Q6. Should fixing a date really be inline?**
It saves a modal, but it is also the easiest way to change a number with one
mis-tap on a phone.
*Default: inline on desktop, but on phones it opens a small confirm sheet with
the old date and the new date side by side, and it writes an audit entry.*

**Q7. How many thumbnails before the `+N` chip?**
*Default: three. A row stays one glance tall, and `+N` opens the rest.*

## 23. Impeccable detector run (prototype)

`npx impeccable detect design/screens/ledger-2.0.html`

| Run | Findings |
|---|---|
| First pass | 171 |
| After fixes | 8 |

Fixed, and these carry into the React build:

1. **Micro-text below 11px.** 9.5px eyebrows, 10.5px row meta, 8.5px date rail,
   7px thumbnail counter. All raised to 11px minimum, table body to 12px.
2. **`--ink-mute` failed WCAG AA.** `#9A8674` on white is 3.5:1. Changed to
   `#7E6C5C`, which is 5.0:1. **The value in `DESIGN.md` (`#8A7565`) also fails
   at 4.37:1** and should be updated there too, not just in this screen.
3. **Gold on wine** `#B58A3A` on `#5C0E1B` is 4.3:1. Small gold text on the dark
   card now uses `#D9BC79` (7.4:1). Keep `#B58A3A` for fills only.
4. **Kicker above heading.** "Open balance" above the supplier name, and
   "Goods in" / "Settled out" above their headings. Replaced with a status pill
   and a heading subtitle. Column headings are now the words themselves.
5. **Dark glow.** The gold CTA drop shadow on the wine card became a neutral
   shadow.

Left deliberately, both mandated by the project's `DESIGN.md`:

- `overused-font: Space Grotesk`. It is the product's type system.
- `cream-palette: #F7F4EF`. It is the product's background.

Remaining 6 `cramped-padding` hits are false positives on centred calendar
cells and a `border-top`-only stat block; they did not change under a
10px inset test.

## 24. Validation pass

Everything below was actually run, not asserted.

| Check | Command | Result |
|---|---|---|
| Frontend build | `craco build` | compiled |
| Ledger unit tests | `craco test --testPathPattern="features/ledger\|LedgerView"` | 28 passed |
| Backend endpoint tests | `pytest tests/test_ledger_order_and_dates.py` | 17 passed |
| Design detector | `impeccable detect features/ledger pages/LedgerViewV2.js` | 4 findings, all Space Grotesk (mandated) |
| Prop wiring | parse audit of page vs component declarations | 4 components, 0 missing props |
| CSS coverage | audit both directions | 0 classes used but undefined |
| Icon-button a11y | audit of `<button>` blocks | 12 icon-only buttons, all with `aria-label` |

### What the tests found

1. **The bridge arithmetic agrees with the server.** `deriveTotals` exposes
   `computedFinePending` / `computedCashPending` alongside the server's
   `total_fine_pending` / `total_cash_pending`, and the test asserts they are
   equal on the prototype fixture (370.500 g and ₹49,460). If those two ever
   disagree, the ledger is showing one number and the API another.
2. **The DB stub for the order endpoint needed attribute access.** The router
   reads collections both as `db[name]` and `db.suppliers`. The test caught that
   the fake only implemented one, which is exactly the kind of thing a
   hand-written stub hides.
3. **A date test was clock-dependent** and would have started failing on
   2026-10-30. Fixed to use fixed past dates.
4. **The settled-out `+` button was a dead prop.** `LedgerColumn` declared
   `addMenu` that the page never passed, so the planned "add supplier return"
   action (#14) was unreachable from the page except through a row. Replaced
   with a working `menuItems` dropdown: Record settlement, Supplier return.
5. **`canEdit` on the bridge was a bare prop**, so it was always true by
   accident rather than by decision. Now `canEdit={canCreate}`.

### Known gap, not fixed here

`/settlement`, `/jewellery-entry` and `/supplier-returns` do **not** read a
`?supplier=` query param, so "Add entry" and "Record settlement" land on the
right form with the supplier still to be picked. This is pre-existing (v1
behaved the same). Fixing it means touching three forms, which is outside this
change and would collide with the concurrent session. Recorded as a follow-up.

### Deliberate non-verification

No RTL render test. `@testing-library/react` is not a dependency of this
project and adding it would touch `package.json` / `package-lock.json` while
another session is editing the tree. The money maths was moved into
`derive.js` specifically so it could be tested without a renderer.

### Second pass

| Check | Result |
|---|---|
| `GET /ledger/supplier/{id}` returns `display_order` on entries, settlements, returns | 3 tests, all pass |
| Ledger balance still correct after the field additions | 10.5 − 5.0 − 1.5 = 4.000 g, ₹100 |
| Settlement date: move / same-date no-op / locked / concurrent / 404 | 5 tests, all pass |
| Date change invalidates the ledger cache and audit-logs both values | 2 tests, all pass |
| Reorder and date routes are admin-only (staff, manager, karigar refused) | 4 tests, all pass |
| Related backend suites (ledger, settlement, supplier) | 97 passed, 0 failed |
| Stylesheet scoping | 230 top-level selectors, **0** can leak outside `.ledger-v2` |
| Prototype integrity | 25 symbols, 117 icon refs, **0** dangling, 0 nested buttons, 0 emoji |
| Plan action inventory | 76 numbered rows, highest id 52 (matches the "52 actions" claim) |

The prototype check is worth keeping: 117 `<use href="#…">` references resolve
against 25 `<symbol>` definitions, so no icon can silently disappear from the
design reference.

### Third pass — a data-loss bug found in the validation

Reading `JewelleryItem` against what the ledger API returns exposed this:

```
JewelleryItem models:   supplier_id, supplier_name, purity, gross_weight,
                        net_weight, wastage_percent, ghat_weight, fine_payable,
                        extra_charges, jewellery_image(s), item_description
                        (and `extra = "ignore"`)

The ledger API returns: the above, plus item_type, box_number,
                        melting_percent and per-item notes
```

`PUT /jewellery-entries/{id}` replaces the whole `items` array from
`JewelleryEntryCreate`. Because the model ignores unknown keys, **every full
edit silently deleted `item_type`, `box_number`, `melting_percent` and item
notes from every item in the entry.** This predates 2.0: v1's edit dialog does
the same thing.

My inline date edit would have made it worse, because it sent the ledger's
reduced projection straight back through PUT. Fixing a typo in a date would
have quietly stripped item metadata.

Two changes:

1. **`PATCH /jewellery-entries/{id}/date`** (admin, audit-logged, optimistic
   lock, cache-invalidating) so a date correction never rewrites items. The
   page now calls this instead of PUT.
2. **A field-preserving merge in `update_jewellery_entry`**: before `$set`, each
   incoming item is merged over the stored item, keeping keys the model does not
   know. Modelled keys are still fully editable, including clearing them.

Tests added: the date endpoint moves only the date and leaves the item object
byte-identical; the merge keeps all four previously-destroyed fields while
still accepting a changed weight; a source guard asserts the page calls
`/date` and never `apiClient.put` for dates.

### Unrelated pre-existing failure

`tests/test_scheduler_heartbeat.py::test_every_worker_job_has_a_max_age_entry`
fails at HEAD: `refresh_rag_index` is registered in `jobs.py` but missing from
`JOB_MAX_AGE_SECONDS` in `worker.py`. Nothing in this change touches
`backend/app/scheduler/` (0 files). Left alone.

### Fourth pass — executing the things that were only inspected

| Check | How | Result |
|---|---|---|
| Prototype interactions | headless Chrome runs the page's own JS and asserts the DOM | 12/12 pass |
| The item-merge test was tautological | rewritten to call the real PUT handler | now proves the endpoint, not a copy |
| Item-count mismatch during a PUT | logging added | silent misalignment is no longer possible |
| `ledger:*` invalidation really is a glob | read `_validate_and_sanitize_key` | `*` survives; and with no Redis the cache is a no-op anyway |
| Styles and page actually ship | inspected `build/static` | CSS chunk + JS chunk share id 6256, lazy-loaded together |

Prototype assertions: row expands, sort menu opens, oldest-first reorders,
move-down swaps two rows, manual banner appears, date popover opens, saves,
closes, the rail updates, the sort returns to date order, mobile tab switches
column, thumbnails render, calculation drawer opens.

Test-rigour note: the first version of the item-preservation test re-implemented
the merge inside the test and asserted against its own copy. That proves
nothing. It now constructs a `JewelleryEntryCreate`, calls
`update_jewellery_entry` against a stubbed database, and checks the stored
document. Teaching the stub to read ids nested in Mongo's `$and` was required
for that, which is itself evidence the real query shape is being exercised.

### Fifth pass — "Reset to date order" never actually reset

The hook set `sortMode` to `'desc'` locally but persisted the *date-ordered*
list as `display_order` values. On the next load the client saw
`display_order != null` on those rows and reopened the column in **manual**
mode, with the amber "Manual order active" banner showing. The user pressed
reset, the numbers were in date order, and the interface insisted the order was
still manual. It would have stuck on every reload.

Rewriting a sequence is not the same as having no sequence. The fix is an
explicit `clear`:

```
PATCH /ledger/supplier/{id}/order
  { "column": "entries", "clear": true }
```

which `$unset`s `display_order` across the column's collections, invalidates the
cache and writes a `ledger_order_cleared` audit entry. `ordered_ids` and `clear`
are mutually exclusive, and one of them is required.

### Also fixed: a non-exhaustive column map

The client chose the wire column with `column === 'entries' ? 'entries' :
'settled_out'`. Any third column would silently be sent as `settled_out`.
Replaced with a frozen `API_COLUMN` map that throws on an unknown key, and a
test that asserts both `apiColumn('returns')` and `apiColumn(undefined)` raise.

### Verified end to end

`test_clear_unsets_display_order` and `test_clear_spans_both_settled_collections`
assert `display_order` is gone from the stored documents, which is exactly the
condition the loader reads to decide the column is no longer manual. That closes
the loop between the reset button and the next page load.
