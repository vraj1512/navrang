"""Import, quota-capped audience, and CSV export.

Three things the operator relies on before a broadcast: that a pasted list of
numbers is cleaned instead of trusted, that the audience respects what is left
of today's quota rather than only the daily ceiling, and that the result can be
pulled out as a spreadsheet. All of it is read-only or preparatory; nothing in
this file sends a message.
"""

import os

import pytest

os.environ.setdefault("JWT_SECRET_KEY", "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2")
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

from app.services.whatsapp_campaigns import extract_phone_numbers


def _nj_request():
    """Minimal NJ request for create_campaign's L2 firm verification (audit
    L2): NJ passes through verify_firm_access without touching headers."""
    from types import SimpleNamespace
    return SimpleNamespace(headers={}, cookies={}, query_params={})


# ── pasted-list import ───────────────────────────────────────────────────────

def test_import_accepts_a_csv_with_a_header_row():
    out = extract_phone_numbers("customer,phone\nRamesh,+91 94291 59819\nSita,9429159820\n")
    assert out["numbers"] == ["9429159819", "9429159820"]
    assert out["count"] == 2
    assert out["rejected"] == 0


def test_import_accepts_one_number_per_line_without_a_header():
    out = extract_phone_numbers("9429159819\n09429159820\n+91-9429159821\n")
    assert out["numbers"] == ["9429159819", "9429159820", "9429159821"]
    assert out["count"] == 3


def test_import_normalises_and_dedupes_the_same_person():
    """+91 94291..., 094291..., 94291 59819 are one customer, not four."""
    out = extract_phone_numbers("9429159819\n+919429159819\n09429159819\n94291 59819\n")
    assert out["numbers"] == ["9429159819"]
    assert out["count"] == 1


def test_import_rejects_numbers_that_are_not_plausible_mobiles():
    out = extract_phone_numbers("12345\n5429159819\n942915981\n9429159819\n")
    assert out["numbers"] == ["9429159819"]
    assert out["rejected"] == 3


def test_import_ignores_blank_lines_and_headers_without_digits():
    out = extract_phone_numbers("phone\n\n\n9429159819\n")
    assert out["numbers"] == ["9429159819"]
    assert out["rejected"] == 0


def test_import_returns_a_sendable_audience_shape():
    out = extract_phone_numbers("")
    assert out == {"numbers": [], "count": 0, "rejected": 0}


def test_import_route_never_sends_and_returns_the_numbers(monkeypatch):
    import asyncio

    from app.routers import whatsapp_campaigns as wc

    monkeypatch.setattr(wc, "meta_configured", lambda: True)

    spec = wc.ImportSpec(csv_text="phone\n+91 94291 59819\n12345\n9429159819\n")
    out = asyncio.run(wc.import_numbers(spec, {"username": "admin"}))
    assert out["numbers"] == ["9429159819"]
    assert out["count"] == 1
    assert out["rejected"] == 1


# ── hard cap: remaining quota, not just the ceiling ──────────────────────────

def test_hard_cap_uses_remaining_quota_when_known():
    """A 1000-person campaign must not start with only 200 left in the window."""
    from app.routers.whatsapp_campaigns import _campaign_hard_cap

    assert _campaign_hard_cap(daily_cap=2000, remaining=200, requested=1000) == 200


def test_hard_cap_falls_back_to_the_ceiling_when_remaining_is_unknown():
    """remaining None is "could not read it", not "nothing left"."""
    from app.routers.whatsapp_campaigns import _campaign_hard_cap

    assert _campaign_hard_cap(daily_cap=2000, remaining=None, requested=1000) == 1000


def test_unknown_cap_never_becomes_zero():
    from app.routers.whatsapp_campaigns import _campaign_hard_cap

    assert _campaign_hard_cap(daily_cap=0, remaining=None, requested=1000) == 1000
    assert _campaign_hard_cap(daily_cap=None, remaining=None, requested=1000) == 1000


def test_remaining_quota_is_none_when_the_ceiling_is_unpublished():
    from app.routers.whatsapp_campaigns import _remaining_quota

    assert _remaining_quota({"daily_cap": None}, 50) is None
    assert _remaining_quota({"daily_cap": 0}, 50) is None
    assert _remaining_quota(None, 50) is None


def test_remaining_quota_subtracts_what_already_went_out():
    from app.routers.whatsapp_campaigns import _remaining_quota

    assert _remaining_quota({"daily_cap": 2000}, 1800) == 200
    assert _remaining_quota({"daily_cap": 2000}, 2500) == 0


