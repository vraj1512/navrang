# HUID BIS Sweep — 2026-11-20

All HUIDs verified against live BIS via the production code path
(`_verify_and_store`, 300 ms spacing). Results live in `huid_verifications`;
badges show in HUID Manager and per-tag stock verify. Full log on VPS:
`~/backups/huid-stock-sweep-20261120.log`.

## Totals

| Scope | Codes | Found | Not in BIS | Failed |
|---|---|---|---|---|
| HUID Manager ledger | 47 | 47 | 0 | 0 |
| Stock items (758 tags, 1103 pieces) | 1098 | 1086 | 12 | 0 |

No sold/melted/damaged alerts anywhere. `huid_verifications` holds 1145 docs.

## Fixed (audited, only 2 documents changed)

- `AK96AV` issue_date 2025-04-09 → **2025-09-04** (BIS). Mismatch cleared.
- `FH5VBL` issue_date 2026-11-18 → **2025-12-17** (BIS). Mismatch cleared.

## Needs eyes: same HUID on two different stock tags (5 codes)

BIS says one HUID = one physical piece. These pairs are both `in_stock`:

| HUID | Tag A | Tag B | Note |
|---|---|---|---|
| 75SIMV | 14234 LADIES RING 2.738 g | 14236 LADIES RING 2.54 g | BIS date 2025-01-21 matches B; A likely wrong code |
| Z4B8YL | 14350 FANCY DOKIYA 15.27 g | 14448 ANTIQUE MARA 13.709 g | different products, one code is a typo |
| NPLCLP | 14464 FANCY MS DOKIYU 4.21 g | 14841 SILKY CHAIN 3.92 g | different products |
| 5YDAFR | 14513 BUTTI 2.26 g | 14536 Half Set 19.0 g | different products |
| GCBQFK | 15132 PENDANT SET piece 1.1 g | 15133 MS PENDAL 2.07 g | BIS weight 1.1 g matches A; B likely wrong code |

Resolution needs the physical pieces / supplier paperwork — not auto-fixable.

## Not in BIS (12 codes, all could be typos or pre-HUID stock)

`1CIOH4` (tag 14540), `1XPI4L` (14876, sold), `6MTFY1` (14551), `9HHN96`
(14874, sold), `AT9L2X` (14958), `DEQDGA` (14903), `DGY96V` (14830),
`EFS114` (14145), `MF3X4F` (14924), `PQJQPV` (14510), `TIA6IF` (15053),
`UD8BGP` (14669).

## Mismatches left open (~60 pieces, mostly issue_date typos)

**RESOLVED 2026-11-21 (round 3):** owner approved the bulk fix; 57 stock
piece slots on 47 tags corrected to BIS values, 0 issue_date mismatches
remain. See `HUID_ROUND3_20261121.md` for the full change list, the
swapped-HUID trace and the not-in-BIS barcode table. The four small
weight diffs (0.01–0.02 g, tags 15101/15102/15097/15103) remain open as
rounding.