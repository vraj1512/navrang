import asyncio
import importlib.util
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from app.models.stock import StockItemCreate


STOCK_PATH = Path(__file__).resolve().parents[1] / "app" / "routers" / "stock.py"
STOCK_SPEC = importlib.util.spec_from_file_location("stock_import_workflow_stock", STOCK_PATH)
stock = importlib.util.module_from_spec(STOCK_SPEC)
STOCK_SPEC.loader.exec_module(stock)

IMPORT_PATH = Path(__file__).resolve().parents[1] / "app" / "routers" / "stock_import.py"
IMPORT_SPEC = importlib.util.spec_from_file_location("stock_import_workflow_router", IMPORT_PATH)
stock_import = importlib.util.module_from_spec(IMPORT_SPEC)
IMPORT_SPEC.loader.exec_module(stock_import)


def pending_import():
    return {"munim_ref": "RING714", "import_status": "pending"}


def create_payload(**overrides):
    values = {
        "item_name": "Ladies Ring",
        "category": "RING",
        "purity": "22K",
        "touch": "916",
        "gross_weight_grams": 4.25,
        "migration_source": {"type": "munim_import", "munim_ref": "RING714"},
    }
    values.update(overrides)
    return StockItemCreate(**values)


def test_stock_create_keeps_three_piece_mixed_pendant_count():
    payload = create_payload(
        item_name="TOPS BUTTI",
        category="PENDENT SET",
        piece_count=3,
        huids=[
            {"huid": "QRP11S"},
            {"huid": "QM3NLF"},
            {"huid": "AB12CD"},
        ],
    )
    assert payload.piece_count == 3


def test_linked_stock_reconciliation_repairs_two_piece_hallmark():
    update = stock_import._reconcile_linked_stock(
        {
            "category": "TOPS",
            "item_name": "EARINGS",
            "piece_count": 1,
            "huids": [{"huid": "QRP11S"}, {"huid": "QM3NLF"}],
        },
        {
            "piece_count": 1,
            "hallmark_charges": 75,
            "addons": [{"addon_type": "Hallmark", "quantity": 1, "rate": 75, "amount": 75}],
        },
    )
    assert update["piece_count"] == 2
    assert update["hallmark_charges"] == 150.0
    assert update["addons"][0]["quantity"] == 2
    assert update["addons"][0]["amount"] == 150.0


def test_hallmark_addons_are_deduplicated_and_fixed_at_75_per_piece():
    addons = stock._canonicalize_stock_addons([
        {"addon_type": "Hallmark", "quantity": 1, "rate": 500, "amount": 500},
        {"addon_type": "Diamond", "quantity": 1, "rate": 100, "amount": 100},
        {"addon_type": "Hallmark", "quantity": 9, "rate": 999, "amount": 999},
    ], 3)

    hallmark_rows = [addon for addon in addons if addon["addon_type"] == "Hallmark"]
    assert hallmark_rows == [{
        "addon_type": "Hallmark",
        "label": "Hallmark",
        "quantity": 3,
        "weight": 0.0,
        "rate": 75.0,
        "amount": 225.0,
    }]
    assert stock._rollup_stock_addons(addons)["hallmark_charges"] == 225.0


def test_pending_munim_import_allows_staff_to_save_before_photos(monkeypatch):
    staging = SimpleNamespace(find_one=AsyncMock(return_value=pending_import()))
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(munim_import_staging=staging))

    prepared = asyncio.run(stock._prepare_stock_create_data(
        create_payload(),
        current_user={"id": "staff-1", "username": "vivek", "role": "staff", "allowed_modules": ["stock_import"]},
    ))

    assert prepared["image_urls"] == []
    assert prepared["batch_id"] is None
    assert prepared["migration_source"] == {"type": "munim_import", "munim_ref": "RING714"}
    assert prepared["supplier_purity"] == 92
    assert prepared["purity"] == "22K"
    assert prepared["touch"] == "916"
    staging.find_one.assert_awaited_once_with({"munim_ref": "RING714"})


def test_munim_import_rejects_completed_reference(monkeypatch):
    staging = SimpleNamespace(find_one=AsyncMock(return_value={"munim_ref": "RING714", "import_status": "imported"}))
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(munim_import_staging=staging))

    with pytest.raises(stock.HTTPException) as exc_info:
        asyncio.run(stock._prepare_stock_create_data(
            create_payload(),
            current_user={"id": "staff-1", "username": "vivek", "role": "staff", "allowed_modules": ["stock_import"]},
        ))

    assert exc_info.value.status_code == 409
    assert "no longer pending" in exc_info.value.detail


