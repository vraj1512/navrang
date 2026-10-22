#!/usr/bin/env python3
"""Set the invoice date from the CA's sales register.

WHAT IT FIXES
- The ERP has no invoice_date field. Every printed bill, report and GST view
  uses created_at as the bill date. April bills were re-entered in bulk, so
  they all read 28-29 April, and later bills drift up to a month either way.
  89 of the 90 bills in the CA's 1-Apr-26..31-Aug-26 register show the wrong
  date.

WHAT IT DOES
- For each invoice_number in the CSV, replaces the DATE part of created_at
  with the CA date, keeping the original time of day and timezone.
- Saves the original value in record_created_at before touching anything, so
  --revert restores every record exactly.

SAFETY
- Dry-run by default. Pass --apply to write. --revert undoes an applied run.
- Refuses to write if any invoice_number is missing or ambiguous.
- Idempotent: a second --apply run reports 0 changes.
- Writes one audit log entry per changed invoice.
"""
import argparse
import asyncio
import csv
import os
import sys
from datetime import datetime

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app import database  # noqa: E402


def parse_ca_date(value: str) -> tuple[int, int, int]:
    return datetime.strptime(value.strip(), "%d-%b-%y").timetuple()[:3]


async def audit(changes, action):
    from app.utils.audit import create_audit_log

    for change in changes:
        try:
            await create_audit_log(
                action=action,
                resource_type="invoice",
                resource_id=change["id"],
                user={"id": "system", "username": "system"},
                details={
                    "invoice_number": change["invoice_number"],
                    "from": change["from"],
                    "to": change["to"],
                },
            )
        except Exception as exc:  # audit must never hide a successful write
            print(f"  (audit log write failed for {change['invoice_number']}: {exc})")


def load_csv(path: str) -> list[tuple[str, tuple[int, int, int]]]:
    rows = []
    with open(path, newline="") as handle:
        for row in csv.DictReader(handle):
            number = (row.get("invoice_number") or "").strip()
            if not number:
                continue
            rows.append((number, parse_ca_date(row["ca_date"])))
    return rows


async def main(csv_path: str, apply: bool, revert: bool) -> None:
    await database.connect_to_mongodb()
    db = database.db

    rows = load_csv(csv_path)
    print(f"CSV rows: {len(rows)}")

    changes = []
    problems = []
    already = 0
    with_irn = []

    for number, (year, month, day) in rows:
        docs = await db.invoices.find({"invoice_number": number}).to_list(3)
        if not docs:
            problems.append(f"{number}: not found")
            continue
        if len(docs) > 1:
            problems.append(f"{number}: {len(docs)} documents share this number")
            continue
        doc = docs[0]
        current = doc.get("created_at")
        if not current:
            problems.append(f"{number}: no created_at")
            continue
        try:
            parsed = datetime.fromisoformat(str(current).replace("Z", "+00:00"))
        except ValueError:
            problems.append(f"{number}: created_at is not ISO ({current!r})")
            continue

        if revert:
            original = doc.get("record_created_at")
            if not original:
                already += 1
                continue
            changes.append({
                "id": doc["id"],
                "invoice_number": number,
                "from": current,
                "to": original,
            })
            continue

        target = parsed.replace(year=year, month=month, day=day)
        if parsed.date() == target.date():
            already += 1
            continue
        if doc.get("irn"):
            with_irn.append(f"{number} (IRN present, GST portal date unaffected)")
        changes.append({
            "id": doc["id"],
            "invoice_number": number,
            "from": current,
            "to": target.isoformat(),
            "record_created_at": str(current) if not doc.get("record_created_at") else doc["record_created_at"],
        })

    for change in changes[:200]:
        print(f"  {change['invoice_number']}  {str(change['from'])[:10]} -> {str(change['to'])[:10]}")

    print()
    print(f"to change: {len(changes)} | already correct: {already} | problems: {len(problems)}")
    for problem in problems[:20]:
        print("  PROBLEM", problem)
    for note in with_irn:
        print("  NOTE", note)

    if problems:
        print("\nRefusing to write while problems exist.")
        await database.close_mongodb_connection()
        return

    if not apply:
        print("\nDry run. Re-run with --apply to write.")
        await database.close_mongodb_connection()
        return

    for change in changes:
        set_fields = {"created_at": change["to"]}
        if revert:
            unset_fields = {"record_created_at": ""}
        else:
            set_fields["record_created_at"] = change["record_created_at"]
            unset_fields = None
        update = {"$set": set_fields}
        if unset_fields:
            update["$unset"] = unset_fields
        await db.invoices.update_one({"id": change["id"]}, update)

    await audit(changes, "system_invoice_date_revert" if revert else "system_invoice_date_fix")
    print(f"\n{'reverted' if revert else 'updated'}: {len(changes)} invoices")
    await database.close_mongodb_connection()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--csv", default="/tmp/dates.csv")
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--revert", action="store_true")
    args = parser.parse_args()
    asyncio.run(main(args.csv, args.apply, args.revert))
