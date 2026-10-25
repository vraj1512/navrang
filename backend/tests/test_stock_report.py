import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

from app.routers import stock_report
from app.utils.security import get_password_hash


def test_stock_report_password_uses_bcrypt_hash(monkeypatch):
    monkeypatch.setenv("STOCK_REPORT_PASSWORD_HASH", get_password_hash("report-secret"))
    stock_report._require_report_password("report-secret")


def test_stock_report_rejects_wrong_password(monkeypatch):
    monkeypatch.setenv("STOCK_REPORT_PASSWORD_HASH", get_password_hash("report-secret"))
    try:
        stock_report._require_report_password("wrong-secret")
    except Exception as exc:
        assert getattr(exc, "status_code", None) == 403
    else:
        raise AssertionError("wrong report password was accepted")


def test_stock_report_aggregates_gold_by_purity_without_mutating(monkeypatch):
    cursor = SimpleNamespace(to_list=AsyncMock(return_value=[{
        "_id": {"purity": "22K", "touch": "916", "status": "in_stock", "category": "Ring"},
        "item_count": 2,
        "piece_count": 3,
        "gross_weight_grams": 10.5,
        "less_weight_grams": 0.5,
        "packaging_weight_grams": 0,
        "melting_ghat_grams": 0,
        "net_weight_grams": 10,
    }]))
    item_cursor = SimpleNamespace(sort=lambda *_args: item_cursor, to_list=AsyncMock(return_value=[{
        "tag_number": 1001, "item_name": "Ring", "category": "Ring", "purity": "22K", "touch": "916",
        "status": "in_stock", "piece_count": 1, "gross_weight_grams": 5, "net_weight_grams": 5,
    }]))
    # The CA-quality panel counts missing suppliers before rendering.
    collection = SimpleNamespace(aggregate=Mock(return_value=cursor),
                                 find=Mock(return_value=item_cursor),
                                 count_documents=AsyncMock(return_value=0))
    monkeypatch.setattr(stock_report.database, "db", SimpleNamespace(stock_items=collection))
    monkeypatch.setattr(stock_report, "_verify_report_token", lambda *_args: None)

    response = asyncio.run(stock_report.get_stock_report(
        request=SimpleNamespace(),
        x_stock_report_token="token",
        current_user={"username": "admin"},
    ))

    assert response["totals"]["net_weight_grams"] == 10
    assert response["totals"]["fine_weight_grams"] == 9.16
    assert response["by_purity"][0]["purity"] == "22K"
    assert response["item_details"][0]["tag_number"] == 1001
    assert response["item_details"][0]["fine_weight_grams"] == 4.58
    query = collection.aggregate.call_args.args[0][0]["$match"]
    assert {"metal": "Gold"} in query["$and"]
    assert {"status": {"$nin": ["sold", "melted"]}} in query["$and"]
