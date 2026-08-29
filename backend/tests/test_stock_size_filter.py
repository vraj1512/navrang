from app.routers.stock import _build_stock_list_query


def test_stock_query_filters_size_case_insensitively():
    query = _build_stock_list_query(product="Ladies Ring", size="14")

    assert query["item_name"] == {"$regex": "^Ladies\\ Ring$", "$options": "i"}
    assert query["size"] == {"$regex": "^14$", "$options": "i"}


def test_stock_free_text_search_includes_size():
    query = _build_stock_list_query(search="14")
    fields = [condition for condition in query["$and"][0]["$or"] if "size" in condition]

    assert fields == [{"size": {"$regex": "14", "$options": "i"}}]
