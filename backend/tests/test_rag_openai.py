import asyncio
import os
import sys
from types import SimpleNamespace


os.environ.setdefault(
    "JWT_SECRET_KEY",
    "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2",
)
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")
os.environ.setdefault("OPENAI_API_KEY", "test-openai-key")

from app.services import rag_service


class AsyncCursor:
    def __init__(self, documents):
        self.documents = list(documents)

    def sort(self, _field, _direction):
        return self

    def limit(self, count):
        self.documents = self.documents[:count]
        return self

    def __aiter__(self):
        async def iterate():
            for document in self.documents:
                yield document

        return iterate()


class InvoiceCollection:
    def __init__(self, documents):
        self.documents = documents
        self.query = None

    def find(self, query):
        self.query = query
        return AsyncCursor(self.documents)


def test_invoice_range_query_is_structured():
    intent = rag_service._analyze_query(
        "check cash bills and bank bill in nj from inv 78 to 100"
    )

    assert intent["collection"] == "invoices"
    assert intent["invoice_from"] == 78
    assert intent["invoice_to"] == 100
    assert intent["structured"] is True
    assert intent["multiple_invoices"] is True


def test_openai_text_uses_chat_completions_portable_api(monkeypatch):
    # The Responses API was dropped on purpose: /responses is OpenAI-only while
    # chat/completions is the portable surface every OpenAI-compatible provider
    # implements (see the _openai_text docstring). _get_openai is async and
    # returns the shared provider client.
    calls = []

    class FakeCompletions:
        async def create(self, **kwargs):
            calls.append(kwargs)
            return SimpleNamespace(choices=[
                SimpleNamespace(message=SimpleNamespace(content="  OpenAI answer  "))
            ])

    fake_client = SimpleNamespace(
        chat=SimpleNamespace(completions=FakeCompletions())
    )

    async def fake_get_openai():
        return fake_client

    monkeypatch.setattr(rag_service, "_get_openai", fake_get_openai)

    answer = asyncio.run(
        rag_service._openai_text(
            model="gpt-5.6-luna",
            instructions="Answer from records only.",
            prompt="Invoice context",
            max_output_tokens=500,
            reasoning_effort="none",
        )
    )

    assert answer == "OpenAI answer"
    assert calls == [{
        "model": "gpt-5.6-luna",
        "messages": [
            {"role": "system", "content": "Answer from records only."},
            {"role": "user", "content": "Invoice context"},
        ],
        "max_tokens": 500,
    }]


def test_provider_ignores_env_base_url_without_explicit_opt_in(monkeypatch):
    # The guard the old test defended was dropped from RAG when client
    # construction moved into ai_provider_service: an env OPENAI_BASE_URL
    # captured RAG traffic with the compat flag off. Restored in
    # effective_provider, mirroring AIConfig.openai_client_kwargs. A URL saved
    # in Settings is a real opt-in and is honoured either way.
    import app.services.ai_provider_service as aips
    from app import database

    monkeypatch.setattr(database, "db", None)  # force the env half
    monkeypatch.setattr(aips.Config, "OPENAI_API_KEY", "env-key")
    monkeypatch.setattr(aips.Config, "OPENAI_BASE_URL", "https://stale.proxy.example/v1")
    monkeypatch.setattr(aips.Config, "OPENAI_RAG_FAST_MODEL", "gpt-test")

    monkeypatch.setattr(aips.Config, "OPENAI_COMPATIBLE_BASE_URL_ENABLED", False)
    aips._cache.clear()
    guarded = asyncio.run(aips.effective_provider())
    assert guarded["base_url"] == ""
    assert guarded["configured"] is False

    monkeypatch.setattr(aips.Config, "OPENAI_COMPATIBLE_BASE_URL_ENABLED", True)
    aips._cache.clear()
    opted_in = asyncio.run(aips.effective_provider())
    assert opted_in["base_url"].startswith("https://stale.proxy.example")
    assert opted_in["configured"] is True


def test_openai_client_is_built_from_effective_provider_and_cached(monkeypatch):
    # The construction site moved: _get_openai no longer reads Config directly,
    # it asks ai_provider_service.effective_provider (UI-saved settings first,
    # env second) and caches one client per (key, base_url). The stale-base-URL
    # guard itself now lives at config load and is covered by test_ai_config.
    import app.services.ai_provider_service as aips

    calls = []

    class FakeAsyncOpenAI:
        def __init__(self, **kwargs):
            calls.append(kwargs)

    async def fake_provider():
        return {"api_key": "prov-key", "base_url": "https://api.test/v1",
                "model": "gpt-test", "source": "settings", "configured": True}

    monkeypatch.setattr(aips, "effective_provider", fake_provider)
    monkeypatch.setitem(sys.modules, "openai", SimpleNamespace(AsyncOpenAI=FakeAsyncOpenAI))
    rag_service._openai_clients.clear()

    first = asyncio.run(rag_service._get_openai())
    second = asyncio.run(rag_service._get_openai())

    assert first is second, "one client per provider key, reused"
    assert calls == [{"api_key": "prov-key", "base_url": "https://api.test/v1"}]


