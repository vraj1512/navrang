"""Round-3: annotate the leftover TEST-product ledger entry.

Owner 2026-11-21: "tag 14001 IS NOT A PRODUCT IT WAS TEST PRODUCT".
Tag 14001 is already deleted from stock (min live tag 14005, zero invoices).
Its HUID 5C4BZ2 still sits in the HUID Manager ledger (huid_entries).
This appends a TEST note to that one ledger entry + audit log. No deletion.
Idempotent. DRY RUN unless --apply.
"""
import asyncio
import sys

sys.path.insert(0, "/app")

from app import database
from app.utils.audit import create_audit_log

APPLY = "--apply" in sys.argv
USER = {"username": "vrajanandpara", "role": "admin"}
NOTE = "TEST entry from deleted test tag 14001 (not a real product). Kept for reference; do not assign to stock."


async def main():
    await database.connect_to_mongodb()
    e = await database.db.huid_entries.find_one({"huid": "5C4BZ2", "deleted_at": None})
    if not e:
        print("ledger entry 5C4BZ2 not found; nothing to do")
        return
    notes = str(e.get("notes") or "")
    if "TEST entry" in notes:
        print("already annotated; skipped")
        return
    new_notes = (notes + " " + NOTE).strip()
    print(f"ledger 5C4BZ2 ({e.get('id')}): notes -> {new_notes}")
    if APPLY:
        await database.db.huid_entries.update_one({"id": e["id"]}, {"$set": {"notes": new_notes}})
        await create_audit_log(
            action="huid_ledger_test_annotated", resource_type="huid_entry",
            resource_id=e["id"], user=USER,
            details={"huid": "5C4BZ2", "reason": "Owner: tag 14001 was a test product, not real stock"},
        )
    print("APPLIED" if APPLY else "DRY RUN (nothing written)")


asyncio.run(main())