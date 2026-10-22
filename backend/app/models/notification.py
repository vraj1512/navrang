"""Notification Models"""

import uuid
from datetime import datetime, timezone
from typing import Optional
from pydantic import BaseModel, Field
from app.utils.datetime_utils import get_ist_now_isoformat


class PaymentReminder(BaseModel):
    """Payment reminder model"""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    customer_id: str
    customer_name: str
    installment_plan_id: Optional[str] = None
    due_date: str
    # Scheduler-generated reminders store the amount in `amount_due` (with
    # amount=None); manual ones store `amount`. Optional here so the list
    # endpoint stops 500-ing on scheduler docs; read-side falls back.
    amount: Optional[float] = None
    reminder_type: str  # "installment", "overdue", "custom"
    status: str = "pending"  # "pending", "sent", "paid", "skipped"
    whatsapp_sent: bool = False
    push_sent: bool = False
    # Multi-firm support: "NJ" (default) or "IE1". Missing = treated as "NJ"
    # by the firm-filtered list endpoints. Scheduler-created reminders also
    # carry this (installments are customer-scoped but reminders are per-firm).
    firm_id: Optional[str] = "NJ"
    created_at: str = Field(default_factory=lambda: get_ist_now_isoformat())

    class Config:
        # Ignore extra fields from database (like _id) but don't include them in output
        extra = "ignore"


def reminder_display_amount(doc: dict) -> float:
    """Resolve the payable amount from either storage convention."""
    a = doc.get("amount")
    if a is None:
        a = doc.get("amount_due", 0)
    return float(a or 0)


class PaymentReminderCreate(BaseModel):
    """Payment reminder creation model"""
    customer_id: str
    installment_plan_id: Optional[str] = None
    due_date: str
    amount: float
    reminder_type: str
