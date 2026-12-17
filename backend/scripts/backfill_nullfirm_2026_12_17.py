"""Backfill firm_id on legacy null-firm settlements, jewellery entries and customer debits.

Dry run unless APPLY=1 is set in the environment.

Evidence rules, first hit wins:
  1. voucher / entry number prefix "NJ/" or "IE1/" decides.
  2. Every audit_logs row for the document agrees on one firm -> that firm.
  3. Suppliers on the row all have IE1-only firm history, AND the row was
     created on/after the first IE1 write in this database -> IE1.
     (A row older than IE1 itself cannot be an IE1 row.)
  4. Otherwise NJ (the books were NJ-only before IE1 existed).

Writes exactly two things per touched document, inside one transaction:
  * firm_id on the row (only if it is still null/missing)
  * one audit_logs row, action "firm_backfill", saying why that firm was chosen

Prints a per-row plan and a SNAPSHOT_JSON line listing every id it changed
(rollback = $unset firm_id + delete the firm_backfill audit rows for those ids).
"""
import json
import os
from collections import defaultdict, Counter

from pymongo import MongoClient

from app.utils.datetime_utils import get_ist_now_isoformat

APPLY = os.environ.get("APPLY") == "1"
MISSING_OR_NULL = {"$or": [{"firm_id": None}, {"firm_id": {"$exists": False}}]}
KINDS = {"settlements": "settlement", "jewellery_entries": "jewellery_entry", "customer_debits": "customer_debit"}

client = MongoClient(os.environ["MONGO_URL"])
db = client[os.environ["DB_NAME"]]

# --- when did IE1 start existing in this database? ---------------------------
first_ie1_audit = db.audit_logs.find_one({"firm_id": "IE1"}, sort=[("timestamp", 1)])
IE1_START = str((first_ie1_audit or {}).get("timestamp") or "")[:10] or "9999-12-31"
print(f"first IE1 write in audit_logs: {IE1_START}")

# --- supplier firm history from rows that carry a firm -----------------------
history = defaultdict(Counter)
for e in db.jewellery_entries.find(
    {"firm_id": {"$in": ["NJ", "IE1"]}}, {"items.supplier_id": 1, "firm_id": 1}
):
    for it in e.get("items") or []:
        if it.get("supplier_id"):
            history[it["supplier_id"]][e["firm_id"]] += 1
for s in db.settlements.find(
    {"firm_id": {"$in": ["NJ", "IE1"]}}, {"supplier_id": 1, "firm_id": 1}
):
    if s.get("supplier_id"):
        history[s["supplier_id"]][s["firm_id"]] += 1
for r in db.supplier_returns.find(
    {"firm_id": {"$in": ["NJ", "IE1"]}}, {"supplier_id": 1, "firm_id": 1}
):
    if r.get("supplier_id"):
        history[r["supplier_id"]][r["firm_id"]] += 1


def supplier_firm(supplier_ids):
    """IE1 only when every supplier on the row has IE1-only history."""
    ids = [i for i in supplier_ids if i]
    if not ids:
        return None, "no_supplier"
    for sid in ids:
        h = history.get(sid)
        if not h:
            return None, "supplier_no_history"
        if set(h) != {"IE1"}:
            return None, "supplier_has_nj"
    return "IE1", "supplier_ie1_only"


def prefix_firm(text):
    text = str(text or "").strip()
    if text.startswith("NJ/"):
        return "NJ"
    if text.startswith("IE1/"):
        return "IE1"
    return None


def audit_firm(resource_id):
    """The firm every audit row agrees on, if they all agree on a real firm."""
    firms = {
        a.get("firm_id")
        for a in db.audit_logs.find({"resource_id": resource_id}, {"firm_id": 1})
    }
    if len(firms) == 1:
        only = next(iter(firms))
        if only in ("NJ", "IE1"):
            return only, "audit_log"
    return None, None


