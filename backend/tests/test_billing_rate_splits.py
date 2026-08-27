from pathlib import Path
import sys

import pytest
from pydantic import ValidationError

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.models.billing import InvoiceLineItem
from app.routers import billing


def test_invoice_line_item_accepts_weighted_split_rate():
    item = InvoiceLineItem(
        description="Bangles",
        net_weight=49.39,
        metal_rate=14525.32,
        rate_splits=[
            {"weight": 42.5, "rate": 14497},
            {"weight": 6.89, "rate": 14700},
        ],
    )

    assert item.metal_rate == 14525.32
    assert item.metal_value == pytest.approx(42.5 * 14497 + 6.89 * 14700)
    assert item.model_dump()["rate_splits"] == [
        {"weight": 42.5, "rate": 14497.0},
        {"weight": 6.89, "rate": 14700.0},
    ]


@pytest.mark.parametrize("overrides", [
    {"net_weight": 50, "metal_rate": 14525.32},
    {"net_weight": 49.39, "metal_rate": 14000},
])
def test_invoice_line_item_rejects_inconsistent_split_rate(overrides):
    with pytest.raises(ValidationError):
        InvoiceLineItem(
            description="Bangles",
            rate_splits=[
                {"weight": 42.5, "rate": 14497},
                {"weight": 6.89, "rate": 14700},
            ],
            **overrides,
        )


def test_finalization_rejects_stale_split_rate_money():
    invoice = {
        "id": "draft-1",
        "status": "Draft",
        "firm_id": "NJ",
        "items": [{
            "description": "Bangles",
            "is_unstock": True,
            "net_weight": 49.39,
            "metal_rate": 14525.32,
            "metal_value": 0,
            "rate_splits": [
                {"weight": 42.5, "rate": 14497},
                {"weight": 6.89, "rate": 14700},
            ],
        }],
        "payments": [],
        "grand_total": 100,
        "advance_amount": 0,
    }

    with pytest.raises(billing.HTTPException) as exc_info:
        billing._validate_invoice_for_finalization(invoice, "NJ", None)

    assert exc_info.value.status_code == 422
    assert "metal value" in exc_info.value.detail.lower()
