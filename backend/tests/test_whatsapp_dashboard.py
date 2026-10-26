"""Lane D dashboard summary: the numbers and the activity band.

The endpoint promises two things that are easy to break: it never raises (an
empty or broken database still answers with zeros), and its counts use the same
field interpretation as the insights screen. These tests use small fake
collections so a failing read can be simulated without a real Mongo server.
"""

import os
from datetime import datetime, timedelta, timezone

import pytest

os.environ.setdefault("JWT_SECRET_KEY", "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2")
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

NOW = datetime.now(timezone.utc)


def minutes_ago(minutes):
    return (NOW - timedelta(minutes=minutes)).isoformat()


def days_ago(days):
    return (NOW - timedelta(days=days)).isoformat()


class FakeCursor:
    def __init__(self, rows):
        self._rows = list(rows)

    def sort(self, key, direction=-1):
        self._rows.sort(
            key=lambda row: str(row.get(key) or ""),
            reverse=(direction == -1),
        )
        return self

    def limit(self, count):
        self._rows = self._rows[:count]
        return self

    def __aiter__(self):
        async def gen():
            for row in self._rows:
                yield row
        return gen()


class FakeCollection:
    """The smallest useful Motor stand-in: find with sort/limit and a count."""

    def __init__(self, rows=None, count=0, count_fn=None, raises=False):
        self.rows = list(rows or [])
        self.count = count
        self.count_fn = count_fn
        self.raises = raises

    def _filtered(self, filt):
        if not filt:
            return self.rows
        stage = filt.get("stage")
        if isinstance(stage, dict) and "$regex" in stage:
            wanted = stage["$regex"].strip("^$").lower()
            return [
                row for row in self.rows
                if str(row.get("stage") or "").strip().lower() == wanted
            ]
        direction = filt.get("direction")
        if direction:
            return [row for row in self.rows if row.get("direction") == direction]
        kind = filt.get("kind")
        if kind:
            return [row for row in self.rows if row.get("kind") == kind]
        return self.rows

    def find(self, filt=None, projection=None):
        if self.raises:
            raise RuntimeError("collection unavailable")
        return FakeCursor(self._filtered(filt))

    async def count_documents(self, filt):
        if self.raises:
            raise RuntimeError("collection unavailable")
        if self.count_fn:
            return self.count_fn(filt)
        return self.count


def base_collections(**over):
    collections = {
        "whatsapp_messages": FakeCollection(),
        "whatsapp_events": FakeCollection(),
        "whatsapp_deals": FakeCollection(),
        "whatsapp_automation_log": FakeCollection(),
        "whatsapp_campaign_tests": FakeCollection(),
    }
    collections.update(over)
    return collections


def run_summary(monkeypatch, collections):
    import asyncio
    from app.routers import whatsapp_dashboard as dash

    class FakeDb:
        pass

    db = FakeDb()
    for name, collection in collections.items():
        setattr(db, name, collection)

    class FakeDatabase:
        pass

    fake_database = FakeDatabase()
    fake_database.db = db
    monkeypatch.setattr(dash, "database", fake_database)
    return asyncio.run(dash.compute_summary())


# ── empty and broken databases ───────────────────────────────────────────────

def test_empty_database_returns_zeros_and_empty_activity(monkeypatch):
    result = run_summary(monkeypatch, base_collections())
    assert result == {
        "sent_7d": 0,
        "received_7d": 0,
        "median_first_reply_minutes_7d": 0,
        "open_deals": 0,
        "pipeline_value": 0.0,
        "won_value_30d": 0.0,
        "recent_activity": [],
    }


def test_missing_collections_still_return_the_rest(monkeypatch):
    collections = base_collections(
        whatsapp_automation_log=FakeCollection(rows=[{
            "phone": "9876543210", "sent_at": minutes_ago(10),
        }]),
    )
    collections.pop("whatsapp_deals")
    collections.pop("whatsapp_campaign_tests")
    result = run_summary(monkeypatch, collections)
    assert result["open_deals"] == 0
    assert result["pipeline_value"] == 0
    assert result["won_value_30d"] == 0
    assert len(result["recent_activity"]) == 1
    assert result["recent_activity"][0]["what"] == "Auto reply to 98765xxxxx"


