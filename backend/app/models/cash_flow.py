"""
Cash Flow Module Models

Manages money flow between internal users/accounts.
Supports: Bank transfer, Cash, UPI, Card payments
"""

from pydantic import BaseModel, Field
from typing import Optional, List
from datetime import datetime
from app.utils.datetime_utils import get_ist_now_isoformat


# ==================== CASH FLOW USER ====================

class CashFlowUserBase(BaseModel):
    """Base model for cash flow user/account"""
    name: str = Field(..., min_length=1, max_length=100, description="User/Account name")
    description: Optional[str] = Field(None, max_length=500, description="Description or notes")
    is_active: bool = Field(default=True, description="Whether user is active")


class CashFlowUserCreate(CashFlowUserBase):
    """Model for creating a new cash flow user"""
    pass


class CashFlowUserUpdate(BaseModel):
    """Model for updating a cash flow user"""
    name: Optional[str] = Field(None, min_length=1, max_length=100)
    description: Optional[str] = Field(None, max_length=500)
    is_active: Optional[bool] = None


class CashFlowUser(CashFlowUserBase):
    """Full cash flow user model with all fields"""
    id: str = Field(..., description="Unique user ID")
    current_balance: float = Field(default=0.0, description="Current balance (auto-calculated)")
    total_in: float = Field(default=0.0, description="Total money received")
    total_out: float = Field(default=0.0, description="Total money paid out")
    created_at: str = Field(default_factory=get_ist_now_isoformat)
    updated_at: str = Field(default_factory=get_ist_now_isoformat)
    created_by: Optional[str] = None
    created_by_name: Optional[str] = None

    class Config:
        extra = "ignore"


class CashFlowUserResponse(CashFlowUser):
    """Response model for cash flow user"""
    pass


# ==================== CASH FLOW ENTRY ====================

class CashFlowEntryBase(BaseModel):
    """Base model for cash flow entry"""
    user_id: str = Field(..., description="ID of the cash flow user")
    entry_type: str = Field(..., description="Type: 'in' (received) or 'out' (paid)")
    amount: float = Field(..., gt=0, description="Amount in INR")
    payment_method: str = Field(
        default="cash",
        description="Payment method: 'cash', 'bank', 'upi', 'card'"
    )
    reference: Optional[str] = Field(None, max_length=200, description="Reference number or note")
    description: Optional[str] = Field(None, max_length=500, description="Description of transaction")
    entry_date: Optional[str] = Field(None, description="Date of entry (defaults to now)")
    # Multi-firm support: "NJ" (default) or "IE1". Missing = treated as "NJ".
    firm_id: Optional[str] = "NJ"


class CashFlowEntryCreate(CashFlowEntryBase):
    """Model for creating a new cash flow entry"""
    pass


class CashFlowEntryUpdate(BaseModel):
    """Model for updating a cash flow entry (only pending entries)"""
    user_id: Optional[str] = None
    entry_type: Optional[str] = None
    amount: Optional[float] = Field(None, gt=0)
    payment_method: Optional[str] = None
    reference: Optional[str] = None
    description: Optional[str] = None
    entry_date: Optional[str] = None


class CashFlowEntry(CashFlowEntryBase):
    """Full cash flow entry model"""
    id: str = Field(..., description="Unique entry ID")
    status: str = Field(
        default="pending",
        description="Status: 'pending', 'approved', 'rejected'"
    )
    approved_at: Optional[str] = None
    approved_by: Optional[str] = None
    approved_by_name: Optional[str] = None
    rejected_at: Optional[str] = None
    rejected_by: Optional[str] = None
    rejected_reason: Optional[str] = None
    created_at: str = Field(default_factory=get_ist_now_isoformat)
    created_by: Optional[str] = None
    created_by_name: Optional[str] = None
    deleted_at: Optional[str] = None

    class Config:
        extra = "ignore"


class CashFlowEntryResponse(CashFlowEntry):
    """Response model with user info included"""
    user_name: Optional[str] = None


# ==================== SUMMARY ====================

class CashFlowSummary(BaseModel):
    """Summary of cash flow"""
    total_users: int = 0
    active_users: int = 0
    total_balance: float = 0.0
    total_in: float = 0.0
    total_out: float = 0.0
    pending_approvals: int = 0