def _fake_database(monkeypatch, wc, inserted):
    class FakeRecipients:
        async def insert_many(self, rows):
            inserted["rows"] = rows

    class FakeCampaigns:
        async def insert_one(self, doc):
            inserted["campaign"] = dict(doc)

    class FakeDb:
        whatsapp_campaign_recipients = FakeRecipients()
        whatsapp_campaigns = FakeCampaigns()

    class FakeDatabase:
        db = FakeDb()

    monkeypatch.setattr(wc, "database", FakeDatabase)


def test_create_campaign_reduces_the_audience_to_remaining_quota(monkeypatch):
    import asyncio

    from app.routers import whatsapp_campaigns as wc

    monkeypatch.setattr(wc, "meta_configured", lambda: True)

    async def fake_list():
        return [{
            "name": "tpl", "language": "gu", "status": "APPROVED",
            "components": [{"type": "BODY", "text": "Hi {{1}}"}],
        }]

    monkeypatch.setattr(wc, "list_templates", fake_list)

    async def fake_limits():
        return {"daily_cap": 2000, "cap_known": True}

    monkeypatch.setattr(wc, "fetch_messaging_limits", fake_limits)

    async def fake_used():
        return 1800

    monkeypatch.setattr(wc, "_used_last_24h", fake_used)

    async def fake_gather(firm_id, city, limit, segment_id=None, directory_segment_id=None):
        # 1000 reachable customers, requested cap 1000, but only 200 fit today.
        return [
            {"id": str(i), "name": f"C{i}", "contact": f"94291{50000 + i}"}
            for i in range(1000)
        ]

    monkeypatch.setattr(wc, "_gather_customers", fake_gather)

    async def empty_keys():
        return set()

    monkeypatch.setattr(wc, "_opted_out_keys", empty_keys)
    monkeypatch.setattr(wc, "_undeliverable_keys", empty_keys)

    async def no_index():
        return None

    monkeypatch.setattr(wc, "_ensure_indexes", no_index)

    inserted = {}
    _fake_database(monkeypatch, wc, inserted)

    spec = wc.CampaignSpec(
        template_name="tpl",
        language="gu",
        mappings=[wc.VariableMapping(index=1, source="first_name")],
        max_recipients=1000,
    )
    result = asyncio.run(wc.create_campaign(_nj_request(), spec, {"username": "t"}))

    assert result["remaining_quota"] == 200
    assert result["will_send"] == 200
    assert len(inserted["rows"]) == 200
    assert result["campaign"]["total"] == 200
    assert result["quota_note"] and "200" in result["quota_note"]


def test_create_campaign_without_a_readable_remaining_sends_the_full_request(monkeypatch):
    """Unknown remaining must not shrink the audience and must not add a note."""
    import asyncio

    from app.routers import whatsapp_campaigns as wc

    monkeypatch.setattr(wc, "meta_configured", lambda: True)

    async def fake_list():
        return [{
            "name": "tpl", "language": "gu", "status": "APPROVED",
            "components": [{"type": "BODY", "text": "Hi {{1}}"}],
        }]

    monkeypatch.setattr(wc, "list_templates", fake_list)

    async def fake_limits():
        return {"daily_cap": None, "cap_known": False}

    monkeypatch.setattr(wc, "fetch_messaging_limits", fake_limits)

    async def fake_used():
        return None

    monkeypatch.setattr(wc, "_used_last_24h", fake_used)

    async def fake_gather(firm_id, city, limit, segment_id=None, directory_segment_id=None):
        return [
            {"id": str(i), "name": f"C{i}", "contact": f"94291{50000 + i}"}
            for i in range(300)
        ]

    monkeypatch.setattr(wc, "_gather_customers", fake_gather)

    async def empty_keys():
        return set()

    monkeypatch.setattr(wc, "_opted_out_keys", empty_keys)
    monkeypatch.setattr(wc, "_undeliverable_keys", empty_keys)

    async def no_index():
        return None

    monkeypatch.setattr(wc, "_ensure_indexes", no_index)

    inserted = {}
    _fake_database(monkeypatch, wc, inserted)

    spec = wc.CampaignSpec(
        template_name="tpl",
        language="gu",
        mappings=[wc.VariableMapping(index=1, source="first_name")],
    )
    result = asyncio.run(wc.create_campaign(_nj_request(), spec, {"username": "t"}))

    assert result["remaining_quota"] is None
    assert result["quota_note"] is None
    assert result["will_send"] == 300


