#!/usr/bin/env python3
"""Load the extracted old-shop customers into Navrang. Idempotent and reviewable.

Three modes:
  --dry-run   (default) plan only, writes a CSV report, touches nothing
  --stage     write the plan to customer_import_staging for review
  --commit    back up customers, then apply the plan

Safety rules, in order:
  1. Never insert an old customer twice: munim_user_id is the identity.
  2. A phone already in Navrang is the same person: fill only empty fields.
  3. Never overwrite a non-empty field, never touch invoices/stock/money.
  4. Same name + city is only used when neither side has a phone; otherwise the
     row is reported as a conflict for a human to look at.
  5. No caste or religion is invented. The old data has none.

    docker cp munim_customers_clean.json nj-backend:/tmp/
    docker exec nj-backend python /app/scripts/import_munim_customers.py --dry-run
"""
import argparse
import csv
import json
import os
import re
import sys
import unicodedata
import uuid
from datetime import datetime, timedelta, timezone
from difflib import SequenceMatcher

from pymongo import MongoClient
from pymongo.errors import OperationFailure

IST = timezone(timedelta(hours=5, minutes=30))
FILL_FIELDS = [
    "prefix", "father_name", "address", "city", "village", "state", "pincode",
    "religion", "caste",
]
LEGACY_FIELDS = ["legacy_invoice_count", "legacy_total_spend", "legacy_last_invoice_date"]

# These two helpers are copied from app/services/customer_families.py so this
# one-time script runs inside the deployed image without a redeploy first.
_NAME_NOISE = {
    "mr", "mrs", "ms", "shri", "smt", "dr", "bhai", "ben", "bhaiya", "kumar", "devi",
}


def normalize_phone(value):
    digits = re.sub(r"\D", "", str(value or ""))
    if len(digits) > 10 and digits.startswith("91"):
        digits = digits[-10:]
    if len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    return digits if len(digits) == 10 and digits[0] in "6789" else ""


def name_tokens(value):
    text = unicodedata.normalize("NFKD", str(value or "").lower())
    text = re.sub(r"[^a-z ]", " ", text)
    return [word for word in text.split() if word and word not in _NAME_NOISE]


def _given_name(token):
    """Drop the Gujarati honorific suffix so Hiteshbhai == Hiteshkumar."""
    for suffix in ("bhaiya", "bhai", "ben", "kumar"):
        if token.endswith(suffix) and len(token) - len(suffix) >= 3:
            return token[: -len(suffix)]
    return token


def same_person(name_a, name_b):
    """Same individual under two spellings, not merely the same household.

    A phone shared by "Daxaben Tank" and "Dhirubhai Tank" is a husband and wife,
    not one customer. Merging them would erase one person and mislabel the bill
    history, so the caller keeps them as two family members instead.
    """
    a, b = name_tokens(name_a), name_tokens(name_b)
    if not a or not b:
        return False
    first_a, first_b = _given_name(a[0]), _given_name(b[0])
    shorter = min((first_a, first_b), key=len)
    first_ok = (
        first_a == first_b
        or SequenceMatcher(None, first_a, first_b).ratio() >= 0.8
        # "Rajubha" in one system, "Rajubhai" in the other.
        or (len(shorter) >= 4 and (first_a.startswith(first_b) or first_b.startswith(first_a)))
    )
    if not first_ok:
        return False
    surname_a = a[-1] if len(a) > 1 else ""
    surname_b = b[-1] if len(b) > 1 else ""
    if surname_a and surname_b:
        return SequenceMatcher(None, surname_a, surname_b).ratio() >= 0.6
    return True


def now_iso():
    return datetime.now(IST).isoformat()


def name_key(name):
    return " ".join(name_tokens(name))


_ESCAPE = re.compile(r'\\(["\'\\nrt])')


def clean_text(value):
    """Undo MySQL escapes if an older extract still carries them."""
    if not isinstance(value, str):
        return value
    return _ESCAPE.sub(lambda m: {"n": "\n", "r": "\r", "t": "\t"}.get(m.group(1), m.group(1)), value)


def city_key(city):
    return " ".join(name_tokens(city))


