import asyncio

import httpx
import pytest

from app.services import aisensy_service as svc


@pytest.fixture(autouse=True)
def _instant_pacing(monkeypatch):
    """These tests make several sends in one process.

    Production pacing is 180 seconds between sends (a real Meta throttle the
    shop was actually hit by), and the second send in the process would then
    genuinely sleep three minutes inside the test runner, which reads as a
    hang and made the full suite stall at the reminder test. Zero the gap for
    this file only: the production default itself stays asserted at 180 in
    test_review_request, and the pacing logic has its own test with 0.25s.
    """
    monkeypatch.setattr(svc, "MIN_SEND_GAP_SECONDS", 0)


def test_disabled_channel_refuses_without_calling_aisensy(monkeypatch):
    monkeypatch.setattr(svc.Config, "AISENSY_ENABLED", False)
    with pytest.raises(svc.AiSensyError) as disabled:
        asyncio.run(svc.send_payment_link(
            destination="9876543210", user_name="A", invoice_number="1", amount=1,
            public_url="https://x",
        ))
    assert disabled.value.status_code == 503


def test_indian_numbers_get_plus_91():
    assert svc._normalize_destination("9876543210") == "+919876543210"
    assert svc._normalize_destination("+91 98765 43210") == "+919876543210"
    assert svc._normalize_destination("919876543210") == "+919876543210"
    assert svc._normalize_destination("09876543210") == "+919876543210"


def test_foreign_numbers_keep_their_country_code():
    assert svc._normalize_destination("+971501234567") == "+971501234567"
    assert svc._normalize_destination("+44 7700 900123") == "+447700900123"


def test_send_builds_the_documented_payload(monkeypatch):
    monkeypatch.setattr(svc.Config, "AISENSY_ENABLED", True)
    monkeypatch.setattr(svc.Config, "AISENSY_API_KEY", "key-123")
    monkeypatch.setattr(svc.Config, "AISENSY_PAYMENT_LINK_CAMPAIGN", "navrang_invoice_payment_link")
    seen = {}

    class FakeResponse:
        status_code = 200
        text = "success"

    class FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, url, json):
            seen["url"] = url
            seen["json"] = json
            return FakeResponse()

    monkeypatch.setattr(svc.httpx, "AsyncClient", FakeClient)

    result = asyncio.run(svc.send_payment_link(
        destination="9876543210",
        user_name="Ramesh",
        invoice_number="NJ/1/INV/0042",
        amount=1000,
        public_url="https://nj.zexus.co/pay/abc",
    ))

    assert seen["json"] == {
        "apiKey": "key-123",
        "campaignName": "navrang_invoice_payment_link",
        "destination": "+919876543210",
        "userName": "Ramesh",
        "source": "navrang-erp",
        "templateParams": ["https://nj.zexus.co/pay/abc", "NJ/1/INV/0042", "₹1,000"],
        "tags": ["cashfree-payment-link"],
        "attributes": {
            "last_payment_link": "https://nj.zexus.co/pay/abc",
            "last_payment_link_invoice": "NJ/1/INV/0042",
            "last_payment_link_amount": "₹1,000",
        },
    }
    assert result["sent"] is True


def test_reminder_uses_its_own_campaign(monkeypatch):
    monkeypatch.setattr(svc.Config, "AISENSY_ENABLED", True)
    monkeypatch.setattr(svc.Config, "AISENSY_API_KEY", "key-123")
    monkeypatch.setattr(svc.Config, "AISENSY_REMINDER_CAMPAIGN", "navrang_payment_reminder")
    seen = {}

    class FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, url, json):
            seen["json"] = json
            return type("R", (), {"status_code": 200, "text": "ok"})()

    monkeypatch.setattr(svc.httpx, "AsyncClient", FakeClient)

    asyncio.run(svc.send_payment_reminder(
        destination="9876543210", user_name="Ramesh", amount=2500, due_date="2026-11-01",
    ))

    assert seen["json"]["campaignName"] == "navrang_payment_reminder"
    assert seen["json"]["templateParams"] == ["Ramesh", "₹2,500", "2026-11-01"]


def test_reminder_without_campaign_is_refused(monkeypatch):
    monkeypatch.setattr(svc.Config, "AISENSY_ENABLED", True)
    monkeypatch.setattr(svc.Config, "AISENSY_API_KEY", "key-123")
    monkeypatch.setattr(svc.Config, "AISENSY_REMINDER_CAMPAIGN", "")

    with pytest.raises(svc.AiSensyError) as refused:
        asyncio.run(svc.send_payment_reminder(
            destination="9876543210", user_name="A", amount=1, due_date="",
        ))

    assert refused.value.status_code == 503


def test_order_update_uses_order_campaign(monkeypatch):
    monkeypatch.setattr(svc.Config, "AISENSY_ENABLED", True)
    monkeypatch.setattr(svc.Config, "AISENSY_API_KEY", "key-123")
    monkeypatch.setattr(svc.Config, "AISENSY_ORDER_CAMPAIGN", "navrang_order_update")
    seen = {}

    class FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, url, json):
            seen["json"] = json
            return type("R", (), {"status_code": 200, "text": "ok"})()

    monkeypatch.setattr(svc.httpx, "AsyncClient", FakeClient)

    asyncio.run(svc.send_order_update(
        destination="9876543210", user_name="Ramesh",
        order_number="ORD-2026-001", status_text="ready for pickup",
    ))

    assert seen["json"]["campaignName"] == "navrang_order_update"
    assert seen["json"]["templateParams"] == ["Ramesh", "ORD-2026-001", "ready for pickup"]


def test_rejection_and_timeout_raise_aisensy_error(monkeypatch):
    monkeypatch.setattr(svc.Config, "AISENSY_ENABLED", True)
    monkeypatch.setattr(svc.Config, "AISENSY_API_KEY", "key-123")

    class Rejecting:
        status_code = 400
        text = "template params mismatch"

        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, url, json):
            return self

    monkeypatch.setattr(svc.httpx, "AsyncClient", Rejecting)
    with pytest.raises(svc.AiSensyError) as rejected:
        asyncio.run(svc.send_payment_link(
            destination="9876543210", user_name="A", invoice_number="1", amount=1,
            public_url="https://x",
        ))
    assert rejected.value.status_code == 502

    class TimingOut:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, url, json):
            raise httpx.ReadTimeout("slow")

    monkeypatch.setattr(svc.httpx, "AsyncClient", TimingOut)
    with pytest.raises(svc.AiSensyError):
        asyncio.run(svc.send_payment_link(
            destination="9876543210", user_name="A", invoice_number="1", amount=1,
            public_url="https://x",
        ))
