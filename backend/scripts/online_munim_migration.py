#!/usr/bin/env python3
"""Prepare and safely import Online Munim opening stock.

The prepare command loads a MySQL/MariaDB dump into an isolated Docker
container, converts active tagged stock into Navrang MongoDB documents, and
writes reconciliation artifacts. The import-stock command is read-only unless
--commit and the exact source dump SHA-256 are both supplied.
"""

from __future__ import annotations

import argparse
import csv
import gzip
import hashlib
import importlib.util
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import uuid
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any, Iterable, Iterator


MARIADB_IMAGE = "mariadb:10.11"
DATABASE_NAME = "om_103113"
IST = timezone(timedelta(hours=5, minutes=30))
ACTIVE_STOCK_WHERE = """
sttr_transaction_type = 'EXISTING'
AND sttr_status = 'EXISTING'
AND sttr_metal_type IN ('Gold', 'Silver')
""".strip()
RESERVED_TAG_MIN = 1001
RESERVED_TAG_MAX = 13999


MAIN_STOCK_SQL = f"""
SELECT JSON_OBJECT(
  'sttr_id', sttr_id,
  'sttr_item_pre_id', sttr_item_pre_id,
  'sttr_item_id', sttr_item_id,
  'sttr_metal_type', sttr_metal_type,
  'sttr_product_type', sttr_product_type,
  'sttr_item_category', sttr_item_category,
  'sttr_item_name', sttr_item_name,
  'sttr_barcode_prefix', sttr_barcode_prefix,
  'sttr_barcode', sttr_barcode,
  'sttr_quantity', sttr_quantity,
  'sttr_purity', sttr_purity,
  'sttr_wastage', sttr_wastage,
  'sttr_gs_weight', sttr_gs_weight,
  'sttr_less_weight', sttr_less_weight,
  'sttr_nt_weight', sttr_nt_weight,
  'sttr_making_charges', sttr_making_charges,
  'sttr_making_charges_type', sttr_making_charges_type,
  'sttr_hallmark_charges', sttr_hallmark_charges,
  'sttr_hallmark_uid', sttr_hallmark_uid,
  'sttr_bis_mark', sttr_bis_mark,
  'sttr_size', sttr_size,
  'sttr_image_id', sttr_image_id,
  'sttr_add_date', sttr_add_date,
  'sttr_since', sttr_since,
  'sttr_location', sttr_location,
  'sttr_item_safe_tray', sttr_item_safe_tray
) FROM stock_transaction WHERE {ACTIVE_STOCK_WHERE} ORDER BY sttr_id
"""


CHILD_STOCK_SQL = """
SELECT JSON_OBJECT(
  'sttr_id', sttr_id,
  'sttr_barcode_prefix', sttr_barcode_prefix,
  'sttr_barcode', sttr_barcode,
  'sttr_item_category', sttr_item_category,
  'sttr_item_name', sttr_item_name,
  'sttr_quantity', sttr_quantity,
  'sttr_gs_weight', sttr_gs_weight,
  'sttr_stone_quantity', sttr_stone_quantity,
  'sttr_valuation', sttr_valuation
) FROM stock_transaction
WHERE sttr_transaction_type = 'EXISTING'
  AND sttr_status = 'PaymentPending'
ORDER BY sttr_id
"""


USERS_SQL = """
SELECT JSON_OBJECT(
  'user_id', user_id,
  'user_type', user_type,
  'user_status', user_status,
  'user_prefix_name', user_prefix_name,
  'user_fname', user_fname,
  'user_lname', user_lname,
  'user_father_name', user_father_name,
  'user_add', user_add,
  'user_city', user_city,
  'user_village', user_village,
  'user_pincode', user_pincode,
  'user_state', user_state,
  'user_phone', user_phone,
  'user_mobile', user_mobile,
  'user_email', user_email,
  'user_shop_name', user_shop_name,
  'user_pan_it_no', user_pan_it_no,
  'user_sale_tax_no', user_sale_tax_no,
  'user_adhaar_card', user_adhaar_card,
  'user_wstg_charge', user_wstg_charge,
  'user_since', user_since
) FROM user
WHERE user_type IN ('CUSTOMER', 'SUPPLIER')
ORDER BY user_type, user_id
"""


TABLE_COUNTS_SQL = """
SELECT JSON_OBJECT('table_name', table_name, 'table_rows', table_rows)
FROM information_schema.tables
WHERE table_schema = DATABASE()
ORDER BY table_name
"""