def test_non_import_staff_entry_still_requires_a_jewellery_photo(monkeypatch):
    monkeypatch.setattr(stock.database, "db", SimpleNamespace())
    plain = StockItemCreate(
        item_name="Ladies Ring",
        category="RING",
        purity="22K",
        touch="916",
        gross_weight_grams=4.25,
    )

    with pytest.raises(stock.HTTPException) as exc_info:
        asyncio.run(stock._prepare_stock_create_data(
            plain,
            current_user={"id": "staff-1", "username": "vivek", "role": "staff", "allowed_modules": ["stock_import"]},
        ))

    assert exc_info.value.status_code == 422
    assert exc_info.value.detail == "Staff stock entry requires: jewellery image"


@pytest.mark.parametrize(
    ("source", "expected"),
    [
        ({"purity": "91.6", "touch": "", "supplier_purity": None}, (92, "22K", "916")),
        ({"purity": "87.5", "touch": "", "supplier_purity": "92"}, (87.5, "21K", "875")),
        ({"purity": "", "touch": "833", "supplier_purity": None}, (84, "20K", "833")),
        ({"purity": "83.30", "touch": "", "supplier_purity": "92"}, (84, "20K", "833")),
        ({"purity": "75.50", "touch": "", "supplier_purity": "92"}, (75, "18K", "750")),
        ({"purity": "750", "touch": "", "supplier_purity": None}, (75, "18K", "750")),
        ({"purity": "", "touch": "585", "supplier_purity": None}, (58.5, "14K", "585")),
    ],
)
def test_import_prefill_normalizes_legacy_purity_for_pos(source, expected):
    prefill = stock_import._prefill(source)
    assert (prefill["supplier_purity"], prefill["purity"], prefill["touch"]) == expected


def test_import_prefill_accepts_legacy_21k_for_pos():
    prefill = stock_import._prefill({"purity": "87.5", "touch": "", "supplier_purity": "92"})
    assert prefill["supplier_purity"] == 87.5
    assert prefill["purity"] == "21K"
    assert prefill["touch"] == "875"
    assert "purity_import_issue" not in prefill


@pytest.mark.parametrize(
    ("doc", "expected_count"),
    [
        ({"category": "TOPS", "item_name": "EARINGS", "piece_count": 1}, 2),
        ({"category": "Pendant Set", "item_name": "PENDAL SET", "piece_count": 1}, 3),
        ({"category": "Unknown", "piece_count": 1, "huids": [{"huid": "QRP11S"}, {"huid": "QM3NLF"}]}, 2),
    ],
)
def test_import_prefill_reconciles_physical_piece_count(doc, expected_count):
    assert stock_import._prefill(doc)["piece_count"] == expected_count


def test_import_prefill_handles_malformed_piece_count():
    assert stock_import._prefill({"category": "TOPS", "piece_count": "oops"})["piece_count"] == 2
    assert stock_import._prefill({"category": "Ring", "piece_count": "2.5"})["piece_count"] == 2
    assert stock_import._prefill({"category": "Ring", "piece_count": "Infinity"})["piece_count"] == 1


def test_import_prefill_replaces_legacy_net_huid_weight_with_gross_weight():
    prefill = stock_import._prefill({
        "munim_ref": "RING407",
        "munim_barcode": "11693",
        "item_name": "Gents Ring",
        "category": "RING",
        "gross_weight_grams": 7.043,
        "less_weight_grams": 0.1,
        "piece_count": 1,
        "huids": [{
            "huid": "FXKUCC",
            "weight_grams": 6.943,
            "issue_date": None,
            "centre": "OTHER",
        }],
    })

    assert prefill["piece_count"] == 1
    assert prefill["huids"] == [{
        "huid": "FXKUCC",
        "weight_grams": 7.043,
        "issue_date": None,
        "centre": "OTHER",
    }]


def test_import_queue_search_includes_legacy_and_per_piece_huids(monkeypatch):
    class EmptyCursor:
        def sort(self, *_args):
            return self

        def limit(self, *_args):
            return self

        def __aiter__(self):
            return self

        async def __anext__(self):
            raise StopAsyncIteration

    class StagingCollection:
        def __init__(self):
            self.query = None

        def find(self, query):
            self.query = query
            return EmptyCursor()

    staging = StagingCollection()
    monkeypatch.setattr(stock_import.database, "db", SimpleNamespace(munim_import_staging=staging))

    result = asyncio.run(stock_import.import_queue(
        status="pending",
        search="FXKUCC",
        category="",
        limit=50,
        current_user={},
    ))

    assert result == {"items": [], "count": 0}
    assert {"huid": {"$regex": "FXKUCC", "$options": "i"}} in staging.query["$or"]
    assert {"huids.huid": {"$regex": "FXKUCC", "$options": "i"}} in staging.query["$or"]

    asyncio.run(stock_import.import_queue(
        status="pending", search="13060", category="TOPS", limit=50, current_user={}
    ))
    assert staging.query["category"] == "TOPS"
    assert {"munim_barcode": {"$regex": "13060", "$options": "i"}} in staging.query["$or"]
    assert any("gross_weight_grams" in clause for clause in staging.query["$or"])


