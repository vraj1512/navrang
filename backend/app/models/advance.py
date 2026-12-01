"""Advance Money Models — track advance payments from customers"""
import uuid
from enum import Enum
from pydantic import BaseModel, Field
from typing import Optional, List
from app.utils.datetime_utils import get_ist_now_isoformat


class PaymentMethod(str, Enum):
    CASH = "Cash"
    UPI = "UPI"
    CARD = "Card"
    BANK_TRANSFER = "Bank Transfer"
    CHEQUE = "Cheque"


class AdvanceStatus(str, Enum):
    ACTIVE = "Active"
    USED = "Used"
    REFUNDED = "Refunded"


class AdvanceEntry(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    customer_id: Optional[str] = None  # nullable when creating walk-in advance
    customer_name: str
    amount: float
    payment_method: PaymentMethod = PaymentMethod.CASH
    payment_date: str = Field(default_factory=lambda: get_ist_now_isoformat()[:10], pattern=r"^\d{4}-\d{2}-\d{2}$")
    reference_number: Optional[str] = None
    notes: Optional[str] = None
    status: AdvanceStatus = AdvanceStatus.ACTIVE
    used_in_invoices: List[str] = []  # list of invoice IDs where advance was used
    used_amount: float = 0.0
    remaining_amount: float = 0.0  # auto-calculated
    # Additional deposits added later against the same advance (top-ups).
    # Each record keeps its own amount/date/method so every receipt stays true.
    topup_records: List[dict] = []
    idempotency_key: Optional[str] = None  # client-supplied to dedupe network retries
    created_by: Optional[str] = None
    created_at: str = Field(default_factory=get_ist_now_isoformat)
    updated_at: str = Field(default_factory=get_ist_now_isoformat)
    # Multi-firm support: "NJ" (default) or "IE1". Missing = treated as "NJ".
    firm_id: Optional[str] = "NJ"

    class Config:
        extra = "ignore"


class AdvanceCreate(BaseModel):
    customer_id: Optional[str] = None
    customer_name: str
    customer_phone: Optional[str] = None
    amount: float = Field(..., gt=0, description="Advance amount must be positive")
    payment_method: PaymentMethod = PaymentMethod.CASH
    payment_date: Optional[str] = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    reference_number: Optional[str] = None
    notes: Optional[str] = None
    idempotency_key: Optional[str] = Field(
        default=None,
        description="Optional client-supplied UUID to dedupe rapid network retries",
        max_length=128,
    )
    # Multi-firm support: "NJ" (default) or "IE1". Missing = treated as "NJ".
    firm_id: Optional[str] = "NJ"

    class Config:
        extra = "ignore"
