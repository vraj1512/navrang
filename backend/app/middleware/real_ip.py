"""
Real Client IP Middleware (audit #1)

The backend listens on port 8000 ONLY behind the host nginx reverse proxy,
which connects from a loopback/private address (docker bridge peer, e.g.
172.18.0.1) and sets ``X-Real-IP`` to the true visitor address. Without this
middleware every rate limit (slowapi ``get_remote_address``,
``SimpleRateLimitMiddleware``) and every audit/session log records the proxy
IP, so one abusive visitor can lock out all visitors and per-IP limits are
effectively global.

This is a pure-ASGI middleware (no BaseHTTPMiddleware buffering) registered
OUTERMOST so the rewritten ``scope["client"]`` is visible to every inner
middleware and router with zero per-router edits.

Trust model: the ``X-Real-IP`` header is honored ONLY when the immediate peer
is loopback/private (``ipaddress.is_private`` / ``is_loopback``). Requests
from public peers keep their socket address; the header is never trusted
there, so a direct connection cannot spoof its IP. ``X-Forwarded-For`` is
deliberately NOT parsed (uvicorn's forwarded-allow-ips XFF[0] parsing is
spoofable; nginx-controlled X-Real-IP is the deliberate choice).
"""

import ipaddress


class RealIPMiddleware:
    """Rewrite scope['client'] from X-Real-IP, but only for trusted peers."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            client = scope.get("client")
            peer_host = client[0] if client else None
            if peer_host and self._is_trusted_peer(peer_host):
                real_ip = self._header_value(scope.get("headers") or ())
                if real_ip:
                    port = client[1] if client and len(client) > 1 else 0
                    scope["client"] = (real_ip, port)
        await self.app(scope, receive, send)

    @staticmethod
    def _is_trusted_peer(host: str) -> bool:
        try:
            addr = ipaddress.ip_address(host)
        except ValueError:
            return False
        return addr.is_loopback or addr.is_private

    @staticmethod
    def _header_value(headers) -> str | None:
        for name, value in headers:
            if name == b"x-real-ip":
                candidate = value.decode("latin-1").strip()
                try:
                    # Normalize (also validates); rejects hostnames, garbage,
                    # and comma-separated lists.
                    return str(ipaddress.ip_address(candidate))
                except ValueError:
                    return None
        return None
