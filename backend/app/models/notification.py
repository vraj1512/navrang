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
    amount: float
    reminder_type: str  # "installment", "overdue", "custom"
    status: str = "pending"  # "pending", "sent", "paid", "skipped"
    whatsapp_sent: bool = False
    push_sent: bool = False
    created_at: str = Field(default_factory=lambda: get_ist_now_isoformat())

    class Config:
        # Ignore extra fields from database (like _id) but don't include them in output
        extra = "ignore"


class PaymentReminderCreate(BaseModel):
    """Payment reminder creation model"""
    customer_id: str
    installment_plan_id: Optional[str] = None
    due_date: str
    amount: float
    reminder_type: str