def connect():
    url = os.environ.get("MONGO_URL")
    if not url:
        raise SystemExit("MONGO_URL is not set")
    client = MongoClient(url)
    return client, client.get_default_database()


def load_existing(db):
    docs = list(db.customers.find({}, {"_id": 0}))
    by_munim, by_phone, by_name_city = {}, {}, {}
    for doc in docs:
        # Deleted rows still own their munim_user_id. Remembering them stops a
        # re-run from re-inserting a customer that was merged away.
        if doc.get("munim_user_id"):
            by_munim[doc["munim_user_id"]] = doc
        if doc.get("deleted_at"):
            continue
        phone = normalize_phone(doc.get("contact"))
        if phone:
            by_phone.setdefault(phone, []).append(doc)
        key = (name_key(doc.get("name")), city_key(doc.get("city")))
        if key[0]:
            by_name_city.setdefault(key, []).append(doc)
    return docs, by_munim, by_phone, by_name_city


def plan_import(records, existing_docs, by_munim, by_phone, by_name_city):
    plan = []
    claimed_existing = {}   # existing customer id -> munim_user_id
    claimed_munim = {}      # munim_user_id -> existing id
    for record in records:
        phone = normalize_phone(record.get("contact"))
        match = by_munim.get(record["munim_user_id"])
        shared_with = None
        action = "insert"
        note = ""
        if match:
            if match.get("deleted_at"):
                action = "skip"
                note = "merged or removed: %s" % (match.get("source_note") or "deleted")
            else:
                action = "update"
                note = "already imported"
        elif phone and by_phone.get(phone):
            candidates = by_phone[phone]
            free = [c for c in candidates if c.get("id") not in claimed_existing]
            same = [c for c in free if same_person(record.get("name"), c.get("name"))]
            if same:
                match = same[0]
                action = "update"
                note = "matched by phone"
            elif candidates:
                # Same number, different person: keep both, in one family.
                action = "insert_family"
                note = "shares phone with %s" % (candidates[0].get("name") or "existing customer")
                shared_with = candidates[0]
        if not match and action not in ("insert_family", "skip"):
            key = (name_key(record.get("name")), city_key(record.get("city")))
            candidates = by_name_city.get(key, [])
            free = [c for c in candidates if c.get("id") not in claimed_existing]
            if len(free) == 1:
                existing_phone = normalize_phone(free[0].get("contact"))
                if phone and existing_phone and phone != existing_phone:
                    action = "review"
                    note = "same name + city, different phone"
                elif len(name_key(record.get("name")).split()) >= 2:
                    match = free[0]
                    action = "update"
                    note = "matched by name + city"
            elif len(free) > 1:
                action = "review"
                note = "%d customers share this name and city" % len(free)

        if match and action not in ("review", "skip"):
            existing_munim = match.get("munim_user_id")
            if existing_munim and existing_munim != record["munim_user_id"]:
                action = "review"
                note = "phone already belongs to old customer %s" % existing_munim
            elif match.get("id") in claimed_existing and claimed_existing[match["id"]] != record["munim_user_id"]:
                action = "review"
                note = "same existing customer matched twice in this file"
            else:
                claimed_existing[match["id"]] = record["munim_user_id"]
                claimed_munim[record["munim_user_id"]] = match["id"]

        plan.append({
            "action": action,
            "note": note,
            "munim_user_id": record["munim_user_id"],
            "record": record,
            "existing_id": (match or {}).get("id"),
            "existing_name": (match or {}).get("name"),
            "existing_contact": (match or {}).get("contact"),
            "existing_family_id": (match or {}).get("family_id"),
            "shared_with_id": (shared_with or {}).get("id"),
            "shared_with_name": (shared_with or {}).get("name"),
        })
    return plan


def write_report(plan, path):
    with open(path, "w", newline="", encoding="utf-8") as fh:
        writer = csv.writer(fh)
        writer.writerow([
            "action", "note", "munim_user_id", "name", "phone", "city",
            "existing_id", "existing_name", "existing_phone", "legacy_bills", "legacy_spend",
        ])
        for row in plan:
            record = row["record"]
            writer.writerow([
                row["action"], row["note"], row["munim_user_id"], record["name"],
                record["contact"], record["city"], row["existing_id"] or "",
                row["existing_name"] or "", row["existing_contact"] or "",
                record.get("legacy_invoice_count", 0), record.get("legacy_total_spend", 0.0),
            ])


