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
        {
            "model_name": "big",
            "usage": 9,
            "count": 8,
            "tokens": 7,
            "api_credit_usd": 0.09,
            "cash_equivalent_usd": 0.00508,
            "cost_per_request_usd": 0.01125,
            "effective_cost_per_million_tokens_usd": 12857.142857,
        },
        {
            "model_name": "small",
            "usage": 1,
            "count": 2,
            "tokens": 3,
            "api_credit_usd": 0.01,
            "cash_equivalent_usd": 0.000564,
            "cost_per_request_usd": 0.005,
            "effective_cost_per_million_tokens_usd": 3333.333333,
        },
    ]


def test_money_summary_converts_provider_cents_and_cash_bundle():
    result = api_credits._money_summary(
        {"total_usage": 100, "remaining": 224483.7956, "total_quota": 225000}
    )

    assert result["unit_usd"] == 0.01
    assert result["api_credit_usd"] == {
        "total_usage": 1.0,
        "remaining": 2244.837956,
        "total_quota": 2250.0,
    }
    assert result["cash_equivalent_usd"] == {
        "total_usage": 0.056444,
        "remaining": 126.708631,
        "total_quota": 127.0,
    }


def test_fetch_provider_returns_safe_error_when_key_or_base_is_missing(monkeypatch):
    monkeypatch.setattr(api_credits.Config, "API_CREDITS_API_KEY", None)
    monkeypatch.setattr(api_credits.Config, "OPENAI_API_KEY", None)

    result = asyncio.run(api_credits._fetch_provider("/dashboard/billing/usage"))

    assert result == {"ok": False, "status_code": 503, "error": "Provider key is not configured"}


def test_project_tracker_records_only_post_baseline_model_deltas(monkeypatch):
    class FakeCollection:
        def __init__(self):
            self.document = None

        async def find_one(self, _query):
            return self.document

        async def replace_one(self, _query, document, upsert=False):
            assert upsert is True
            self.document = document

    collection = FakeCollection()

    class FakeDb:
        def __getitem__(self, _name):
            return collection

    monkeypatch.setattr(api_credits, "get_database", lambda: FakeDb())

    first = asyncio.run(api_credits._track_project_delta({
        "total_usage": 100,
        "model_usage": [{"model_name": "gpt-5.5", "usage": 100}],
    }))
    assert first["baseline_set"] is True
    assert first["projects"] == []

    asyncio.run(api_credits.set_active_project(api_credits.ProjectBody(name="navrang"), {"role": "admin"}))
    second = asyncio.run(api_credits._track_project_delta({
        "total_usage": 125,
        "model_usage": [{"model_name": "gpt-5.5", "usage": 115}, {"model_name": "claude-sonnet-5", "usage": 10}],
    }))

    assert second["last_refresh_delta"] == 25.0
    assert second["projects"] == [{
        "name": "navrang",
        "usage": 25.0,
        "api_credit_usd": 0.25,
        "cash_equivalent_usd": 0.014111,
        "models": [
            {"model_name": "gpt-5.5", "usage": 15.0, "api_credit_usd": 0.15, "cash_equivalent_usd": 0.008467},
            {"model_name": "claude-sonnet-5", "usage": 10.0, "api_credit_usd": 0.1, "cash_equivalent_usd": 0.005644},
        ],
        "updated_at": second["projects"][0]["updated_at"],
    }]
    assert second["daily"] == [{
        "date": api_credits._ist_day(),
        "usage": 25.0,
        "api_credit_usd": 0.25,
        "cash_equivalent_usd": 0.014111,
        "projects": second["projects"],
        "updated_at": second["daily"][0]["updated_at"],
    }]