def test_auxiliary_rag_calls_are_disabled_by_default(monkeypatch):
    async def unexpected_model_call(**_kwargs):
        raise AssertionError("auxiliary model call should be disabled")

    monkeypatch.setattr(rag_service.Config, "RAG_AUXILIARY_MODEL_CALLS_ENABLED", False)
    monkeypatch.setattr(rag_service.Config, "OPENAI_API_KEY", "test-openai-key")
    monkeypatch.setattr(rag_service, "_openai_text", unexpected_model_call)
    rag_service._QUERY_NORMALIZE_CACHE.clear()

    normalized = asyncio.run(rag_service._model_normalize_query("આજના બિલ બતાવો"))
    rewritten = asyncio.run(rag_service._model_rewrite_for_retrieval("unknown customer"))
    hyde = asyncio.run(rag_service._hyde_bm25("unknown customer", "NJ", 8))

    assert "today" in normalized
    assert rewritten == "unknown customer"
    assert hyde == []


def test_dynamic_suggestions_do_not_call_a_model_by_default(monkeypatch):
    monkeypatch.setattr(rag_service.Config, "RAG_DYNAMIC_SUGGESTIONS_ENABLED", False)

    async def unexpected_database_access():
        raise AssertionError("suggestions should return before database access")

    monkeypatch.setattr(rag_service, "get_database", unexpected_database_access)

    suggestions = asyncio.run(rag_service.generate_suggestions("NJ"))

    assert len(suggestions) == 6


def test_structured_invoice_range_filters_numeric_suffix_and_includes_payment_split(monkeypatch):
    invoices = InvoiceCollection([
        {"id": "77", "invoice_number": "NJ/1/INV/0077", "status": "Finalized"},
        {
            "id": "78",
            "invoice_number": "NJ/1/INV/0078",
            "status": "Finalized",
            "payments": [{"method": "Cash", "amount": 1250}],
        },
        {
            "id": "100",
            "invoice_number": "NJ/1/INV/0100",
            "status": "Finalized",
            "payments": [{"method": "Bank Transfer", "amount": 2400}],
        },
        {"id": "101", "invoice_number": "NJ/1/INV/0101", "status": "Finalized"},
    ])
    fake_db = SimpleNamespace(invoices=invoices)
    monkeypatch.setattr(rag_service, "get_database", lambda: fake_db)

    intent = rag_service._analyze_query(
        "check cash bills and bank bill in nj from inv 78 to 100"
    )
    results = asyncio.run(
        rag_service._structured_search_invoices(intent, firm_id="NJ", top_k=23)
    )

    assert [result["metadata"]["label"] for result in results] == [
        "NJ/1/INV/0078",
        "NJ/1/INV/0100",
    ]
    assert "cash_received:Rs1250.0 bank_received:Rs0.0 payment_class:cash_only" in results[0]["chunk_text"]
    assert "cash_received:Rs0.0 bank_received:Rs2400.0 payment_class:bank_only" in results[1]["chunk_text"]


def test_invoice_range_answer_routes_to_openai_terra(monkeypatch):
    # ask() resolves configuration through effective_provider first (the
    # Settings-first refactor): that gate, the model and the key all come from
    # there now, not from Config directly. ask() also no longer forwards a
    # model kwarg to _openai_text; both read the same provider, so the model is
    # observable on the result.
    import app.services.ai_provider_service as aips

    chunks = [{
        "chunk_text": "Invoice NJ/1/INV/0078 cash_received:Rs1250 bank_received:Rs0",
        "collection": "invoices",
        "source_id": "78",
        "metadata": {"label": "NJ/1/INV/0078"},
        "score": 1.0,
    }]
    calls = []

    async def fake_search(_query, firm_id, top_k):
        assert firm_id == "NJ"
        assert top_k == 8
        return chunks, {"multiple_invoices": True}

    async def fake_openai_text(**kwargs):
        calls.append(kwargs)
        return "Invoice 78 is cash only."

    async def fake_provider():
        return {"api_key": "test-key", "base_url": "https://api.test/v1",
                "model": "gpt-5.6-terra", "source": "settings", "configured": True}

    monkeypatch.setattr(aips, "effective_provider", fake_provider)
    monkeypatch.setattr(rag_service, "search", fake_search)
    monkeypatch.setattr(rag_service, "_openai_text", fake_openai_text)

    result = asyncio.run(
        rag_service.ask(
            "check cash bills and bank bill in nj from inv 78 to 100",
            firm_id="NJ",
            use_fast_model=True,
        )
    )

    assert result["answer"] == "Invoice 78 is cash only."
    assert result["model"] == "gpt-5.6-terra"
    # multiple_invoices makes the query complex: low reasoning, the big budget.
    assert calls[0]["reasoning_effort"] == "low"
    assert calls[0]["max_output_tokens"] == 8192
