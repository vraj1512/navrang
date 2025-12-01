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
    sort_order: int = -1  # -1 for descending, 1 for ascending
) -> dict:
    """
    Paginate MongoDB query results

    Args:
        collection: MongoDB collection object
        query: MongoDB query filter
        page: Page number (1-indexed)
        page_size: Number of items per page (max 100)
        sort_by: Field to sort by
        sort_order: Sort order (-1 descending, 1 ascending)

    Returns:
        dict with total, items, page, page_size, total_pages

    Example:
        result = await paginate_results(
            collection=db.customers,
            query={'deleted_at': None},
            page=1,
            page_size=20,
            sort_by='name',
            sort_order=1
        )
    """
    # Validate and limit page_size
    page_size = min(max(1, page_size), 100)  # Between 1 and 100
    page = max(1, page)  # At least page 1

    # Calculate skip
    skip = (page - 1) * page_size

    # Get total count
    total = await collection.count_documents(query)

    # Get paginated results
    cursor = collection.find(query).sort(sort_by, sort_order).skip(skip).limit(page_size)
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
