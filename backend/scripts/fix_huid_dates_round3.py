"""Round-3 fix: correct stock-piece issue_date typos to BIS values.

Owner approved 2026-11-21 ("UPDATE 60 TYPOS AS PER BIS").
Scope (from read-only audit): 57 stock huids[] slots whose recorded
issue_date differs from the BIS hallmark_date. NO other field, NO other
collection except:
  - stock_items.huids[i].issue_date  (+ bis_july2026 recomputed from the
    corrected date, per the model rule issue_date >= 2026-07-01)
  - huid_verifications.mismatches    (re-evaluated so amber badges clear)
  - audit_logs                       (one entry per changed tag)

Default is DRY RUN. Pass --apply to write. Every change prints old -> new.
"""
import asyncio
import json
import re
import sys

sys.path.insert(0, "/app")

from app import database
from app.services.bis_huid_service import normalize_huid, _parse_date
from app.utils.audit import create_audit_log

APPLY = "--apply" in sys.argv
CUTOFF = "2026-07-01"
USER = {"username": "vrajanandpara", "role": "admin"}


async def main():
    await database.connect_to_mongodb()
    db = database.db
    changed_tags = 0
    changed_slots = 0
    july_flips = []
    async for s in db.stock_items.find({}):
        pieces = s.get("huids") or []
        edits = []
        for i, p in enumerate(pieces):
            c = normalize_huid(p.get("huid"))
            if not c:
                continue
            v = await db.huid_verifications.find_one({"huid": c})
            if not v or not v.get("found"):
                continue
            b = v.get("bis") or {}
            ld, bd = _parse_date(p.get("issue_date")), _parse_date(b.get("hallmark_date"))
            if not (ld and bd and ld != bd):
                continue
            new_july = bd >= CUTOFF
            edits.append((i, c, ld, bd, bool(p.get("bis_july2026")), new_july))
        if not edits:
            continue
        changed_tags += 1
        changed_slots += len(edits)
        new_pieces = [dict(p) for p in pieces]
        for i, c, ld, bd, old_july, new_july in edits:
            print(f"tag {s.get('tag_number')} slot {i} {c}: issue_date {ld} -> {bd}"
                  + (f" | bis_july2026 {old_july} -> {new_july}" if old_july != new_july else ""))
            new_pieces[i]["issue_date"] = bd
            new_pieces[i]["bis_july2026"] = new_july
            if old_july != new_july:
                july_flips.append({"tag": s.get("tag_number"), "huid": c, "from": old_july, "to": new_july})
            # Surgically clear only the issue_date mismatch we just fixed;
            # keep weight/purity/centre rows exactly as stored (a code can be
            # shared by two tags, so a full recompute could clobber the other).
            stored = v.get("mismatches") or []
            fresh = [m for m in stored if not (m.get("field") == "issue_date" and m.get("local") == ld)]
            if APPLY and fresh != stored:
                await db.huid_verifications.update_one({"huid": c}, {"$set": {"mismatches": fresh}})
        if APPLY:
            await db.stock_items.update_one(
                {"tag_number": s.get("tag_number")},
                {"$set": {"huids": new_pieces}},
            )
            await create_audit_log(
                action="huid_issue_date_bulk_correct",
                resource_type="stock_item",
                resource_id=str(s.get("tag_number")),
                user=USER,
                details={"reason": "Owner-approved BIS date correction 2026-11-21",
                         "edits": [{"slot": i, "huid": c, "old": ld, "new": bd} for i, c, ld, bd, _, _ in edits]},
            )
    print(f"{'APPLIED' if APPLY else 'DRY RUN'}: {changed_slots} slots on {changed_tags} tags; bis_july2026 flips: {json.dumps(july_flips)}")
    if not APPLY:
        print("Nothing written. Re-run with --apply after backup.")


asyncio.run(main())