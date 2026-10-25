#!/usr/bin/env python3
"""Merge duplicate customer records that the old ERP itself contained.

This is a one-off cleanup tool, not part of the importer. It refuses to merge
unless both records carry the same normalised name and they do not hold two
different phone numbers, so a husband and wife on separate numbers are never
combined.

    python scripts/merge_duplicate_customers.py --pairs pairs.json --dry-run
    python scripts/merge_duplicate_customers.py --pairs pairs.json --commit

pairs.json: [[keeper_id, duplicate_id], ...]
The keeper is the record that survives; the duplicate is soft-deleted and every
customer_id reference is moved to the keeper.
"""
import argparse
import json
import os
from datetime import datetime, timedelta, timezone

from pymongo import MongoClient

IST = timezone(timedelta(hours=5, minutes=30))
FILL_FIELDS = [
    "prefix", "father_name", "address", "city", "state", "village", "pincode",
    "aadhar", "pan", "gstin", "business_name", "religion", "caste", "family_id",
    "firm_id",
]
REFERENCE_COLLECTIONS = [
    "invoices", "orders", "advances", "customer_debits", "installment_plans",
    "customer_interactions", "sales_entries", "settlements",
]


def now_iso():
    return datetime.now(IST).isoformat()


def norm_name(value):
    return " ".join(str(value or "").lower().split())


def merge_pair(db, keeper_id, dup_id, commit):
    keeper = db.customers.find_one({"id": keeper_id, "deleted_at": None}, {"_id": 0})
    dup = db.customers.find_one({"id": dup_id, "deleted_at": None}, {"_id": 0})
    if not keeper or not dup:
        existing = db.customers.find_one({"id": dup_id}, {"_id": 0, "deleted_at": 1, "merged_into": 1})
        if existing and existing.get("deleted_at"):
            return {"keeper": keeper_id, "duplicate": dup_id, "result": "already merged"}
        return {"keeper": keeper_id, "duplicate": dup_id, "result": "missing"}
    if norm_name(keeper.get("name")) != norm_name(dup.get("name")):
        return {"keeper": keeper_id, "duplicate": dup_id, "result": "name differs"}
    keeper_phone = keeper.get("contact") or ""
    dup_phone = dup.get("contact") or ""
    if keeper_phone and dup_phone and keeper_phone != dup_phone:
        return {"keeper": keeper_id, "duplicate": dup_id, "result": "two different phones"}

    update = {}
    for field in FILL_FIELDS:
        if not keeper.get(field) and dup.get(field):
            update[field] = dup[field]
    for field in ("legacy_invoice_count", "legacy_total_spend"):
        total = (keeper.get(field) or 0) + (dup.get(field) or 0)
        if total and total != (keeper.get(field) or 0):
            update[field] = round(total, 2) if field.endswith("spend") else total
    if dup.get("legacy_last_invoice_date"):
        if not keeper.get("legacy_last_invoice_date") or dup["legacy_last_invoice_date"] > keeper["legacy_last_invoice_date"]:
            update["legacy_last_invoice_date"] = dup["legacy_last_invoice_date"]
    if not keeper.get("munim_user_id") and dup.get("munim_user_id"):
        update["munim_user_id"] = dup["munim_user_id"]
    if update:
        update["updated_at"] = now_iso()

    refs = {}
    for collection in REFERENCE_COLLECTIONS:
        try:
            refs[collection] = db[collection].count_documents({"customer_id": dup_id})
        except Exception:
            continue

    if commit:
        # The unique sparse index means the id must be released by the duplicate
        # before the keeper can take it.
        transfers_munim = bool(
            dup.get("munim_user_id") and update.get("munim_user_id") == dup["munim_user_id"]
        )
        if transfers_munim:
            db.customers.update_one({"id": dup_id}, {"$unset": {"munim_user_id": ""}})
        if update:
            db.customers.update_one({"id": keeper_id}, {"$set": update})
        for collection, count in refs.items():
            if not count:
                continue
            patch = {"customer_id": keeper_id}
            if collection == "invoices" and keeper.get("contact"):
                patch["customer_phone"] = keeper["contact"]
                patch["customer_whatsapp"] = keeper["contact"]
            db[collection].update_many({"customer_id": dup_id}, {"$set": patch})
        db.customers.update_one(
            {"id": dup_id},
            {"$set": {
                "deleted_at": now_iso(),
                "merged_into": keeper_id,
                "source_note": "Merged into %s (%s)" % (keeper.get("name"), keeper_id),
            }},
        )

    return {
        "keeper": keeper_id,
        "duplicate": dup_id,
        "name": keeper.get("name"),
        "result": "merged" if commit else "would merge",
        "fields_filled": sorted(update.keys()),
        "references_moved": refs,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pairs", required=True)
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--commit", action="store_true")
    args = ap.parse_args()

    url = os.environ.get("MONGO_URL")
    if not url:
        raise SystemExit("MONGO_URL is not set")
    db = MongoClient(url).get_default_database()

    pairs = json.load(open(args.pairs, encoding="utf-8"))
    results = [merge_pair(db, k, d, args.commit) for k, d in pairs]
    print(json.dumps(results, indent=2, ensure_ascii=False))
    if not args.commit:
        print("dry run: nothing written")


if __name__ == "__main__":
    main()
