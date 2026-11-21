"""Clear 5 stale cached issue_date mismatches left after round-3 fix.

After fix_huid_dates_round3.py --apply, 5 huid_verifications docs still
carry an issue_date mismatch whose "local" value no longer matches ANY
live record: the stock piece now equals BIS. These are stale cache rows
(computed at check time against a since-changed local value). For each,
recompute compare_with_local against the live stock piece (only holder)
and store the result. Audited. DRY RUN unless --apply.
"""
import asyncio
import sys

sys.path.insert(0, "/app")

from app import database
from app.services.bis_huid_service import compare_with_local
from app.utils.audit import create_audit_log

APPLY = "--apply" in sys.argv
USER = {"username": "vrajanandpara", "role": "admin"}
CODES = ["A6PNGE", "LANH4P", "LYI3NH", "T215GK", "W6PFSP"]


async def main():
    await database.connect_to_mongodb()
    db = database.db
    for c in CODES:
        v = await db.huid_verifications.find_one({"huid": c})
        holders = [s async for s in db.stock_items.find({"huids.huid": c})]
        led = await db.huid_entries.find_one({"huid": c, "deleted_at": None})
        if len(holders) != 1 or led:
            print(f"{c}: ambiguous holders ({len(holders)} stock, ledger={bool(led)}); SKIP")
            continue
        piece = next(p for p in holders[0]["huids"] if p.get("huid") == c)
        fresh = compare_with_local(v.get("bis") or {}, piece)
        print(f"{c}: tag {holders[0].get('tag_number')} stored={v.get('mismatches')} -> fresh={fresh}")
        if APPLY and fresh != (v.get("mismatches") or []):
            await db.huid_verifications.update_one({"huid": c}, {"$set": {"mismatches": fresh}})
            await create_audit_log(
                action="huid_mismatch_cache_refresh", resource_type="huid_verification",
                resource_id=c, user=USER,
                details={"reason": "Stale issue_date mismatch after owner-approved bulk date fix 2026-11-21",
                         "tag": holders[0].get("tag_number"), "before": v.get("mismatches"), "after": fresh},
            )
    print("APPLIED" if APPLY else "DRY RUN (nothing written)")


asyncio.run(main())