IMAGE_SUMMARY_SQL = """
SELECT JSON_OBJECT(
  'image_rows', COUNT(*),
  'full_blobs', SUM(image_user IS NOT NULL),
  'thumbnail_blobs', SUM(image_snap_thumb IS NOT NULL),
  'filenames', SUM(image_snap_fname IS NOT NULL AND image_snap_fname <> '')
) FROM image
"""


def fail(message: str) -> None:
    raise RuntimeError(message)


def run(command: list[str], *, input_bytes: bytes | None = None) -> subprocess.CompletedProcess:
    return subprocess.run(command, input=input_bytes, check=True, capture_output=True)


def docker_available() -> bool:
    try:
        run(["docker", "info"])
        return True
    except (FileNotFoundError, subprocess.CalledProcessError):
        return False


def wait_for_mariadb(container: str, timeout_seconds: int = 60) -> None:
    deadline = time.monotonic() + timeout_seconds
    while time.monotonic() < deadline:
        result = subprocess.run(
            ["docker", "exec", container, "healthcheck.sh", "--connect", "--innodb_initialized"],
            capture_output=True,
        )
        if result.returncode == 0:
            return
        time.sleep(1)
    fail(f"MariaDB container {container} did not become ready")


def import_dump(container: str, dump_path: Path) -> None:
    run([
        "docker", "exec", container, "mariadb", "-uroot", "-e",
        f"CREATE DATABASE {DATABASE_NAME} CHARACTER SET utf8 COLLATE utf8_general_ci",
    ])
    process = subprocess.Popen(
        ["docker", "exec", "-i", container, "mariadb", "-uroot", DATABASE_NAME],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    assert process.stdin is not None
    skip_copy_table = False
    with gzip.open(dump_path, "rb") as source:
        for line in source:
            if b"Table structure for table `stock_transaction_copy`" in line:
                skip_copy_table = True
            if b"Table structure for table `stock_transaction_del`" in line:
                skip_copy_table = False
            if not skip_copy_table:
                process.stdin.write(line)
    process.stdin.close()
    stderr = process.stderr.read().decode("utf-8", errors="replace") if process.stderr else ""
    return_code = process.wait()
    if return_code != 0:
        fail(f"MariaDB rejected the source dump: {stderr[-4000:]}")


def query_json(container: str, sql: str) -> list[dict[str, Any]]:
    result = run([
        "docker", "exec", container, "mariadb", "-uroot", "-D", DATABASE_NAME,
        "--batch", "--raw", "--skip-column-names", "-e", sql,
    ])
    rows: list[dict[str, Any]] = []
    for line_number, raw_line in enumerate(result.stdout.decode("utf-8").splitlines(), 1):
        if not raw_line.strip():
            continue
        try:
            rows.append(json.loads(raw_line))
        except json.JSONDecodeError as exc:
            fail(f"Invalid JSON returned by MariaDB at output line {line_number}: {exc}")
    return rows


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def clean_text(value: Any) -> str | None:
    if value is None:
        return None
    cleaned = re.sub(r"\s+", " ", str(value)).strip()
    return cleaned or None


def decimal_or_zero(value: Any) -> Decimal:
    text = clean_text(value)
    if not text or text.upper() == "NAN":
        return Decimal("0")
    try:
        parsed = Decimal(text.replace(",", ""))
    except InvalidOperation:
        return Decimal("0")
    return parsed if parsed.is_finite() else Decimal("0")


def money(value: Any) -> float:
    return float(decimal_or_zero(value).quantize(Decimal("0.01")))


def weight(value: Any) -> float:
    return float(decimal_or_zero(value).quantize(Decimal("0.001")))


def derive_tag_number(prefix: Any, barcode: Any) -> int | None:
    prefix_text = clean_text(prefix) or ""
    barcode_text = clean_text(barcode) or ""
    combined = f"{prefix_text}{barcode_text}"
    if not combined.isdigit():
        return None
    return int(combined)


def source_key(row: dict[str, Any]) -> tuple[str, str]:
    return (clean_text(row.get("sttr_barcode_prefix")) or "", clean_text(row.get("sttr_barcode")) or "")


def normalize_purity(metal: str, raw_value: Any) -> tuple[str, str, list[str]]:
    raw = decimal_or_zero(raw_value)
    touch = str(int((raw * 10).quantize(Decimal("1")))) if raw else "0"
    flags: list[str] = []
    if metal == "Silver":
        return "Silver", touch, flags

    if Decimal("91.4") <= raw <= Decimal("91.8"):
        return "22K", "916", flags
    if Decimal("83.0") <= raw <= Decimal("83.6"):
        return "20K", "833", flags
    if Decimal("74.5") <= raw <= Decimal("75.6"):
        if raw != Decimal("75"):
            flags.append(f"nonstandard_18k_touch:{touch}")
        return "18K", touch, flags
    if Decimal("87.3") <= raw <= Decimal("87.7"):
        flags.append("unsupported_live_rate:21K")
        return "21K", touch, flags
    if Decimal("78.8") <= raw <= Decimal("79.2"):
        flags.append("unsupported_live_rate:19K")
        return "19K", touch, flags

    flags.append(f"unmapped_gold_purity:{clean_text(raw_value) or 'missing'}")
    return f"{clean_text(raw_value) or 'Unknown'} touch", touch, flags


def normalize_huids(raw_value: Any) -> tuple[str | None, list[str], list[str]]:
    raw = (clean_text(raw_value) or "").upper()
    if not raw:
        return None, [], []
    parts = re.findall(r"[A-Z0-9]+", raw)
    valid = [part for part in parts if len(part) == 6]
    invalid = [part for part in parts if len(part) != 6 and part not in {"P", "HUID"}]
    return (", ".join(valid) or None), valid, invalid


def normalize_making(row: dict[str, Any]) -> tuple[str, float, str, list[str]]:
    raw_type = (clean_text(row.get("sttr_making_charges_type")) or "").upper()
    raw_rate = decimal_or_zero(row.get("sttr_making_charges"))
    flags: list[str] = []
    if raw_type == "GM":
        charge_type = "/g"
        rate = raw_rate
    elif raw_type == "KG":
        charge_type = "/g"
        rate = raw_rate / Decimal("1000")
    elif raw_type in {"PP", "FIXED"}:
        charge_type = "Fixed"
        rate = raw_rate
    else:
        charge_type = "Fixed"
        rate = raw_rate
        if raw_type:
            flags.append(f"unknown_making_type:{raw_type}")
    normalized_rate = float(rate.quantize(Decimal("0.01")))
    code_rate = f"{normalized_rate:g}"
    code = f"OM-{raw_type or 'NONE'}-{code_rate}"
    if normalized_rate == 0:
        flags.append("making_rate_missing_or_zero")
    return charge_type, normalized_rate, code, flags


def addon_type(row: dict[str, Any]) -> str:
    category = (clean_text(row.get("sttr_item_category")) or "").lower()
    name = (clean_text(row.get("sttr_item_name")) or "").lower()
    combined = f"{category} {name}"
    if "rhod" in combined or "rodium" in combined or "rodiu" in combined:
        return "Rhodium"
    if category in {"hm", "hallmark"} or "hallmark" in combined:
        return "Hallmark"
    if "swar" in combined:
        return "Swaroski"
    if "poto" in combined or "pota" in combined:
        return "Poto"
    if "kundan" in combined or "jadtar" in combined:
        return "Kundan"
    if "diamond" in combined or category in {"diamond", "diamond160"}:
        return "Diamond"
    if "moti" in combined or "bead" in combined or category == "para":
        return "Moti"
    if "oxid" in combined or "oxod" in combined:
        return "Oxidise"
    if "color" in combined or "colour" in combined or "mino" in combined:
        return "Color Painting"
    return "Other"


def build_addons(rows: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], dict[str, float], str | None]:
    addons: list[dict[str, Any]] = []
    totals = {"diamond": 0.0, "rhodium": 0.0, "hallmark": 0.0, "other": 0.0}
    other_labels: list[str] = []
    for row in rows:
        normalized_type = addon_type(row)
        amount = money(row.get("sttr_valuation"))
        quantity = int(decimal_or_zero(row.get("sttr_stone_quantity")) or decimal_or_zero(row.get("sttr_quantity")) or 1)
        label = clean_text(row.get("sttr_item_name")) or clean_text(row.get("sttr_item_category")) or normalized_type
        addons.append({
            "addon_type": normalized_type,
            "label": label,
            "quantity": max(quantity, 1),
            "weight": weight(row.get("sttr_gs_weight")),
            "rate": amount,
            "amount": amount,
        })
        if normalized_type in {"Diamond", "Swaroski", "Poto", "Kundan"}:
            totals["diamond"] += amount
        elif normalized_type == "Rhodium":
            totals["rhodium"] += amount
        elif normalized_type == "Hallmark":
            totals["hallmark"] += amount
        else:
            totals["other"] += amount
            other_labels.append(label)
    rounded = {key: round(value, 2) for key, value in totals.items()}
    description = ", ".join(dict.fromkeys(other_labels)) or None
    return addons, rounded, description