# ── counts ───────────────────────────────────────────────────────────────────

def test_counts_combine_message_directions_and_event_directions(monkeypatch):
    def message_count(filt):
        return {"out": 2, "in": 1}.get(filt.get("direction"), 0)

    def event_count(filt):
        if filt.get("kind") == "inbound":
            return 3
        if "$and" in filt:
            return 1
        return 0

    collections = base_collections(
        whatsapp_messages=FakeCollection(count_fn=message_count),
        whatsapp_events=FakeCollection(count_fn=event_count),
    )
    result = run_summary(monkeypatch, collections)
    assert result["sent_7d"] == 3
    assert result["received_7d"] == 4


# ── first reply median ───────────────────────────────────────────────────────

def _reply_fixture(deltas):
    inbounds = []
    outbounds = []
    for index, delta in enumerate(deltas):
        phone = f"90000000{index:02d}"
        inbounds.append({"phone": phone, "kind": "inbound", "received_at": minutes_ago(120)})
        outbounds.append({"phone": phone, "direction": "out", "sent_at": minutes_ago(120 - delta)})
    return inbounds, outbounds


def test_median_first_reply_uses_odd_count_middle(monkeypatch):
    inbounds, outbounds = _reply_fixture([10, 20, 60])
    collections = base_collections(
        whatsapp_events=FakeCollection(rows=inbounds),
        whatsapp_messages=FakeCollection(rows=outbounds),
    )
    result = run_summary(monkeypatch, collections)
    assert result["median_first_reply_minutes_7d"] == 20


def test_median_first_reply_averages_the_even_middle(monkeypatch):
    inbounds, outbounds = _reply_fixture([10, 20, 30, 60])
    collections = base_collections(
        whatsapp_events=FakeCollection(rows=inbounds),
        whatsapp_messages=FakeCollection(rows=outbounds),
    )
    result = run_summary(monkeypatch, collections)
    assert result["median_first_reply_minutes_7d"] == 25


def test_median_is_zero_when_there_are_no_pairs(monkeypatch):
    collections = base_collections(
        whatsapp_events=FakeCollection(rows=[{
            "phone": "9876543210", "kind": "inbound", "received_at": minutes_ago(60),
        }]),
    )
    result = run_summary(monkeypatch, collections)
    assert result["median_first_reply_minutes_7d"] == 0


# ── deals ────────────────────────────────────────────────────────────────────

def test_deals_split_open_pipeline_and_won_last_thirty_days(monkeypatch):
    deals = [
        {"title": "New order", "stage": "New", "value": 10000, "updated_at": days_ago(2)},
        {"title": "Quoted order", "stage": "Contacted", "value": 5000, "updated_at": days_ago(20)},
        {"title": "No stage yet", "stage": "", "value": 2000, "updated_at": days_ago(1)},
        {"title": "Won this month", "stage": "Won", "value": 20000, "updated_at": days_ago(10)},
        {"title": "Won long ago", "stage": "won", "value": 15000, "updated_at": days_ago(40)},
        {"title": "Lost deal", "stage": "Lost", "value": 9999, "updated_at": days_ago(1)},
        {"title": "Won no date", "stage": "Won", "value": 3000},
    ]
    result = run_summary(monkeypatch, base_collections(
        whatsapp_deals=FakeCollection(rows=deals),
    ))
    assert result["open_deals"] == 3
    assert result["pipeline_value"] == 17000
    assert result["won_value_30d"] == 20000


def test_bad_deal_values_do_not_break_the_sum(monkeypatch):
    deals = [
        {"title": "Text value", "stage": "New", "value": "not a number"},
        {"title": "Valid", "stage": "New", "value": "4500.50"},
    ]
    result = run_summary(monkeypatch, base_collections(
        whatsapp_deals=FakeCollection(rows=deals),
    ))
    assert result["open_deals"] == 2
    assert result["pipeline_value"] == 4500.5


# ── tolerance ────────────────────────────────────────────────────────────────

