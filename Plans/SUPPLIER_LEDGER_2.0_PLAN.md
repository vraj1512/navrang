# Supplier Ledger 2.0 — Full Plan

**Status:** planning complete, awaiting 3 confirmations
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
