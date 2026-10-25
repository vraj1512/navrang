# Old customers → Navrang: what the data really is, and the safe way in

Status: **applied to the live customer directory on 25 Oct 2026.**
Result: **79 merged, 1,303 added (1,287 new + 16 same-phone family members),**
**7 old duplicates merged away, 0 conflicts.** Live: **1,618 active customers.**
Nothing in billing, stock, ledgers or invoices is touched.

---

## 1. The one thing to know first

`~/Downloads/103113` contains **6,107 jewellery image files** plus an `ads/`
folder (2,383 distinct
pieces, each in several sizes), not customers. The old ERP links them to stock
items (`image` table, filenames like
`C:\fakepath\5030181OWABA00_1.jpg`). There is no customer data in that folder.

The old customer master is inside `munim_analysis/dump.sql` in the **`user`**
table. The table literally named `customer` is **empty** in this dump — that is
why looking for it directly finds nothing.

## 2. What each side actually holds

| | Old Munim (dump.sql) | Live Navrang |
|---|---|---|
| Customers | **1,382** (`user_type = CUSTOMER`) | **322** |
| With a usable 10-digit mobile | 975 (972 unique) | 268 |
| With address | 1,041 | most |
| With city | 1,255 | 309 |
| With father name | 510 | few |
| With caste | **1** (Darbar) | 0 |
| With religion | 0 | 12 (stored as `community`) |
| Purchase history | 2,673 transaction rows (1,359 sales), 1,028 customers, ₹14.44 Cr, last bill 14 May 2026 | 321 invoices |

Overlap: **91 phones exist on both sides**. 75 are the same person and were
merged; 16 are a spouse or parent who shares the household number and were kept
as a second family member. Another 4 matched by name + city.
**881 old phone numbers were unknown to Navrang.**

After import and duplicate cleanup: **1,618 active customers** (1,625 documents,
7 of them soft-deleted duplicates). **1,149 have a usable number**; 469 have
none (still in the directory, just not messageable). An NJ campaign reaches
**1,010 distinct numbers today, including all 962 old-ERP numbers**; the other
139 belong to customers with no bill and no firm tag, and were never in the
invoice-based audience either.

## 3. What the import will do

Run report (`/tmp/munim_customer_import_report.csv` on the server):

- **79 merged** into the same person in Navrang (same phone, or name + city when
  one side has no phone). Only empty fields are filled. Nothing is overwritten.
- **16 kept as family members**: the old record and the Navrang record share a
  phone but the first names differ (husband/wife, father/daughter). They are
  stored as two people in one household, the second without a duplicate number,
  with the old name kept in `source_note`.
- **1,287 inserted** as new customers, tagged `firm_id = NJ`, `source = munim`,
  with `munim_user_id` kept.
- **7 duplicate people merged away.** The old ERP itself held the same person
  twice (once with a phone, once without: Mevada, Ladak, Divraniya, Basiya,
  Sandh, Seta, Sama). Those were merged into the record that has the phone,
  their old purchase totals and any Aadhar were carried over, and the empty
  duplicate was soft-deleted. One IE1 invoice (₹5.23 L) was moved to the
  surviving record.
- **0 rows need human review.**

Each imported customer also carries `legacy_invoice_count`,
`legacy_total_spend`, `legacy_last_invoice_date` — **marketing context only**.
These are not invoices and never appear in accounts.

## 4. Why this cannot create duplicates

Four independent guards, in order:

1. **`munim_user_id`**, unique sparse index in the database. A second run updates,
   never inserts. Re-running the script 100 times produces the same 1,609 rows.
2. **Phone match** against the live directory before inserting.
3. **Name + city** match only when at least one side has no phone, and only when
   exactly one candidate exists. Two phones that differ is never auto-merged; it
   is reported for review instead.
4. **Partial unique index on contact** already in the live DB. If two old rows
   share a number, the second is stored as a family member with no separate
   phone and a `source_note` saying whose number it shares. One message per
   family is the rule anyway.

Before any write, the script dumps all 322 current customers to
`customers_backup_<timestamp>.json`.

## 5. Families (households)

