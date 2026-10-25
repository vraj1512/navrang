"""Supplier Return Models - Handle faulty/damaged item returns to suppliers"""

import uuid
from datetime import datetime, timezone
from enum import Enum
from typing import Optional
from pydantic import BaseModel, Field, validator
from app.utils.datetime_utils import get_ist_now_isoformat


class ReturnReason(str, Enum):
    """Return reason enumeration"""
    FAULTY = 'faulty'
    WRONG_ITEM = 'wrong_item'
    QUALITY_ISSUE = 'quality_issue'
    DAMAGE_IN_TRANSIT = 'damage_in_transit'
    OTHER = 'other'


class SupplierReturn(BaseModel):
    """Supplier Return model - Track items returned to suppliers"""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    firm_id: Optional[str] = None

    # Supplier Information
    supplier_id: str
    supplier_name: str

    # Entry & Item Reference
    entry_id: str  # ID of the jewellery entry
    entry_date: str  # Date of original entry (for reference)
    item_index: int  # Index of item in the entry's items array

    # Item Details (captured at return time)
    item_description: Optional[str] = Field(None, max_length=2000)
    purity: float
    gross_weight: float
    net_weight: float
    fine_metal_returned: float  # Actual fine metal being returned

    # Return Details
    return_date: str = Field(default_factory=lambda: get_ist_now_isoformat())
    return_reason: ReturnReason
    return_notes: Optional[str] = Field(None, max_length=1000)

    # Shipping & Insurance
    insurance_value: float = Field(..., gt=0, le=100_000_000)
    courier: str = Field(..., max_length=200)
    tracking_number: Optional[str] = Field(None, max_length=200)

    # Documentation
    voucher_pdf_url: Optional[str] = Field(None, max_length=1000)
    voucher_generated_at: Optional[str] = None
    return_images: Optional[list[str]] = None  # Photos of damaged/faulty item

    # Audit Trail
    created_at: str = Field(default_factory=lambda: get_ist_now_isoformat())
    created_by: Optional[str] = None
    created_by_name: Optional[str] = None
    # Manual ledger ordering. None means "sort by date". Set only by
    # PATCH /ledger/supplier/{id}/order. Never affects balances.
    display_order: Optional[int] = None

    # Status tracking
    status: str = "pending"  # pending, shipped, acknowledged, completed
    acknowledged_at: Optional[str] = None
    acknowledged_by_supplier: Optional[bool] = False

    # Delivery tracking via QR code
    delivery_token: Optional[str] = None  # Unique token for QR code delivery confirmation
    delivery_status: str = "pending"  # pending, delivered, failed
    delivered_at: Optional[str] = None  # Timestamp when delivery was confirmed
    delivery_confirmed_by: Optional[str] = None  # Name/phone of person who confirmed delivery

    # Soft delete support
    deleted_at: Optional[str] = None
    deleted_by: Optional[str] = None

    class Config:
        extra = "ignore"

    @validator('insurance_value', 'purity', 'gross_weight', 'net_weight', 'fine_metal_returned', pre=True)
    def coerce_to_float(cls, v):
        if v is None or v == '':
            return None
        try:
            return float(v)
        except (ValueError, TypeError):
            raise ValueError(f"Invalid numeric value: {v}")

    @validator('insurance_value')
    def validate_insurance_non_negative(cls, v):
        if v and v < 0:
            raise ValueError('Insurance value cannot be negative')
        return v


class SupplierReturnCreate(BaseModel):
    """Supplier Return creation model"""
    supplier_id: str
    supplier_name: str
    entry_id: str
    entry_date: str
    item_index: int = Field(..., ge=0)

    # Item details
    item_description: Optional[str] = Field(None, max_length=2000)
    purity: float = Field(..., gt=0, le=100, allow_inf_nan=False)
    gross_weight: float = Field(..., gt=0, allow_inf_nan=False)
    net_weight: float = Field(..., gt=0, allow_inf_nan=False)
    fine_metal_returned: float = Field(..., ge=0, allow_inf_nan=False)

    # Return details
    return_reason: ReturnReason
    return_notes: Optional[str] = Field(None, max_length=1000)

    # Shipping
    insurance_value: float = Field(..., gt=0, le=100_000_000)
    courier: str = Field(..., max_length=200)
    tracking_number: Optional[str] = Field(None, max_length=200)

    # Images
    return_images: Optional[list[str]] = None

    @validator('insurance_value', 'purity', 'gross_weight', 'net_weight', 'fine_metal_returned', pre=True)
    def coerce_to_float(cls, v):
        if v is None or v == '':
            return None
        try:
            return float(v)
        except (ValueError, TypeError):
            raise ValueError(f"Invalid numeric value: {v}")

    @validator('item_index')
    def validate_item_index(cls, v):
        if v < 0:
            raise ValueError('Item index cannot be negative')
        return v


class SupplierReturnUpdate(BaseModel):
    """Supplier Return update model"""
    status: Optional[str] = None
    tracking_number: Optional[str] = None
    acknowledged_by_supplier: Optional[bool] = None
    return_notes: Optional[str] = None
    # Fixing a mistyped return date. Validated in the router; audit-logged.
    return_date: Optional[str] = None

    class Config:
        extra = "ignore"
