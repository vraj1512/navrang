"""Advance Money Models — track advance payments from customers"""
import uuid
from pydantic import BaseModel, Field
from typing import Optional
from app.utils.datetime_utils import get_ist_now_isoformat


class AdvanceEntry(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    customer_id: str
    customer_name: str
    amount: float
    payment_method: str = "Cash"  # Cash, UPI, Card, Bank Transfer
    reference_number: Optional[str] = None
    notes: Optional[str] = None
    status: str = "Active"  # Active, Used, Refunded
    used_in_invoice: Optional[str] = None  # invoice ID if used
    used_amount: float = 0.0
    remaining_amount: float = 0.0  # auto-calculated
    created_by: Optional[str] = None
    created_at: str = Field(default_factory=get_ist_now_isoformat)
    updated_at: str = Field(default_factory=get_ist_now_isoformat)

    class Config:
        extra = "ignore"


class AdvanceCreate(BaseModel):
    customer_id: str
    customer_name: str
    amount: float = Field(..., gt=0, description="Advance amount must be positive")
    payment_method: str = "Cash"  # Cash, UPI, Card, Bank Transfer
    reference_number: Optional[str] = None
    notes: Optional[str] = None

    class Config:
        extra = "ignore"
