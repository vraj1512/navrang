#!/usr/bin/env python3
"""Undo the old-ERP customer import using its pre-import snapshot.

Deletes only rows the import created and restores the 322 original customer
documents exactly as they were (fields, deleted_at, no munim_user_id).

    python scripts/rollback_munim_customers.py \
        --backup /tmp/customers_backup_20261025_134355.json --dry-run
    python scripts/rollback_munim_customers.py \
        --backup /tmp/customers_backup_20261025_134355.json --commit

Invoices stay on the surviving customer record; this tool never deletes or
rewrites an invoice.
"""
import argparse
import json
import os

from pymongo import MongoClient


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--backup", required=True)
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--commit", action="store_true")
    args = ap.parse_args()

    url = os.environ.get("MONGO_URL")
    if not url:
        raise SystemExit("MONGO_URL is not set")
    db = MongoClient(url).get_default_database()

    backup = json.load(open(args.backup, encoding="utf-8"))
    original_ids = {doc["id"] for doc in backup}
    created = list(db.customers.find(
        {
            "id": {"$nin": list(original_ids)},
            "$or": [
                {"munim_user_id": {"$ne": None}},
                # Imported rows that were merged away had their munim id
                # released, so source is the fallback marker.
                {"source": "munim"},
            ],
        },
        {"_id": 0, "id": 1},
    ))
    created_ids = [doc["id"] for doc in created]
    print(json.dumps({
        "backup_customers": len(backup),
        "import_created_rows": len(created_ids),
        "will_delete": len(created_ids),
        "will_restore": len(backup),
    }, indent=2))

    if not args.commit:
        print("dry run: nothing written")
        return

    if created_ids:
        db.customers.delete_many({"id": {"$in": created_ids}})
    for doc in backup:
        db.customers.replace_one({"id": doc["id"]}, doc, upsert=True)
    print("rolled back")


if __name__ == "__main__":
    main()
