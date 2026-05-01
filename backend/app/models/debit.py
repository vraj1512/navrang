"""Customer Debit Models"""

import uuid
from datetime import datetime, timezone, date
from typing import Optional
from pydantic import BaseModel, Field, validator
from app.utils.datetime_utils import get_ist_now_isoformat


class CustomerDebit(BaseModel):
    """Customer debit model (Pending Bills)"""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    customer_id: str
    customer_name: str
    debit_amount: float = Field(..., gt=0, le=100_000_000)
    description: str = Field(..., min_length=1, max_length=1000)
    due_date: Optional[date] = None
    follow_up_date: Optional[date] = None
    payment_method: Optional[str] = "cash"
    status: str = "pending"  # pending, partial, paid, overdue
    paid_amount: float = Field(default=0.0, ge=0)
    remaining_amount: float = Field(default=0.0, ge=0)
    created_by: str
    created_at: str = Field(default_factory=lambda: get_ist_now_isoformat())
    updated_at: Optional[str] = None
    # Multi-firm support: "NJ" (default) or "IE1". Missing = treated as "NJ".
    firm_id: Optional[str] = "NJ"

    class Config:
        # Ignore extra fields from database (like _id) but don't include them in output
        extra = "ignore"


class CustomerDebitCreate(BaseModel):
    """Customer debit creation model"""
    customer_id: str
    debit_amount: float = Field(..., gt=0, le=100_000_000)
    description: str = Field(..., min_length=1, max_length=1000)
    due_date: Optional[date] = None
    follow_up_date: Optional[date] = None
    payment_method: Optional[str] = "cash"
    # Multi-firm support: "NJ" (default) or "IE1". Missing = treated as "NJ".
    firm_id: Optional[str] = "NJ"

    @validator('due_date')
    def validate_due_date(cls, v):
        if v and v < date.today():
            raise ValueError('Due date cannot be in the past')
        return v


class CustomerDebitUpdate(BaseModel):
    """Customer debit update model (partial)"""
    customer_id: Optional[str] = None
    debit_amount: Optional[float] = Field(None, gt=0, le=100_000_000)
    description: Optional[str] = Field(None, min_length=1, max_length=1000)
    due_date: Optional[date] = None
    follow_up_date: Optional[date] = None
    payment_method: Optional[str] = None


class CustomerDebitPayment(BaseModel):
    """Customer debit payment model"""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    debit_id: str
    customer_id: str
    payment_amount: float = Field(..., gt=0, le=100_000_000)
    payment_date: date = Field(default_factory=date.today)
    payment_method: str = "cash"
    notes: Optional[str] = Field(None, max_length=1000)
    created_by: str
    created_at: str = Field(default_factory=lambda: get_ist_now_isoformat())
    idempotency_key: Optional[str] = None  # IDEMPOTENCY: Prevent duplicate payment processing

    class Config:
        # Ignore extra fields from database (like _id) but don't include them in output
        extra = "ignore"


class CustomerDebitPaymentCreate(BaseModel):
    """Customer debit payment creation model"""
    payment_amount: float = Field(..., gt=0, le=100_000_000)
    payment_date: date = Field(default_factory=date.today)
    payment_method: str = "cash"
    notes: Optional[str] = None
    idempotency_key: Optional[str] = Field(None, max_length=255)
