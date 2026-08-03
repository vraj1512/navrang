import asyncio

from app.routers import api_credits


def test_provider_url_uses_env_base_and_strips_openai_v1(monkeypatch):
    monkeypatch.setattr(api_credits.Config, "API_CREDITS_BASE_URL", "https://provider.example/v1")

    assert api_credits._build_provider_url("/dashboard/billing/usage") == "https://provider.example/dashboard/billing/usage"
    assert api_credits._build_provider_url("v1/models") == "https://provider.example/v1/models"


def test_provider_url_does_not_use_stale_openai_base_without_opt_in(monkeypatch):
    monkeypatch.setattr(api_credits.Config, "API_CREDITS_BASE_URL", None)
    monkeypatch.setattr(api_credits.Config, "OPENAI_BASE_URL", "https://old-provider.example/v1")
    monkeypatch.setattr(api_credits.Config, "OPENAI_COMPATIBLE_BASE_URL_ENABLED", False)

    assert api_credits._provider_root() is None


def test_provider_url_can_use_shared_openai_base_when_opted_in(monkeypatch):
    monkeypatch.setattr(api_credits.Config, "API_CREDITS_BASE_URL", None)
    monkeypatch.setattr(api_credits.Config, "OPENAI_BASE_URL", "https://openai.fans/v1")
    monkeypatch.setattr(api_credits.Config, "OPENAI_COMPATIBLE_BASE_URL_ENABLED", True)

    assert api_credits._build_provider_url("/dashboard/billing/usage") == "https://openai.fans/dashboard/billing/usage"
    assert api_credits._build_provider_url("/v1/models") == "https://openai.fans/v1/models"


def test_redact_removes_key_values_and_matching_strings(monkeypatch):
    monkeypatch.setattr(api_credits.Config, "API_CREDITS_API_KEY", "secret-key")
    payload = {
        "message": "Bearer secret-key failed",
        "api_key": "secret-key",
        "nested": {"value": "secret-key"},
    }

    assert api_credits._redact(payload) == {
        "message": "Bearer [redacted] failed",
        "nested": {"value": "[redacted]"},
    }


def test_legacy_reset_drops_only_old_tuftech_collections(monkeypatch):
    class FakeCollection:
        def __init__(self, count):
            self.count = count
            self.dropped = False

        async def count_documents(self, _query):
            return 0 if self.dropped else self.count

        async def drop(self):
            self.dropped = True

    collections = {
        "tuftech_state": FakeCollection(1),
        "tuftech_snapshots": FakeCollection(2),
    }

    class FakeDb:
        def __getitem__(self, name):
            return collections[name]

    monkeypatch.setattr(api_credits, "get_database", lambda: FakeDb())

    result = asyncio.run(api_credits.reset_legacy_credit_data({"role": "admin"}))

    assert result["before"] == {"tuftech_state": 1, "tuftech_snapshots": 2}
    assert result["after"] == {"tuftech_state": 0, "tuftech_snapshots": 0}
    assert all(collection.dropped for collection in collections.values())


def test_extract_model_summary_supports_openai_shape():
    data = {"data": [{"id": "gpt-5.6-luna"}, {"id": "gpt-5.6-luna"}, {"id": "gpt-5.6-terra"}]}

    assert api_credits._extract_model_summary(data) == {
        "count": 2,
        "names": ["gpt-5.6-luna", "gpt-5.6-terra"],
    }


def test_extract_usage_metrics_and_model_usage_support_openai_fans_shape():
    data = {
        "total_usage": 12.5,
        "remaining": 87.5,
        "total_quota": 100,
        "model_usage": [
            {"model_name": "small", "usage": 1, "count": 2, "tokens": 3},
            {"model_name": "big", "usage": 9, "count": 8, "tokens": 7},
        ],
    }

    assert api_credits._extract_usage_metrics(data) == {
        "total_usage": 12.5,
        "remaining": 87.5,
        "total_quota": 100,
    }
    assert api_credits._extract_model_usage(data) == [
        {"model_name": "big", "usage": 9, "count": 8, "tokens": 7},
        {"model_name": "small", "usage": 1, "count": 2, "tokens": 3},
    ]
