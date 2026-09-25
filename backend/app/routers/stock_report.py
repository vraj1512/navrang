"""Admin-only read-only stock weight and purity report."""

from datetime import timedelta
import os
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel, Field
from slowapi import Limiter
from slowapi.util import get_remote_address

from app import database
from app.dependencies import require_role
from app.models.user import UserRole
from app.utils.datetime_utils import get_ist_now_isoformat
from app.utils.security import create_access_token, decode_token, verify_password

router = APIRouter(prefix="/stock-report", tags=["Stock Report"])
def _safe_remote_address(request=None):
    """Return client IP when a Request is available, otherwise a safe fallback."""
    try:
        return get_remote_address(request)
    except Exception:
        return "no-request"



class StockReportUnlock(BaseModel):
    password: str = Field(..., min_length=1, max_length=256)


def _require_report_password(password: str) -> None:
    password_hash = os.getenv("STOCK_REPORT_PASSWORD_HASH", "").strip()
    if not password_hash or not verify_password(password, password_hash):
        raise HTTPException(status_code=403, detail="Stock report password is incorrect")


def _verify_report_token(token: str, current_user: dict) -> None:
    if not token:
        raise HTTPException(status_code=403, detail="Stock report unlock required")
    try:
        payload = decode_token(token)
    except Exception:
        raise HTTPException(status_code=403, detail="Stock report unlock expired")
    if (
        payload.get("type") != "stock_report_access"
        or payload.get("sub") != current_user.get("username")
    ):
        raise HTTPException(status_code=403, detail="Stock report unlock invalid")


def _touch_value(raw: Any, purity: str) -> float:
    try:
        value = float(raw or 0)
        if value > 1:
            return value
    except (TypeError, ValueError):
        pass
    return {"22K": 916.0, "21K": 875.0, "20K": 833.0, "18K": 750.0, "14K": 585.0}.get(
        str(purity or "").upper().replace(" ", ""), 0.0
    )


def _round_row(row: dict) -> dict:
    for key in ("gross_weight_grams", "less_weight_grams", "packaging_weight_grams", "melting_ghat_grams", "net_weight_grams", "og_net_weight_grams", "fine_weight_grams"):
        row[key] = round(float(row.get(key) or 0), 3)
    return row