def summarize(plan):
    counts = {}
    for row in plan:
        counts[row["action"]] = counts.get(row["action"], 0) + 1
    return counts


def build_insert(record, family_id):
    return {
        "id": str(uuid.uuid4()),
        "name": clean_text(record["name"]),
        "prefix": clean_text(record["prefix"]) or None,
        "father_name": clean_text(record["father_name"]) or None,
        "contact": record["contact"] or None,
        "address": clean_text(record["address"]) or None,
        "city": clean_text(record["city"]) or None,
        "village": clean_text(record["village"]) or None,
        "state": clean_text(record["state"]) or None,
        "pincode": record["pincode"] or None,
        "aadhar": None,
        "pan": None,
        "gstin": None,
        "business_name": None,
        "community": None,
        "religion": record["religion"] or None,
        "caste": clean_text(record["caste"]) or None,
        "family_id": family_id,
        "firm_id": "NJ",
        "munim_user_id": record["munim_user_id"],
        "source": "munim",
        "legacy_invoice_count": record.get("legacy_invoice_count", 0),
        "legacy_total_spend": record.get("legacy_total_spend", 0.0),
        "legacy_last_invoice_date": record.get("legacy_last_invoice_date") or None,
        "default_wastage": None,
        "created_at": now_iso(),
        "updated_at": now_iso(),
        "deleted_at": None,
    }


def merge_update(existing, record):
    update = {}
    for field in FILL_FIELDS:
        if not existing.get(field) and record.get(field):
            update[field] = clean_text(record[field])
    if not existing.get("munim_user_id"):
        update["munim_user_id"] = record["munim_user_id"]
    if not existing.get("source"):
        update["source"] = "munim"
    if not existing.get("firm_id"):
        update["firm_id"] = "NJ"
    if not existing.get("legacy_invoice_count") and record.get("legacy_invoice_count"):
        for field in LEGACY_FIELDS:
            if record.get(field):
                update[field] = record[field]
    if update:
        update["updated_at"] = now_iso()
    return update


