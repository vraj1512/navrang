"""Round-3 READ-ONLY audit (runs inside nj-backend).

A) Swapped-HUID trace: finalized bills whose item HUIDs belong to pieces
   still sitting in stock (owner borrowed codes for urgent customers).
   These stock pieces need fresh hallmarking; the sold jewels carry a
   code that physically belongs to another piece.
B) Tag 15132 full detail: every piece slot, code, weight, BIS record.
C) The 5 duplicate-code pairs: per-piece weights vs BIS weight.
D) The 12 not-in-BIS codes: tag/barcode, name, status, weight.
E) Tag 14001 (test product) current state + any invoices using it.
F) Preview of the ~60 issue_date corrections (stock pieces + ledger).

NO WRITES. Output is the evidence for the fix script.
"""
import asyncio
import json
import re
import sys

sys.path.insert(0, "/app")

from app import database
from app.services.bis_huid_service import normalize_huid, is_valid_huid, _parse_date

NOT_IN_BIS = ["1CIOH4", "1XPI4L", "6MTFY1", "9HHN96", "AT9L2X", "DEQDGA",
              "DGY96V", "EFS114", "MF3X4F", "PQJQPV", "TIA6IF", "UD8BGP"]
DUP_CODES = ["75SIMV", "Z4B8YL", "NPLCLP", "5YDAFR", "GCBQFK"]


def codes_of(raw):
    return [normalize_huid(c) for c in re.split(r"[,\s]+", str(raw or "")) if is_valid_huid(c)]


