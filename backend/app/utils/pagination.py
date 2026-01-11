"""
Pagination Utilities

Helper functions for paginating database query results.
"""


async def paginate_results(
    collection,
    query: dict = {},
    page: int = 1,
    page_size: int = 50,
    sort_by: str = "created_at",
    sort_order: int = -1,  # -1 for descending, 1 for ascending
    allowed_sort_fields: list = None  # 🚨 P1 FIX: Whitelist for sort_by validation
) -> dict:
    """
    Paginate MongoDB query results

    🚨 P1 FIX: Added input validation to prevent NoSQL injection

    Args:
        collection: MongoDB collection object
        query: MongoDB query filter
        page: Page number (1-indexed)
        page_size: Number of items per page (max 100)
        sort_by: Field to sort by
        sort_order: Sort order (-1 descending, 1 ascending)
        allowed_sort_fields: List of allowed field names for sorting (optional)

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
    # 🚨 P1 FIX: Validate sort_by field name if whitelist provided
    import logging
    if allowed_sort_fields and sort_by not in allowed_sort_fields:
        logging.warning(f"Invalid sort_by field '{sort_by}', using default 'created_at'")
        sort_by = "created_at"

    # Validate and limit page_size
    page_size = min(max(1, page_size), 100)  # Between 1 and 100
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