def test_a_failing_messages_collection_still_returns_other_metrics(monkeypatch):
    collections = base_collections(
        whatsapp_messages=FakeCollection(raises=True),
        whatsapp_events=FakeCollection(
            rows=[{"phone": "9876543210", "kind": "inbound", "received_at": minutes_ago(60)}],
            count_fn=lambda filt: 2 if filt.get("kind") == "inbound" else 0,
        ),
        whatsapp_deals=FakeCollection(rows=[
            {"title": "Open", "stage": "New", "value": 5000, "updated_at": days_ago(1)},
        ]),
        whatsapp_automation_log=FakeCollection(rows=[{
            "phone": "9876543210", "sent_at": minutes_ago(15),
        }]),
    )
    result = run_summary(monkeypatch, collections)
    assert result["sent_7d"] == 0
    assert result["received_7d"] == 2
    assert result["median_first_reply_minutes_7d"] == 0
    assert result["open_deals"] == 1
    assert result["pipeline_value"] == 5000
    assert len(result["recent_activity"]) == 1


def test_a_failing_deals_collection_still_returns_counts_and_activity(monkeypatch):
    collections = base_collections(
        whatsapp_messages=FakeCollection(
            count_fn=lambda filt: 2 if filt.get("direction") == "out" else 0,
        ),
        whatsapp_deals=FakeCollection(raises=True),
        whatsapp_automation_log=FakeCollection(rows=[{
            "phone": "9123456789", "sent_at": minutes_ago(20),
        }]),
    )
    result = run_summary(monkeypatch, collections)
    assert result["sent_7d"] == 2
    assert result["open_deals"] == 0
    assert result["pipeline_value"] == 0
    assert result["recent_activity"][0]["what"] == "Auto reply to 91234xxxxx"


# ── activity merge ───────────────────────────────────────────────────────────

def test_activity_merges_sources_newest_first(monkeypatch):
    collections = base_collections(
        whatsapp_automation_log=FakeCollection(rows=[
            {"phone": "9876543210", "sent_at": minutes_ago(240)},
            {"phone": "9123456789", "sent_at": minutes_ago(60)},
        ]),
        whatsapp_deals=FakeCollection(rows=[
            {"title": "Kundan set", "stage": "New", "value": 1000,
             "created_at": minutes_ago(120), "updated_at": minutes_ago(120)},
            {"title": "Diamond ring", "stage": "Won", "value": 20000,
             "updated_at": minutes_ago(30)},
        ]),
        whatsapp_campaign_tests=FakeCollection(rows=[
            {"template_name": "order_update", "to": "9876543210",
             "sent_at": minutes_ago(45)},
        ]),
    )
    result = run_summary(monkeypatch, collections)
    whats = [row["what"] for row in result["recent_activity"]]
    assert whats == [
        "Deal won: Diamond ring",
        "Campaign test: order_update to 98765xxxxx",
        "Auto reply to 91234xxxxx",
        "Deal created: Kundan set",
        "Auto reply to 98765xxxxx",
    ]


def test_activity_is_capped_at_twelve(monkeypatch):
    rows = [
        {"phone": "9876543210", "sent_at": minutes_ago(index + 1)}
        for index in range(15)
    ]
    result = run_summary(monkeypatch, base_collections(
        whatsapp_automation_log=FakeCollection(rows=rows),
    ))
    activity = result["recent_activity"]
    assert len(activity) == 12
    assert activity[0]["when"] == minutes_ago(1)
    assert all(set(row) == {"when", "what"} for row in activity)


# ── endpoint 200 path ────────────────────────────────────────────────────────

def test_endpoint_answers_200_with_an_empty_database(monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from app.routers import whatsapp_dashboard as dash

    run_summary(monkeypatch, base_collections())
    app = FastAPI()
    app.include_router(dash.router)
    app.dependency_overrides[dash.require_billing_view] = lambda: {"username": "tester"}

    response = TestClient(app).get("/whatsapp/dashboard/summary")
    assert response.status_code == 200
    body = response.json()
    assert body["sent_7d"] == 0
    assert body["received_7d"] == 0
    assert body["recent_activity"] == []