def parse_entry_date(row: dict[str, Any], fallback: str) -> str:
    raw = clean_text(row.get("sttr_since")) or clean_text(row.get("sttr_add_date"))
    if not raw:
        return fallback
    for fmt in ("%Y-%m-%d %H:%M:%S", "%d %b %Y", "%d %B %Y"):
        try:
            parsed = datetime.strptime(raw, fmt).replace(tzinfo=IST)
            return parsed.isoformat()
        except ValueError:
            continue
    return fallback


def build_stock_item(
    row: dict[str, Any],
    children: list[dict[str, Any]],
    source_sha256: str,
    generated_at: str,
) -> tuple[dict[str, Any] | None, list[str]]:
    flags: list[str] = []
    tag_number = derive_tag_number(row.get("sttr_barcode_prefix"), row.get("sttr_barcode"))
    if tag_number is None:
        return None, ["invalid_non_numeric_tag"]
    if not RESERVED_TAG_MIN <= tag_number <= RESERVED_TAG_MAX:
        return None, [f"tag_outside_reserved_range:{tag_number}"]

    gross = weight(row.get("sttr_gs_weight"))
    net = weight(row.get("sttr_nt_weight"))
    if gross <= 0 or net < 0 or net > gross + 0.001:
        return None, [f"invalid_weights:gross={gross}:net={net}"]
    less = round(max(gross - net, 0), 3)

    metal = clean_text(row.get("sttr_metal_type")) or "Gold"
    purity, touch, purity_flags = normalize_purity(metal, row.get("sttr_purity"))
    flags.extend(purity_flags)
    huid, huid_codes, invalid_huids = normalize_huids(row.get("sttr_hallmark_uid"))
    if invalid_huids:
        flags.append(f"invalid_huids:{','.join(invalid_huids)}")
    making_type, making_rate, making_code, making_flags = normalize_making(row)
    flags.extend(making_flags)
    addons, addon_totals, other_description = build_addons(children)
    image_id = clean_text(row.get("sttr_image_id"))
    if image_id:
        flags.append("legacy_image_file_not_embedded_in_dump")

    entry_date = parse_entry_date(row, generated_at)
    source_id = str(row.get("sttr_id"))
    item = {
        "id": str(tag_number),
        "tag_number": tag_number,
        "item_name": clean_text(row.get("sttr_item_name")) or clean_text(row.get("sttr_item_category")) or f"Legacy item {tag_number}",
        "category": clean_text(row.get("sttr_item_category")) or "Uncategorized",
        "subcategory": clean_text(row.get("sttr_product_type")),
        "metal": metal,
        "piece_count": max(int(decimal_or_zero(row.get("sttr_quantity")) or 1), 1),
        "purity": purity,
        "touch": touch,
        "gross_weight_grams": gross,
        "less_weight_grams": less,
        "packaging_weight_grams": 0.0,
        "melting_ghat_grams": 0.0,
        "net_weight_grams": net,
        "making_code": making_code,
        "making_charges": making_rate,
        "making_charge_type": making_type,
        "making_charge_rate": making_rate,
        "wastage_percent": money(row.get("sttr_wastage")),
        "diamond_charges": addon_totals["diamond"],
        "rhodium_charges": addon_totals["rhodium"],
        "hallmark_charges": round(addon_totals["hallmark"] + money(row.get("sttr_hallmark_charges")), 2),
        "other_charges": addon_totals["other"],
        "other_charges_desc": other_description,
        "addons": addons,
        "huid": huid,
        "has_bis_hallmark": bool(huid_codes or clean_text(row.get("sttr_bis_mark"))),
        "size": clean_text(row.get("sttr_size")),
        "image_urls": [],
        "thumbnail_url": None,
        "status": "in_stock",
        "location": "showroom",
        "shelf": clean_text(row.get("sttr_item_safe_tray")),
        "supplier_id": None,
        "supplier_batch": "OM-OPENING-STOCK-2026-07-18",
        "po_number": None,
        "notes": "Opening stock imported from Online Munim; source did not link a supplier.",
        "migration_source": {
            "system": "Online Munim",
            "dump_sha256": source_sha256,
            "source_table": "stock_transaction",
            "source_id": source_id,
            "source_barcode_prefix": clean_text(row.get("sttr_barcode_prefix")),
            "source_barcode": clean_text(row.get("sttr_barcode")),
            "source_image_id": image_id,
            "source_purity": clean_text(row.get("sttr_purity")),
            "source_making_type": clean_text(row.get("sttr_making_charges_type")),
            "review_flags": flags,
        },
        "invoice_id": None,
        "invoice_date": None,
        "customer_id": None,
        "sale_price": None,
        "entry_date": entry_date,
        "entered_by": "online_munim_import",
        "last_modified": generated_at,
        "modified_by": None,
        "deleted_at": None,
        "firm_id": "NJ",
    }
    return item, flags


