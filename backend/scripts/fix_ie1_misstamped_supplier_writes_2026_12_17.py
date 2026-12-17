"""
Repair IE1-mis-stamped supplier-side writes (2026-12-17). Reversible, idempotent.

Cause: the IE1 session is the owner-wide view (firm_scope_filter includes NJ),
so NJ suppliers get settled / receive gold from it. The create endpoints stamped
the session firm onto the row AND settlement vouchers were numbered NJ/...
regardless of firm. Result: NJ-book records stored with firm_id="IE1" and
hidden from the NJ ledger. Astmangal Chains NJ/151226/004 (15 g rate cut) is
one of them.

FIX A: settlements with firm_id="IE1" and voucher_number starting "NJ/" -> "NJ".
       10 documents, all NJ-voucher, all NJ-book suppliers (no IE1 jewellery
       entries, no other IE1 activity).
FIX B: pending_approvals still pending with firm_id/data.firm_id="IE1" for the
       same mis-stamped supplier-side writes. Approving them as-is would create
       another hidden row, so they are corrected in place:
         * settlement approvals whose voucher is NJ/...
         * jewellery_entry approvals for a supplier with no IE1 footprint
       (Genuine IE1 suppliers - those with IE1 jewellery entries - are skipped.)

SAFETY:
  * DRY RUN by default. Pass --apply (and SCRUB_CONFIRM=YES) to write.
  * Every affected document is dumped to a timestamped JSON backup under
    /app/backups before the first write.
  * Each write is a single $set on one _id; no recompute, no repricing.
  * Ledger caches are invalidated afterwards (ledger:*, ledger:supplier:{id}).

Usage (inside nj-backend):
    python scripts/fix_ie1_misstamped_supplier_writes_2026_12_17.py
    SCRUB_CONFIRM=YES python scripts/fix_ie1_misstamped_supplier_writes_2026_12_17.py --apply
"""
import argparse
import asyncio
import json
import os
import sys
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

BACKUP_DIR = "/app/backups"


async def has_ie1_footprint(db, supplier_ids) -> bool:
    """True when the supplier really trades in IE1 (so IE1 writes are correct)."""
    ids = [s for s in supplier_ids if s]
    if not ids:
        return False
    if await db.jewellery_entries.find_one(
        {"firm_id": "IE1", "items.supplier_id": {"$in": ids}}, {"_id": 1}
    ):
        return True
    if await db.settlements.find_one(
        {"firm_id": "IE1", "supplier_id": {"$in": ids}}, {"_id": 1}
    ):
        return True
    return False


async def collect_settlements(db):
    """FIX A: NJ-prefixed vouchers stamped IE1."""
    plans = []
    cursor = db.settlements.find(
        {"firm_id": "IE1", "voucher_number": {"$regex": "^NJ/"}}
    )
    async for doc in cursor:
        plans.append({
            "collection": "settlements",
            "id": doc["_id"],
            "label": f"{doc.get('voucher_number')} | {doc.get('supplier_name')}",
            "set": {"firm_id": "NJ"},
            "supplier_id": doc.get("supplier_id"),
            "before": doc,
        })
    return plans


async def collect_pending(db):
    """FIX B: pending approvals that would materialize a hidden NJ-book row."""
    plans = []
    cursor = db.pending_approvals.find({"status": "pending", "firm_id": "IE1"})
    async for doc in cursor:
        data = doc.get("data") or {}
        kind = doc.get("type")
        if kind == "settlement":
            voucher = str(data.get("voucher_number") or "")
            if not voucher.startswith("NJ/"):
                continue  # genuine IE1 voucher; leave alone
            label = f"settlement {voucher} | {data.get('supplier_name')}"
            set_body = {"firm_id": "NJ", "data.firm_id": "NJ"}
            supplier_id = data.get("supplier_id")
        elif kind == "jewellery_entry":
            supplier_ids = [i.get("supplier_id") for i in (data.get("items") or [])]
            names = [i.get("supplier_name") for i in (data.get("items") or [])]
            if await has_ie1_footprint(db, supplier_ids):
                print(f"  SKIP jewellery approval {doc.get('id')} {names}: genuine IE1 supplier")
                continue
            label = f"jewellery_entry | {names}"
            set_body = {"firm_id": "NJ", "data.firm_id": "NJ"}
            supplier_id = supplier_ids[0] if supplier_ids else None
        else:
            continue
        plans.append({
            "collection": "pending_approvals",
            "id": doc["_id"],
            "label": label,
            "set": set_body,
            "supplier_id": supplier_id,
            "before": doc,
        })
    return plans


async def run(apply: bool) -> int:
    from app import database

    await database.connect_to_mongodb()
    try:
        plans = await collect_settlements(database.db) + await collect_pending(database.db)

        print(f"=== IE1 mis-stamped supplier writes: {len(plans)} write(s) planned ===")
        for plan in plans:
            changes = ", ".join(f"{k}: IE1 -> NJ" for k in plan["set"])
            print(f"  [{plan['collection']}] {plan['label']}")
            print(f"      {changes}")

        if not apply:
            print("\nDRY RUN: nothing written. Re-run with --apply + SCRUB_CONFIRM=YES.")
            return 0
        if not plans:
            print("\nNothing to do.")
            return 0

        ts = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
        os.makedirs(BACKUP_DIR, exist_ok=True)
        backup_path = f"{BACKUP_DIR}/ie1_misstamped_writes_{ts}.json"
        with open(backup_path, "w") as fh:
            json.dump(plans, fh, default=str, indent=1)
        print(f"\nBackup of {len(plans)} pre-change document(s) -> {backup_path}")

        written = 0
        supplier_ids = set()
        for plan in plans:
            coll = database.db[plan["collection"]]
            res = await coll.update_one({"_id": plan["id"]}, {"$set": plan["set"]})
            written += res.modified_count
            if plan["supplier_id"]:
                supplier_ids.add(plan["supplier_id"])
            print(f"  WROTE [{plan['collection']}] {plan['label']} (modified={res.modified_count})")

        # Cached ledger views would keep serving the pre-fix numbers.
        try:
            from app.services.cache_service import connect_redis, invalidate_cache

            await connect_redis()
            await invalidate_cache("ledger:*")
            for supplier_id in supplier_ids:
                await invalidate_cache(f"ledger:supplier:{supplier_id}")
            print(f"  CACHE: invalidated ledger:* and {len(supplier_ids)} supplier ledger key(s)")
        except Exception as err:  # cache is best-effort; the data fix already committed
            print(f"  CACHE: invalidation skipped ({err})")

        print("\n=== VERIFY ===")
        left_a = await database.db.settlements.count_documents(
            {"firm_id": "IE1", "voucher_number": {"$regex": "^NJ/"}}
        )
        left_b = len(await collect_pending(database.db))
        print(f"  IE1-stamped NJ-voucher settlements remaining: {left_a}")
        print(f"  pending IE1 mis-stamped approvals remaining: {left_b}")
        print(f"\nAPPLIED: {written} document(s) modified. Backup: {backup_path}")
        return 0
    finally:
        await database.close_mongodb_connection()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    if args.apply and os.environ.get("SCRUB_CONFIRM") != "YES":
        print("Refusing to apply without SCRUB_CONFIRM=YES in the environment.")
        return 2
    return asyncio.run(run(apply=args.apply))


if __name__ == "__main__":
    raise SystemExit(main())
