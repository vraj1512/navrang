"""
Pagination Utilities

Helper functions for paginating database query results.
"""

DEFAULT_SAFE_SORT_FIELDS = [
    "id", "created_at", "updated_at", "name", "order_number", 
    "customer_name", "status", "date", "rate_date", "amount"
]

async def paginate_results(
    collection,
    query: dict = {},
    page: int = 1,
    page_size: int = 50,
    sort_by: str = "created_at",
    sort_order: int = -1,  # -1 for descending, 1 for ascending
    allowed_sort_fields: list = None,  # Whitelist for sort_by validation
    max_page_size: int = 100  # Per-endpoint override for bulk-fetch pages
) -> dict:
    """
    Paginate MongoDB query results

    SECURITY: Sort field validation to prevent injection attacks

    Args:
        collection: MongoDB collection object
        query: MongoDB query filter
        page: Page number (1-indexed)
        page_size: Number of items per page (max 100)
        sort_by: Field to sort by
        sort_order: Sort order (-1 descending, 1 ascending)
        allowed_sort_fields: List of allowed field names for sorting (uses DEFAULT_SAFE_SORT_FIELDS if None)

    Returns:
        dict with total, items, page, page_size, total_pages

    Example:
        result = await paginate_results(
            collection=db.customers,
            query={'deleted_at': None},
            page=1,
            page_size=20,
            sort_by='name',
            sort_order=1,
            allowed_sort_fields=['name', 'created_at', 'id']
        )
    """
    import logging
    
    effective_whitelist = allowed_sort_fields if allowed_sort_fields else DEFAULT_SAFE_SORT_FIELDS
    
    if sort_by not in effective_whitelist:
        logging.warning(f"Invalid/blocked sort_by field '{sort_by}', using default 'created_at'")
        sort_by = "created_at"

    # Validate and limit page_size
    page_size = min(max(1, page_size), max_page_size)  # Between 1 and endpoint's cap
    page = max(1, page)  # At least page 1

    # Calculate skip
    skip = (page - 1) * page_size

    # Get total count
    total = await collection.count_documents(query)

    # Get paginated results
    # 🔒 CRITICAL FIX: Exclude MongoDB _id field to prevent ObjectId serialization errors
    cursor = collection.find(query, {"_id": 0}).sort(sort_by, sort_order).skip(skip).limit(page_size)
    items = await cursor.to_list(length=page_size)

    # Calculate total pages
    total_pages = (total + page_size - 1) // page_size  # Ceiling division

    return {
        "total": total,
        "items": items,
        "page": page,
        "page_size": page_size,
        "total_pages": total_pages
    }
