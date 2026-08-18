"""Focused coverage for jewellery-entry image archive behavior."""

import io
from pathlib import Path
import sys

import pytest
from PIL import Image
from pydantic import ValidationError

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.routers.r2_images import (
    EntryImageDownloadRequest,
    EntryImageRotationUpdate,
    _entry_image_rotation,
    _entry_item_image_references,
    _rotate_image_bytes,
)


def test_entry_images_keep_legacy_single_photo_fallback():
    assert _entry_item_image_references({
        "jewellery_images": [],
        "jewellery_image": "/api/images/legacy-ring.jpg",
    }) == ["/api/images/legacy-ring.jpg"]


def test_entry_images_keep_both_legacy_and_multi_photo_references():
    assert _entry_item_image_references({
        "jewellery_image": "/api/images/legacy-ring.jpg",
        "jewellery_images": [
            "/api/images/legacy-ring.jpg",
            "/api/images/side-ring.jpg",
        ],
    }) == [
        "/api/images/legacy-ring.jpg",
        "/api/images/side-ring.jpg",
    ]


def test_saved_rotation_is_limited_to_supported_quarter_turns():
    assert _entry_image_rotation({"jewellery_image_rotations": [180]}, 0) == 180
    assert _entry_image_rotation({"jewellery_image_rotations": [45]}, 0) == 0
    assert _entry_image_rotation({}, 3) == 0

    with pytest.raises(ValidationError):
        EntryImageRotationUpdate(
            entry_id="entry-1",
            item_index=0,
            image_index=0,
            rotation=45,
        )


def test_rotated_download_bytes_swap_dimensions_clockwise():
    source = Image.new("RGB", (2, 3), "red")
    encoded = io.BytesIO()
    source.save(encoded, format="PNG")

    rotated, content_type = _rotate_image_bytes(
        encoded.getvalue(),
        90,
        "uploads/ring.png",
        "image/png",
    )

    with Image.open(io.BytesIO(rotated)) as result:
        assert result.size == (3, 2)
    assert content_type == "image/png"


def test_zip_request_deduplicates_only_at_export_boundary_contract():
    request = EntryImageDownloadRequest(images=[
        {"entry_id": "entry-1", "item_index": 0, "image_index": 0},
        {"entry_id": "entry-1", "item_index": 0, "image_index": 1},
    ])

    assert len(request.images) == 2
