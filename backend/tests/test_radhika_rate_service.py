import asyncio
import os
from urllib.parse import parse_qs

import httpx
import pytest


os.environ.setdefault(
    "JWT_SECRET_KEY",
    "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2",
)
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")

from app.services.radhika_rate_service import (
    RadhikaRateError,
    fetch_radhika_rates,
    parse_radhika_rates,
)


RADHIKA_HTML = """
<html><body>
  <span id="Label1">7/22/2026 11:40:50 AM</span>
  <table id="Table1">
    <tr><td><span>10g</span></td><td><span>144267</span></td><td>0</td></tr>
    <tr><td><span>92</span></td><td><span>132725.6</span></td><td>0</td></tr>
    <tr><td><span>GST</span></td><td><span>149787</span></td><td>0</td></tr>
  </table>
</body></html>
"""


def test_parse_radhika_rates_uses_cash_and_requested_business_percentages():
    result = parse_radhika_rates(RADHIKA_HTML)

    assert result.cash_10g == 144267
    assert result.gst_10g == 149787
    assert result.rate_24k_cash == 14426.70
    assert result.rate_24k_gst == 14978.70
    assert result.rate_22k == 13272.56
    assert result.rate_20k == 12839.76
    assert result.source_updated_at == "7/22/2026 11:40:50 AM"


@pytest.mark.parametrize(
    "html",
    [
        '<table id="Table1"><tr><td>10g</td><td>144267</td></tr></table>',
        '<table id="Table1"><tr><td>GST</td><td>149787</td></tr></table>',
        '<table id="Table1"><tr><td>10g</td><td>0</td></tr><tr><td>GST</td><td>149787</td></tr></table>',
        '<table id="Table1"><tr><td>10g</td><td>1000001</td></tr><tr><td>GST</td><td>149787</td></tr></table>',
    ],
)
def test_parse_radhika_rates_rejects_missing_or_implausible_rows(html):
    with pytest.raises(RadhikaRateError):
        parse_radhika_rates(html)


def test_fetch_radhika_rates_runs_timer_then_visible_refresh():
    calls = []

    async def handler(request: httpx.Request) -> httpx.Response:
        body = parse_qs((await request.aread()).decode()) if request.method == "POST" else {}
        calls.append((request.method, body))
        if request.method == "GET":
            return httpx.Response(200, text=(
                '<input type="hidden" name="__VIEWSTATE" value="first" />'
                '<input type="hidden" name="__VIEWSTATEGENERATOR" value="generator" />'
                '<table id="Table1"></table>'
            ))
        if body.get("__EVENTTARGET") == ["Timer1"]:
            return httpx.Response(200, text=(
                '<input type="hidden" name="__VIEWSTATE" value="second" />'
                '<input type="hidden" name="__VIEWSTATEGENERATOR" value="generator" />'
                '<table id="Table1"><tr><td></td></tr></table>'
            ))
        assert body.get("cmdrefresh") == ["Refresh"]
        assert body.get("__VIEWSTATE") == ["second"]
        return httpx.Response(200, text=RADHIKA_HTML)

    result = asyncio.run(fetch_radhika_rates(
        "http://radhika.test/ViewInfo.aspx",
        transport=httpx.MockTransport(handler),
    ))

    assert result.cash_10g == 144267
    assert [method for method, _ in calls] == ["GET", "POST", "POST"]


def test_fetch_radhika_rates_falls_back_to_valid_timer_table():
    async def handler(request: httpx.Request) -> httpx.Response:
        body = parse_qs((await request.aread()).decode()) if request.method == "POST" else {}
        hidden = (
            '<input type="hidden" name="__VIEWSTATE" value="state" />'
            '<input type="hidden" name="__VIEWSTATEGENERATOR" value="generator" />'
        )
        if request.method == "GET":
            return httpx.Response(200, text=hidden)
        if body.get("__EVENTTARGET") == ["Timer1"]:
            return httpx.Response(200, text=hidden + RADHIKA_HTML)
        return httpx.Response(200, text=hidden + '<table id="Table1"></table>')

    result = asyncio.run(fetch_radhika_rates(
        "http://radhika.test/ViewInfo.aspx",
        transport=httpx.MockTransport(handler),
    ))

    assert result.cash_10g == 144267
    assert result.gst_10g == 149787
