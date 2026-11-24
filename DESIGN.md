# Navrang Jewellers ERP — App Design System (Modern Luxe · Boutique Edition)

> Goal: a MODERN, award-tier jewellery ERP app. Soft rounded cards, big numbers,
> soft warm shadows, generous whitespace — in the family of premium consumer
> app UIs — but with a warm cream + gold + deep-wine luxury palette that reads
> unmistakably as a high-end jeweller, not a generic SaaS/fintech dashboard.
> Owner direction (Nov 2026): this serves a ₹50cr house — it must feel like a
> boutique ledger, not a flat productivity tool. Serif display headlines,
> gold-foil depth on hero surfaces, and the shop's emoji warmth are all IN.
> NOTE: the printed invoice PDF is a SEPARATE editorial design and is NOT
> governed by this file. This system is for the APP screens only.

## 1. Visual Theme & Atmosphere

Warm, premium, modern. Think the soft-card, big-number, generous-whitespace
language of top consumer apps (the reference mockups: a nutrition app, a
furniture store, an HR/hiring app — all soft rounded cards, big headline
numbers, soft shadows, warm neutral fields) — but skinned in a jeweller's
palette: cream field, gold as the signature accent (it's a gold shop — gold is
the brand, not a decoration), deep wine/maroon as the luxury "dark card" and
primary-button color where those references use black. The result should feel
expensive, calm, and tactile — cards you want to tap — never neon, never
glassmorphism-for-its-own-sake, never a cold blue/teal fintech look.

## 2. Color Palette & Roles

| Token | Hex | Role |
|---|---|---|
| `bg` | `#F7F4EF` | App background — warm off-white, never stark white |
| `surface` | `#FFFFFF` | Card background |
| `surface-sunk` | `#F1ECE3` | Inset/sunken areas, track backgrounds, secondary chips |
| `ink` | `#1F1612` | Primary text |
| `ink-soft` | `#5C4A3F` | Secondary text |
| `ink-mute` | `#8A7565` | Labels, captions, placeholder |
| `gold` | `#B58A3A` | PRIMARY accent — active states, highlights, gold data, key icons |
| `gold-soft` | `#E9D9B4` | Gold tint fills (chips, selected pills, gauge tracks) |
| `wine` | `#5C0E1B` | Dark contrast cards + primary buttons (where refs use black) |
| `wine-soft` | `#7A1F2E` | Wine hover/pressed |
| `line` | `#ECE5DA` | Hairline borders, dividers (very subtle on cream) |
| `owed` | `#8A1414` | Money owed / overdue / destructive |
| `paid` | `#1F6A3F` | Paid / settled / positive |

**Rules:**
- Gold is the ONE signature accent. Do not add blue/teal/purple as accents.
- Only two semantic colors beyond gold/wine: `owed` red and `paid` green.
- No rainbow per-category coloring. Categorize with icons + ink-tone, not hue.
- Dark cards use `wine` (or near-black warm `#241A16` for a secondary dark) —
  never pure `#000` and never cool slate/navy.

## 3. Typography Rules

- **Display headlines (page titles, greeting, brand):** Fraunces serif
  (`font-display`), 500–600, optical sizing on. This is the boutique signature.
- **Big numbers:** JetBrains Mono 700, tabular — hero figures (today's sales,
  balances) stay mono so digits align and read as ledger figures.
- **Body / UI:** Inter Tight, 400/500/600.
- **Data / mono:** JetBrains Mono — invoice numbers (NJ/1/INV/0847), weights
  (grams), gold rates (₹7,142/g), HUID codes, phone numbers. Always
  `font-variant-numeric: tabular-nums` in lists/tables.
- Sentence case for headers, not Title Case. Small uppercase wide-tracked
  labels (0.08–0.14em) for eyebrows/section labels, in ink-mute or gold.
- Serif is for DISPLAY moments only (h1/page titles/brand). Never body text,
  never table cells, never buttons.