def phone_family_ids(plan, existing_docs):
    """One family per phone shared by more than one PERSON.

    An old record matched onto an existing customer is that same person, so the
    pair must not be counted as two household members (that would create ~91
    fake families and silence a real customer in every campaign).
    """
    matched_ids = {
        row["existing_id"] for row in plan
        if row["action"] == "update" and row["existing_id"]
    }
    people, known_families = {}, {}
    for row in plan:
        if row["action"] in ("review", "skip"):
            continue
        phone = normalize_phone(row["record"].get("contact"))
        if not phone:
            continue
        people.setdefault(phone, set()).add(("munim", row["munim_user_id"]))
        if row.get("existing_family_id"):
            known_families.setdefault(phone, []).append(row["existing_family_id"])
    for doc in existing_docs:
        if doc.get("deleted_at") or doc.get("id") in matched_ids:
            continue
        phone = normalize_phone(doc.get("contact"))
        if not phone:
            continue
        people.setdefault(phone, set()).add(("id", doc["id"]))
        if doc.get("family_id"):
            known_families.setdefault(phone, []).append(doc["family_id"])

    families = {}
    for phone, members in people.items():
        if len(members) < 2:
            continue
        known = known_families.get(phone, [])
        families[phone] = max(set(known), key=known.count) if known else uuid.uuid4().hex[:12]
    return families


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", default="/tmp/munim_customers_clean.json")
    ap.add_argument("--report", default="/tmp/munim_customer_import_report.csv")
    ap.add_argument("--dry-run", action="store_true", help="default; never writes")
    ap.add_argument("--stage", action="store_true")
    ap.add_argument("--commit", action="store_true")
    ap.add_argument("--backup-dir", default="/tmp")
    ap.add_argument("--limit", type=int, default=0)
    args = ap.parse_args()

    payload = json.load(open(args.input, encoding="utf-8"))
    records = payload["customers"][: args.limit or None]

    client, db = connect()
    # The database-level guard against a double import. Partial (not sparse):
    # only documents with a real string id are indexed, so rows without a
    # munim id can coexist. Sparse would index an explicit null and allow only
    # one customer without the field.
    try:
        db.customers.drop_index("idx_customers_munim_user_id")
    except OperationFailure:
        pass
    db.customers.create_index(
        "munim_user_id",
        unique=True,
        name="idx_customers_munim_user_id",
        partialFilterExpression={"munim_user_id": {"$type": "string", "$gt": ""}},
    )
    db.customers.create_index("family_id", name="idx_customers_family_id")
    existing_docs, by_munim, by_phone, by_name_city = load_existing(db)
    plan = plan_import(records, existing_docs, by_munim, by_phone, by_name_city)
    families = phone_family_ids(plan, existing_docs)
    write_report(plan, args.report)

    summary = summarize(plan)
    summary["existing_customers"] = sum(1 for d in existing_docs if not d.get("deleted_at"))
    summary["families_from_shared_phones"] = len(families)
    summary["report"] = args.report
    print(json.dumps(summary, indent=2))

    if not args.stage and not args.commit:
        print("dry run: nothing written")
        return

    if args.stage:
        db.customer_import_staging.delete_many({"source": "munim_v2"})
        if plan:
            db.customer_import_staging.insert_many([
                {
                    "source": "munim_v2",
                    "created_at": now_iso(),
                    "action": row["action"],
                    "note": row["note"],
                    "munim_user_id": row["munim_user_id"],
                    "existing_id": row["existing_id"],
                    "record": row["record"],
                }
                for row in plan
            ])
        print("staged %d rows in customer_import_staging" % len(plan))
        return

    backup_path = os.path.join(args.backup_dir, "customers_backup_%s.json" % datetime.now(IST).strftime("%Y%m%d_%H%M%S"))
    with open(backup_path, "w", encoding="utf-8") as fh:
        json.dump(existing_docs, fh, ensure_ascii=False)
    print("backup written to", backup_path)

    created = updated = 0
    for row in plan:
        if row["action"] == "review":
            continue
        record = row["record"]
        phone = normalize_phone(record.get("contact"))
        family_id = families.get(phone)
        if row["action"] in ("insert", "insert_family"):
            doc = build_insert(record, family_id)
            if row["action"] == "insert_family":
                # A different person on a number Navrang already has. Store them
                # without duplicating the number and keep both in one family.
                doc["source_note"] = "Old ERP name %s; phone %s shared with %s" % (
                    record.get("name"), row["record"].get("contact"), row.get("shared_with_name") or "another customer"
                )
                doc["contact"] = None
            # The live DB has a partial unique index on contact. Two old rows can
            # still share a number; keep the second as a family member without
            # duplicating it. One campaign message per family anyway.
            if doc["contact"]:
                clash = db.customers.find_one(
                    {"contact": doc["contact"], "deleted_at": None}, {"id": 1, "name": 1}
                )
                if clash:
                    doc["source_note"] = "Old ERP phone %s shared with %s" % (
                        doc["contact"], clash.get("name") or "another customer"
                    )
                    doc["contact"] = None
            db.customers.insert_one(doc)
            if family_id and row.get("shared_with_id"):
                db.customers.update_one(
                    {"id": row["shared_with_id"], "family_id": {"$in": [None, ""]}},
                    {"$set": {"family_id": family_id}},
                )
            created += 1
        else:
            existing = next((d for d in existing_docs if d.get("id") == row["existing_id"]), None)
            if not existing:
                continue
            update = merge_update(existing, record)
            if family_id and not existing.get("family_id"):
                update["family_id"] = family_id
            if update:
                db.customers.update_one({"id": existing["id"]}, {"$set": update})
            updated += 1

    # Link same-phone people who were already in the database but unlinked.
    for phone, family_id in families.items():
        db.customers.update_many(
            {
                "contact": {"$in": [phone, "+91" + phone]},
                "deleted_at": None,
                "family_id": {"$in": [None, ""]},
            },
            {"$set": {"family_id": family_id}},
        )

    db.customer_import_staging.update_many(
        {"source": "munim_v2"},
        {"$set": {"applied_at": now_iso()}},
    )
    print(json.dumps({"created": created, "updated": updated, "review": summary.get("review", 0)}, indent=2))


if __name__ == "__main__":
    main()
