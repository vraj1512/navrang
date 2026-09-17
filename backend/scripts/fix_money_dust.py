#!/usr/bin/env python3
"""Issue 4 one-time cleanup: round float-dust money values to exact paise.

WHAT IT FIXES
- Any stored money value with sub-paise digits (e.g. INV/0044 grand_total
  185118.72164 -> 185118.72). Fields scanned: invoices (totals, tax, payments,
  per-item money), settlements (amount, cash_paid, insurance_value, rate_per_gram),
  advances (amount, remaining_amount, used_amount).
- Gram-weight fields on invoice items are normalized to 3dp (not money).

SAFETY
- Dry-run by default. Pass --apply to write. Idempotent: a second run fixes 0.
- Dirty values are rounded HALF-UP to 2dp via Decimal. Legacy grand totals are
  brought to 2dp (NOT re-forced to whole rupees) so recorded payments still
  reconcile; the whole-rupee invariant is enforced on all NEW invoices.
- Every change is written to audit_logs (action=system_money_cleanup).
"""
import asyncio
import os
import sys
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app import database  # noqa: E402

TWO_DP = Decimal("0.01")
THREE_DP = Decimal("0.001")

INVOICE_MONEY_FIELDS = [
    "grand_total", "subtotal", "discount_amount", "round_off",
    "advance_amount", "balance_due", "total_tax",
]
INVOICE_ITEM_MONEY_FIELDS = [
    "metal_value", "metal_rate", "ghat_amount", "ghat_value",
    "making_charge_amount", "making_charge_rate",
    "addons_total", "stone_charge", "other_charges",
    "cgst_amount", "sgst_amount", "igst_amount",
    "total_value_before_tax", "total_value",
]
INVOICE_ITEM_WEIGHT_FIELDS = ["gross_weight", "less_weight", "net_weight"]
SETTLEMENT_MONEY_FIELDS = ["amount", "cash_paid", "insurance_value", "rate_per_gram"]
ADVANCE_MONEY_FIELDS = ["amount", "remaining_amount", "used_amount"]


def _dust(value):
    """Return the 2dp-clean float, or None if value is absent/invalid/clean."""
    if value is None or isinstance(value, (dict, list)):
        return None
    try:
        d = Decimal(str(value))
    except (InvalidOperation, TypeError, ValueError):
        return None
    if not d.is_finite():
        return None
    clean = d.quantize(TWO_DP, rounding=ROUND_HALF_UP)
    if clean == d:
        return None
    return float(clean)


def _dust3(value):
    if value is None or isinstance(value, (dict, list)):
        return None
    try:
        d = Decimal(str(value))
    except (InvalidOperation, TypeError, ValueError):
        return None
    clean = d.quantize(THREE_DP, rounding=ROUND_HALF_UP)
    if clean == d:
        return None
    return float(clean)


def build_invoice_update(doc):
    updates = {}
    for f in INVOICE_MONEY_FIELDS:
        clean = _dust(doc.get(f))
        if clean is not None:
            updates[f] = clean
    tax = doc.get("tax_details") or {}
    if isinstance(tax, dict):
        tax_fixes = {}
        for f in ("cgst_amount", "sgst_amount", "igst_amount", "total_tax"):
            clean = _dust(tax.get(f))
            if clean is not None:
                tax_fixes[f"tax_details.{f}"] = clean
        updates.update(tax_fixes)
    items = doc.get("items")
    if isinstance(items, list):
        for i, item in enumerate(items):
            if not isinstance(item, dict):
                continue
            for f in INVOICE_ITEM_MONEY_FIELDS:
                clean = _dust(item.get(f))
                if clean is not None:
                    updates[f"items.{i}.{f}"] = clean
            for f in INVOICE_ITEM_WEIGHT_FIELDS:
                clean = _dust3(item.get(f))
                if clean is not None:
                    updates[f"items.{i}.{f}"] = clean
            addons = item.get("addons")
            if isinstance(addons, list):
                for j, addon in enumerate(addons):
                    if not isinstance(addon, dict):
                        continue
                    for f in ("amount", "rate"):
                        clean = _dust(addon.get(f))
                        if clean is not None:
                            updates[f"items.{i}.addons.{j}.{f}"] = clean
    payments = doc.get("payments")
    if isinstance(payments, list):
        for j, p in enumerate(payments):
            if isinstance(p, dict):
                clean = _dust(p.get("amount"))
                if clean is not None:
                    updates[f"payments.{j}.amount"] = clean
    return updates


def build_simple_update(doc, fields):
    updates = {}
    for f in fields:
        clean = _dust(doc.get(f))
        if clean is not None:
            updates[f] = clean
    return updates


async def audit(entries):
    if not entries:
        return
    try:
        from app.utils.audit import create_audit_log
        for e in entries:
            await create_audit_log(
                action="system_money_cleanup",
                resource_type=e["coll"],
                resource_id=e["id"],
                user={"username": "system"},
                details={"fixes": e["fixes"]},
            )
    except Exception as exc:
        print(f"  (audit log write failed, changes kept: {exc})")


async def main(apply: bool):
    await database.connect_to_database()
    db = database.db
    total_fixed = 0

    print("=== invoices ===")
    fixes = []
    async for doc in db.invoices.find({}):
        updates = build_invoice_update(doc)
        if updates:
            total_fixed += len(updates)
            label = doc.get("invoice_number") or doc.get("id")
            print(f"  {label}: {len(updates)} field(s)")
            for k, v in list(updates.items())[:6]:
                print(f"    {k} -> {v}")
            if len(updates) > 6:
                print(f"    ... and {len(updates) - 6} more")
            if apply:
                await db.invoices.update_one({"_id": doc["_id"]}, {"$set": updates})
                fixes.append({"coll": "invoice", "id": doc.get("id"), "fixes": updates})
    await audit(fixes)

    for coll, fields in (("settlements", SETTLEMENT_MONEY_FIELDS), ("advances", ADVANCE_MONEY_FIELDS)):
        print(f"=== {coll} ===")
        fixes = []
        async for doc in db[coll].find({}):
            updates = build_simple_update(doc, fields)
            if updates:
                total_fixed += len(updates)
                print(f"  {doc.get('id')}: {updates}")
                if apply:
                    await db[coll].update_one({"_id": doc["_id"]}, {"$set": updates})
                    fixes.append({"coll": coll[:-1], "id": doc.get("id"), "fixes": updates})
        await audit(fixes)

    print(f"\n{'APPLIED' if apply else 'DRY RUN'}: {total_fixed} dirty value(s) "
          f"{'fixed' if apply else 'would be fixed'}. Run again with --apply to write.")
    await database.close_database_connection()


if __name__ == "__main__":
    asyncio.run(main(apply="--apply" in sys.argv))
