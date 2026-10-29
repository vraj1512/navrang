# Navrang customer frontend: 10 features

Design read: a working jewellery-shop ledger used at the counter, not a marketing
site. Warm paper, burgundy and brass, Space Grotesk headings, dense but calm.
Variance 4, motion 3, density 7. The goal is fewer clicks and fewer mistakes,
not more decoration.

Principles: one accent per screen; counts before actions; inline editing over
modals; undo over confirmation; every list has a clear empty state; keyboard
first; mobile is the same product, not a reduced one.

## 1. Data quality cockpit (implemented)

**Problem:** the directory could not answer "who is missing an address, PIN,
religion or caste?" without exporting to Excel.

**Change:** a "Needs attention" rail with live counts for no address, no PIN,
household with no address, no religion, no caste, no religion or caste, and no
phone. Each row is a real view, searchable, exportable, selectable. The Families
page gets matching chips: All, No address, Group not set, Mixed group.

**Design:** quiet rows, amber count pills only when the count is above zero,
burgundy active state. No new colors.

**Acceptance:** clicking a row filters the table and the URL/shareable state;
the count matches the row count; zero rows shows a clear empty state.

## 2. Household 360

**Problem:** a household is a list of names. Spend, udhar, WhatsApp history,
address readiness and the group label live in different screens.

**Change:** one household page: members, shared and alternate addresses, total
spend and udhar, last message, card-mailing readiness, religion/caste, merge and
unlink actions.

**Design:** a header with the household name and one primary action ("Send
message"); a member strip; three cards for money, contact and mailing. Keep the
drawer for quick looks.

**Acceptance:** one page answers "who is in this house, what do they owe, can we
mail them, and what did we last send?"

## 3. Merge undo and merge history

**Problem:** a merge is reversible only by restoring from a backup. The user
cannot see what moved.

**Change:** a "Recently merged" panel with keeper, removed duplicate, moved
invoices/debits, who did it, and an **Undo** button for 30 days. Undo restores
the duplicate and moves its references back.

**Design:** a timeline, not a table. One line per merge, expandable to the moved
records. Undo is a quiet text button, not a red alarm.

**Acceptance:** undo restores the exact customer document and the reference
counts, and writes an audit entry.

## 4. Bulk edit drawer

**Problem:** labelling religion/caste or fixing addresses one customer at a time
does not scale to 1,619 people.

**Change:** select any number of customers, open one drawer to set religion,
caste, tags, household, or address; preview "N customers will change"; apply.
Every bulk action gets an undo token.

**Design:** the drawer is a form with a live before/after sample of the first
three rows. No full-screen modal.

**Acceptance:** a 500-row selection updates in one request, shows a progress
state, and can be undone for 10 minutes.

## 5. Address completion queue

**Problem:** 270 customers cannot receive a card because they have no usable
address; 175 of them also have no phone.

**Change:** a queue that shows one customer at a time with call and WhatsApp
buttons, a pincode autofill, "same as household" and "same as last bill"
actions, and a progress bar. Saving moves to the next person.

**Design:** one card per person, large tap targets, keyboard `J`/`K` to move,
`S` to save. This is the screen a staff member can use on a phone while on a
call.

**Acceptance:** 20 addresses can be entered without touching the mouse; the
queue count drops live; no customer is skipped.

## 6. Command palette

**Problem:** reaching a customer, household, invoice or action takes too many
clicks.

**Change:** `Cmd/Ctrl+K` opens a palette: search customers, households, invoices
and actions ("merge customer", "export labels", "add address"). Recent items
first.

**Design:** a single input, grouped results, keyboard hints on the right. No
modal chrome beyond a soft shadow.

**Acceptance:** every top-level customer action is reachable in under three
keystrokes; Escape restores focus exactly where it was.

## 7. Saved smart segments

**Problem:** saved views are fixed; the shop cannot save "big spenders who have
no address" or "lapsed Omunim customers".

**Change:** save any combination of view, city, tag, search and sort as a named
segment with a live count, pinned to the rail. Segments can feed a campaign or
an export.

**Design:** the save action lives in the filter bar, not a settings page. Name
inline, no modal.

**Acceptance:** a segment survives reload, resolves the same membership as the
directory, and can be exported.

## 8. Occasion mailing export

**Problem:** the Diwali card list had to be built by hand from a database
export.

**Change:** an "Occasion mailing" export that groups by address, flags missing
addresses, removes duplicate households, and produces labels plus a review
sheet. Reusable for Diwali, New Year and wedding-season cards.

**Design:** a two-step sheet: choose occasion and audience, preview counts, then
download. The preview shows the same three checks used today: everyone
accounted for, no duplicate address, file recount.

**Acceptance:** the exported workbook has zero duplicate address keys and every
active customer appears on a card or in the address-needed sheet.

## 9. Table density and column chooser

**Problem:** the directory is either too dense for a phone or too sparse for a
desktop counter.

**Change:** comfortable/compact density, a column chooser (phone, city, spend,
udhar, group, address state), a sticky name column, and row hover actions
(call, WhatsApp, merge, edit).

**Design:** preferences persist per user. The default stays the current calm
layout; power users can tighten it.

**Acceptance:** the choice survives reload; horizontal scroll never hides the
name; hover actions are reachable by keyboard.

## 10. Mobile quick actions and offline address capture

**Problem:** the counter moves. Adding an address or checking a customer on a
phone is slower than it should be.

**Change:** a bottom sheet with Call, WhatsApp, Add address, Add tag and Merge;
address capture with a photo of the visiting card or bill; queued writes when
the connection drops, with a clear sync state.

**Design:** one thumb-reachable primary action per screen, 44px targets, no
hover-only affordances. The sync badge is quiet but always visible.

**Acceptance:** an address can be captured and saved with one hand; a dropped
connection never loses the draft; the queued write appears after reconnect.

## Sequence

Now: 1 (done), 5, 3. These remove the daily pain and the risk of a wrong merge.
Next: 2, 4, 7. These make the household and bulk work fast.
Later: 6, 8, 9, 10. These are force multipliers once the data is clean.

## What "done" looks like

- Every customer row answers: who, where, how to reach, what they owe, what is
  missing.
- Every bulk action previews its effect and can be undone.
- Every screen works at 390px and 1440px with the same data.
- No action requires exporting to Excel to find a gap.