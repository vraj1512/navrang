"""POS customer search: independent words and forgiving phone formats."""

from app.routers.billing import _customer_search_query


def test_first_and_last_word_match_in_any_order():
    query = _customer_search_query("Vijay Gohel")
    assert len(query["$and"]) == 2
    assert query["$and"][0]["$or"][0]["name"]["$regex"] == "Vijay"
    assert query["$and"][1]["$or"][0]["name"]["$regex"] == "Gohel"
    assert "deleted_at" in query


def test_phone_ignores_spaces_dashes_and_country_code():
    query = _customer_search_query("+91 94096-94805")
    contact = query["$and"][-1]["$or"][1]["contact"]["$regex"]
    assert r"\D*" in contact
    assert contact.startswith("9")
    assert contact.endswith("5")


def test_blank_search_matches_nothing():
    assert _customer_search_query("   ")["id"] == "__no_customer_search__"