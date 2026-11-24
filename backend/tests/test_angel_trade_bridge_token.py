"""GEV bridge bearer-token client guardrails (private RFC1918 only)."""
import httpx
import pytest

from app.services import angel_trade_macro as macro

TOKEN = "A" * 43


def _ok_transport(captured):
    def handler(request):
        captured["headers"] = dict(request.headers)
        return httpx.Response(200, json={"result": {"structuredContent": {"data": {}}}})
    return httpx.MockTransport(handler)


@pytest.mark.asyncio
async def test_token_sent_to_private_gateway(monkeypatch):
    captured = {}
    monkeypatch.setattr(macro, "GEV_MCP_URL", "http://172.28.0.1:4180/mcp")
    monkeypatch.setenv("GEV_BRIDGE_TOKEN", TOKEN)
    async with httpx.AsyncClient(transport=_ok_transport(captured)) as client:
        out = await macro._gev_call(client, "get_earthquakes", {"limit": 1})
    assert out == {"data": {}}
    assert captured["headers"]["authorization"] == f"Bearer {TOKEN}"


@pytest.mark.asyncio
@pytest.mark.parametrize("url", [
    "https://example.com/mcp",          # public host
    "http://example.com:4180/mcp",      # DNS name
    "http://172.28.0.1:4180/other",     # wrong path
    "http://172.28.0.1/mcp",            # no port
    "http://8.8.8.8:4180/mcp",          # public IP
])
async def test_token_never_leaves_private_bridge(monkeypatch, url):
    monkeypatch.setattr(macro, "GEV_MCP_URL", url)
    monkeypatch.setenv("GEV_BRIDGE_TOKEN", TOKEN)
    async with httpx.AsyncClient(transport=_ok_transport({})) as client:
        with pytest.raises(ValueError):
            await macro._gev_call(client, "get_earthquakes", {})


@pytest.mark.asyncio
async def test_weak_token_rejected(monkeypatch):
    monkeypatch.setattr(macro, "GEV_MCP_URL", "http://172.28.0.1:4180/mcp")
    monkeypatch.setenv("GEV_BRIDGE_TOKEN", "short")
    async with httpx.AsyncClient(transport=_ok_transport({})) as client:
        with pytest.raises(ValueError):
            await macro._gev_call(client, "get_earthquakes", {})


@pytest.mark.asyncio
async def test_no_token_plain_local_call(monkeypatch):
    captured = {}
    monkeypatch.setattr(macro, "GEV_MCP_URL", "http://localhost:4173/mcp")
    monkeypatch.delenv("GEV_BRIDGE_TOKEN", raising=False)
    async with httpx.AsyncClient(transport=_ok_transport(captured)) as client:
        await macro._gev_call(client, "get_earthquakes", {})
    assert "authorization" not in captured["headers"]
