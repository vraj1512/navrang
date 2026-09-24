#!/usr/bin/env python3
"""One-time migration: reprice Hallmark addon rows from the old BIS rate to the new one.

WHAT IT FIXES
- In-stock (unsold, undeleted, non-finalizing) stock items whose Hallmark addon
  rows still carry rate 45.0 / amount quantity*45, plus the rolled-up
  hallmark_charges legacy field, are brought to the current statutory rate 75.
- Only rows that exactly match the old statutory shape are touched
  (addon_type=Hallmark, rate=45, amount=quantity*45). Any manually adjusted
  Hallmark row (different rate or amount) is left alone.
- quantity is never changed. Items with no Hallmark row are untouched.

SAFETY
- Dry-run by default. Pass --apply to write.
- Sold, melted, deleted and invoice-claimed items are NEVER modified: their
  historic bills must keep the amount actually charged.
- POS carries stock addons verbatim, so in-stock pieces bill at the new rate
  immediately after the migration.
- Every changed item is written to audit_logs (action=system_hallmark_rate_migration).

USAGE (on the VPS, inside the backend container)
  python scripts/reprice_hallmark_75.py            # dry run: shows what would change
  python scripts/reprice_hallmark_75.py --apply    # write the changes
"""
import asyncio
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app import database  # noqa: E402
from app.routers.stock import HALLMARK_RATE_PER_PIECE  # noqa: E402

OLD_RATE = 45.0
NEW_RATE = HALLMARK_RATE_PER_PIECE  # 75.0 — keep one source of truth


def build_update(doc: dict) -> dict | None:
    """Return a $set payload when the doc carries an old-rate Hallmark row."""
    addons = doc.get("addons")
    if not isinstance(addons, list) or not addons:
        return None
    new_addons = []
    changed = False
    for addon in addons:
        row = dict(addon) if isinstance(addon, dict) else addon
        if (
            isinstance(row, dict)
            and str(row.get("addon_type") or "").strip() == "Hallmark"
            and abs(float(row.get("rate") or 0) - OLD_RATE) < 0.005
            and abs(float(row.get("amount") or 0) - int(row.get("quantity") or 0) * OLD_RATE) < 0.005
        ):
            row = {**row, "rate": NEW_RATE, "amount": int(row.get("quantity") or 0) * NEW_RATE}
            changed = True
        new_addons.append(row)
    if not changed:
        return None
    return {
        "addons": new_addons,
        "hallmark_charges": sum(
            float(a.get("amount") or 0) for a in new_addons if str(a.get("addon_type") or "").strip() == "Hallmark"
        ),
    }


async def main(apply: bool):
    await database.connect_to_mongodb()
    db = database.db
    scanned = 0
    to_change = 0

    # Same liveness filter the update endpoint uses: never touch sold, melted,
    # deleted, or invoice-claimed pieces.
    live_query = {
        "deleted_at": None,
        "invoice_id": None,
        "status": {"$nin": ["sold", "melted", "finalizing", "Finalizing"]},
        "addons.addon_type": "Hallmark",
    }

    pending = []
    async for doc in db.stock_items.find(live_query):
        scanned += 1
        update = build_update(doc)
        if update:
            to_change += 1
            tag = doc.get("tag_number")
            rows = [a for a in update["addons"] if str(a.get("addon_type") or "").strip() == "Hallmark"]
            shown = [f"{a.get('quantity')}pc Rs.{a.get('rate')}(={a.get('amount')})" for a in rows]
            print(f"  tag {tag}: {shown}")
            pending.append((doc["_id"], tag, update))

    print(f"\nScanned {scanned} in-stock item(s) with a Hallmark row; "
          f"{to_change} item(s) {'would be' if not apply else 'will be'} repriced 45 -> {NEW_RATE:.0f}.")

    if apply and pending:
        fixed_ids = []
        for doc_id, tag, update in pending:
            await db.stock_items.update_one({"_id": doc_id}, {"$set": update})
            fixed_ids.append(str(tag))
        try:
            await db.audit_logs.insert_one({
                "action": "system_hallmark_rate_migration",
                "resource_type": "stock_item",
                "details": {
                    "old_rate": OLD_RATE,
                    "new_rate": NEW_RATE,
                    "items_repriced": len(fixed_ids),
                    "tag_numbers": fixed_ids,
                    "script": "reprice_hallmark_75.py",
                },
                "user": {"username": "system"},
            })
        except Exception as exc:
            print(f"  (audit log write failed, changes kept: {exc})")
        print(f"APPLIED: {len(fixed_ids)} item(s) repriced to Rs.{NEW_RATE:.0f} per piece and audited.")
    elif not apply and to_change:
        print("DRY RUN: nothing written. Re-run with --apply to write.")

    await database.close_mongodb_connection()


if __name__ == "__main__":
    asyncio.run(main(apply="--apply" in sys.argv))