def person_name(row: dict[str, Any]) -> str:
    return " ".join(filter(None, [clean_text(row.get("user_fname")), clean_text(row.get("user_lname"))])) or f"Online Munim user {row['user_id']}"


def build_customer(row: dict[str, Any], source_sha256: str, generated_at: str) -> dict[str, Any]:
    return {
        "id": f"om-customer-{row['user_id']}",
        "name": person_name(row),
        "prefix": clean_text(row.get("user_prefix_name")),
        "father_name": clean_text(row.get("user_father_name")),
        "contact": clean_text(row.get("user_mobile")) or clean_text(row.get("user_phone")),
        "address": clean_text(row.get("user_add")),
        "city": clean_text(row.get("user_city")),
        "state": clean_text(row.get("user_state")),
        "village": clean_text(row.get("user_village")),
        "pincode": clean_text(row.get("user_pincode")),
        "aadhar": clean_text(row.get("user_adhaar_card")),
        "pan": clean_text(row.get("user_pan_it_no")),
        "gstin": clean_text(row.get("user_sale_tax_no")),
        "business_name": clean_text(row.get("user_shop_name")),
        "community": None,
        "default_wastage": None,
        "created_at": generated_at,
        "deleted_at": None,
        "migration_source": {"system": "Online Munim", "dump_sha256": source_sha256, "source_user_id": str(row["user_id"])},
    }


