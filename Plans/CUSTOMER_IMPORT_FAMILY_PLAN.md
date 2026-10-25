# Old customers → Navrang: what the data really is, and the safe way in

Status: **applied to the live customer directory on 25 Oct 2026.**
Result: **79 merged, 1,303 added (1,287 new + 16 same-phone family members), 0 conflicts.**
Nothing in billing, stock, ledgers or invoices is touched.

---

## 1. The one thing to know first

`~/Downloads/103113` contains **6,108 jewellery product photos**, not customers.
The old ERP links them to stock items (`image` table, filenames like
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
| Purchase history | 2,673 invoices, 1,028 customers, ₹14.44 Cr, last bill 14 May 2026 | 321 invoices |

Overlap: **91 phones exist on both sides** (same person). Another 4 matched by
name + city. **881 old customers have a phone Navrang has never seen.**

After import: **1,625 customers**, **1,149 reachable WhatsApp numbers**,
475 without any number (still in the directory, just not messageable).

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
python /tmp/import_munim_customers.py --dry-run   # 95 update / 1,287 insert / 0 review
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
print('imported', db.customers.count_documents({'munim_user_id':{'\$ne':None}}))
print('families', len(db.customers.distinct('family_id')))
"
```

Expected: `customers 1625`, `imported 1382`, `families 19`.

Rollback (import only):

```bash
docker exec nj-backend python -c "
import os; from pymongo import MongoClient
db=MongoClient(os.environ['MONGO_URL']).get_default_database()
print(db.customers.delete_many({'source':'munim'}).deleted_count)
"
```

That deletes only imported rows. The 322 original customers were never
overwritten, so nothing else needs restoring.

## 10. What was actually applied

```
created 1303, updated 79, review 0
customers 1625, imported 1382, families 19, duplicate phones 0
invoices 321 (unchanged), stock items 1140 (unchanged)
backup /tmp/customers_backup_20261025_134355.json
```

A second dry run plans **1,382 updates and 0 inserts** — re-running cannot
duplicate anyone.

## 11. Order of deployment

1. Review the CSV (`/tmp/munim_customer_import_report.csv`).
2. Deploy the app code (new fields, Families page, WhatsApp family dedupe).
3. Run `--commit`.
4. Open **Customers → Families & Communities**, confirm suggestions, label caste
   groups.

Importing before the deploy is harmless (extra fields are ignored by the running
app) but the family UI will not be visible until the new frontend is live.

## 12. Known items for you to decide

- 4 duplicate-name clusters already in Navrang need a human: Rajubhai Divraniya
  (2, different fathers), Khimabhai Gareja (2), Hasinaben Seta (3, two fathers),
  Abbasbhai Sama (2, same father, one has no phone). Suggestions will surface
  them; do not Link the two Rajubhai records without checking.
- 36 Navrang customers have no phone and 464 customers after import will have
  none. They can still be family members but cannot be messaged.
- The 3 shared-phone pairs: one looks like a typo (Meghanathi / Girinami). Fix
  the number on the wrong record before the first campaign.
