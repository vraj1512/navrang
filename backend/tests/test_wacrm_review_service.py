"""WACRM review sender: exact template mapping and no secret leakage."""

import json

import pytest
import httpx

from app.config import Config
from app.services import wacrm_service


@pytest.mark.asyncio
async def test_gujarati_uses_approved_template(monkeypatch):
    captured = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["url"] = str(request.url)
        captured["body"] = request.read().decode()
        captured["auth"] = request.headers.get("authorization")
        return httpx.Response(
            201,
            json={
                "data": {
                    "message_id": "row-1",
                    "whatsapp_message_id": "wamid.test",
                }
            },
        )

    monkeypatch.setattr(Config, "REVIEW_SENDER", "wacrm")
    monkeypatch.setattr(Config, "WACRM_API_URL", "https://crm.example")
    monkeypatch.setattr(Config, "WACRM_API_KEY", "secret-key")
    monkeypatch.setattr(Config, "WACRM_REVIEW_TEMPLATE_GUJARATI", "googlereview_gujarati")
    monkeypatch.setattr(Config, "WACRM_REVIEW_LANGUAGE_GUJARATI", "gu")

    transport = httpx.MockTransport(handler)
    original = httpx.AsyncClient

    class Client(original):
        def __init__(self, *args, **kwargs):
            kwargs["transport"] = transport
            super().__init__(*args, **kwargs)

    monkeypatch.setattr(wacrm_service.httpx, "AsyncClient", Client)

    result = await wacrm_service.send_review_template(
        destination="9429159819",
        user_name="Vraj",
        language="gujarati",
    )

    body = json.loads(captured["body"])
    assert body["to"] == "+919429159819"
    assert result["sent"] is True
    assert result["campaign"] == "googlereview_gujarati"
    assert result["message_id"] == "wamid.test"
    assert body["template"]["name"] == "googlereview_gujarati"
    assert body["template"]["language"] == "gu"
    assert captured["auth"] == "Bearer secret-key"


@pytest.mark.asyncio
async def test_english_uses_the_approved_gu_row(monkeypatch):
    captured = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["body"] = request.read().decode()
        return httpx.Response(
            201,
            json={"data": {"message_id": "row-2", "whatsapp_message_id": "wamid.en"}},
        )

    monkeypatch.setattr(Config, "REVIEW_SENDER", "wacrm")
    monkeypatch.setattr(Config, "WACRM_API_URL", "https://crm.example")
    monkeypatch.setattr(Config, "WACRM_API_KEY", "secret-key")
    monkeypatch.setattr(
        Config,
        "WACRM_REVIEW_TEMPLATE_ENGLISH",
        "marketing_gujarati_21_10_2026_1671",
    )
    monkeypatch.setattr(Config, "WACRM_REVIEW_LANGUAGE_ENGLISH", "gu")

    transport = httpx.MockTransport(handler)
    original = httpx.AsyncClient

    class Client(original):
        def __init__(self, *args, **kwargs):
            kwargs["transport"] = transport
            super().__init__(*args, **kwargs)

    monkeypatch.setattr(wacrm_service.httpx, "AsyncClient", Client)

    result = await wacrm_service.send_review_template(
        destination="+919429159819",
        user_name="Vraj",
        language="english",
    )

    body = json.loads(captured["body"])
    assert result["campaign"] == "marketing_gujarati_21_10_2026_1671"
    assert body["template"]["language"] == "gu"


@pytest.mark.asyncio
async def test_refuses_when_old_sender_is_active(monkeypatch):
    monkeypatch.setattr(Config, "REVIEW_SENDER", "aisensy")
    with pytest.raises(wacrm_service.WacrmError):
        await wacrm_service.send_review_template(
            destination="+919429159819",
            user_name="Vraj",
            language="gujarati",
        )

@pytest.mark.asyncio
async def test_payment_uses_money_credited_balance(monkeypatch):
    captured = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["body"] = request.read().decode()
        return httpx.Response(
            201,
            json={"data": {"message_id": "row-pay", "whatsapp_message_id": "wamid.pay"}},
        )

    monkeypatch.setattr(Config, "PAYMENT_NOTIFY_SENDER", "wacrm")
    monkeypatch.setattr(Config, "WACRM_API_URL", "https://crm.example")
    monkeypatch.setattr(Config, "WACRM_API_KEY", "secret-key")
    monkeypatch.setattr(Config, "WACRM_PAYMENT_TEMPLATE", "money_credited_balance")
    monkeypatch.setattr(Config, "WACRM_PAYMENT_LANGUAGE", "gu")

    transport = httpx.MockTransport(handler)
    original = httpx.AsyncClient

    class Client(original):
        def __init__(self, *args, **kwargs):
            kwargs["transport"] = transport
            super().__init__(*args, **kwargs)

    monkeypatch.setattr(wacrm_service.httpx, "AsyncClient", Client)

    result = await wacrm_service.send_payment_template(
        destination="+919429159819",
        customer_name="Vraj",
        item_description="Gold Ring",
        total_bill="1,000",
        amount_paid_today="1,000",
        balance_remaining="0",
    )

    body = json.loads(captured["body"])
    assert result["campaign"] == "money_credited_balance"
    assert body["template"]["params"] == ["Vraj", "Gold Ring", "1,000", "1,000", "0"]
