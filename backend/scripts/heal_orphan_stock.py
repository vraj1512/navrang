#!/usr/bin/env python3
"""Issue 3 one-time heal: release the orphaned sold stock tag(s).

An orphan = a stock item marked status="sold" pointing (via invoice_id) at an
invoice that does not exist anywhere (deleted by IE1 clear, crash between the
two old non-transactional writes, etc.).

WHAT IT DOES
- Finds every sold stock item whose invoice_id matches no invoice document
  (invoices are SOFT-deleted: deleted_at set — a soft-deleted invoice still
  "exists", so only truly-missing invoices count as orphans).
- Releases each orphan back to shelf: status="in_stock", sold_at and invoice_id
  removed. REVERSIBLE: the previous values are preserved on the tag itself
  (orphan_released_from / orphan_released_at) and in audit_logs.
- Prints a table first (dry-run default). Pass --apply to write.

NEVER run this without checking its output first — releasing a tag whose
invoice merely has a different id format would wrongly re-shelve sold gold.
"""
import asyncio
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app import database  # noqa: E402


async def main(apply: bool):
    await database.connect_to_mongodb()
    db = database.db

    # Every invoice id that exists, hard or soft-deleted.
    invoice_ids = set()
    invoice_numbers = set()
    async for inv in db.invoices.find({}, {"id": 1, "invoice_number": 1}):
        invoice_ids.add(str(inv.get("id")))
        if inv.get("invoice_number"):
            invoice_numbers.add(str(inv.get("invoice_number")))

    orphans = []
    async for tag in db.stock_items.find({"status": "sold", "invoice_id": {"$ne": None}}):
        ref = str(tag.get("invoice_id"))
        # stock references arrive in TWO dialects: the finalize flow stores the
        # internal id, the admin link-invoice feature stores the human number.
        # A tag is only an orphan if NEITHER matches any invoice.
        if ref and (ref in invoice_ids or ref in invoice_numbers):
            continue
        if ref:
            orphans.append(tag)

    print(f"Scanned stock_items: sold tags pointing at missing invoices -> {len(orphans)}")
    for tag in orphans:
        print(f"  tag {tag.get('id')} ({tag.get('description', '')[:30]!r}) "
              f"firm={tag.get('firm_id', 'N/A')} -> missing invoice {tag.get('invoice_id')} "
              f"(sold_at={tag.get('sold_at')})")

    if not orphans:
        print("Nothing to heal — books are consistent. ✅")
        return

    if not apply:
        print(f"\nDRY RUN: {len(orphans)} tag(s) would be released back to in_stock. "
              "Re-run with --apply to write.")
        return

    from app.utils.audit import create_audit_log
    from app.utils.datetime_utils import get_ist_now_isoformat

    for tag in orphans:
        now = get_ist_now_isoformat()
        result = await db.stock_items.update_one(
            {"id": tag["id"], "status": "sold", "invoice_id": tag.get("invoice_id")},
            {
                "$set": {
                    "status": "in_stock",
                    "last_modified": now,
                    "orphan_released_from": {
                        "invoice_id": tag.get("invoice_id"),
                        "sold_at": tag.get("sold_at"),
                    },
                    "orphan_released_at": now,
                },
                "$unset": {"sold_at": "", "invoice_id": ""},
            },
        )
        if result.modified_count != 1:
            print(f"  ⚠ tag {tag['id']} changed under us — skipped, will re-check next run")
            continue
        await create_audit_log(
            action="orphan_stock_released",
            resource_type="stock_item",
            resource_id=tag["id"],
            user={"username": "system"},
            details={
                "missing_invoice_id": tag.get("invoice_id"),
                "previous_sold_at": tag.get("sold_at"),
                "note": "Tag was marked sold against an invoice that does not exist; "
                        "released back to inventory (Issue 3 heal, reversible via orphan_released_from).",
            },
        )
        print(f"  ✅ released tag {tag['id']} back to in_stock")

    print("Heal complete. Verify in System Ops portal: consistency should now be green.")
    await database.close_mongodb_connection()


if __name__ == "__main__":
    asyncio.run(main(apply="--apply" in sys.argv))
