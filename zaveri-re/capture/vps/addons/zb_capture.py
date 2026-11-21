"""
Zaveri Bazaar API capture addon for mitmproxy.

Logs every ZB-domain HTTP request + response (with bodies) to JSONL files
under flows/<yyyy-mm-dd>.jsonl, plus websocket/socket.io messages.
Binary bodies (images/videos) are summarized, not dumped.

Run with:  mitmweb -s addons/zb_capture.py  (see start_capture.sh)
"""
import json, os, time
from mitmproxy import http, websocket

ZB_HOSTS = {
    "api.zaveribazaar.co.in",
    "chat-ai-py.zaveribazaar.co.in",
    "zaveribazaar.co.in",
    "zaveribazaar.retailer.in",
    "zaveri-bazaar-ae390.firebaseio.com",
    "139.59.43.192",  # Socket.IO server (chat / live events)
}

HERE = os.path.dirname(os.path.abspath(__file__))
FLOW_DIR = os.path.join(os.path.dirname(HERE), "flows")
os.makedirs(FLOW_DIR, exist_ok=True)


def _interesting(flow) -> bool:
    host = (flow.request.host or "").lower()
    return any(h in host for h in ZB_HOSTS) or "/socket.io" in flow.request.path


def _body_text(content: bytes, content_type: str) -> str:
    if not content:
        return ""
    ct = (content_type or "").lower()
    if any(k in ct for k in ("image", "video", "octet-stream", "font", "audio", "zip")):
        return f"<binary {len(content)} bytes>"
    try:
        return content.decode("utf-8")
    except Exception:
        return content.decode("latin-1", "replace")


def _log(records: list):
    day = time.strftime("%Y-%m-%d")
    path = os.path.join(FLOW_DIR, f"{day}.jsonl")
    with open(path, "a", encoding="utf-8") as f:
        for rec in records:
            f.write(json.dumps(rec, ensure_ascii=False) + "\n")


def _redact_headers(headers: dict) -> dict:
    # Keep auth headers (needed to learn the flow) but tag them clearly.
    return dict(headers)


def request(flow: http.HTTPFlow):
    if _interesting(flow):
        flow.metadata["zb_capture"] = True
        _log([{
            "ts": time.time(),
            "event": "request",
            "method": flow.request.method,
            "url": flow.request.pretty_url,
            "headers": _redact_headers(dict(flow.request.headers)),
            "body": _body_text(flow.request.raw_content, flow.request.headers.get("content-type", "")),
        }])


def response(flow: http.HTTPFlow):
    if flow.metadata.get("zb_capture"):
        _log([{
            "ts": time.time(),
            "event": "response",
            "method": flow.request.method,
            "url": flow.request.pretty_url,
            "status": flow.response.status_code,
            "content_type": flow.response.headers.get("content-type", ""),
            "headers": _redact_headers(dict(flow.response.headers)),
            "body": _body_text(flow.response.raw_content, flow.response.headers.get("content-type", "")),
        }])


def websocket_message(flow: websocket.WebSocketFlow):
    _log([{
        "ts": time.time(),
        "event": "websocket",
        "url": flow.full_uri,
        "message": getattr(flow.messages[-1], "content", "") if flow.messages else "",
    }])