@router.post("/unlock")
async def unlock_stock_report(
    request: Request,
    body: StockReportUnlock,
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Issue a short-lived in-memory frontend token after admin/password checks."""
    _require_report_password(body.password)
    token = create_access_token(
        {"type": "stock_report_access", "sub": current_user.get("username")},
        expires_delta=timedelta(minutes=15),
    )
    return {"access_token": token, "expires_in_seconds": 900}


@router.get("")
async def get_stock_report(
    request: Request,
    x_stock_report_token: str = Header("", alias="X-Stock-Report-Token"),
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Return current on-hand gold stock only; never mutates inventory."""
    _verify_report_token(x_stock_report_token, current_user)
    active_match = {
        "$and": [
            {"metal": "Gold"},
            {"$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]},
            {"status": {"$nin": ["sold", "melted"]}},
        ]
    }
    pipeline = [
        {"$match": active_match},
        {"$project": {
            "item_name": 1,
            "category": 1,
            "purity": 1,
            "touch": 1,
            "status": 1,
            "piece_count": {"$convert": {"input": "$piece_count", "to": "double", "onError": 1, "onNull": 1}},
            "gross_weight_grams": {"$convert": {"input": "$gross_weight_grams", "to": "double", "onError": 0, "onNull": 0}},
            "less_weight_grams": {"$convert": {"input": "$less_weight_grams", "to": "double", "onError": 0, "onNull": 0}},
            "packaging_weight_grams": {"$convert": {"input": "$packaging_weight_grams", "to": "double", "onError": 0, "onNull": 0}},
            "melting_ghat_grams": {"$convert": {"input": "$melting_ghat_grams", "to": "double", "onError": 0, "onNull": 0}},
            "net_weight_grams": {"$convert": {"input": "$net_weight_grams", "to": "double", "onError": 0, "onNull": 0}},
            "og_net_weight_grams": {"$convert": {"input": "$og_net_weight_grams", "to": "double", "onError": 0, "onNull": 0}},
        }},
        {"$group": {
            "_id": {"purity": "$purity", "touch": "$touch", "status": "$status", "category": "$category"},
            "item_count": {"$sum": 1},
            "piece_count": {"$sum": "$piece_count"},
            "gross_weight_grams": {"$sum": "$gross_weight_grams"},
            "less_weight_grams": {"$sum": "$less_weight_grams"},
            "packaging_weight_grams": {"$sum": "$packaging_weight_grams"},
            "melting_ghat_grams": {"$sum": "$melting_ghat_grams"},
            "net_weight_grams": {"$sum": "$net_weight_grams"},
            "og_net_weight_grams": {"$sum": "$og_net_weight_grams"},
        }},
        {"$sort": {"_id.purity": 1, "_id.touch": 1, "_id.category": 1, "_id.status": 1}},
    ]
    grouped = await database.db.stock_items.aggregate(pipeline).to_list(length=None)
    rows = []
    purity_totals = {}
    totals = {"item_count": 0, "piece_count": 0, "gross_weight_grams": 0.0, "less_weight_grams": 0.0, "packaging_weight_grams": 0.0, "melting_ghat_grams": 0.0, "net_weight_grams": 0.0, "og_net_weight_grams": 0.0, "fine_weight_grams": 0.0}
    for doc in grouped:
        key = doc.get("_id") or {}
        purity = str(key.get("purity") or "Unknown")
        touch = _touch_value(key.get("touch"), purity)
        row = {
            "purity": purity,
            "touch": touch,
            "status": key.get("status") or "unknown",
            "category": key.get("category") or "Uncategorised",
            "item_count": int(doc.get("item_count") or 0),
            "piece_count": int(doc.get("piece_count") or 0),
            "gross_weight_grams": doc.get("gross_weight_grams", 0),
            "less_weight_grams": doc.get("less_weight_grams", 0),
            "packaging_weight_grams": doc.get("packaging_weight_grams", 0),
            "melting_ghat_grams": doc.get("melting_ghat_grams", 0),
            "net_weight_grams": doc.get("net_weight_grams", 0),
            "og_net_weight_grams": doc.get("og_net_weight_grams", 0),
        }
        row["fine_weight_grams"] = float(row["net_weight_grams"] or 0) * touch / 1000.0
        row = _round_row(row)
        rows.append(row)
        purity_row = purity_totals.setdefault(purity, {"purity": purity, "touch": touch, "item_count": 0, "piece_count": 0, "net_weight_grams": 0.0, "fine_weight_grams": 0.0})
        for key_name in ("item_count", "piece_count"):
            purity_row[key_name] += row[key_name]
        for key_name in ("net_weight_grams", "fine_weight_grams"):
            purity_row[key_name] += row[key_name]
        for key_name in totals:
            totals[key_name] += row.get(key_name, 0)
    totals = _round_row(totals)
    item_projection = {
        "_id": 0, "tag_number": 1, "barcode": 1, "item_name": 1, "category": 1,
        "subcategory": 1, "purity": 1, "touch": 1, "status": 1, "piece_count": 1,
        "gross_weight_grams": 1, "less_weight_grams": 1, "packaging_weight_grams": 1,
        "melting_ghat_grams": 1, "net_weight_grams": 1, "og_net_weight_grams": 1, "batch_id": 1,
        "supplier_name": 1, "location": 1, "shelf": 1, "storage_location_name": 1,
        "has_bis_hallmark": 1,
    }
    item_documents = await database.db.stock_items.find(active_match, item_projection).sort(
        [("purity", 1), ("category", 1), ("item_name", 1)]
    ).to_list(length=None)
    item_details = []
    for item in item_documents:
        purity = str(item.get("purity") or "Unknown")
        touch = _touch_value(item.get("touch"), purity)
        detail = {
            "tag_number": item.get("tag_number") or item.get("barcode") or "",
            "item_name": item.get("item_name") or "Unnamed item",
            "category": item.get("category") or "Uncategorised",
            "subcategory": item.get("subcategory") or "",
            "purity": purity,
            "touch": touch,
            "status": item.get("status") or "unknown",
            "piece_count": int(float(item.get("piece_count") or 1)),
            "gross_weight_grams": float(item.get("gross_weight_grams") or 0),
            "less_weight_grams": float(item.get("less_weight_grams") or 0),
            "packaging_weight_grams": float(item.get("packaging_weight_grams") or 0),
            "melting_ghat_grams": float(item.get("melting_ghat_grams") or 0),
            "net_weight_grams": float(item.get("net_weight_grams") or 0),
            "og_net_weight_grams": float(item.get("og_net_weight_grams") or 0),
            "batch_id": item.get("batch_id") or "",
            "supplier_name": item.get("supplier_name") or "",
            "location": item.get("location") or "",
            "shelf": item.get("shelf") or "",
            "storage_location_name": item.get("storage_location_name") or "",
            "has_bis_hallmark": bool(item.get("has_bis_hallmark")),
        }
        detail["fine_weight_grams"] = detail["net_weight_grams"] * touch / 1000.0
        item_details.append(_round_row(detail))
    
    # Data quality warnings for CA compliance
    warnings = []
    missing_supplier = await database.db.stock_items.count_documents({
        **active_match,
        "$or": [{"supplier_name": {"$exists": False}}, {"supplier_name": None}, {"supplier_name": ""}]
    })
    if missing_supplier > 0:
        warnings.append({
            "type": "missing_supplier",
            "count": missing_supplier,
            "message": f"{missing_supplier} items missing supplier name"
        })
    
    missing_batch = await database.db.stock_items.count_documents({
        **active_match,
        "$or": [{"batch_id": {"$exists": False}}, {"batch_id": None}, {"batch_id": ""}]
    })
    if missing_batch > 0:
        warnings.append({
            "type": "missing_batch",
            "count": missing_batch,
            "message": f"{missing_batch} items missing batch ID"
        })
    
    return {
        "generated_at": get_ist_now_isoformat(),
        "scope": "current_gold_stock_excluding_sold_and_melted",
        "totals": totals,
        "by_purity": [_round_row(value) for value in purity_totals.values()],
        "details": rows,
        "item_details": item_details,
        "data_quality_warnings": warnings,
    }
