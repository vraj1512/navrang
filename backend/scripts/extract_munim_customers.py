#!/usr/bin/env python3
"""Extract the old Munim customer master into a clean JSON file.

Runs on the Mac against a mysqldump file; needs no database and no packages.
The old ERP's `customer` table is empty in this dump. Its customer master is the
`user` table (user_type=CUSTOMER). Purchase history comes from
`user_transaction_invoice`, kept as marketing context only.

    python3 backend/scripts/extract_munim_customers.py \
        --dump ~/Downloads/munim_analysis/dump.sql \
        --out ~/Downloads/navrang/Plans/customer-import/munim_customers_clean.json
"""
import argparse
import json
import re
from collections import Counter, defaultdict
from datetime import datetime

RELATION = re.compile(r"^[SWDH](?=[A-Z])")


def read_tables(sql, tables):
    """Return {table: (columns, rows)} by parsing INSERT statements."""
    out = {}
    for table in tables:
        create = re.search(r"CREATE TABLE `%s` \((.*?)\n\) ENGINE" % re.escape(table), sql, re.S)
        if not create:
            raise SystemExit("Table %s not found in dump" % table)
        columns = re.findall(r"^\s*`([^`]+)`", create.group(1), re.M)
        rows = []
        pattern = re.compile(r"INSERT INTO `%s` VALUES (.*?);\n" % re.escape(table), re.S)
        for chunk in pattern.findall(sql):
            i, n = 0, len(chunk)
            while i < n:
                if chunk[i] != "(":
                    i += 1
                    continue
                rec, field, in_string, escaped = [], "", False, False
                i += 1
                while i < n:
                    ch = chunk[i]
                    if in_string:
                        if escaped:
                            # MySQL escapes newlines, quotes and backslashes.
                            # Keeping the backslash left 29 addresses like
                            # \"Shivkrupa\" and one with a literal \n.
                            field += {"n": "\n", "r": "\r", "t": "\t", "0": ""}.get(ch, ch)
                            escaped = False
                        elif ch == "\\":
                            escaped = True
                        elif ch == "'":
                            in_string = False
                        else:
                            field += ch
                    else:
                        if ch == "'":
                            in_string = True
                        elif ch == ",":
                            rec.append(field)
                            field = ""
                        elif ch == ")":
                            rec.append(field)
                            i += 1
                            break
                        else:
                            field += ch
                    i += 1
                rows.append(rec)
        out[table] = (columns, rows)
    return out


def clean(value):
    value = (value or "").strip()
    return "" if value.upper() == "NULL" else value


def phone(value):
    digits = re.sub(r"\D", "", value or "")
    if len(digits) > 10 and digits.startswith("91"):
        digits = digits[-10:]
    if len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    return digits if len(digits) == 10 and digits[0] in "6789" else ""


def father_name(value):
    value = clean(value)
    if not value or value in {"S", "W", "H", "D"}:
        return ""
    return RELATION.sub("", value).strip()


def iso_date(value):
    try:
        return datetime.strptime(clean(value), "%d %b %Y").date().isoformat()
    except ValueError:
        return ""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dump", required=True)
    ap.add_argument("--out", required=True)
    args = ap.parse_args()

    with open(args.dump, "r", encoding="utf-8", errors="replace") as fh:
        sql = fh.read()

    tables = read_tables(sql, ["user", "user_transaction_invoice"])
    columns, rows = tables["user"]
    users = [{columns[i]: (r[i] if i < len(r) else "") for i in range(len(columns))} for r in rows]

    columns, rows = tables["user_transaction_invoice"]
    invoices = [{columns[i]: (r[i] if i < len(r) else "") for i in range(len(columns))} for r in rows]

    spend = defaultdict(lambda: {"count": 0, "total": 0.0, "last": ""})
    for inv in invoices:
        uid = clean(inv.get("utin_user_id"))
        if not uid or clean(inv.get("utin_status")) == "Returned":
            continue
        if clean(inv.get("utin_transaction_type")) != "sell":
            continue
        try:
            amount = float(clean(inv.get("utin_total_amt")) or 0)
        except ValueError:
            continue
        if amount <= 0:
            continue
        bucket = spend[uid]
        bucket["count"] += 1
        bucket["total"] += amount
        date = iso_date(inv.get("utin_date"))
        if date > bucket["last"]:
            bucket["last"] = date

    records = []
    skipped_no_name = 0
    for user in users:
        if clean(user.get("user_type")) != "CUSTOMER":
            continue
        if clean(user.get("user_delete_request")) not in ("", "0"):
            continue
        name = " ".join(
            part for part in [clean(user.get("user_fname")), clean(user.get("user_lname"))] if part
        )
        name = re.sub(r"\s+", " ", name).strip()
        if not name:
            skipped_no_name += 1
            continue
        uid = clean(user.get("user_id"))
        stats = spend.get(uid, {"count": 0, "total": 0.0, "last": ""})
        records.append({
            "munim_user_id": uid,
            "name": name,
            "prefix": clean(user.get("user_prefix_name")),
            "father_name": father_name(user.get("user_father_name")),
            "contact": phone(user.get("user_phone")) or phone(user.get("user_mobile")),
            "address": clean(user.get("user_add")),
            "city": clean(user.get("user_city")),
            "village": clean(user.get("user_village")),
            "state": clean(user.get("user_state")),
            "pincode": clean(user.get("user_pincode")),
            "caste": clean(user.get("user_caste")),
            "religion": "",
            "legacy_invoice_count": stats["count"],
            "legacy_total_spend": round(stats["total"], 2),
            "legacy_last_invoice_date": stats["last"],
            "source": "munim",
        })

    phones = Counter(r["contact"] for r in records if r["contact"])
    summary = {
        "records": len(records),
        "skipped_no_name": skipped_no_name,
        "with_phone": sum(1 for r in records if r["contact"]),
        "unique_phones": len(phones),
        "shared_phones": {p: c for p, c in phones.items() if c > 1},
        "with_address": sum(1 for r in records if r["address"]),
        "with_city": sum(1 for r in records if r["city"]),
        "with_father_name": sum(1 for r in records if r["father_name"]),
        "with_caste": sum(1 for r in records if r["caste"]),
        "with_purchase_history": sum(1 for r in records if r["legacy_invoice_count"]),
    }

    with open(args.out, "w", encoding="utf-8") as fh:
        json.dump({"summary": summary, "customers": records}, fh, ensure_ascii=False, indent=1)

    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
