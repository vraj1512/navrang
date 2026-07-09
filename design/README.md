# Navrang App Redesign — Design Workspace

Source of truth for the app's visual redesign. Design happens in **Claude Design**
(project "Karat ERP"); finished screens are mirrored here and then implemented into
the live React app **one screen per wave** so production data is never at risk.

- **Design spec:** [`../DESIGN.md`](../DESIGN.md) — modern-luxe system (warm cream
  `#F7F4EF` + gold `#B58A3A` + wine `#5C0E1B`, soft rounded cards, big numbers).
- **Mockups mirror:** [`screens/`](screens/) — HTML exported from Claude Design.
- The printed invoice PDF is a **separate** editorial design and is NOT governed
  by this system.

## Rollout rules (production safety)

1. Redesign is **CSS + layout only** — never touch DB queries, money logic, or
   financial fields.
2. One screen per wave. Each new screen ships as its own React component; the old
   one stays reachable as an instant rollback route until the new one is trusted.
3. Every screen wired to the **real existing endpoints** — no fabricated numbers.
   Widgets with no backing endpoint are omitted, not faked.
4. Validate brace balance + review before every push. User pushes; VPS builds.

## Screens

| Screen | Mockup | Live component | Status |
|---|---|---|---|
| The Counter (admin home) | [screens/the-counter.html](screens/the-counter.html) | `frontend/src/pages/TheCounter.js` → route `/command-center` (rollback: `/command-center-old`) | Implemented, pending deploy |
| POS / billing | — | — | Next |
| Invoice list + card | — | — | Planned |
| Sidebar + mobile bottom nav | — | — | Planned |
| Customer 360 | — | — | Planned |
| Supplier ledger | — | — | Planned |
| Orders | — | — | Planned |

## Full design backup

All mockups live in the Claude Design project **Karat ERP** (cloud-saved, nothing
is lost there). As each screen is finalised for build, its HTML is mirrored into
`screens/` and implemented into the live app.