async def main():
    await database.connect_to_mongodb()
    db = database.db

    print("=" * 20, "A) SWAPPED-HUID TRACE (billed code still on in-stock piece)")
    # map code -> in-stock tags (slots + legacy summary)
    stock_by_code = {}
    async for s in db.stock_items.find({"status": {"$in": ["in_stock", "reserved", "on_approval", "pending_hallmark", "sent_for_hallmarking"]}}):
        for c in set(codes_of(s.get("huid")) + [normalize_huid(p.get("huid")) for p in (s.get("huids") or []) if is_valid_huid(p.get("huid"))]):
            stock_by_code.setdefault(c, []).append(s)
    swaps = []
    async for inv in db.invoices.find({"status": "Finalized", "deleted_at": None}):
        for it in (inv.get("items") or []):
            for c in codes_of(it.get("huid")):
                holders = stock_by_code.get(c) or []
                for s in holders:
                    # the bill's own tag holding the code is normal only if that
                    # tag is sold; here holders are unsold, so any match is a swap
                    swaps.append({
                        "huid": c,
                        "invoice": inv.get("invoice_number"),
                        "invoice_id": str(inv.get("id") or inv.get("_id")),
                        "date": str(inv.get("created_at"))[:10],
                        "customer": inv.get("customer_name"),
                        "billed_item": it.get("description"),
                        "billed_net_wt": it.get("net_weight"),
                        "billed_barcode": it.get("barcode"),
                        "still_on_tag": s.get("tag_number"),
                        "stock_name": s.get("item_name"),
                        "stock_status": s.get("status"),
                        "stock_net_wt": s.get("net_weight_grams") or s.get("net_weight"),
                    })
    print(json.dumps(swaps, indent=1, default=str))
    print(f"TOTAL swapped-code bill lines: {len(swaps)}")

    print("=" * 20, "B) TAG 15132 DETAIL")
    s = await db.stock_items.find_one({"tag_number": 15132})
    if s:
        print(json.dumps({k: s.get(k) for k in ["tag_number", "item_name", "status", "piece_count", "huid", "huids", "net_weight_grams", "gross_weight_grams"]}, indent=1, default=str))
        for p in (s.get("huids") or []):
            c = normalize_huid(p.get("huid"))
            v = await db.huid_verifications.find_one({"huid": c}) if c else None
            b = (v or {}).get("bis") or {}
            print(f"  slot {c or '(empty)'}: local {p.get('weight_grams')}g | BIS {b.get('product')} {b.get('weight_grams')}g {b.get('hallmark_date')} status={b.get('bis_status')}")
    s2 = await db.stock_items.find_one({"tag_number": 15133})
    if s2:
        print("tag 15133:", json.dumps({k: s2.get(k) for k in ["tag_number", "item_name", "status", "piece_count", "huid", "huids"]}, default=str))

    print("=" * 20, "C) DUPLICATE PAIRS vs BIS")
    for c in DUP_CODES:
        v = await db.huid_verifications.find_one({"huid": c})
        b = (v or {}).get("bis") or {}
        holders = []
        async for s in db.stock_items.find({"huid": {"$regex": re.escape(c), "$options": "i"}}):
            slot = next((p for p in (s.get("huids") or []) if normalize_huid(p.get("huid")) == c), None)
            holders.append({"tag": s.get("tag_number"), "name": s.get("item_name"), "status": s.get("status"),
                            "slot_wt": (slot or {}).get("weight_grams"), "net_wt": s.get("net_weight_grams")})
        print(f"{c}: BIS={b.get('product')} {b.get('weight_grams')}g date={b.get('hallmark_date')} | holders={json.dumps(holders, default=str)}")

    print("=" * 20, "D) NOT-IN-BIS: BARCODES FOR STAMP CHECK")
    for c in NOT_IN_BIS:
        async for s in db.stock_items.find({"huid": {"$regex": re.escape(c), "$options": "i"}}):
            print(f"{c} -> tag/barcode {s.get('tag_number')} | {s.get('item_name')} | {s.get('status')} | net {s.get('net_weight_grams')}g | purity {s.get('purity')}")

    print("=" * 20, "E) TAG 14001 (TEST PRODUCT)")
    s = await db.stock_items.find_one({"tag_number": 14001})
    print(json.dumps({k: (s or {}).get(k) for k in ["tag_number", "item_name", "status", "huid", "huids", "net_weight_grams", "notes"]}, indent=1, default=str))
    n = await db.invoices.count_documents({"items.barcode": "14001", "deleted_at": None})
    print(f"invoices referencing barcode 14001: {n}")
    async for inv in db.invoices.find({"items.barcode": "14001", "deleted_at": None}).limit(5):
        print("  ", inv.get("invoice_number"), inv.get("status"), str(inv.get("created_at"))[:10])

    print("=" * 20, "F) ISSUE_DATE FIX PREVIEW (no writes)")
    fixes = []
    async for s in db.stock_items.find({}):
        for i, p in enumerate(s.get("huids") or []):
            c = normalize_huid(p.get("huid"))
            if not c:
                continue
            v = await db.huid_verifications.find_one({"huid": c})
            b = (v or {}).get("bis") or {}
            ld, bd = _parse_date(p.get("issue_date")), _parse_date(b.get("hallmark_date"))
            if ld and bd and ld != bd and (v or {}).get("found"):
                fixes.append({"kind": "stock", "tag": s.get("tag_number"), "slot": i, "huid": c, "old": ld, "new": bd, "status": s.get("status")})
    async for e in db.huid_entries.find({"deleted_at": None}):
        c = normalize_huid(e.get("huid"))
        v = await db.huid_verifications.find_one({"huid": c})
        b = (v or {}).get("bis") or {}
        ld, bd = _parse_date(e.get("issue_date")), _parse_date(b.get("hallmark_date"))
        if ld and bd and ld != bd and (v or {}).get("found"):
            fixes.append({"kind": "ledger", "id": str(e.get("id")), "huid": c, "old": ld, "new": bd})
    print(json.dumps(fixes, indent=1, default=str))
    print(f"TOTAL issue_date fixes proposed: {len(fixes)}")
    print("AUDIT DONE (read-only)")


asyncio.run(main())