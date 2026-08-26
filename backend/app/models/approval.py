"""Approval System Models"""

import uuid
from datetime import datetime, timezone
from enum import Enum
from typing import Optional, Union, Any
from pydantic import BaseModel, Field, field_validator
from app.utils.datetime_utils import get_ist_now_isoformat


class ApprovalStatus(str, Enum):
    """Approval status enumeration"""
    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"


class JewelleryEntryData(BaseModel):
    """Validated data structure for jewellery entry approvals"""
    supplier_id: str
    supplier_name: str
    entry_date: str
    items: list
    notes: Optional[str] = None
    voucher_image: Optional[str] = None
    voucher_images: Optional[list] = None

    class Config:
        extra = "forbid"


class SettlementData(BaseModel):
    """Validated data structure for settlement approvals"""
    supplier_id: str
    supplier_name: str
    settlement_type: str
    amount: float
    settlement_date: str
    notes: Optional[str] = None
    rate_per_gram: Optional[float] = None
    cash_paid: Optional[float] = None
    voucher_image: Optional[str] = None

    class Config:
        extra = "forbid"


class PendingApproval(BaseModel):
    """Pending approval model"""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    firm_id: Optional[str] = None
    type: str  # "jewellery_entry", "settlement", "supplier_return", or "ie1_huid_sale"
    data: dict  # The actual entry data
    submitted_by: str  # Username
    submitted_by_name: str  # Full name
    submitted_at: str = Field(default_factory=lambda: get_ist_now_isoformat())
    status: ApprovalStatus = ApprovalStatus.PENDING
    reviewed_by: Optional[str] = None
    reviewed_at: Optional[str] = None
    rejection_reason: Optional[str] = None

    @field_validator('data')
    @classmethod
    def validate_data_size(cls, v: dict) -> dict:
        """Prevent excessively large data payloads"""
        import json
        data_str = json.dumps(v, default=str)
        if len(data_str) > 1024 * 1024:  # 1MB limit
            raise ValueError("Approval data exceeds maximum size of 1MB")
        return v

    @field_validator('type')
    @classmethod
    def validate_type(cls, v: str) -> str:
        """Only allow known approval types"""
        allowed_types = ['jewellery_entry', 'settlement', 'supplier_return', 'ie1_huid_sale']
        if v not in allowed_types:
            raise ValueError(f"Invalid approval type. Must be one of: {allowed_types}")
        return v

    class Config:
        extra = "ignore"


class ApprovalResponse(BaseModel):
    """Approval response model"""
    message: str
    approval_id: str

    class Config:
        # Ignore extra fields from database (like _id) but don't include them in output
        extra = "ignore"


class ModuleSettings(BaseModel):
    """Module settings model"""
    module_id: str
    module_name: str
    is_enabled: bool = True
    updated_by: str
    updated_at: str = Field(default_factory=lambda: get_ist_now_isoformat())

    class Config:
        # Ignore extra fields from database (like _id) but don't include them in output
        extra = "ignore"
