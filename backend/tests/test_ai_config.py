from app.config.ai_config import AIConfig


def test_openai_client_uses_direct_api_by_default(monkeypatch):
    monkeypatch.setattr(AIConfig, "OPENAI_API_KEY", "new-key")
    monkeypatch.setattr(AIConfig, "OPENAI_BASE_URL", "https://old-proxy.example/v1")
    monkeypatch.setattr(AIConfig, "OPENAI_COMPATIBLE_BASE_URL_ENABLED", False)

    assert AIConfig.openai_client_kwargs() == {"api_key": "new-key"}


def test_openai_client_uses_compatible_url_only_when_enabled(monkeypatch):
    monkeypatch.setattr(AIConfig, "OPENAI_API_KEY", "new-key")
    monkeypatch.setattr(AIConfig, "OPENAI_BASE_URL", "https://new-provider.example/v1")
    monkeypatch.setattr(AIConfig, "OPENAI_COMPATIBLE_BASE_URL_ENABLED", True)

    assert AIConfig.openai_client_kwargs() == {
        "api_key": "new-key",
        "base_url": "https://new-provider.example/v1",
    }
