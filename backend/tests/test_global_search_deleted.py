"""Global search must not return soft-deleted records.

_NOT_DELETED is itself a {"$or": ...} filter. Spreading it into a query dict and
then adding another "$or" overwrote it, because a dict cannot hold the same key
twice, so every branch of /global-search matched deleted customers, suppliers,
invoices and stock tags.
"""
from pathlib import Path

INSIGHTS = Path(__file__).resolve().parents[1] / "app" / "routers" / "insights.py"


def test_deletion_filter_is_not_overwritten_by_the_search_or():
    src = INSIGHTS.read_text()
    assert '{**_NOT_DELETED, "$or"' not in src, "spreading _NOT_DELETED drops its $or"
    # And the correct composition is used in all four branches.
    assert src.count('"$and": [_NOT_DELETED') == 4
