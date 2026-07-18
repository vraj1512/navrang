import importlib.util
from pathlib import Path


SCRIPT_PATH = Path(__file__).resolve().parents[1] / "scripts" / "online_munim_migration.py"
SPEC = importlib.util.spec_from_file_location("online_munim_migration_under_test", SCRIPT_PATH)
migration = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(migration)


def main_row(**overrides):
    row = {
        "sttr_id": 13389,
        "sttr_item_pre_id": "CHAIN",
        "sttr_item_id": "1",
        "sttr_metal_type": "Gold",
        "sttr_product_type": None,
        "sttr_item_category": "CHAIN",
        "sttr_item_name": "ANTIQUE MARA",
        "sttr_barcode_prefix": "1",
        "sttr_barcode": "3529",
        "sttr_quantity": 3,
        "sttr_purity": "91.6",
        "sttr_wastage": "8.5",
        "sttr_gs_weight": "50.350",
        "sttr_less_weight": None,
        "sttr_nt_weight": "44.570",
        "sttr_making_charges": "850",
        "sttr_making_charges_type": "GM",
        "sttr_hallmark_charges": None,
        "sttr_hallmark_uid": "ABC123, DEF456, GHI789",
        "sttr_bis_mark": "YES",
        "sttr_size": None,
        "sttr_image_id": "2547",
        "sttr_add_date": "18 JUL 2026",
        "sttr_since": None,
        "sttr_location": None,
        "sttr_item_safe_tray": None,
    }
    row.update(overrides)
    return row


def child(category, name, valuation, weight="0", quantity=1):
    return {
        "sttr_id": 1,
        "sttr_barcode_prefix": "1",
        "sttr_barcode": "3529",
        "sttr_item_category": category,
        "sttr_item_name": name,
        "sttr_quantity": quantity,
        "sttr_stone_quantity": quantity,
        "sttr_gs_weight": weight,
        "sttr_valuation": valuation,
    }


def test_tag_number_preserves_online_munim_prefix_and_barcode():
    assert migration.derive_tag_number("1", "001") == 1001
    assert migration.derive_tag_number("1", "3529") == 13529
    assert migration.derive_tag_number(None, "FG") is None


def test_purity_mapping_keeps_supported_rate_keys_and_flags_nonstandard_values():
    assert migration.normalize_purity("Gold", "91.6") == ("22K", "916", [])
    assert migration.normalize_purity("Gold", "83.30") == ("20K", "833", [])

    purity, touch, flags = migration.normalize_purity("Gold", "87.5")
    assert (purity, touch) == ("21K", "875")
    assert flags == ["unsupported_live_rate:21K"]

    assert migration.normalize_purity("Silver", "92.5") == ("Silver", "925", [])


def test_making_charge_units_are_converted_to_pos_units():
    charge_type, rate, _, flags = migration.normalize_making({
        "sttr_making_charges_type": "GM",
        "sttr_making_charges": "850",
    })
    assert (charge_type, rate, flags) == ("/g", 850.0, [])

    charge_type, rate, _, flags = migration.normalize_making({
        "sttr_making_charges_type": "KG",
        "sttr_making_charges": "3550",
    })
    assert (charge_type, rate, flags) == ("/g", 3.55, [])

    charge_type, rate, _, flags = migration.normalize_making({
        "sttr_making_charges_type": "PP",
        "sttr_making_charges": "29700",
    })
    assert (charge_type, rate, flags) == ("Fixed", 29700.0, [])


def test_huid_normalization_recovers_exact_codes_around_legacy_punctuation():
    huid, valid, invalid = migration.normalize_huids("P:- 38ZVSG, 81PB73. BB4C6A, SHORT")
    assert huid == "38ZVSG, 81PB73, BB4C6A"
    assert valid == ["38ZVSG", "81PB73", "BB4C6A"]
    assert invalid == ["SHORT"]


def test_stock_mapping_consolidates_component_rows_without_storing_metal_rate():
    children = [
        child("Diamond", "Swarovski", "1200", "0.25"),
        child("Rodium", "Rodium", "350"),
        child("HM", "Hallmark", "45"),
        child("MOTI", "Moti", "500", "1.2"),
    ]
    item, flags = migration.build_stock_item(
        main_row(),
        children,
        "a" * 64,
        "2026-07-18T12:00:00+05:30",
    )

    assert item is not None
    assert item["tag_number"] == 13529
    assert item["gross_weight_grams"] == 50.35
    assert item["net_weight_grams"] == 44.57
    assert item["less_weight_grams"] == 5.78
    assert item["piece_count"] == 3
    assert item["huid"] == "ABC123, DEF456, GHI789"
    assert item["making_charge_type"] == "/g"
    assert item["making_charge_rate"] == 850.0
    assert item["diamond_charges"] == 1200.0
    assert item["rhodium_charges"] == 350.0
    assert item["hallmark_charges"] == 45.0
    assert item["other_charges"] == 500.0
    assert len(item["addons"]) == 4
    assert "metal_rate" not in item
    assert "gold_rate_per_gram" not in item
    assert "legacy_image_file_not_embedded_in_dump" in flags


def test_invalid_source_tag_is_quarantined():
    item, flags = migration.build_stock_item(
        main_row(sttr_barcode_prefix=None, sttr_barcode="FG"),
        [],
        "a" * 64,
        "2026-07-18T12:00:00+05:30",
    )
    assert item is None
    assert flags == ["invalid_non_numeric_tag"]