def decide(row, resource_id, supplier_ids, *number_fields):
    for field in number_fields:
        firm = prefix_firm(row.get(field))
        if firm:
            return firm, f"{field}_prefix"
    firm, why = audit_firm(resource_id)
    if firm:
        return firm, why
    firm, why = supplier_firm(supplier_ids)
    if firm and str(row.get("created_at") or "")[:10] >= IE1_START:
        return firm, why
    if firm:
        return "NJ", f"default_predates_ie1_{why}"
    return "NJ", f"default_{why}"


plan = {kind: [] for kind in KINDS}

for s in db.settlements.find(MISSING_OR_NULL, {"id": 1, "supplier_id": 1, "voucher_number": 1, "created_at": 1}):
    firm, why = decide(s, s["id"], [s.get("supplier_id")], "voucher_number")
    plan["settlements"].append({"key": s["id"], "label": s["id"], "firm_id": firm, "why": why})

for e in db.jewellery_entries.find(
    MISSING_OR_NULL, {"id": 1, "items.supplier_id": 1, "voucher_number": 1, "entry_number": 1, "created_at": 1}
):
    ids = [it.get("supplier_id") for it in (e.get("items") or [])]
    firm, why = decide(e, e["id"], ids, "voucher_number", "entry_number")
    plan["jewellery_entries"].append({"key": e["id"], "label": e["id"], "firm_id": firm, "why": why})

for d in db.customer_debits.find(MISSING_OR_NULL, {"id": 1, "customer_id": 1, "created_at": 1, "voucher_number": 1}):
    label = d.get("id") or f"_id:{d['_id']}"
    firm, why = decide(d, d.get("id") or str(d["_id"]), [], "voucher_number")
    plan["customer_debits"].append({"key": d["_id"], "label": label, "firm_id": firm, "why": why})

summary = Counter()
for kind in KINDS:
    for item in plan[kind]:
        summary[f"{kind} -> {item['firm_id']} ({item['why']})"] += 1

print("\n=== plan ===")
for k in sorted(summary):
    print(f"  {k}: {summary[k]}")
for kind in KINDS:
    print(f"  TOTAL {kind}: {len(plan[kind])}")

if not APPLY:
    print("\nDRY RUN: nothing written. Re-run with APPLY=1 to backfill.")
    print("PLAN_JSON " + json.dumps(plan, default=str))
    raise SystemExit(0)

updated = {kind: [] for kind in KINDS}
audit_rows = []

with client.start_session() as session:

    def _apply(active_session):
        now = get_ist_now_isoformat()
        for kind, resource_type in KINDS.items():
            coll = db[kind]
            for item in plan[kind]:
                key_filter = {"id": item["key"]} if kind != "customer_debits" else {"_id": item["key"]}
                # Only touch rows that are STILL unstamped: a row someone else
                # stamped meanwhile keeps their answer.
                result = coll.update_one(
                    {**key_filter, **MISSING_OR_NULL},
                    {"$set": {"firm_id": item["firm_id"]}},
                    session=active_session,
                )
                if result.modified_count != 1:
                    continue
                updated[kind].append(item["label"])
                entry = {
                    "id": f"firm_backfill:{kind}:{item['label']}",
                    "timestamp": now,
                    "action": "firm_backfill",
                    "resource_type": resource_type,
                    "resource_id": item["label"],
                    "user_id": None,
                    "username": "system",
                    "user_role": None,
                    "details": {
                        "firm_id": item["firm_id"],
                        "why": item["why"],
                        "source": "operator backfill script (navrang firm isolation)",
                    },
                    "ip_address": None,
                    "firm_id": item["firm_id"],
                }
                db.audit_logs.insert_one(entry, session=active_session)
                audit_rows.append(entry["id"])

    session.with_transaction(_apply)

print("\n=== applied ===")
for kind in KINDS:
    print(f"  {kind} stamped: {len(updated[kind])}")
print(f"  audit rows written: {len(audit_rows)}")
print("SNAPSHOT_JSON " + json.dumps(updated))
