"""Common Models"""

from pydantic import BaseModel
from typing import List


class PaginatedResponse(BaseModel):
    """Paginated response wrapper"""
    total: int
    items: List[dict]
    page: int
    page_size: int
    total_pages: int

    class Config:
        extra = "ignore"
