from pathlib import Path
import sys

import pytest
from pydantic import ValidationError


BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.models.billing import InvoiceLineItem


def make_item(**overrides):
    return InvoiceLineItem(description="Ladies Ring", **overrides)


def test_invoice_line_item_keeps_primary_and_additional_images():
    item = make_item(
        item_image="/api/images/front.jpg",
        item_images=["/api/images/front.jpg", "/api/images/side.jpg"],
    )

    assert item.item_image == "/api/images/front.jpg"
    assert item.item_images == ["/api/images/front.jpg", "/api/images/side.jpg"]


def test_invoice_line_item_limits_photos_to_five():
    with pytest.raises(ValidationError):
        make_item(item_images=[f"/api/images/{index}.jpg" for index in range(6)])
