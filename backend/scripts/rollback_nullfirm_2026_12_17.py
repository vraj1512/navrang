"""Undo apply_nullfirm_backfill.py exactly.

Usage:
    python rollback_nullfirm_backfill.py snapshot.json          # dry run
    APPLY=1 python rollback_nullfirm_backfill.py snapshot.json  # revert

snapshot.json is the SNAPSHOT_JSON object printed by the backfill:
    {"settlements": [...ids...], "jewellery_entries": [...], "customer_debits": [...]}

For each listed document it:
  * $unset firm_id, but only if firm_id is still the stamped value we wrote
    (a row that someone later changed to something else is left alone)
  * deletes the matching audit_logs row id "firm_backfill:{kind}:{id}"
"""
import json
import os
import sys
from collections import Counter

from bson import ObjectId
from pymongo import MongoClient

APPLY = os.environ.get("APPLY") == "1"
KINDS = {"settlements": "settlement", "jewellery_entries": "jewellery_entry", "customer_debits": "customer_debit"}

client = MongoClient(os.environ["MONGO_URL"])
db = client[os.environ["DB_NAME"]]

snapshot = json.load(open(sys.argv[1]))
stats = Counter()

def _revert(session):
    for kind, ids in snapshot.items():
        assert kind in KINDS, f"unexpected kind in snapshot: {kind}"
        for label in ids:
            if label.startswith("_id:"):
                key_filter = {"_id": ObjectId(label[4:])}
            elif kind == "customer_debits":
                key_filter = {"id": label}
            else:
                key_filter = {"id": label}
            res = db[kind].update_one(
                {**key_filter, "firm_id": "NJ"},
                {"$unset": {"firm_id": ""}},
                session=session,
            )
            stats[f"{kind} unset" if res.modified_count else f"{kind} skipped (firm changed or missing)"] += 1
            deleted = db.audit_logs.delete_one(
                {"id": f"firm_backfill:{kind}:{label}"}, session=session
            )
            stats["audit rows deleted" if deleted.deleted_count else "audit rows already gone"] += 1

if APPLY:
    with client.start_session() as session:
        session.with_transaction(_revert)
    print("=== reverted ===")
else:
    for kind, ids in snapshot.items():
        stats[f"{kind} would unset"] = len(ids)
    print("=== DRY RUN (set APPLY=1 to revert) ===")
for k in sorted(stats):
    print(f"  {k}: {stats[k]}")