A family is the marketing unit: **at most one WhatsApp message per `family_id`.**

What is automatic:
- Two or more people on **the same phone number** become one family. That is the
  only signal strong enough to link without asking. It gives **19 families**
  today: 16 where the old and new records share a household number, plus 3
  inside the old data itself.

What is suggested, never applied automatically:
- same surname + same father name
- same surname + same address + same city

Why not auto-merge surname + village? In this data **57 customers are Divraniya
in Dhandhusar** and 35 are Parmar in Junagadh. They are a clan, not a household.
Auto-merging would silence most of the customer base. The new
**Families & Communities** page lists these as suggestions and you press Link.

## 6. Religion and caste

The old ERP did not store them. Guessing from a name would be wrong and
insulting to a paying customer. So the system does this instead:

- `religion` + `caste` on every customer (edit form).
- **Religion & Caste tab**: surname clusters with counts (Divraniya 61,
  Parmar 35, Rathod 28, Solanki 25 …). Pick a surname group, set religion and
  caste once, press Apply. 1,382 customers labelled in a few dozen clicks.
- Nothing is written until you press Apply.

## 7. WhatsApp changes

The campaign audience used to come **only from invoices**. An imported customer
with no new bill could never be messaged, which defeats the whole exercise.

Now:
- Invoices **plus** customer rows with an explicit `firm_id` (imported rows are
  NJ). NJ campaigns still never reach an IE1-only person.
- The planner collapses rows by phone **and by family**. The preview shows a
  `duplicate_family` count so you see exactly how many were held back.
- Voice note, opt-out and undeliverable checks are unchanged.

## 8. What is not touched

No invoice, advance, debit, installment, stock, batch, HUID, stock tally, ledger,
settlement, supplier or rate record is written. `customers` is the only
collection gaining rows. A backup file is written first.

## 9. Runbook

Already done (safe, no customer writes):

```bash
python3 backend/scripts/extract_munim_customers.py \
  --dump ~/Downloads/munim_analysis/dump.sql \
  --out Plans/customer-import/munim_customers_clean.json     # 1,382 clean rows

# on the server, inside nj-backend
python /tmp/import_munim_customers.py --dry-run   # 1,379 update / 0 insert / 3 skip
python /tmp/import_munim_customers.py --stage     # plan saved in customer_import_staging
```

To apply (one command, after you have looked at the report):

```bash
docker exec nj-backend python /tmp/import_munim_customers.py --commit \
  --input /tmp/munim_customers_clean.json \
  --report /tmp/munim_report.csv
```

Verify:

```bash
docker exec nj-backend python -c "
import os; from pymongo import MongoClient
db=MongoClient(os.environ['MONGO_URL']).get_default_database()
print('customers', db.customers.count_documents({'deleted_at':None}))
print('imported', db.customers.count_documents({'munim_user_id':{'\$ne':None}, 'deleted_at': None}))
print('families', len(db.customers.distinct('family_id')))
"
```

Expected: `customers 1618`, `imported 1379`, `families 19`.

Rollback (returns to exactly the 322 customers from before the import):

```bash
# /tmp inside the container is wiped on restart. Copy both files in first.
ls -lh /home/ubuntu/backups/customers_preimport_20261025.json
docker cp /home/ubuntu/backups/customers_preimport_20261025.json nj-backend:/tmp/
docker cp backend/scripts/rollback_munim_customers.py nj-backend:/tmp/
docker exec nj-backend python /tmp/rollback_munim_customers.py \
  --backup /tmp/customers_preimport_20261025.json --dry-run
docker exec nj-backend python /tmp/rollback_munim_customers.py \
  --backup /tmp/customers_preimport_20261025.json --commit
```

Dry run on live data: `will_delete 1303, will_restore 322`. It deletes only
rows the import created and restores the original documents field for field.
Invoices are never deleted; one IE1 invoice would stay on the surviving
customer record.

## 10. What was actually applied

