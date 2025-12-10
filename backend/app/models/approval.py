"""Approval System Models"""

import uuid
from datetime import datetime, timezone
from enum import Enum
from typing import Optional
from pydantic import BaseModel, Field
from app.utils.datetime_utils import get_ist_now_isoformat


class ApprovalStatus(str, Enum):
    """Approval status enumeration"""
    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"


class PendingApproval(BaseModel):
    """Pending approval model"""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    type: str  # "jewellery_entry" or "settlement"
    data: dict  # The actual entry data
    submitted_by: str  # Username
    submitted_by_name: str  # Full name
    submitted_at: str = Field(default_factory=lambda: get_ist_now_isoformat())
    status: ApprovalStatus = ApprovalStatus.PENDING
    reviewed_by: Optional[str] = None
    reviewed_at: Optional[str] = None
    rejection_reason: Optional[str] = None

    class Config:
        # Ignore extra fields from database (like _id) but don't include them in output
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
