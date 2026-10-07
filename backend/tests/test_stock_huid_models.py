"""Regression coverage for per-piece HUID normalization on stock records."""

from pathlib import Path
import sys


BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.models.stock import StockHuid, StockItemCreate, normalize_stock_huids


def make_stock(**overrides):
    values = {
        "item_name": "22K Ring",
        "category": "Ring",
        "purity": "22K",
        "touch": "916",
        "gross_weight_grams": 4.5,
    }
    values.update(overrides)
    return StockItemCreate(**values)


def test_normalize_stock_huids_preserves_sanitized_category_and_derived_flag():
    raw = StockHuid.model_construct(
        huid=" ab12cd ",
        weight_grams=2.25,
        issue_date="2026-07-01",
        centre="VAB",
        category=f"  {'R' * 120}  ",
        bis_july2026=False,
    )

    normalized = normalize_stock_huids([raw])[0]

    assert normalized.huid == "AB12CD"
    assert normalized.category == "R" * 100
    assert normalized.bis_july2026 is True


def test_stock_item_create_keeps_piece_category_and_derives_hallmark_fields():
    stock = make_stock(
        piece_count=2,
        huids=[
            {
                "huid": "ab12cd",
                "weight_grams": 2.25,
                "issue_date": "2026-06-30",
                "centre": "SHREEJI",
                "category": "  TOPS  ",
                "bis_july2026": True,
            },
            {
                "huid": "ef34gh",
                "weight_grams": 2.25,
                "issue_date": "2026-07-02",
                "centre": "VAB",
                "category": "EARRINGS",
            },
        ],
    )

    assert [piece.category for piece in stock.huids] == ["TOPS", "EARRINGS"]
    assert [piece.bis_july2026 for piece in stock.huids] == [False, True]
    assert stock.huid == "AB12CD, EF34GH"
    assert stock.hallmark_state == "huid_done"
    assert stock.has_bis_hallmark is True


def test_stock_item_create_keeps_the_two_no_huid_hallmark_choices_distinct():
    without_triangle = make_stock(
        hallmark_state="stamped_no_huid",
        has_bis_hallmark=False,
    )
    bis_without_huid = make_stock(
        hallmark_state="not_hallmarked",
        has_bis_hallmark=True,
    )
    not_hallmarked = make_stock(
        hallmark_state="not_hallmarked",
        has_bis_hallmark=False,
    )

    assert without_triangle.hallmark_state == "stamped_no_huid"
    assert without_triangle.has_bis_hallmark is False
    assert bis_without_huid.hallmark_state == "stamped_no_huid"
    assert bis_without_huid.has_bis_hallmark is True
    assert not_hallmarked.hallmark_state == "not_hallmarked"
    assert not_hallmarked.has_bis_hallmark is False


def test_stock_item_create_cannot_claim_huid_done_without_a_huid():
    stock = make_stock(
        hallmark_state="huid_done",
        has_bis_hallmark=True,
        huids=[],
    )

    assert stock.hallmark_state == "stamped_no_huid"
    assert stock.has_bis_hallmark is True


def test_blank_piece_category_normalizes_to_none():
    normalized = normalize_stock_huids([
        StockHuid(huid="AB12CD", category="   "),
    ])

    assert normalized[0].category is None


def test_stock_item_create_uppercases_and_merges_whitespace_for_catalog_fields():
    stock = make_stock(item_name="  Ladies   Ring  ", category=" mangalsutra ")

    assert stock.item_name == "LADIES RING"
    assert stock.category == "MANGALSUTRA"
