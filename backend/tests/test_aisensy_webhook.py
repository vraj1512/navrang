import asyncio
import json
import os
from types import SimpleNamespace

os.environ.setdefault("JWT_SECRET_KEY", "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2")
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

import pytest
from fastapi import HTTPException

from app import database
from app.config import Config
from app.routers import aisensy_webhook
from app.routers.aisensy_webhook import extract_report


class FakeReviews:
    def __init__(self, matched=1):
        self.matched = matched
        self.queries = []
        self.updates = []

    async def update_one(self, query, update):
        self.queries.append(query)
        self.updates.append(update)
        return SimpleNamespace(matched_count=self.matched)


class FakeRequest:
    def __init__(self, body, headers=None, params=None):
        self._body = json.dumps(body).encode()
        self.headers = headers or {}
        self.query_params = params or {}

    async def body(self):
        return self._body


def install(monkeypatch, matched=1, secret="s3cret"):
    reviews = FakeReviews(matched)
    monkeypatch.setattr(database, "db", SimpleNamespace(review_requests=reviews))
    monkeypatch.setattr(Config, "AISENSY_WEBHOOK_SECRET", secret)
    return reviews


def test_extract_reads_the_send_id_and_meta_reason():
    report = extract_report({
        "submitted_message_id": "17ce1de4",
        "status": "FAILED",
        "errorMessage": "This message was not delivered to maintain healthy ecosystem engagement",
        "destination": "+919898235406",
    })

    assert report["message_id"] == "17ce1de4"
    assert report["status"] == "failed"
    assert report["phone"] == "9898235406"
    assert "healthy ecosystem" in report["reason"]


def test_verdict_lands_on_the_matching_review_ask(monkeypatch):
    reviews = install(monkeypatch)

    result = asyncio.run(aisensy_webhook.aisensy_delivery(FakeRequest(
        {"submitted_message_id": "abc", "status": "failed", "reason": "blocked"},
        headers={"x-aisensy-secret": "s3cret"},
    )))

    assert result["matched"] is True
    assert reviews.queries[0] == {"message_id": "abc"}
    assert reviews.updates[0]["$set"]["delivery_status"] == "failed"


def test_a_wrong_secret_is_rejected(monkeypatch):
    install(monkeypatch)

    with pytest.raises(HTTPException) as exc:
        asyncio.run(aisensy_webhook.aisensy_delivery(FakeRequest(
            {"submitted_message_id": "abc"}, headers={"x-aisensy-secret": "wrong"},
        )))

    assert exc.value.status_code == 401


def test_webhook_is_off_until_a_secret_is_set(monkeypatch):
    install(monkeypatch, secret="")

    with pytest.raises(HTTPException) as exc:
        asyncio.run(aisensy_webhook.aisensy_delivery(FakeRequest({"message_id": "abc"})))

    assert exc.value.status_code == 503


def test_phone_only_report_still_matches(monkeypatch):
    reviews = install(monkeypatch)

    asyncio.run(aisensy_webhook.aisensy_delivery(FakeRequest(
        {"destination": "9898235406", "status": "delivered"},
        headers={"x-aisensy-secret": "s3cret"},
    )))

    assert reviews.queries[0] == {"phone": "9898235406"}