def build_supplier(row: dict[str, Any], source_sha256: str, generated_at: str) -> dict[str, Any]:
    return {
        "id": f"om-supplier-{row['user_id']}",
        "name": clean_text(row.get("user_shop_name")) or person_name(row),
        "contact": clean_text(row.get("user_mobile")) or clean_text(row.get("user_phone")),
        "gst_number": clean_text(row.get("user_sale_tax_no")),
        "address": clean_text(row.get("user_add")),
        "city": clean_text(row.get("user_city")),
        "state": clean_text(row.get("user_state")),
        "pin_code": clean_text(row.get("user_pincode")),
        "default_wastage": {},
        "created_at": generated_at,
        "deleted_at": None,
        "migration_source": {"system": "Online Munim", "dump_sha256": source_sha256, "source_user_id": str(row["user_id"])},
    }


def write_json(path: Path, value: Any) -> None:
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=path.parent, delete=False) as handle:
        json.dump(value, handle, indent=2, ensure_ascii=True, sort_keys=True)
        handle.write("\n")
        temp_name = handle.name
    os.chmod(temp_name, 0o600)
    os.replace(temp_name, path)


def write_jsonl(path: Path, rows: Iterable[dict[str, Any]]) -> None:
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=path.parent, delete=False) as handle:
        for row in rows:
            handle.write(json.dumps(row, ensure_ascii=True, sort_keys=True, separators=(",", ":")))
            handle.write("\n")
        temp_name = handle.name
    os.chmod(temp_name, 0o600)
    os.replace(temp_name, path)


