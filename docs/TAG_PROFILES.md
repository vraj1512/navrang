# Tag & Label Profiles (plain-English guide)

Everything on a printed RFID tag is controlled by a **profile**. A profile is a
recipe: how big the sticker is, how dark/fast it prints, and where each thing
sits on it.

## Where profiles live

| Location | What it is | Editable in the app? |
|---|---|---|
| `backend/app/label_profiles/*.json` | Shipped recipes (`srk_tags`, `tagway`). Travel with the code. | No (code change) |
| MongoDB `settings.label_profile_overrides` | Your edits on top of a shipped recipe. | Yes |
| MongoDB `settings.label_profile_custom` | Tags you create in the app. | Yes |
| MongoDB `settings.active_label_profile` | Which recipe new print jobs use. | Yes |

Shipped recipes are never overwritten, so **Undo edits** always restores them.

## Using it

**Stock System Settings → Tag & Label Size**

1. **STEP 1** – click the tag you loaded. Green `PRINTING NOW` = the one that
   prints by default.
2. **STEP 2** – set the size and X/Y. A live drawing shows where everything lands.
3. **Use this tag for printing** makes it the default.
4. **Save tag settings** stores it. **Undo edits** reverts to the shipped recipe.

**Stock list → the printer dropdown** next to the filters picks the tag for that
print, without changing the default.

**+ Add a new tag** creates a brand-new recipe by copying an existing one. New
tags live in the database, so no redeploy is needed. Only app-created tags can
be deleted, and never while they are the active tag.

**Show printer data** renders a sample tag for the selected recipe using its
saved settings (no logo, no print job, no stock touched). Use it to sanity-check
a new tag's size and X/Y, or to copy the printer commands into the manual test
script.

## Reading the numbers

- **X** = millimetres from the **left** edge. Bigger = further right.
- **Y** = millimetres from the **top** edge. Bigger = further down.
- **Font** = printed word size. 1 = smallest, 5 = biggest.
- **Barcode bar height** = tall bars scan more easily (34 is current).
- **Density** = ink darkness (1-15). **Speed** = print speed (1-12, lower = cleaner).

## Adding a new physical tag (e.g. Tagway)

1. **+ Add a new tag**, name it (e.g. `Tagway 68x26`), copy from `srk_tags`.
2. Set the **printer width/height** to the SIZE value the printer expects for
   that roll (see the note below — it is not always the sticker's own size).
3. Set **gap** between stickers on the roll.
4. Nudge the **X/Y** fields until the live preview looks right.
5. Print a few, scan them back with the UTouch2, confirm each chip matches.
6. Tick **"I printed one tag with these settings and the scanner read it back
   correctly."** – this marks the tag *tested*.

Keep `verified` off until step 6 passes. The card then shows a to-do list.

### Which size is which (important)

There are three different widths in play, and they are not interchangeable:

| Number | Where it comes from | Current SRK value |
|---|---|---|
| Printer SIZE width | the label profile's `tspl.size_mm` (what TSPL is told) | **103 mm** |
| Sticker width | the supplier's spec sheet | **71 mm** |
| Liner (backing paper) width | the supplier's spec sheet | **80 mm** |

Our own supplier sheet for the current tags is even titled "68x26mm", while its
measurement table says 71 x 36 mm on an 80 mm liner — so the numbers have never
fully agreed. The **printer SIZE** is the one that actually feeds the machine and
is what this page edits. Confirm it against the real roll before changing it.

## Safety behaviour

- The default recipe reproduces the shop-confirmed SRK layout exactly.
- A profile update only accepts known print fields; anything else is ignored and
  out-of-range numbers are rejected with a message.
- Delete is blocked for shipped tags and for the tag currently printing.

## API

| Method | Path | Who |
|---|---|---|
| GET | `/api/stock/label-profiles` | stock view |
| GET | `/api/stock/label-profiles/active` | stock view |
| GET | `/api/stock/label-profiles/{name}` | stock view |
| PUT | `/api/stock/label-profiles/active` | admin |
| POST | `/api/stock/label-profiles` | admin |
| PUT | `/api/stock/label-profiles/{name}` | admin |
| POST | `/api/stock/label-profiles/{name}/reset` | admin |
| POST | `/api/stock/label-profiles/{name}/preview` | stock view |
| DELETE | `/api/stock/label-profiles/{name}` | admin |

`POST /api/stock/print-queue` accepts an optional `profile` to override the
active tag for a single job; the job record stores which profile it used.

## Tests

- `backend/tests/test_label_profiles.py` — default layout is byte-stable (golden tail),
  charge ordering/cap, logo still embedded for print but omitted for preview,
  silver branch, profile switching, override round-trip, create/delete
  guardrails, name normalisation, field validation bounds over HTTP.
- `backend/tests/test_label_profiles_api.py` — drives the real router via
  TestClient: list, activate, update, reset, create, delete, preview and the
  `profile` override on `POST /stock/print-queue`.
- `frontend/src/components/TagProfileSettings.test.js` — renders the real
  component and asserts the load / switch / activate / save / preview / create
  calls the operator makes.
- `frontend/src/pages/StockList.printflow.test.js` — renders the real Stock list
  and asserts the tag selector and the `profile` sent with a print request.