## 4. Component Stylings

- **Cards:** white `surface`, radius 20–24px, soft WARM shadow
  (e.g. `0 6px 20px rgba(60,40,20,0.06), 0 2px 6px rgba(60,40,20,0.04)`),
  no hard border (or a 1px `line` only when on white-on-white). Generous inner
  padding (20–24px). This soft rounded card is the primary building block.
- **Hero / dark cards:** `wine` background with a subtle depth gradient
  (`#6E1424 → #5C0E1B → #430A14`), cream text, gold accents, a 1px gold-tinted
  border and a faint top-left foil sheen — used for the single most important
  stat or the primary CTA card. One per screen, max two.
- **Gold foil:** the ONE hero action may use a metallic gold gradient
  (`#D9B36A → #B58A3A → #9C7530`) with inset highlight. Stat tiles get a 2px
  gold hairline across the top edge. Gold hairline + ◆ divider under display
  headlines. Foil is jewelry-shop craft, not decoration spam.
- **Buttons:** primary = `wine` fill, cream text, radius 12–14px, soft shadow,
  pressed = `wine-soft` + slight scale(0.98). Secondary = `surface` with `line`
  border, ink text. Gold reserved for ONE hero action per screen, not every
  button. All buttons: 200ms transition, real hover + pressed states.
- **Stat chips / mini metrics:** small rounded pills or squircles (radius
  10–12px) on `surface-sunk` or `gold-soft`, icon + big value + small label —
  like the carbs/fats/sugar chips and the match-rate rows in the references.
- **Progress / gauges:** rounded-cap bars and arc gauges, `gold` fill on
  `surface-sunk`/`gold-soft` track — like the reference security-status gauge.
- **Pills / filters / tabs:** fully rounded, selected = `wine` or `gold-soft`
  fill, unselected = `surface` with `line`.
- **Lists / rows:** avatar/icon squircle + name + value right-aligned in mono;
  soft row hover (`surface-sunk`); no heavy table rules — whitespace separates.
- **Icons:** one consistent stroke weight, ink or gold, no multicolor icon
  sets. Emoji ARE allowed and encouraged as warm content accents (💎 entries,
  💰 settlements, 📦 returns, 🔥 live activity, ✨ AI hints, type badges on
  Updates) — owner's explicit preference. Keep them in content, sized
  consistently, `aria-hidden` when decorative.
- **Badges:** small rounded, `gold-soft`/`ink` for neutral, `owed`/`paid` tints
  for money states. No bright saturated default badge colors.

## 5. Layout Principles

- Phone-first: design at 375px, then scale to tablet/desktop. Staff live on
  Android phones mid-transaction; desktop is the owner's iMac.
- Generous whitespace and big touch targets (44px+). Airy, not dense —
  premium apps breathe. (Data-heavy tables can be denser, but default airy.)
