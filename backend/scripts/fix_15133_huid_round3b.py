"""Round-3b owner corrections (2026-11-21, second message):

1) Tag 15133's real stamped HUID is K45AW4, NOT GCBQFK (owner read the
   piece). Replace the code, verify K45AW4 against live BIS, fill the
   piece's issue_date/weight comparison from BIS, keep weight_grams as
   recorded unless owner says otherwise. GCBQFK stays only on 15132.
2) Ledger entry 5C4BZ2 (from deleted TEST tag 14001): the CODE is real,
   it belongs to some other product. Reword the note accordingly.

Writes: stock_items 15133 (huids + summary + notes append),
huid_entries 5C4BZ2 (notes), huid_verifications K45AW4 (via production
verify path), audit_logs. DRY RUN unless --apply.
"""
import asyncio
import json
import sys

sys.path.insert(0, "/app")

from app import database
from app.routers.huid import _verify_and_store
from app.services.bis_huid_service import normalize_huid, compare_with_local
from app.utils.audit import create_audit_log

APPLY = "--apply" in sys.argv
USER = {"username": "vrajanandpara", "role": "admin"}
OLD, NEW = "GCBQFK", "K45AW4"


async def main():
    await database.connect_to_mongodb()
    db = database.db

    # Safety: NEW must not already be used anywhere.
    for coll, q in [("stock_items", {"huids.huid": NEW}),
                    ("huid_entries", {"huid": NEW, "deleted_at": None}),
                    ("invoices", {"items.huid": {"$regex": NEW, "$options": "i"}, "deleted_at": None})]:
        n = await db[coll].count_documents(q)
        if n:
            print(f"ABORT: {NEW} already present in {coll} ({n}); resolve manually")
            return

    s = await db.stock_items.find_one({"tag_number": 15133})
    piece = dict(s["huids"][0])
    assert normalize_huid(piece.get("huid")) == OLD, "15133 slot changed since audit; abort"

    # Live BIS check of the corrected code (production path, cached+audited).
    v = await _verify_and_store(NEW, USER, local=piece)
    bis = v.get("bis") or {}
    print(f"BIS {NEW}: found={v.get('found')} product={bis.get('product')} "
          f"weight={bis.get('weight_grams')} date={bis.get('hallmark_date')} status={bis.get('bis_status')}")

    new_piece = dict(piece)
    new_piece["huid"] = NEW
    if v.get("found"):
        if bis.get("hallmark_date"):
            new_piece["issue_date"] = bis["hallmark_date"]
        new_piece["bis_july2026"] = str(bis.get("hallmark_date") or "") >= "2026-07-01"
        if bis.get("centre") and bis["centre"] != "OTHER":
            new_piece["centre"] = bis["centre"]
    mismatches = compare_with_local(bis, new_piece) if v.get("found") else []
    note = ("[HUID-FIX 2026-11-21] Code corrected GCBQFK -> K45AW4 per owner's "
            "physical stamp check; GCBQFK belongs to the butti in set 15132. "
            "BIS does not recognise K45AW4 yet (checked 2026-11-21); lookalikes "
            "K4SAW4 / X45AW4 exist but are Earings, not a pendal. Re-read the "
            "stamp or wait for BIS to sync if recently hallmarked.")
    new_notes = ((s.get("notes") or "") + "\n" + note).strip()
    print(f"15133 slot: {json.dumps(piece)} -> {json.dumps(new_piece)}")
    print(f"mismatches vs BIS: {json.dumps(mismatches)}")

    e = await db.huid_entries.find_one({"huid": "5C4BZ2", "deleted_at": None})
    new_ledger_note = ("Entered while testing deleted test tag 14001; the code itself is REAL "
                       "and belongs to another product (BIS: Set + Earring, 22K916, 2024-12-16). "
                       "Find its real piece before assigning; do not treat as test stock.")
    print(f"ledger 5C4BZ2 note -> {new_ledger_note}")

    if APPLY:
        await db.stock_items.update_one(
            {"tag_number": 15133},
            {"$set": {"huids": [new_piece], "huid": NEW, "notes": new_notes}},
        )
        await db.huid_verifications.update_one({"huid": NEW}, {"$set": {"mismatches": mismatches}})
        await create_audit_log(
            action="huid_code_corrected", resource_type="stock_item", resource_id="15133",
            user=USER, details={"old": OLD, "new": NEW, "before": piece, "after": new_piece,
                                "reason": "Owner physical stamp check 2026-11-21: piece is K45AW4"},
        )
        if e:
            await db.huid_entries.update_one({"id": e["id"]}, {"$set": {"notes": new_ledger_note}})
            await create_audit_log(
                action="huid_ledger_note_corrected", resource_type="huid_entry", resource_id=e["id"],
                user=USER, details={"huid": "5C4BZ2",
                                    "reason": "Owner: code is real, belongs to another product; only the tag was test"},
            )
        # Recompute GCBQFK mismatches against its sole remaining holder (15132).
        g = await db.huid_verifications.find_one({"huid": OLD})
        s2 = await db.stock_items.find_one({"tag_number": 15132})
        gp = next(p for p in s2["huids"] if normalize_huid(p.get("huid")) == OLD)
        gm = compare_with_local(g.get("bis") or {}, gp)
        if gm != (g.get("mismatches") or []):
            await db.huid_verifications.update_one({"huid": OLD}, {"$set": {"mismatches": gm}})
        print(f"GCBQFK mismatches now: {json.dumps(gm)}")
    print("APPLIED" if APPLY else "DRY RUN (only the BIS verification cache was written by the check)")


asyncio.run(main())