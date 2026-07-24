# Moving My Old Shop Stock Into Navrang — The Simple Plan

## What I want (in one line)
I search the old code of a real piece in Navrang, its details auto-fill into my normal
"add one piece" stock form, I finish setting it up properly the Navrang way, I press save,
the RFID tag prints. That piece drops off the old list and appears in Navrang stock. Old
count down by one, Navrang up by one. Empty old list = tally proved.

## Why one by one (not all at once)
~10 kg of real gold on the shelf. The old software's data is not fully trustworthy (see
below — it even saved bead weight in the wrong unit). If I dump everything in blindly the
mistakes become permanent. Piece by piece I hold the real item, fix anything wrong, then
add. It is also a full physical stock count in the same pass — I handle every piece once.

## What the old file actually has — and what it is MISSING
Checked directly from the file. For each gold piece it saved:
name, type, purity, all weights, ring size, HSN, HUID hallmark number, and for stone
pieces: stone weight, stone quantity, stone value.

But it does NOT have (I must add these myself in the form):
- **Stone NAME.** The old software never stored "Swarovski / Moti / Diamond / Jadtar". It
  only kept a number. So for ANTIQUE ZALAR etc. I type the stone name myself while adding.
- **Right unit.** Old software wrote most stone weights in **CT (carat)** even when it is
  really grams. Example: MS372 "M S DOKIYU" shows 7.1 CT but it is actually **7.1 gm beads
  (moti)**. So the form must let me switch/confirm the unit and I fix it per piece.
- **Photos** (only file-names were saved, not the pictures).
- **Price** (old software worked price out live from the day's gold rate — same as Navrang —
  so there is nothing fixed to bring).

Real examples straight from my data (this is exactly what will pre-fill):

| Old code | Name | Type | Gold wt | Stone (as saved) | I will set it up as |
|---|---|---|---|---|---|
| MS372 | M S DOKIYU | Mangalsutra | 5.69 g | 7.1 CT | Moti beads, **7.1 gm**, HUID AFKMUE |
| HALFSET334 | ANTIQUE ZALAR | Halfset | — | 395 qty, 10.6 CT, val 12050 | **Swarovski diamond, 300 qty, 2.1 gm, rate ₹2100** (I edit to real values) |
| RING1 (002) | G-RING | Ring | 5.34 g | none | plain, HUID HDXVC8 |

## How it works on screen (the real steps)
1. I open a new **"Import Old Stock"** screen in Navrang. It lists / lets me search all my
   old gold pieces by their code (e.g. type `1625` or `MS372`).
2. I pick the piece I'm holding. I press **Add**.
3. Navrang opens my **normal single-piece stock form, already filled in** with everything the
   old file had (name, type, purity, weights, size, HUID, and the stone as an editable
   "extra charge" row with its qty/weight/rate).
4. I finish it the Navrang way: fix the stone name (Swarovski/Moti), fix the unit (CT→gm),
   set qty and rate (e.g. 300 / 2.1 gm / ₹2100), pick supplier, making, anything else.
5. I save. Navrang gives a fresh tag `NAV-26-XXXXXXXX`, sends the **RFID tag to the printer**.
6. That old piece is marked **done** — it leaves the old list, so I can never add it twice.
7. Top bar shows **"312 of 1429 done"**. I can stop and continue tomorrow; it remembers.

## Stock tally (the point of all this)
Each Add moves one piece from "old, not done" into live Navrang stock. So at all times:
   old-not-done  +  already-in-Navrang  =  total (always).
When old-not-done reaches zero, every piece is in Navrang and the two counts are proven
equal. The importing IS the counting — no separate stock-take needed.

## The stone detail I care about (how it carries)
The old stone number pre-fills as one editable "extra charge" row (qty, weight, rate,
amount) on the piece. The old weight is **filled in as grams** (the old file's carat/gram
label is ignored — treated as gm). Because the old NAME is missing, I complete each one:
- Type the real stone name (Swarovski, Moti, Diamond, Jadtar…).
- Fix the weight if that particular piece was really carats.
- Set quantity and rate → amount.
Nothing about the stone is lost, and nothing wrong is saved silently — I approve each piece.

## The old barcodes
Old codes (001, 1625, MS372) are just plain serials — good enough to search. Every piece
gets a fresh proper Navrang tag on save. The old code is kept saved on the piece as a note,
so during the switch I can always match "old 1625 = new NAV-26-00000312".

## Locked decisions ("ADD ALL")
1. ALL live gold pieces (~1,429). Silver + loose stones later.
2. Keep EVERY gold row — no auto-hiding of scrap/no-name rows. I decide each one.
3. Purity: 91.6→22K, 83.3→20K, 75→18K. Odd ones shown as-is to fix.
4. Stone value/qty/weight all carried over as an editable row; I correct name + unit.
5. Nothing is ever added by itself — every piece needs my save click.

## Safety — what this will NOT touch
- No billing, invoice, advance, or money record is touched. New screen + new "old list" only.
- Reuses my existing stock form and tag/printer — no new number series, no new invoice logic.
- Old Munim server is never contacted; only the file already on my Mac is used.

## Build order (nothing hits the live shop until I push)
1. On my Mac, read the old file and turn the ~1,429 gold pieces into a clean list.
2. Build the "Import Old Stock" list/search + the "Add" that pre-fills the existing form,
   plus a small tweak so the form can open pre-filled and mark the old piece done on save.
3. Test on my Mac.
4. Then push live the normal way and start importing from the shop counter.
