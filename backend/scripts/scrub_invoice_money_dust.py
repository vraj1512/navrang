"""
Scrub float dust from stored money fields (review #6, INV/0044 follow-up).

INV/0044 stored grand_total = 185118.72164 (five decimals, impossible in
paise) because a pre-fix code path used Python round()/float math. The
pipeline is fixed (see app/routers/billing.py _round_money and
tests/test_money_rounding.py), but any rows written before the fix still
carry dust, and dust breaks paise-exact comparisons in payment flows.

This script scans the money fields of invoices, settlements, cashfree
payment requests/attempts, and advances; reports every offender; and with
--apply rewrites each offender to its Decimal HALF-UP 2dp value. Fields
expected to carry more precision (weights) are NOT touched; grand_total is
additionally forced to whole rupees per the invoice invariant.

DRY RUN BY DEFAULT: run without --apply first, review the report, then run
with --apply. The script is idempotent (a second --apply run finds nothing).

Usage (on the VPS, inside the backend container or venv):
    python scripts/scrub_invoice_money_dust.py            # report only
    python scripts/scrub_invoice_money_dust.py --apply    # fix

Requires MONGO_URL/DB_NAME env or backend .env, same as the app.
"""
import argparse
import asyncio
import os
import sys
from decimal import Decimal, ROUND_HALF_UP

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

# Per-collection money fields. grand_total is whole-rupee by invariant.
MONEY_FIELDS_2DP = {
    "invoices": [
        "subtotal", "discount_amount", "advance_amount", "balance_due",
        "paid_amount", "making_charge_amount", "exchange_value",
    ],
    "settlements": ["amount", "cash_paid", "rate_per_gram"],
    "cashfree_payment_requests": ["requested_amount"],
    "cashfree_payment_attempts": ["amount", "payment_amount"],
    "advances": ["amount", "remaining_amount", "used_amount"],
}
WHOLE_RUPEE_FIELDS = {
    "invoices": ["grand_total"],
}
# Item-level arrays (invoice payments / items) are handled separately.
INVOICE_PAYMENT_ROW_FIELDS = ["amount"]


def clean_value(value, whole_rupee: bool = False):
    """Return (cleaned, changed) for one stored money value.

    None/missing/zero pass through untouched. Strings are NOT cleaned here
    (schema stores numbers); anything non-numeric is reported and skipped.
    """
    if value is None or isinstance(value, bool):
        return value, False
    try:
        d = Decimal(str(value))
    except (ArithmeticError, ValueError):
        return value, False
    if not d.is_finite():
        return value, False
    target = Decimal("1") if whole_rupee else Decimal("0.01")
    cleaned = d.quantize(target, rounding=ROUND_HALF_UP)
    if cleaned == d:
        return float(d), False
    return float(cleaned), True


def has_dust(value) -> bool:
    _, changed = clean_value(value)
    return changed


def clean_invoice_rows(invoice: dict) -> tuple[dict, list[str]]:
    """Scrub payments rows of one invoice. Returns (new_invoice, notes)."""
    changed_fields = []
    payments = invoice.get("payments")
    if not isinstance(payments, list):
        return invoice, changed_fields
    new_payments = []
    rows_changed = False
    for idx, row in enumerate(payments):
        if not isinstance(row, dict):
            new_payments.append(row)
            continue
        new_row = dict(row)
        for field in INVOICE_PAYMENT_ROW_FIELDS:
            cleaned, changed = clean_value(new_row.get(field))
            if changed:
                new_row[field] = cleaned
                changed_fields.append(f"payments[{idx}].{field}")
                rows_changed = True
        new_payments.append(new_row)
    if rows_changed:
        invoice = {**invoice, "payments": new_payments}
    return invoice, changed_fields


def build_updates(doc: dict, collection: str) -> tuple[dict, list[str]]:
    """Compute the $set body for one document. Returns (set_body, notes)."""
    set_body = {}
    notes = []
    for field in MONEY_FIELDS_2DP.get(collection, []):
        cleaned, changed = clean_value(doc.get(field))
        if changed:
            set_body[field] = cleaned
            notes.append(f"{field}: {doc.get(field)} -> {cleaned}")
    for field in WHOLE_RUPEE_FIELDS.get(collection, []):
        cleaned, changed = clean_value(doc.get(field), whole_rupee=True)
        if changed:
            set_body[field] = cleaned
            notes.append(f"{field}: {doc.get(field)} -> {cleaned}")
    if collection == "invoices":
        doc, row_notes = clean_invoice_rows(doc)
        for note in row_notes:
            set_body["payments"] = doc["payments"]
            notes.append(note)
    return set_body, notes


async def run(apply: bool) -> int:
    from app import database

    await database.connect_to_mongodb()
    total_offenders = 0
    total_fixed = 0
    try:
        for collection_name in sorted(
            set(MONEY_FIELDS_2DP) | set(WHOLE_RUPEE_FIELDS)
        ):
            coll = getattr(database.db, collection_name)
            cursor = coll.find({})
            async for doc in cursor:
                set_body, notes = build_updates(doc, collection_name)
                if not notes:
                    continue
                total_offenders += 1
                label = doc.get("invoice_number") or doc.get("id") or doc.get("_id")
                print(f"[{collection_name}] {label}")
                for note in notes:
                    print(f"    {note}")
                if apply:
                    result = await coll.update_one(
                        {"_id": doc["_id"]},
                        {"$set": set_body},
                    )
                    total_fixed += result.modified_count
    finally:
        await database.close_mongodb_connection()

    mode = "APPLIED" if apply else "DRY RUN (use --apply to fix)"
    print(f"\n{mode}: {total_offenders} document(s) with dust, {total_fixed} fixed")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Actually write corrections (default: report only)",
    )
    args = parser.parse_args()
    if args.apply and os.environ.get("SCRUB_CONFIRM") != "YES":
        print(
            "Refusing to apply without explicit confirmation. "
            "Re-run with SCRUB_CONFIRM=YES in the environment."
        )
        return 2
    return asyncio.run(run(apply=args.apply))


if __name__ == "__main__":
    raise SystemExit(main())
