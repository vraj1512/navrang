import argparse
import gzip
import json
import re
import sys

LIVE_PARENT = {"indicator": "stock", "metal": "Gold"}

PURITY_MAP = {
    "91.6": ("22K", "916", "92"),
    "91.60": ("22K", "916", "92"),
    "83.3": ("20K", "833", "84"),
    "83.33": ("20K", "833", "84"),
    "75": ("18K", "750", "75"),
    "75.0": ("18K", "750", "75"),
    "58.5": ("14K", "585", "58.5"),
}

HUID_RE = re.compile(r"^[A-Z0-9]{6}$")

ADDON_TYPES = {"Diamond", "Swaroski", "Poto", "Moti", "Rhodium",
               "Oxidise", "Color Painting", "Kundan", "Hallmark", "Other"}


def read_dump(path):
    opener = gzip.open if path.endswith(".gz") else open
    with opener(path, "rt", encoding="utf-8", errors="replace") as fh:
        return fh.read()


def table_columns(sql, table):
    m = re.search(r"CREATE TABLE `%s` \((.*?)\n\) ENGINE" % re.escape(table), sql, re.S)
    if not m:
        return []
    return re.findall(r"^\s*`([^`]+)`", m.group(1), re.M)


def parse_table(sql, table):
    cols = table_columns(sql, table)
    pat = re.compile(r"INSERT INTO `%s` VALUES (.*?);\n" % re.escape(table), re.S)
    rows = []
    for chunk in pat.findall(sql):
        k, n = 0, len(chunk)
        while k < n:
            if chunk[k] == "(":
                rec, field, inq, esc = [], "", False, False
                k += 1
                while k < n:
                    c = chunk[k]
                    if inq:
                        if esc:
                            field += c
                            esc = False
                        elif c == "\\":
                            field += c
                            esc = True
                        elif c == "'":
                            inq = False
                        else:
                            field += c
                    else:
                        if c == "'":
                            inq = True
                        elif c == ",":
                            rec.append(field)
                            field = ""
                        elif c == ")":
                            rec.append(field)
                            k += 1
                            break
                        else:
                            field += c
                    k += 1
                rows.append(rec)
            else:
                k += 1
    return cols, rows