def write_stock_csv(path: Path, items: list[dict[str, Any]]) -> None:
    fields = [
        "tag_number", "metal", "category", "item_name", "piece_count", "purity", "touch",
        "gross_weight_grams", "less_weight_grams", "net_weight_grams", "making_charge_type",
        "making_charge_rate", "diamond_charges", "rhodium_charges", "hallmark_charges",
        "other_charges", "huid", "source_id", "review_flags",
    ]
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", newline="", dir=path.parent, delete=False) as handle:
        writer = csv.DictWriter(handle, fieldnames=fields)
        writer.writeheader()
        for item in items:
            source = item["migration_source"]
            writer.writerow({
                **{field: item.get(field) for field in fields},
                "source_id": source["source_id"],
                "review_flags": ";".join(source["review_flags"]),
            })
        temp_name = handle.name
    os.chmod(temp_name, 0o600)
    os.replace(temp_name, path)


def duplicate_contacts(rows: list[dict[str, Any]]) -> dict[str, int]:
    contacts = Counter(row.get("contact") for row in rows if row.get("contact"))
    return {contact: count for contact, count in contacts.items() if count > 1}


def prepare(args: argparse.Namespace) -> None:
    dump_path = Path(args.dump).expanduser().resolve()
    if not dump_path.is_file():
        fail(f"Source dump not found: {dump_path}")
    if not docker_available():
        fail("Docker Desktop must be running for isolated MariaDB staging")

    output_dir = Path(args.output_dir).expanduser().resolve()
    output_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
    os.chmod(output_dir, 0o700)
    source_sha256 = sha256_file(dump_path)
    generated_at = datetime.now(IST).isoformat()
    container = f"navrang-om-stage-{os.getpid()}-{uuid.uuid4().hex[:8]}"
    cleanup = not args.keep_staging

    try:
        run([
            "docker", "run", "-d", "--name", container,
            "-e", "MARIADB_ALLOW_EMPTY_ROOT_PASSWORD=1",
            args.mariadb_image,
            "--character-set-server=utf8mb4", "--collation-server=utf8mb4_general_ci",
        ])
        wait_for_mariadb(container)
        import_dump(container, dump_path)

        main_rows = query_json(container, MAIN_STOCK_SQL)
        child_rows = query_json(container, CHILD_STOCK_SQL)
        table_counts = query_json(container, TABLE_COUNTS_SQL)
        image_summary = query_json(container, IMAGE_SUMMARY_SQL)[0]
        user_rows = query_json(container, USERS_SQL) if args.include_masters else []

        children_by_key: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
        for child in child_rows:
            children_by_key[source_key(child)].append(child)

        stock_items: list[dict[str, Any]] = []
        quarantine: list[dict[str, Any]] = []
        review_counts: Counter[str] = Counter()
        tags_seen: dict[int, str] = {}
        for row in main_rows:
            item, flags = build_stock_item(row, children_by_key[source_key(row)], source_sha256, generated_at)
            if item is None:
                quarantine.append({"source_id": str(row.get("sttr_id")), "reasons": flags, "source_row": row})
                continue
            tag_number = item["tag_number"]
            if tag_number in tags_seen:
                quarantine.append({
                    "source_id": str(row.get("sttr_id")),
                    "reasons": [f"duplicate_tag:{tag_number}:first_source={tags_seen[tag_number]}"],
                    "source_row": row,
                })
                continue
            tags_seen[tag_number] = str(row.get("sttr_id"))
            stock_items.append(item)
            for flag in flags:
                review_counts[flag.split(":", 1)[0]] += 1

        stock_items.sort(key=lambda item: item["tag_number"])
        customers = [build_customer(row, source_sha256, generated_at) for row in user_rows if row.get("user_type") == "CUSTOMER"]
        suppliers = [build_supplier(row, source_sha256, generated_at) for row in user_rows if row.get("user_type") == "SUPPLIER"]

        totals_by_metal: dict[str, dict[str, float | int]] = {}
        for metal in ("Gold", "Silver"):
            rows = [item for item in stock_items if item["metal"] == metal]
            totals_by_metal[metal] = {
                "records": len(rows),
                "piece_count": sum(item["piece_count"] for item in rows),
                "gross_weight_grams": round(sum(item["gross_weight_grams"] for item in rows), 3),
                "net_weight_grams": round(sum(item["net_weight_grams"] for item in rows), 3),
            }

        manifest = {
            "format_version": 1,
            "generated_at": generated_at,
            "source": {
                "filename": dump_path.name,
                "sha256": source_sha256,
                "gzip_bytes": dump_path.stat().st_size,
                "database": DATABASE_NAME,
                "login_id_provided": args.login_id,
                "encrypted": False,
                "format": "gzip-compressed MySQL dump",
            },
            "scope": {
                "stock_filter": ACTIVE_STOCK_WHERE.replace("\n", " "),
                "stock_status": "in_stock",
                "firm_id": "NJ",
                "excluded": [
                    "passwords and access-control records",
                    "historical sales and deleted stock",
                    "journals, ledgers, schemes, loans, attendance, and logs",
                    "stock_transaction_copy (redundant table rejected by modern MariaDB row-size rules)",
                    "image binaries (not present in the supplied dump)",
                ],
            },
            "counts": {
                "source_active_stock_rows": len(main_rows),
                "stock_ready": len(stock_items),
                "stock_quarantined": len(quarantine),
                "source_component_rows": len(child_rows),
                "components_linked_to_active_stock": sum(len(children_by_key[source_key(row)]) for row in main_rows),
                "customers_prepared": len(customers),
                "suppliers_prepared": len(suppliers),
            },
            "totals_by_metal": totals_by_metal,
            "review_flag_counts": dict(sorted(review_counts.items())),
            "customer_duplicate_contact_groups": len(duplicate_contacts(customers)),
            "supplier_duplicate_contact_groups": len(duplicate_contacts(suppliers)),
            "image_summary": image_summary,
            "table_inventory": table_counts,
        }

        write_jsonl(output_dir / "stock_items.jsonl", stock_items)
        write_jsonl(output_dir / "stock_quarantine.jsonl", quarantine)
        write_stock_csv(output_dir / "stock_review.csv", stock_items)
        if args.include_masters:
            write_jsonl(output_dir / "customers.jsonl", customers)
            write_jsonl(output_dir / "suppliers.jsonl", suppliers)
        write_json(output_dir / "manifest.json", manifest)

        file_hashes = {}
        for path in sorted(output_dir.iterdir()):
            if path.is_file() and path.name != "manifest.json":
                file_hashes[path.name] = sha256_file(path)
        manifest["artifact_sha256"] = file_hashes
        write_json(output_dir / "manifest.json", manifest)
        print(json.dumps({
            "output_dir": str(output_dir),
            "source_sha256": source_sha256,
            "stock_ready": len(stock_items),
            "stock_quarantined": len(quarantine),
            "totals_by_metal": totals_by_metal,
        }, indent=2))
    finally:
        if cleanup:
            subprocess.run(["docker", "rm", "-f", container], capture_output=True)
        else:
            print(f"Staging container retained: {container}", file=sys.stderr)


