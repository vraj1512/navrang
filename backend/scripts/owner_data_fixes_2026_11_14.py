"""
Owner-approved data corrections (2026-11-14). TWO targeted fixes, reversible.

  FIX A (D1): strip sub-paise float dust from invoice money fields.
      - ONLY fields whose 2dp (paise) value is UNCHANGED by the cleanup.
      - NEVER touches grand_total (the stock scrub's whole-rupee rule would
        reprice 3 finalized bills; that is explicitly out of scope).
      - Covers invoices + settlements. Idempotent.

  FIX B (D4): NJ/1/INV/0057 was overpaid by Rs.200 and the owner paid it back.
      - Reduce the second Cash payment 9860 -> 9660 so net == grand_total.
      - We do NOT add a refunded_amount marker: the app's forged-Cashfree
        guard treats any refund marker as gateway-only and would block future
        edits of this Cash invoice. Reducing the cash amount is the correct,
        guard-safe representation of "we gave the 200 back".
      - balance_due is already 0 and stays 0.

SAFETY:
  * DRY RUN by default. Pass --apply (and SCRUB_CONFIRM=YES) to write.
  * Before any write, every affected document is dumped to a timestamped JSON
    backup in /app/backups so the change is fully reversible.
  * Each write is a single $set on one _id; no bulk recompute, no repricing.

Usage (inside nj-backend):
    python scripts/owner_data_fixes_2026_11_14.py            # report only
    SCRUB_CONFIRM=YES python scripts/owner_data_fixes_2026_11_14.py --apply
"""
import argparse
import asyncio
import json
import os
import sys
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from scripts.scrub_invoice_money_dust import build_updates  # noqa: E402

OVERPAY_INVOICE = "NJ/1/INV/0057"
OVERPAY_REDUCE = Decimal("200")


def q2(value) -> Decimal:
    try:
        return Decimal(str(value if value is not None else 0)).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP
        )
    except Exception:
        return Decimal("0")


def dust_only_updates(doc: dict, collection: str):
    """Return (set_body, notes) keeping ONLY changes that preserve the 2dp value.

    grand_total is never touched here (repricing is out of scope)."""
    body, notes = build_updates(doc, collection)
    safe_body, safe_notes = {}, []
    for field, new_val in body.items():
        if field == "grand_total":
            continue  # never reprice
        if field == "payments":
            # payment-row dust: keep only if every row amount keeps its 2dp value
            old_rows = doc.get("payments") or []
            ok = True
            for old, new in zip(old_rows, new_val):
                if q2(old.get("amount")) != q2(new.get("amount")):
                    ok = False
                    break
            if ok:
                safe_body[field] = new_val
                safe_notes.append("payments dust (2dp preserved)")
            continue
        if q2(doc.get(field)) == q2(new_val):
            safe_body[field] = new_val
            safe_notes.append(f"{field}: {doc.get(field)} -> {new_val}")
    return safe_body, safe_notes


async def collect_dust(database):
    plans = []  # (collection, _id, label, set_body, notes)
    for collection in ("invoices", "settlements"):
        coll = getattr(database.db, collection)
        async for doc in coll.find({}):
            body, notes = dust_only_updates(doc, collection)
            if not body:
                continue
            label = doc.get("invoice_number") or doc.get("id") or str(doc.get("_id"))
            plans.append((collection, doc["_id"], label, body, notes, doc))
    return plans


async def collect_overpay(database):
    inv = await database.db.invoices.find_one({"invoice_number": OVERPAY_INVOICE})
    if not inv:
        return None
    payments = inv.get("payments") or []
    gt = q2(inv.get("grand_total"))
    net = sum(q2(p.get("amount")) - q2(p.get("refunded_amount")) for p in payments)
    over = net - gt
    return inv, payments, gt, net, over


async def run(apply: bool) -> int:
    from app import database

    await database.connect_to_mongodb()
    backup_docs = []
    written = 0
    try:
        # ---- FIX A: dust ----
        plans = await collect_dust(database)
        print(f"=== FIX A: sub-paise dust (2dp-preserving, grand_total untouched) ===")
        print(f"{len(plans)} document(s) to clean")
        for collection, _id, label, body, notes, doc in plans:
            print(f"  [{collection}] {label}")
            for n in notes:
                print(f"      {n}")
            backup_docs.append({"collection": collection, "before": doc})

        # ---- FIX B: overpay ----
        op = await collect_overpay(database)
        print(f"\n=== FIX B: {OVERPAY_INVOICE} Rs.200 overpayment (paid back) ===")
        if op is None:
            print("  invoice not found; skipping")
        else:
            inv, payments, gt, net, over = op
            print(f"  grand_total={gt} net_paid={net} overpaid={over}")
            if over != OVERPAY_REDUCE:
                print(f"  ABORT FIX B: expected overpay {OVERPAY_REDUCE}, found {over}. No change.")
            else:
                # reduce the LAST cash payment by 200
                new_payments = [dict(p) for p in payments]
                target_idx = None
                for i in range(len(new_payments) - 1, -1, -1):
                    if str(new_payments[i].get("method", "")).lower() == "cash":
                        target_idx = i
                        break
                if target_idx is None:
                    print("  ABORT FIX B: no Cash payment row found. No change.")
                else:
                    old_amt = q2(new_payments[target_idx].get("amount"))
                    new_amt = old_amt - OVERPAY_REDUCE
                    new_payments[target_idx]["amount"] = float(new_amt)
                    new_net = sum(q2(p.get("amount")) - q2(p.get("refunded_amount")) for p in new_payments)
                    print(f"  payments[{target_idx}].amount: {old_amt} -> {new_amt}")
                    print(f"  new net_paid={new_net} (== grand_total {gt}: {new_net == gt})")
                    backup_docs.append({"collection": "invoices", "before": inv})
                    if new_net == gt:
                        plans.append(("invoices", inv["_id"], OVERPAY_INVOICE,
                                      {"payments": new_payments},
                                      [f"overpay nullified: payments[{target_idx}].amount {old_amt}->{new_amt}"],
                                      inv))
                    else:
                        print("  ABORT FIX B: new net != grand_total. No change.")

        if not apply:
            print(f"\nDRY RUN: {len(plans)} write(s) planned. Re-run with --apply + SCRUB_CONFIRM=YES.")
            return 0

        # ---- backup then write ----
        ts = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
        backup_path = f"/app/backups/owner_data_fixes_{ts}.json"
        os.makedirs("/app/backups", exist_ok=True)
        with open(backup_path, "w") as fh:
            json.dump(backup_docs, fh, default=str, indent=1)
        print(f"\nBackup of {len(backup_docs)} pre-change document(s) -> {backup_path}")

        for collection, _id, label, body, notes, doc in plans:
            coll = getattr(database.db, collection)
            res = await coll.update_one({"_id": _id}, {"$set": body})
            written += res.modified_count
            print(f"  WROTE [{collection}] {label} (modified={res.modified_count})")

        # ---- verify ----
        print("\n=== VERIFY ===")
        remaining = await collect_dust(database)
        print(f"  dust documents remaining (2dp-preserving): {len(remaining)}")
        op2 = await collect_overpay(database)
        if op2:
            _, _, gt2, net2, over2 = op2
            print(f"  {OVERPAY_INVOICE}: net_paid={net2} grand_total={gt2} overpaid={over2} balance_due check next")
            inv2 = await database.db.invoices.find_one({"invoice_number": OVERPAY_INVOICE})
            print(f"  {OVERPAY_INVOICE} balance_due={inv2.get('balance_due')}")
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