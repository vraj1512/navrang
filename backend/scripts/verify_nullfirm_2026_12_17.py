"""Read-only post-apply verification: nothing null left, audit rows present, totals unchanged."""
import os
from collections import Counter
from pymongo import MongoClient

db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
NULLQ = {"$or": [{"firm_id": None}, {"firm_id": {"$exists": False}}]}

for kind in ("settlements", "jewellery_entries", "customer_debits"):
    total = db[kind].count_documents({})
    nulls = db[kind].count_documents(NULLQ)
    spread = Counter((d.get("firm_id") or "NULL") for d in db[kind].find({}, {"firm_id": 1}))
    print(f"{kind}: total={total} null={nulls} spread={dict(spread)}")

print("firm_backfill audit rows:", db.audit_logs.count_documents({"action": "firm_backfill"}), Counter(
    (a.get("firm_id") or "NULL") for a in db.audit_logs.find({"action": "firm_backfill"}, {"firm_id": 1})
))
print("firm_backfill why spread:", Counter(
    (a.get("details") or {}).get("why") for a in db.audit_logs.find({"action": "firm_backfill"}, {"details": 1})
))
# money sanity: totals of settlements must be unchanged by a firm_id stamp
agg = list(db.settlements.aggregate([{"$group": {"_id": "$firm_id", "n": {"$sum": 1}, "total": {"$sum": "$amount"}}}]))
print("settlement amount totals by firm:", [(str(a["_id"]), a["n"], round(a["total"] or 0, 2)) for a in agg])