def read_jsonl(path: Path) -> Iterator[dict[str, Any]]:
    with path.open("r", encoding="utf-8") as handle:
        for line_number, line in enumerate(handle, 1):
            if not line.strip():
                continue
            try:
                yield json.loads(line)
            except json.JSONDecodeError as exc:
                fail(f"Invalid JSON in {path} at line {line_number}: {exc}")


def batched(values: list[Any], size: int = 500) -> Iterator[list[Any]]:
    for start in range(0, len(values), size):
        yield values[start:start + size]


def import_stock(args: argparse.Namespace) -> None:
    input_dir = Path(args.input_dir).expanduser().resolve()
    manifest_path = input_dir / "manifest.json"
    stock_path = input_dir / "stock_items.jsonl"
    if not manifest_path.is_file() or not stock_path.is_file():
        fail("input directory must contain manifest.json and stock_items.jsonl")
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    expected_artifact_hash = manifest.get("artifact_sha256", {}).get("stock_items.jsonl")
    if not expected_artifact_hash or sha256_file(stock_path) != expected_artifact_hash:
        fail("stock_items.jsonl does not match the signed manifest")
    source_sha256 = manifest["source"]["sha256"]
    documents = list(read_jsonl(stock_path))
    if len(documents) != manifest["counts"]["stock_ready"]:
        fail("stock document count does not match manifest")

    from pymongo import MongoClient

    model_path = Path(__file__).resolve().parents[1] / "app" / "models" / "stock.py"
    model_spec = importlib.util.spec_from_file_location("online_munim_stock_model", model_path)
    if model_spec is None or model_spec.loader is None:
        fail(f"Could not load stock model from {model_path}")
    model_module = importlib.util.module_from_spec(model_spec)
    model_spec.loader.exec_module(model_module)
    StockItem = model_module.StockItem

    validated = []
    for document in documents:
        validated_doc = StockItem.model_validate(document).model_dump(mode="json")
        validated_doc["deleted_at"] = None
        validated_doc["firm_id"] = document.get("firm_id", "NJ")
        validated.append(validated_doc)

    mongo_uri = args.mongo_uri or os.environ.get("MONGO_URL")
    database_name = args.database or os.environ.get("DB_NAME")
    if not mongo_uri or not database_name:
        fail("MongoDB connection requires --mongo-uri/--database or MONGO_URL/DB_NAME")
    client = MongoClient(mongo_uri, serverSelectionTimeoutMS=10000)
    client.admin.command("ping")
    database = client[database_name]

    conflicts: list[dict[str, Any]] = []
    ids = [document["id"] for document in validated]
    tags = [document["tag_number"] for document in validated]
    for id_batch, tag_batch in zip(batched(ids), batched(tags)):
        conflicts.extend(database.stock_items.find(
            {"$or": [{"id": {"$in": id_batch}}, {"tag_number": {"$in": tag_batch}}]},
            {"_id": 0, "id": 1, "tag_number": 1, "migration_source.dump_sha256": 1},
        ))

    if conflicts:
        already_imported = all(
            row.get("migration_source", {}).get("dump_sha256") == source_sha256
            for row in conflicts
        ) and len(conflicts) == len(validated)
        if already_imported:
            print(json.dumps({"status": "already_imported", "records": len(conflicts)}, indent=2))
            return
        sample = [{"id": row.get("id"), "tag_number": row.get("tag_number")} for row in conflicts[:20]]
        fail(f"destination has {len(conflicts)} conflicting stock records; sample={sample}")

    summary = {
        "mode": "commit" if args.commit else "dry-run",
        "database": database_name,
        "source_sha256": source_sha256,
        "records": len(validated),
        "conflicts": 0,
    }
    if not args.commit:
        print(json.dumps(summary, indent=2))
        return
    if args.confirm_source_sha256 != source_sha256:
        fail("--confirm-source-sha256 must exactly match the SHA-256 in manifest.json")

    timestamp = datetime.now(IST).isoformat()
    run_id = str(uuid.uuid4())
    with client.start_session() as session:
        with session.start_transaction():
            database.stock_items.insert_many(validated, ordered=True, session=session)
            database.migration_runs.insert_one({
                "id": run_id,
                "type": "online_munim_opening_stock",
                "source_sha256": source_sha256,
                "record_count": len(validated),
                "created_at": timestamp,
                "status": "completed",
            }, session=session)
            database.audit_logs.insert_one({
                "id": str(uuid.uuid4()),
                "timestamp": timestamp,
                "action": "online_munim_stock_import",
                "resource_type": "migration_run",
                "resource_id": run_id,
                "user_id": None,
                "username": args.username,
                "user_role": "admin",
                "details": {"source_sha256": source_sha256, "record_count": len(validated)},
                "ip_address": None,
                "firm_id": "NJ",
            }, session=session)
    summary["migration_run_id"] = run_id
    summary["status"] = "completed"
    print(json.dumps(summary, indent=2))


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)

    prepare_parser = commands.add_parser("prepare", help="Stage the dump and create import artifacts")
    prepare_parser.add_argument("--dump", required=True, help="Path to the .sql.gz dump")
    prepare_parser.add_argument("--output-dir", required=True, help="Private output directory")
    prepare_parser.add_argument("--login-id", default="jsknj", help="Source login identifier for the manifest")
    prepare_parser.add_argument("--include-masters", action="store_true", help="Also prepare customer and supplier JSONL files")
    prepare_parser.add_argument("--mariadb-image", default=MARIADB_IMAGE)
    prepare_parser.add_argument("--keep-staging", action="store_true", help="Keep the temporary container for investigation")
    prepare_parser.set_defaults(func=prepare)

    import_parser = commands.add_parser("import-stock", help="Validate or transactionally import prepared stock")
    import_parser.add_argument("--input-dir", required=True)
    import_parser.add_argument("--mongo-uri")
    import_parser.add_argument("--database")
    import_parser.add_argument("--username", default="migration-admin")
    import_parser.add_argument("--commit", action="store_true")
    import_parser.add_argument("--confirm-source-sha256")
    import_parser.set_defaults(func=import_stock)
    return parser


def main() -> int:
    parser = build_parser()
    args = parser.parse_args()
    try:
        args.func(args)
    except (RuntimeError, subprocess.CalledProcessError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