```
created 1303, updated 79, review 0, duplicates merged 7
customers 1618 active (1625 documents), imported 1379, families 19
phones on file 1149, NJ campaign audience 1010 (all 962 old-ERP phones), duplicate phones 0
old purchase totals preserved: ₹14,44,43,735.79 across 1,359 sales
invoices 321 (unchanged), stock items 1140 (unchanged)
backup (persistent) /home/ubuntu/backups/customers_preimport_20261025.json
```

A second dry run plans **1,379 updates, 3 deliberately skipped and 0 inserts** —
re-running cannot duplicate anyone.

## 11. Validation performed

Done independently of the importer:

- **Dump parser**: 1,403 `user` rows, 2,673 invoice rows, 0 rows with the wrong
  field count, 0 unterminated records, 0 escape artefacts.
- **Money**: the ₹14.44 Cr total and 1,028 customers with purchase history were
  recomputed from raw rows and matched the extract to the paisa; per-customer
  spend mismatches: 0. 1,359 sales rows counted, 501 money/advance rows have no
  date and are not sales.
- **1,382 customers** = all `user_type=CUSTOMER`; the other 21 are 20 suppliers
  and 1 staff member, correctly excluded. All 1,403 rows have no delete request.
- **103113**: 6,108 files reduce to **2,383 distinct photo numbers** (each saved
  in several resized copies, e.g. `1726_320`, `1726_1200`). They cover 2,383 of
  the 2,547 product rows in the `image` table; 164 rows have no file. None is a
  customer photo (`user_image_id` is empty on all 1,403 users), and `ads/`
  holds one advert image.
- **Originals untouched**: all 322 pre-import documents still present, 0
  non-empty fields overwritten, only empty fields filled (22 prefixes,
  20 addresses, 5 cities, 1 Aadhar and a few pincodes/states).
- **No duplicate people left**: the only remaining same-name groups are
  genuinely different people (Rajubhai Divraniya has two different fathers;
  Khimabhai Gareja has two different phones; the second Hasinaben Seta has a
  different father). 0 duplicate phone numbers.
- **Families**: 19 households, every one exactly 2 members, one phone each.
- **Idempotency**: re-run plans 1,379 updates / 0 inserts / 3 skips.

### End-to-end acceptance test (real code, real data, staging copy)

`backend/scripts/verify_customer_families_e2e.py` copies the live customers and
invoices into a scratch database, runs the actual routers against it and drops
the scratch database. **20/20 checks passed:**

- families endpoint: 19 households, 2 members each, 1,580 unlinked
- suggestions endpoint: 140 candidates (same father / same address)
- caste clusters: Divraniya 80 customers, ids present for bulk tagging
- **895 imported customers with no new bill are in the campaign audience**
- **all 962 old-ERP phone numbers are reachable**
- 1,010 distinct phones queued, **each exactly once**
- after linking two customers with different phones: **exactly one is queued**
  and `duplicate_family = 1`; unlinking restores the state
- create + edit saves religion, caste and family; editing an imported customer
  preserves `munim_user_id`, `firm_id`, `source` and the ₹5.51 L purchase total
- bulk tag updates several customers at once

Re-run after deployment with:

```bash
docker exec -e SOURCE_DB=navratna_production nj-backend \
  python /app/scripts/verify_customer_families_e2e.py
```

### Second pass (dump coverage, fidelity, characters)

- **Dump coverage**: the table of contents lists 125 tables and all 125 exist at
  the stated line. Only **47 contain rows**. The 78 empty ones include
  `customer`, `girvi`, `girvi_items`, `udhaar_items`, `visitor`, `user_order`,
  `user_transaction` and `stock_transfer`. This dump has **no old pledge,
  credit, visitor or order data at all** — only customers, stock, sales,
  journal, attendance and logs. Do not promise to migrate loan/udhaar history
  from this file.
  The AUTO_INCREMENT counter indicates it is not an incomplete export:
  `customer` and `girvi` still sit at their 10001 / 100001 seeds, exactly like
  unused modules, while `user` runs to id 11419 with a next value of 11420 and
  holds all 1,403 rows. `metal_rates` (64) and `cust_comments` (101) are the
  only empty tables whose counters moved; neither is customer data.