- Big hero number/card at top of each screen (the day's key figure), then
  soft-card groups below. KPI-at-top hierarchy like modern dashboards.
- Rounded soft cards in flexible grids; avoid rigid 3-equal-column feature
  rows — mix card sizes (one wide hero + smaller stat chips).
- Desktop max content width ~1200–1440px, centered.
- Mobile bottom nav (Home / POS / Customers / Reports / Menu), fully rounded
  active pill in gold-soft or wine. Desktop = left rail at md+.

## 6. Depth & Elevation

- Soft WARM shadows (brown-tinted, low opacity), never pure-black or cool.
- Elevation scale: flat card (small soft shadow) → raised (modal/dropdown,
  larger soft shadow) → hero/dark card (wine, its own presence). 2–3 steps.
- Subtle: a faint warm radial glow behind a hero number or a barely-there
  grain on the background is fine; keep under ~4% opacity. No glassmorphism
  blur, no neon glow.

## 7. Do's and Don'ts

**Do:**
- Soft rounded cards, big confident numbers, generous whitespace, gold accent,
  wine dark cards — the modern-luxe signature.
- Real states on every screen: hover, pressed, loading skeleton, empty, error.
- Real data shapes: NJ/1/INV/0847, 22K/18K, ₹7,142/g, Gujarati customer names
  (Patel, Shah, Mehta), realistic amounts.
- Tabular mono numerals in any list/table of figures.

**Don't:**
- No emerald green, no cool slate/navy, no blue/teal/purple accents, no purple
  AI-gradients, no neon, no glassmorphism blur.
- No rainbow per-category colors.
- No pure white background (use warm `#F7F4EF`) or pure black dark cards
  (use `wine`).
- No serif in body text, tables, or buttons (display headlines only).
- No flat "productivity-tool" minimalism: every primary surface needs its
  warm shadow, hairline, or foil detail. Cheap-flat is the failure mode.
- No lorem ipsum, no "Acme Corp" names, no AI clichés (Elevate/Seamless/etc.).
- No `#` dead links, no `window.alert()` errors.

## 8. Responsive Behavior

- Breakpoints: 375–428px phones (primary), ~768px tablet, ~1200px+ desktop.
- Mobile: bottom tab bar (5 items), soft-card stacks, big touch targets, iOS
  safe-area padding respected.
- Tables convert to stacked soft-card rows on mobile, not horizontal scroll.
- Cards reflow from multi-column (desktop) to single-column (phone).

## 9. Agent Prompt Guide

When generating APP screens for this system:
- Always use the section-2 tokens exactly; gold is the signature accent, wine
  is the dark/primary color, background is warm cream `#F7F4EF`.
- The build stack is React + Tailwind + shadcn/ui — favor patterns that map to
  shadcn Card/Button/Dialog/Table primitives for clean code handoff.
- The vibe test: does it look like a premium modern app (soft cards, big
  numbers, warm luxury palette) that a jeweller would be proud to hand staff —
  and could win a best-ERP-design award — WITHOUT looking like a generic
  fintech/SaaS template? If it looks cold, blue, or startup-generic, it's wrong.
- Domain: jewellery ERP — POS billing, invoice list, customer + supplier gold
  ledgers, orders, advances/installments, cash flow, dashboards. Users: shop
  owner + staff, on phones mid-sale, many times a day.

---

# Navrang Trade Portal — Design System (Meta language, dark terminal edition)

> Scope: **ONLY** `frontend/src/pages/TradePortal.{js,css}` (the standalone
> family trading portal at `/trade`). The ERP sections above do not apply
> here and this section does not change any ERP screen. The Trade portal is
> deliberately a different product surface: a professional dark trading
> terminal, not the boutique cream/gold ERP.

## 1. Source language & adaptation

Adapted from Meta's design system (VoltAgent/awesome-design-md), remapped for
a dark canvas. We borrow Meta's *structure* — cobalt primary, pill geometry,
generous card rounding, tight three-tier type, hairline data surfaces — not
its light palette. Financial semantics stay terminal-standard: green profit,
red loss, amber attention. Binance's table discipline (tabular numerals,
right-aligned numeric columns, quiet row hairlines) informs the tables only.

## 2. Color tokens (all scoped as `--tp-*` under `.trade-portal`)