def fnum(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return 0.0


def clean_huids(raw):
    parts = re.split(r"[,\s]+", (raw or "").upper())
    return [p for p in parts if HUID_RE.match(p)]


def addon_type_for(name):
    n = (name or "").upper()
    if "SWARO" in n:
        return "Swaroski"
    if "MOTI" in n or "BEAD" in n:
        return "Moti"
    if "POTO" in n or "POTA" in n:
        return "Poto"
    if "KUNDAN" in n or "JADTAR" in n:
        return "Kundan"
    if "RHODIUM" in n:
        return "Rhodium"
    if "HALLMARK" in n:
        return "Hallmark"
    if "DIAMOND" in n or "DIA" in n:
        return "Diamond"
    return "Other"


def build_rows(sql, only=None, exclude=None):
    scn, srows = parse_table(sql, "stock_transaction")
    si = {c: i for i, c in enumerate(scn)}

    def g(r, c):
        i = si.get(c)
        if i is None or i >= len(r):
            return ""
        v = r[i]
        return "" if v == "NULL" else v

    kids = {}
    for r in srows:
        if g(r, "sttr_indicator") == "stockCrystal" and g(r, "sttr_sttr_id"):
            kids.setdefault(g(r, "sttr_sttr_id"), []).append(r)

    parents = [
        r for r in srows
        if g(r, "sttr_transaction_type") == "EXISTING"
        and g(r, "sttr_status") != "SOLDOUT"
        and g(r, "sttr_sell_status") != "Yes"
        and g(r, "sttr_metal_type") == "Gold"
        and g(r, "sttr_indicator") == "stock"
    ]

    only_set = set(only) if only else None
    exclude_set = set(exclude or [])
    out, flagged = [], []
    for p in parents:
        code = g(p, "sttr_item_code")
        if code in exclude_set:
            continue
        if only_set is not None and code not in only_set:
            continue

        gross = fnum(g(p, "sttr_gs_weight"))
        net = fnum(g(p, "sttr_nt_weight"))
        children = kids.get(g(p, "sttr_id"), [])
        stone_gm = round(sum(fnum(g(k, "sttr_gs_weight")) for k in children), 3)
        less = stone_gm if stone_gm > 0 else (round(gross - net, 3) if gross > net > 0 else 0.0)

        pur_raw = g(p, "sttr_purity")
        purity, touch, sup_purity = PURITY_MAP.get(pur_raw, (pur_raw, "", "92"))

        huids = clean_huids(g(p, "sttr_hallmark_uid"))
        piece_count = max(1, len(huids))
        # A HUID identifies a physical piece, so use the gross piece weight.
        # Net weight excludes stones and must not be copied to the certificate slot.
        huid_weight = round((gross or 0) / piece_count, 3) if huids else 0

        addons = []
        for k in children:
            nm = g(k, "sttr_item_name") or g(k, "sttr_item_category") or "Stone"
            qty = int(fnum(g(k, "sttr_quantity")) or 1)
            wt = fnum(g(k, "sttr_gs_weight"))
            rate = fnum(g(k, "sttr_purchase_rate"))
            amount = fnum(g(k, "sttr_final_valuation")) or fnum(g(k, "sttr_valuation"))
            if amount == 0 and rate > 0 and g(k, "sttr_purchase_rate_type") == "PP":
                amount = round(rate * qty, 2)
            addons.append({
                "addon_type": addon_type_for(nm),
                "label": nm,
                "quantity": qty,
                "weight": wt,
                "rate": rate,
                "amount": amount,
            })

        old_code = (g(p, "sttr_barcode_prefix") or "") + (g(p, "sttr_barcode") or "")
        supplier = g(p, "sttr_brand_id")
        note = f"Imported from Online Munim | old code {old_code} / {code}"
        if supplier:
            note += f" | supplier {supplier}"

        row = {
            "munim_ref": code,
            "munim_barcode": old_code,
            "munim_supplier": supplier,
            "item_name": g(p, "sttr_item_name"),
            "category": g(p, "sttr_item_category"),
            "subcategory": g(p, "sttr_item_model_no"),
            "metal": "Gold",
            "purity": purity,
            "touch": touch,
            "supplier_purity": sup_purity,
            "gross_weight_grams": gross,
            "less_weight_grams": less,
            "packaging_weight_grams": 0,
            "melting_ghat_grams": 0,
            "wastage_percent": fnum(g(p, "sttr_wastage")),
            "making_code": "",
            "making_charges": fnum(g(p, "sttr_making_charges")),
            "addons": addons,
            "huid": ", ".join(huids),
            "huids": [{"huid": h, "weight_grams": huid_weight, "issue_date": None, "centre": "OTHER"}
                      for h in huids],
            "piece_count": piece_count,
            "has_bis_hallmark": g(p, "sttr_bis_mark") == "checked",
            "hallmark_state": "huid_done" if huids else "stamped_no_huid",
            "size": g(p, "sttr_size"),
            "status": "in_stock",
            "location": "showroom",
            "notes": note,
        }

        if not purity or not touch:
            flagged.append((code, f"unusual purity {pur_raw!r}"))
        if gross <= 0:
            flagged.append((code, "zero gross weight"))
        if not row["item_name"] or not row["category"]:
            flagged.append((code, "missing name/category"))

        out.append(row)

    return out, flagged


def main(argv=None):
    ap = argparse.ArgumentParser(description="Parse Online Munim dump into Navrang stock-import rows")
    ap.add_argument("--dump", required=True, help="path to .sql or .sql.gz dump")
    ap.add_argument("--out", required=True, help="output JSON path")
    ap.add_argument("--only", default="", help="comma list of item codes to keep (trial mode)")
    ap.add_argument("--exclude", default="", help="comma list of item codes to skip")
    args = ap.parse_args(argv)

    sql = read_dump(args.dump)
    only = [c.strip() for c in args.only.split(",") if c.strip()] or None
    exclude = [c.strip() for c in args.exclude.split(",") if c.strip()] or None
    rows, flagged = build_rows(sql, only=only, exclude=exclude)

    with open(args.out, "w", encoding="utf-8") as fh:
        json.dump(rows, fh, ensure_ascii=False, indent=1)

    with_stones = sum(1 for r in rows if r["addons"])
    with_huid = sum(1 for r in rows if r["huids"])
    multi = sum(1 for r in rows if r["piece_count"] > 1)
    print(f"parsed {len(rows)} gold pieces -> {args.out}")
    print(f"  with stones: {with_stones}  with HUID: {with_huid}  multi-piece: {multi}")
    if flagged:
        print(f"  flagged {len(flagged)} rows to eyeball:")
        for code, why in flagged[:25]:
            print(f"    {code}: {why}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