def test_munim_import_accepts_legacy_21k_purity(monkeypatch):
    staging = SimpleNamespace(find_one=AsyncMock(return_value=pending_import()))
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(munim_import_staging=staging))

    prepared = asyncio.run(stock._prepare_stock_create_data(
        create_payload(purity="21K", touch="875", supplier_purity=None),
        current_user={"id": "admin-1", "username": "vraj", "role": "admin", "allowed_modules": ["stock_import"]},
    ))

    assert prepared["supplier_purity"] == 87.5
    assert prepared["purity"] == "21K"
    assert prepared["touch"] == "875"


def test_legacy_21k_stock_accepts_20k_huid_manager_purity():
    item = create_payload(
        purity="21K",
        touch="875",
        supplier_purity=87.5,
        piece_count=1,
        huids=[{
            "huid": "ABC123",
            "weight_grams": 4.25,
            "issue_date": "2026-06-01",
            "centre": "VAB",
            "category": "RING",
        }],
    )
    entries = [{
        "huid": "ABC123",
        "purity": "833",
        "weight_grams": 4.25,
        "issue_date": "2026-06-01",
        "centre": "VAB",
        "category": "RING",
    }]

    assert stock._validate_huid_manager_claims(item, entries) == ["ABC123"]


def test_munim_import_saves_reviewed_purity_as_canonical_pos_values(monkeypatch):
    staging = SimpleNamespace(find_one=AsyncMock(return_value=pending_import()))
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(munim_import_staging=staging))

    prepared = asyncio.run(stock._prepare_stock_create_data(
        create_payload(purity="18K", touch="750", supplier_purity=75),
        current_user={"id": "admin-1", "username": "vraj", "role": "admin", "allowed_modules": ["stock_import"]},
    ))

    assert prepared["supplier_purity"] == 75
    assert prepared["purity"] == "18K"
    assert prepared["touch"] == "750"


def test_munim_import_preparation_keeps_per_piece_huid_categories_for_catalog(monkeypatch):
    staging = SimpleNamespace(find_one=AsyncMock(return_value=pending_import()))
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(munim_import_staging=staging))

    prepared = asyncio.run(stock._prepare_stock_create_data(
        create_payload(huids=[
            {"huid": "AB12CD", "category": "Bangle"},
            {"huid": "EF34GH", "category": "Pendant Set"},
        ]),
        current_user={"id": "admin-1", "username": "vraj", "role": "admin", "allowed_modules": ["stock_import"]},
    ))

    assert [piece["category"] for piece in prepared["huids"]] == ["Bangle", "Pendant Set"]


def test_munim_import_rejects_contradictory_purity_fields(monkeypatch):
    staging = SimpleNamespace(find_one=AsyncMock(return_value=pending_import()))
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(munim_import_staging=staging))

    with pytest.raises(stock.HTTPException) as exc_info:
        asyncio.run(stock._prepare_stock_create_data(
            create_payload(purity="18K", touch="750", supplier_purity=92),
            current_user={"id": "admin-1", "username": "vraj", "role": "admin", "allowed_modules": ["stock_import"]},
        ))

    assert exc_info.value.status_code == 422
    assert "Choose a POS purity" in exc_info.value.detail


def test_catalog_mapping_rejects_chained_replacements():
    with pytest.raises(stock_import.HTTPException) as exc_info:
        stock_import._catalog_mapping({"LRING": "LADIES RING", "LADIES RING": "Ladies Ring"}, "Item name")

    assert exc_info.value.status_code == 422
    assert "cannot chain" in exc_info.value.detail


def test_catalog_mapping_keeps_only_real_normalized_changes():
    result = stock_import._catalog_mapping({" LRING ": "Ladies Ring", "RING": " RING "}, "Item name")
    assert result == {"LRING": "Ladies Ring"}


def test_mark_imported_requires_matching_migration_source(monkeypatch):
    staging = SimpleNamespace(find_one=AsyncMock(return_value=pending_import()), update_one=AsyncMock())
    stock_items = SimpleNamespace(find_one=AsyncMock(return_value=None))
    monkeypatch.setattr(stock_import.database, "db", SimpleNamespace(
        munim_import_staging=staging,
        stock_items=stock_items,
    ))
    monkeypatch.setattr(stock_import, "create_audit_log", AsyncMock())

    with pytest.raises(stock_import.HTTPException) as exc_info:
        asyncio.run(stock_import.mark_imported(
            "RING714",
            stock_import.MarkImportedRequest(tag_number=14001),
            request=SimpleNamespace(client=None),
            current_user={"id": "admin-1", "username": "vraj", "role": "admin"},
        ))

    assert exc_info.value.status_code == 409
    stock_items.find_one.assert_awaited_once_with({
        "tag_number": 14001,
        "deleted_at": None,
        "migration_source.type": "munim_import",
        "migration_source.munim_ref": "RING714",
    })
    staging.update_one.assert_not_awaited()