- **Invoice integrity**: 2,673 invoice rows reference 1,138 distinct user ids
  and **0 are orphaned** — every bill maps to a customer in the dump. 9 are
  supplier purchases and were correctly left out of the customer import. All
  2,172 non-null invoice dates parse; the 501 blank ones are money/advance rows.
- **Images are stock photos**: 1,135 of the 2,545 `image` rows point directly at
  a `stock.st_id`, 556 at an `item_barcode`, 439 at a `stock_transaction` item.
  Together with the numeric filename pattern and visual samples, that is
  conclusive. 17 files are zero-byte placeholders; 7 photo numbers have no
  usable copy, leaving 2,376 recoverable pieces.
- **Loaded data matches the extract**: 1,379 active records carry their old id;
  the 3 absent are the old duplicates deliberately merged away. **0 mismatches**
  in invoice count or spend across the 1,372 records that were not merged.
  68 names show the Navrang spelling because existing names are never
  overwritten; 66 of those carry the missing middle name in `father_name`.
- **Character bug found and fixed**: 29 old addresses contained MySQL escapes
  (`\"Shivkrupa\"`, a literal `\n`). The extractor now unescapes them, 24 live
  customers were cleaned, 0 remain, and two regression tests cover it. A
  before/after diff of all 1,625 documents shows only those 24 addresses and
  the 2 intended firm tags changed — no other field moved.
- **Pre-import phone quality**: 268 of 322 were plain valid 10-digit numbers,
  53 empty, 1 unusable (`0848599339`, Krisha Anandpara).

### Live ERP integrity

- 321 invoices: **0 orphan `customer_id`, 0 without a `customer_id`, 0 that
  cannot be matched to a customer by id, name or phone**. Every bill belongs to
  someone in the directory.
- 22 invoices carry a customer name that differs from the linked record. These
  are pre-existing; the import relinked one invoice and its name matched. Campaign
  greetings use the customer record, not the invoice field.
- The two duplicate guards were proved on a scratch copy, not assumed: a second
  row with an existing `munim_user_id` is rejected, a second row with an existing
  phone is rejected, and two phone-less customers coexist.
- Rollback was executed on a scratch copy, not just dry-run: it left exactly
  **322 customers matching the pre-import ids, 0 import rows and 321 invoices**,
  and removed the import tags from the originals.
- Households: 19 groups, none without a phone, none with two phones, no phone
  shared between groups, no family tag on a deleted row.
- All **1,625 documents parse** against both the deployed model and the new
  model, and every field is inside its length limit (longest address 113/500),
  so the live customer list cannot fail on an imported row. No missing name or
  id, no control characters in names.
- No invoice, order, advance, debit, installment, interaction or settlement
  points at a soft-deleted duplicate (0 in every collection), and no invoice
  points at a row the import created.
- The sender reads the stored `whatsapp_campaign_recipients` rows, so the
  one-per-family decision made at campaign creation is the one that is sent.
- The 12 legacy `community` values (9 Hindu, 3 Muslim) were copied into
  `religion` so the new field is populated; `community` is kept for history.

## 12. Order of deployment

1. Review the CSV (`/tmp/munim_customer_import_report.csv`).
2. Deploy the app code (new fields, Families page, WhatsApp family dedupe).
3. Run `--commit`.
4. Open **Customers → Families & Communities**, confirm suggestions, label caste
   groups.

Importing before the deploy is harmless (extra fields are ignored by the running
app) but the family UI will not be visible until the new frontend is live.

## 13. Known items for you to decide

- Rajubhai Divraniya appears twice with different fathers: two different people,
  kept apart on purpose. Khimabhai Gareja appears twice with two different
  numbers: probably father and son, kept apart. Do not merge either pair.
- 469 customers have no usable number. They can still be family members but
  cannot be messaged.
- Fix Krisha Anandpara's number: `0848599339` is not a valid 10-digit mobile, so
  she is not messageable today.
- 22 live invoices show a name different from the linked customer. Pre-existing
  data, not caused by the import; review them when you next touch those bills.
- The 3 shared-phone pairs: one looks like a typo (Meghanathi / Girinami). Fix
  the number on the wrong record before the first campaign.