| Token | Value | Role | Meta origin |
|---|---|---|---|
| `--tp-bg` | `#0a1317` | Page canvas (ink-deep) | Meta ink family, deepened |
| `--tp-panel` | `#121c24` | Card / panel surface | elevated dark ink |
| `--tp-panel-2` | `#16202a` | Inset / hover surface | elevated dark ink +1 |
| `--tp-panel-3` | `#1c2833` | Pressed / active chip | elevated dark ink +2 |
| `--tp-border` | `#26323d` | Hairline | `#ced0d4` darkened |
| `--tp-border-soft` | `#1d2833` | Quiet hairline (rows, cards) | `#dee3e9` darkened |
| `--tp-text` | `#e8edf2` | Primary text (14.9:1 on canvas) | — |
| `--tp-dim` | `#a6b4c2` | Secondary text (≥8:1 on panel) | — |
| `--tp-faint` | `#8b9aab` | Captions (≥6:1 on panel; AA floor) | — |
| `--tp-cobalt` | `#0064E0` | Primary button fill ONLY | Meta primary |
| `--tp-cobalt-deep` | `#0457CB` | Primary pressed | Meta pressed |
| `--tp-accent` | `#4596ff` | Links, focus rings, accents (AA on dark) | cobalt lifted |
| `--tp-cobalt-soft` | `rgba(0,145,255,.15)` | Callout/user-bubble tint | Meta soft cobalt |
| `--tp-green` | `#4ac26b` | Profit text (AA on dark) | `#31A24C` lifted |
| `--tp-red` | `#ff5c74` | Loss text (AA on dark) | `#E41E3F` lifted |
| `--tp-amber` | `#F2A918` | Attention (AA on dark as-is) | Meta attention |

Rule: Meta's raw `#31A24C`/`#E41E3F` fail AA as *text* on this canvas, so they
are used as pill **background tints** (16% alpha) while the lifted variants
carry the text. Every body-text token is ≥4.5:1 against its surface.

## 3. Typography

- Font stack: `system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica,
  Arial, sans-serif`. No font downloads, no Optimistic VF.
- Three tiers: caption 12px / dense body 13px / body 14px, then subtitle 18px
  and heading 24px reserved for card titles and the hero total.
- Body tracking `-0.01em`, headings `-0.02em` (Meta's snug setting).
- **All financial figures** use `.tp-num`: `ui-monospace` stack +
  `font-variant-numeric: tabular-nums`, tracking reset to 0.
- Totals strip: uppercase 12px/700 labels with `0.04em` tracking; the Family
  net card is the hero (24px/700 value, gradient surface, full-width on
  mobile). Other metrics 18px/600.

## 4. Geometry & interaction

- Pills (`border-radius: 999px`): every button, tab, chip, badge, suggestion.
  Active tab is an inverted ink-on-light pill, not an underline.
- Cards 20px radius, panels 24px, inputs/modals-banners 12px.
- Primary action = solid cobalt pill with white text; secondary = bordered
  dark pill; danger = transparent pill, red border/text.
- Focus: 2px `--tp-accent` outline with 2px offset on all interactive
  elements (`:focus-visible`); inputs get border + 1px ring.
- Motion: 150ms ease-out color/background transitions only; spinner for
  loading; `prefers-reduced-motion` honored.
- Touch: all interactive targets ≥44px under 640px viewport.

## 5. Data surfaces

- Tables: no zebra striping. Sticky uppercase header row on `--tp-panel-2`,
  1px `--tp-border-soft` row hairlines, hover tint, right-aligned `.tp-num`
  columns, wrap-scroller capped at 60vh.
- Status badges: tinted pill (16% semantic color bg + AA-lifted text):
  login pills, BUY/SELL side, order status (complete=green,
  rejected/cancelled=red, open/pending=amber, unknown=neutral).
- Severity rails: alerts and world cards keep a 3px left border
  (red/amber/cobalt) — severity reads at a glance without shouting.
- History trend sparklines: pure SVG polyline in a 100×28 viewBox,
  `preserveAspectRatio="none"` + `vector-effect: non-scaling-stroke`;
  P&L line colored by latest sign, holdings line cobalt; dashed zero
  baseline only when the series crosses zero. No chart library.

## 6. Invariants

- Everything stays scoped under `.trade-portal`; the ERP theme is untouched.
- Read-only advisory language everywhere: no order placement affordances.
- Existing `tp-*` class names and exported helpers are API — do not rename.
- History data comes from `GET /angel-trade/history`
  (`{snapshots, orders, trades, account?}`); empty/error states must be
  graceful (backend may lag the frontend).
