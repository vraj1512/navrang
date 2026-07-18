# Online Munim Migration Report

Date: 2026-07-18

Source login identifier: `jsknj`

Source dump SHA-256: `6180d54ffc7191732d47c47b40b9c8dd9e2779bcbfabcbc6a1fc50179a843f1f`

## Source Format

The supplied file is not encrypted. It is a valid gzip-compressed MySQL dump
from MariaDB 10.2. The uncompressed SQL is 180,171,888 bytes and contains 119
tables from the old ERP.

The dump includes much more than opening stock: access rules, password fields,
customers, suppliers, invoices, journals, deleted transactions, attendance,
schemes, logs, and image metadata. Credentials and access-control records are
never exported by the migration tool.

## Opening Stock Reconciliation

Online Munim identifies active opening stock with:

```sql
sttr_transaction_type = 'EXISTING'
AND sttr_status = 'EXISTING'
AND sttr_metal_type IN ('Gold', 'Silver')
```

| Result | Records | Piece count | Gross weight | Net weight |
| --- | ---: | ---: | ---: | ---: |
| Gold ready | 1,427 | 2,109 | 12,156.600 g | 11,106.559 g |
| Silver ready | 353 | 362 | 13,682.160 g | 13,005.970 g |
| Quarantined gold | 1 | 1 | 9.920 g | 8.350 g |
| Total source active | 1,781 | 2,472 | 25,848.680 g | 24,120.879 g |

The quarantined record is source `stock_transaction.sttr_id = 1160`. Its old
barcode is `FG`, so it cannot be converted into the ERP's required numeric tag.
It must be assigned a tag manually before import.

All 1,780 ready records have unique tag numbers from `1001` through `13529`.
Online Munim stored the printed number as prefix plus barcode, for example
prefix `1` plus barcode `001` becomes tag `1001`.

## Data Consolidation

- 1,437 component rows are linked to 738 active physical tags and consolidated
  as structured diamond, Swarovski, Poto, Kundan, Moti, rhodium, hallmark,
  oxidise, colour, and other addons.
- Gold purity maps to the ERP's live-rate names: 916 to `22K`, 833 to `20K`,
  and 750/753/755 to `18K`. Silver remains `Silver` with its source touch.
- Online Munim making types map as follows: `GM` to rupees per gram, `KG` to
  rupees per gram after dividing by 1,000, and `PP`/`Fixed` to a fixed amount.
- Multiple comma-separated HUIDs are preserved. Formatting noise was recovered
  only when an exact six-character alphanumeric HUID token was present.
- Old metal rates and final valuations are deliberately not stored. Navrang ERP
  recalculates metal value from the live rate at POS.

## Review Gates

The stock file is structurally valid, but production import must wait for these
business decisions:

1. 1,527 pieces have a zero or missing making rate. No populated retail or
   wholesale fallback exists in the dump. Importing these unchanged means staff
   must enter making at POS, or an approved category-level default must be
   supplied before import.
2. 13 gold pieces use purities without live ERP rate keys: twelve are 21K/875
   and one is 19K/790. Their rate behavior needs an explicit decision.
3. 21 pieces map to 18K but retain nonstandard source touches 753 or 755.
4. Six HUID values remain malformed and require manual correction.
5. All active stock rows have no supplier ID. The dump cannot reconstruct the
   stock-to-supplier link.
6. The dump contains 2,547 image metadata rows and 2,538 filenames, but zero
   image or thumbnail blobs. Product images require a separate export from the
   old software/vendor storage.

## Other Prepared Masters

The private local output contains 1,382 customer records and 20 supplier
records mapped to the current ERP schema. These are review artifacts only.
They are not included in the stock import command and have not been written to
MongoDB. Historical invoices, journals, balances, schemes, attendance, and
deleted records are inventoried in `manifest.json` but intentionally excluded
from automatic import because they require separate accounting reconciliation.

## Artifacts

Private artifacts are written outside Git at:

`/Users/vrajanandpara/Downloads/navrang_om_migration_20260718`

- `manifest.json`: signed source identity, table inventory, counts, totals, and
  SHA-256 hashes for every artifact.
- `stock_items.jsonl`: 1,780 MongoDB-ready stock documents.
- `stock_review.csv`: spreadsheet-friendly stock review.
- `stock_quarantine.jsonl`: the one rejected source record and reason.
- `customers.jsonl`: 1,382 mapped customer review records.
- `suppliers.jsonl`: 20 mapped supplier review records.

All files are created with owner-only permissions. The import tool verifies the
manifest hashes, validates every stock document, checks destination conflicts,
and uses one MongoDB transaction. It is dry-run by default. A write requires
both `--commit` and the exact source SHA-256 confirmation.

No production connection, deployment, or import was performed during this
analysis.

## Local Import Verification

The signed artifacts were imported into a disposable local MongoDB 8 replica
set to exercise the exact transaction path. The dry run found zero conflicts,
the commit inserted 1,780 stock records plus one migration record and one audit
record, and a repeat run returned `already_imported` without creating
duplicates. MongoDB aggregate totals exactly matched the manifest. The local
test database and network were removed after verification.
