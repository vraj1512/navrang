"""Round-3: annotate stock pieces whose HUID was borrowed onto a bill.

Evidence: audit_huid_round3.py section A (17 finalized-bill lines, 15 codes,
15 in-stock tags). The physical piece in stock keeps its real stamped code,
but that code is now printed on a customer's invoice. Before the piece is
sold it should be re-hallmarked with a fresh HUID (or the owner resolves the
bill), otherwise POS will warn "already sold" for its own code.

Writes ONLY:
  - stock_items.notes  (APPEND one dated line, never overwrite)
  - audit_logs         (one entry per tag)
No status change, no HUID removal, no invoice edits.

Default DRY RUN; --apply to write. Idempotent: skips tags already annotated.
"""
import asyncio
import sys
from datetime import datetime, timezone, timedelta

sys.path.insert(0, "/app")

from app import database
from app.utils.audit import create_audit_log

APPLY = "--apply" in sys.argv
USER = {"username": "vrajanandpara", "role": "admin"}
IST = timezone(timedelta(hours=5, minutes=30))
TODAY = datetime.now(IST).strftime("%Y-%m-%d")
MARK = "HUID-SWAP 2026-11-21"

# (tag, code, invoice, invoice date) from the read-only audit, section A.
SWAPS = [
    (14545, "8HG3MP", "NJ/1/INV/0002", "2026-04-01"),
    (14029, "W32G5L", "NJ/1/INV/0032", "2026-05-31"),
    (15047, "WBSJ1Q", "NJ/1/INV/0031", "2026-05-23"),
    (14387, "ARVJMN", "NJ/1/INV/0030", "2026-05-20"),
    (14472, "CD79CJ", "NJ/1/INV/0068", "2026-06-22"),
    (14343, "FD5BG9", "NJ/1/INV/0075", "2026-06-26"),
    (14505, "8Q96BW", "NJ/1/INV/0099", "2026-09-21"),
    (14567, "5RBQ9T", "NJ/1/INV/0106", "2026-10-19"),
    (14567, "WQ3PSK", "NJ/1/INV/0106", "2026-10-19"),
    (15062, "2P1VRB", "NJ/1/INV/0139", "2026-11-02"),
    (14653, "6GHEGE", "NJ/1/INV/0119", "2026-11-02"),
    (14653, "D4IUTT", "NJ/1/INV/0119", "2026-11-02"),
    (15054, "QBIKPW", "NJ/1/INV/0142", "2026-11-02"),
    (15162, "GB5MYS", "NJ/1/INV/0147", "2026-11-03"),
    (15113, "C3P3SK", "NJ/1/INV/0154", "2026-11-17"),
    (14391, "EUVL8J", "NJ/1/INV/0158", "2026-11-17"),
    (15077, "97R58H", "NJ/1/INV/0178", "2026-11-19"),
]


async def main():
    await database.connect_to_mongodb()
    db = database.db
    by_tag = {}
    for tag, code, inv, date in SWAPS:
        by_tag.setdefault(tag, []).append((code, inv, date))
    touched = 0
    for tag, rows in sorted(by_tag.items()):
        s = await db.stock_items.find_one({"tag_number": tag})
        if not s:
            print(f"tag {tag}: NOT FOUND, skipped")
            continue
        notes = str(s.get("notes") or "")
        if MARK in notes:
            print(f"tag {tag}: already annotated, skipped")
            continue
        codes = ", ".join(sorted({c for c, _, _ in rows}))
        invs = ", ".join(sorted({f"{i} ({d})" for _, i, d in rows}))
        line = (f"[{MARK}] Code(s) {codes} borrowed onto bill {invs} for an "
                f"unhallmarked piece sold urgently. This piece needs a NEW HUID "
                f"(re-hallmark) before it is sold; do not bill it on {codes}.")
        new_notes = (notes + "\n" + line).strip() if notes else line
        print(f"tag {tag} ({s.get('item_name')}, {s.get('status')}): +note -> {line}")
        touched += 1
        if APPLY:
            await db.stock_items.update_one({"tag_number": tag}, {"$set": {"notes": new_notes}})
            await create_audit_log(
                action="huid_swap_annotated",
                resource_type="stock_item",
                resource_id=str(tag),
                user=USER,
                details={"codes": codes, "invoices": invs,
                         "reason": "Owner reported borrowed HUIDs on urgent bills; piece needs fresh hallmarking"},
            )
    print(f"{'APPLIED' if APPLY else 'DRY RUN'}: {touched} tags annotated.")


asyncio.run(main())