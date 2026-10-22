"""HTTP contract tests for exhibition business-card capture.

Drives the real FastAPI route through a TestClient, so the multipart parsing,
the optional back-side parameter, the OCR quality gate and the JSON response
model are all exercised as the phone actually calls them. Only auth and the
audit log are replaced.

These tests exist because a real photographed card once produced pure noise
("SS RSA EESSESA SG SSS SSS SSS"), filled the form with garbage and flooded the
review screen with around a hundred junk lines. The cases below are the
regression guard for that.
"""
import io
import shutil

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from unittest.mock import AsyncMock

from app.dependencies import require_supplier_access
from app.routers import suppliers as suppliers_module

pytestmark = pytest.mark.skipif(
    shutil.which("tesseract") is None,
    reason="tesseract binary not installed in this environment",
)

CARD_TEXT = [
    "Satvam Gold",
    "Subhash Mehta",
    "+91 98198 27731",
    "Shop No. 4, Mirza Street",
    "Mumbai - 400 003",
]


def _font(size):
    # Prefer a real Latin font: the bundled bitmap default is a poor stand-in
    # for a printed card and hides layout problems.
    for path in (
        "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
        "/usr/share/fonts/truetype/noto/NotoSerif-Regular.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ):
        try:
            return ImageFont.truetype(path, size)
        except Exception:  # noqa: BLE001 - try the next candidate
            continue
    try:
        return ImageFont.load_default(size)
    except TypeError:  # older Pillow cannot size the default font
        return ImageFont.load_default()


def _card_image(rotate=90, noisy_background=True):
    """A pale card carrying text, photographed sideways on a dark surround.

    Mirrors how the cards are actually shot: phone held however it was held, on
    a wooden table or an exhibition stand.

    The card is pasted fully inside the frame on purpose. If it overhangs the
    edge the leading characters of every line are genuinely missing from the
    photo, and the fixture would then be testing a truncated card rather than
    the card itself.
    """
    card = Image.new("RGB", (620, 300), (245, 238, 190))
    draw = ImageDraw.Draw(card)
    y = 24
    for line in CARD_TEXT:
        draw.text((28, y), line, fill=(20, 20, 20), font=_font(30))
        y += 50

    if rotate:
        card = card.rotate(rotate, expand=True)

    frame = (1000, 800)
    if noisy_background:
        background = Image.effect_noise(frame, 60).convert("RGB")
        background = background.point(lambda value: int(value * 0.45))
    else:
        background = Image.new("RGB", frame, (250, 250, 250))

    left = (frame[0] - card.width) // 2
    top = (frame[1] - card.height) // 2
    background.paste(card, (left, top))

    buffer = io.BytesIO()
    background.save(buffer, format="JPEG", quality=88)
    return buffer.getvalue()


def _unreadable_image():
    """Far too dark and blurred to be legible."""
    image = Image.open(io.BytesIO(_card_image())).convert("RGB")
    image = image.point(lambda value: int(value * 0.30))
    image = image.filter(ImageFilter.GaussianBlur(7))
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG", quality=70)
    return buffer.getvalue()


@pytest.fixture(params=[0, 90, 180, 270])
def rotate(request):
    """Every way up a phone can be held when photographing a card."""
    return request.param


@pytest.fixture()
def client(monkeypatch):
    # Stub the audit write so tests never touch the audit trail.
    monkeypatch.setattr(suppliers_module, "create_audit_log", AsyncMock(return_value=None))

    app = FastAPI()
    app.include_router(suppliers_module.router, prefix="/api")
    app.dependency_overrides[require_supplier_access] = lambda: {
        "username": "tester", "role": "admin",
    }
    with TestClient(app) as test_client:
        yield test_client


def _post(client, files):
    return client.post("/api/suppliers/card-capture", files=files)


def test_sideways_card_on_a_busy_background_is_read(client):
    response = _post(client, {"image": ("front.jpg", _card_image(), "image/jpeg")})
    assert response.status_code == 200

    body = response.json()
    fields = body["fields"]

    # The full firm name is asserted, not just part of it: losing the leading
    # characters of each line is exactly what a crop that shaves the card edge
    # looks like.
    assert fields["firm_name"] == "Satvam Gold"
    assert fields["name"] == "Subhash Mehta"
    assert fields["contact"] == "9819827731"
    assert fields["city"] == "Mumbai"
    assert body["two_sided"] is False
    assert body["quality"] > 0.5


def test_the_card_is_read_however_it_is_rotated(client, rotate):
    """A sideways or upside-down card must still be read correctly.

    This was broken: upside-down text scores well on any "looks like a word"
    measure, so the orientation search confidently chose the wrong way up and
    the supplier was filed under gibberish.
    """
    response = _post(client, {"image": ("card.jpg", _card_image(rotate=rotate), "image/jpeg")})
    assert response.status_code == 200

    fields = response.json()["fields"]
    assert fields["firm_name"] == "Satvam Gold"
    assert fields["name"] == "Subhash Mehta"
    assert fields["city"] == "Mumbai"


def test_the_card_is_not_shaved_at_its_edges(client):
    """A crop that clips the card cuts the start off every line.

    Seen for real as 'vam Gold' / 'bhash Mehta' / 'op No. 4' when the card sat
    at the very edge of the frame.
    """
    response = _post(client, {"image": ("front.jpg", _card_image(), "image/jpeg")})
    text = response.json()["raw_text"]
    assert "Satvam" in text
    assert "Subhash" in text
    assert "Shop No. 4" in text


def test_noise_is_never_offered_as_unidentified_text(client):
    """The flood: ~100 junk lines must never reach the review screen."""
    response = _post(client, {"image": ("front.jpg", _card_image(), "image/jpeg")})
    assert response.status_code == 200
    assert len(response.json()["unmatched_lines"]) <= 12


def test_absent_fields_are_null_and_never_empty_strings(client):
    response = _post(client, {"image": ("front.jpg", _card_image(), "image/jpeg")})
    fields = response.json()["fields"]
    for key, value in fields.items():
        assert value != "", f"{key} came back as an empty string instead of null"


def test_an_unreadable_photo_gets_a_retake_request_and_no_invented_data(client):
    response = _post(client, {"image": ("bad.jpg", _unreadable_image(), "image/jpeg")})
    assert response.status_code == 200

    body = response.json()
    assert body["fields"]["firm_name"] is None
    assert body["fields"]["contact"] is None
    assert body["unmatched_lines"] == []
    assert body["quality"] < 0.35
    assert any("retake" in warning.lower() for warning in body["warnings"])


def test_back_side_is_accepted_and_merged(client):
    response = _post(client, {
        "image": ("front.jpg", _card_image(), "image/jpeg"),
        "image_back": ("back.jpg", _card_image(rotate=0), "image/jpeg"),
    })
    assert response.status_code == 200

    body = response.json()
    assert body["two_sided"] is True
    assert body["fields"]["name"] == "Subhash Mehta"
    assert isinstance(body["raw_text_back"], str)


def test_a_good_side_survives_an_unreadable_other_side(client):
    response = _post(client, {
        "image": ("front.jpg", _card_image(), "image/jpeg"),
        "image_back": ("back.jpg", _unreadable_image(), "image/jpeg"),
    })
    assert response.status_code == 200

    body = response.json()
    assert body["fields"]["name"] == "Subhash Mehta"
    assert any("retake" in warning.lower() for warning in body["warnings"])


def test_a_file_that_is_not_an_image_is_rejected(client):
    response = _post(client, {"image": ("notes.txt", b"not an image", "text/plain")})
    assert response.status_code == 400


def test_a_missing_image_is_rejected(client):
    response = _post(client, {})
    assert response.status_code in (400, 422)


def test_an_oversized_image_is_rejected(client):
    oversized = b"\xff\xd8\xff" + b"0" * (13 * 1024 * 1024)
    response = _post(client, {"image": ("huge.jpg", oversized, "image/jpeg")})
    assert response.status_code == 413
