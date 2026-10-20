"""Analytics must not aggregate both firms for a single-firm user.

/analytics/sales-trend and /analytics/top-suppliers carried no firm filter at
all, so NJ staff saw the IE1 firm's sales and supplier balances. Both also
cached without the firm in the key, which would have served one firm's figures
to the other for the whole TTL.
"""
from pathlib import Path

ANALYTICS = Path(__file__).resolve().parents[1] / "app" / "routers" / "analytics.py"


def _src():
    return ANALYTICS.read_text()


def test_both_endpoints_take_and_verify_a_firm():
    s = _src()
    assert s.count('firm_id: Optional[str] = Query("NJ")') == 2
    assert s.count("verify_firm_access(firm_id or \"NJ\", request)") == 2


def test_both_queries_apply_the_firm_filter():
    s = _src()
    assert s.count("**firm_scope_filter(firm_id)") == 2


def test_cache_keys_include_the_firm():
    s = _src()
    assert 'analytics:sales_trend:{firm_id}:{period}' in s
    assert 'analytics:top_suppliers:{firm_id}:{limit}' in s
    # The old unfiltered keys must be gone.
    assert 'f"analytics:sales_trend:{period}"' not in s
    assert 'f"analytics:top_suppliers:{limit}"' not in s
