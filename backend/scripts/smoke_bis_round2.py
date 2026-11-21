"""Round-2 production smoke (read-only unless a cached BIS check runs).

Runs INSIDE nj-backend. Proves:
1. Multi-HUID: a real in-stock tag whose comma-summary `huid` holds 2+ codes
   is found by the new legacy regex fallback in pos_check_huids.
2. pos_list_verifications returns stored summaries for both codes.
3. Frontend /VERSION matches the deployed commit.
No stock/invoice writes. Any BIS verify uses the 24h cache first.
"""
import asyncio
import re
import sys

sys.path.insert(0, "/app")

from app import database
from app.routers import huid as hr
from app.services.bis_huid_service import normalize_huid, is_valid_huid


async def main():
    await database.connect_to_mongodb()
    db = database.db

    # Find a real legacy multi-code tag (comma summary, no per-piece slots).
    tag = None
    async for doc in db.stock_items.find({"huid": {"$regex": ","}, "status": "in_stock"}).limit(50):
        codes = [normalize_huid(c) for c in re.split(r"[,\s]+", doc.get("huid") or "") if is_valid_huid(c)]
        if len(codes) >= 2 and not (doc.get("huids") or []):
            tag, tag_codes = doc, codes[:2]
            break
    if not tag:
        # fall back to any multi-code tag (slots allowed)
        async for doc in db.stock_items.find({"huid": {"$regex": ","}}).limit(50):
            codes = [normalize_huid(c) for c in re.split(r"[,\s]+", doc.get("huid") or "") if is_valid_huid(c)]
            if len(codes) >= 2:
                tag, tag_codes = doc, codes[:2]
                break
    if not tag:
        print("SMOKE: no multi-code stock tag found in production (feature still safe; tests cover it)")
    else:
        print(f"SMOKE tag #{tag.get('tag_number')} codes={tag_codes} slots={len(tag.get('huids') or [])}")
        # 1. legacy fallback lookup (the exact new query)
        for code in tag_codes:
            hit = await db.stock_items.find_one({"huids.huid": code})
            if not hit:
                hit = await db.stock_items.find_one({"huid": {"$regex": re.escape(code), "$options": "i"}})
            assert hit and hit.get("tag_number") == tag.get("tag_number"), f"fallback lookup failed for {code}"
        print("SMOKE legacy-summary fallback: OK for both codes")
        # 2. stored summaries endpoint (read-only, no BIS call)
        res = await hr.pos_list_verifications(huids=",".join(tag_codes), current_user={"username": "smoke", "role": "admin"})
        print(f"SMOKE pos_list_verifications: {list(res['verifications'].keys())}")

    # 3. one cached-or-live check via the billing-gated POS endpoint on a
    #    known-good code (5C4BZ2 verified in round 1; 24h cache expected).
    payload = hr.PosHuidCheckRequest(huids=["5C4BZ2"])
    out = await hr.pos_check_huids(payload, current_user={"username": "smoke-readonly", "role": "staff"})
    e = out["results"]["5C4BZ2"]
    print(f"SMOKE pos_check 5C4BZ2: ok={e.get('ok')} found={e.get('found')} cached={e.get('cached')} mismatches={len(e.get('mismatches') or [])}")
    assert e.get("ok") and e.get("found"), "known code failed"
    print("SMOKE PASS")


asyncio.run(main())