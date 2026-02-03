"""
Order Template Models - Phase 16

Allows saving common order configurations for reuse:
- Popular jewellery items (e.g., "Gold Chain 22K 10g", "Wedding Set")
- Pre-configured items with default rates, making charges
- Quick order creation from templates

EXAMPLE TEMPLATES:
1. "Gold Chain 22K" - 10g chain, ₹500/g making
2. "Wedding Half-Set" - 40g 20K, ₹600/g making, default stones
3. "Ring Set (5 pieces)" - 10g 22K rings
"""

import uuid
import re
from datetime import datetime
from enum import Enum
from typing import List, Optional
from pydantic import BaseModel, Field, field_validator
from app.utils.datetime_utils import get_ist_now_isoformat
from app.models.order import ItemType


def sanitize_html(value: str) -> str:
    """Strip HTML/script tags to prevent XSS in templates"""
    if not value:
        return value
    value = re.sub(r'<script[^>]*>.*?</script>', '', value, flags=re.IGNORECASE | re.DOTALL)
    value = re.sub(r'<[^>]+>', '', value)
    value = re.sub(r'javascript:', '', value, flags=re.IGNORECASE)
    value = re.sub(r'on\w+\s*=', '', value, flags=re.IGNORECASE)
    return value.strip()


class TemplateCategory(str, Enum):
    """Template categories for organization"""
    CHAIN = "chain"
    RING = "ring"
    NECKLACE = "necklace"
    EARRINGS = "earrings"
    BANGLES = "bangles"
    BRIDAL_SET = "bridal_set"
    CUSTOM = "custom"
    OTHER = "other"


class OrderTemplateItem(BaseModel):
    """
    Template item configuration (reusable defaults)
    """
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))

    item_type: ItemType = ItemType.CUSTOM
    item_type_custom: Optional[str] = None
    description: str = Field(..., min_length=1, max_length=500)
    description_english: Optional[str] = Field(None, max_length=500)

    purity: str = Field(..., description="22K, 18K, 20K, 24K, 14K")
    estimated_weight_grams: float = Field(..., gt=0, le=5000)
    size: Optional[str] = Field(None, max_length=50)
    quantity: int = Field(default=1, ge=1, le=100)

    has_stones: bool = False
    stone_type: Optional[str] = None
    stone_color: Optional[str] = None
    stone_weight_carats: Optional[float] = None
    stone_count: Optional[int] = None
    stone_details: Optional[str] = None

    making_charge_type: str = "per_gram"
    making_rate_per_gram: Optional[float] = Field(None, ge=0, le=10000)
    making_charges_fixed: Optional[float] = Field(None, ge=0, le=1_000_000)
    stone_charges: float = Field(default=0, ge=0, le=10_000_000)
    hallmark_charges: float = Field(default=0, ge=0, le=50000)
    other_charges: float = Field(default=0, ge=0, le=10_000_000)
    other_charges_description: Optional[str] = None

    design_notes: Optional[str] = Field(None, max_length=1000)

    @field_validator('description', 'description_english', 'stone_details', 'design_notes', 'other_charges_description', mode='before')
    @classmethod
    def sanitize_text_fields(cls, v):
        return sanitize_html(v) if v else v

    class Config:
        extra = "ignore"


class OrderTemplate(BaseModel):
    """
    Order template for quick order creation

    Stores common order configurations that can be reused:
    - Wedding packages
    - Popular items
    - Frequently ordered combinations
    """
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))

    template_name: str = Field(..., min_length=1, max_length=200)
    template_name_english: Optional[str] = Field(None, max_length=200)
    category: TemplateCategory = TemplateCategory.CUSTOM
    description: Optional[str] = Field(None, max_length=1000)

    items: List[OrderTemplateItem] = Field(default_factory=list, min_length=1)

    is_active: bool = True
    is_public: bool = True
    usage_count: int = Field(default=0, ge=0)

    created_by_id: str
    created_by_name: str
    created_at: str = Field(default_factory=get_ist_now_isoformat)
    updated_at: Optional[str] = None

    deleted_at: Optional[str] = None

    @field_validator('template_name', 'template_name_english', 'description', mode='before')
    @classmethod
    def sanitize_template_fields(cls, v):
        return sanitize_html(v) if v else v

    class Config:
        extra = "ignore"


class CreateOrderTemplateRequest(BaseModel):
    """Request to create a new order template"""
    template_name: str = Field(..., min_length=1, max_length=200)
    template_name_english: Optional[str] = None
    category: TemplateCategory = TemplateCategory.CUSTOM
    description: Optional[str] = None
    items: List[OrderTemplateItem] = Field(..., min_items=1)
    is_public: bool = True

    class Config:
        extra = "ignore"


class UpdateOrderTemplateRequest(BaseModel):
    """Request to update an order template"""
    template_name: Optional[str] = Field(None, min_length=1, max_length=200)
    template_name_english: Optional[str] = None
    category: Optional[TemplateCategory] = None
    description: Optional[str] = None
    items: Optional[List[OrderTemplateItem]] = None
    is_active: Optional[bool] = None
    is_public: Optional[bool] = None

    class Config:
        extra = "ignore"


class OrderTemplateListItem(BaseModel):
    """Simplified template for listing"""
    id: str
    template_name: str
    template_name_english: Optional[str]
    category: TemplateCategory
    description: Optional[str]
    item_count: int
    usage_count: int
    is_active: bool
    is_public: bool
    created_by_name: str
    created_at: str

    class Config:
        extra = "ignore"