def test_create_campaign_refuses_when_todays_quota_is_spent(monkeypatch):
    import asyncio

    from fastapi import HTTPException

    from app.routers import whatsapp_campaigns as wc

    monkeypatch.setattr(wc, "meta_configured", lambda: True)

    async def fake_list():
        return [{
            "name": "tpl", "language": "gu", "status": "APPROVED",
            "components": [{"type": "BODY", "text": "Hi {{1}}"}],
        }]

    monkeypatch.setattr(wc, "list_templates", fake_list)

    async def fake_limits():
        return {"daily_cap": 2000, "cap_known": True}

    monkeypatch.setattr(wc, "fetch_messaging_limits", fake_limits)

    async def fake_used():
        return 2000

    monkeypatch.setattr(wc, "_used_last_24h", fake_used)

    spec = wc.CampaignSpec(
        template_name="tpl",
        language="gu",
        mappings=[wc.VariableMapping(index=1, source="first_name")],
    )
    with pytest.raises(HTTPException) as exc:
        asyncio.run(wc.create_campaign(_nj_request(), spec, {"username": "t"}))
    assert exc.value.status_code == 400


# ── CSV export ───────────────────────────────────────────────────────────────

class _FakeCursor:
    def __init__(self, docs):
        self._docs = docs

    def __aiter__(self):
        self._it = iter(self._docs)
        return self

    async def __anext__(self):
        try:
            return next(self._it)
        except StopIteration:
            raise StopAsyncIteration


def _export_db(monkeypatch, wc, campaign, recipients):
    class FakeCampaigns:
        async def find_one(self, *args, **kwargs):
            return campaign

    class FakeRecipients:
        def find(self, *args, **kwargs):
            return _FakeCursor(recipients)

    class FakeDb:
        whatsapp_campaigns = FakeCampaigns()
        whatsapp_campaign_recipients = FakeRecipients()

    class FakeDatabase:
        db = FakeDb()

    monkeypatch.setattr(wc, "database", FakeDatabase)


def _read_streaming_body(response):
    import asyncio

    async def collect():
        chunks = []
        async for chunk in response.body_iterator:
            chunks.append(chunk.encode() if isinstance(chunk, str) else chunk)
        return b"".join(chunks)

    return asyncio.run(collect()).decode()


def test_export_has_the_expected_columns_and_rows(monkeypatch):
    import asyncio

    from app.routers import whatsapp_campaigns as wc

    _export_db(
        monkeypatch,
        wc,
        campaign={"id": "c1"},
        recipients=[
            {"phone": "9429159819", "customer_name": "Ramesh", "status": "sent",
             "error": None, "sent_at": "2026-10-24T10:00:00"},
            {"phone": "9429159820", "customer_name": "Sita", "status": "failed",
             "error": "bad template", "sent_at": "2026-10-24T10:00:15"},
        ],
    )

    response = asyncio.run(wc.export_campaign("c1", {"username": "t"}))
    assert response.media_type == "text/csv"

    lines = _read_streaming_body(response).splitlines()
    assert lines[0] == "phone,customer_name,status,error,sent_at"
    assert lines[1] == "9429159819,Ramesh,sent,,2026-10-24T10:00:00"
    assert lines[2] == "9429159820,Sita,failed,bad template,2026-10-24T10:00:15"


def test_export_renders_blank_fields_without_the_word_none(monkeypatch):
    import asyncio

    from app.routers import whatsapp_campaigns as wc

    _export_db(
        monkeypatch,
        wc,
        campaign={"id": "c1"},
        recipients=[{"phone": "9429159819", "customer_name": None, "status": "queued",
                     "error": None, "sent_at": None}],
    )

    body = _read_streaming_body(asyncio.run(wc.export_campaign("c1", {"username": "t"})))
    assert "None" not in body
    assert "9429159819,,queued,," in body


def test_export_unknown_campaign_is_404(monkeypatch):
    import asyncio

    from fastapi import HTTPException

    from app.routers import whatsapp_campaigns as wc

    _export_db(monkeypatch, wc, campaign=None, recipients=[])

    with pytest.raises(HTTPException) as exc:
        asyncio.run(wc.export_campaign("nope", {"username": "t"}))
    assert exc.value.status_code == 404
