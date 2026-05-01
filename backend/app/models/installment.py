"""Installment Models and Schedule Generation"""

import uuid
import logging
import calendar
from datetime import datetime, timedelta, timezone
from dateutil.relativedelta import relativedelta
from typing import Optional
from pydantic import BaseModel, Field, validator
from app.utils.datetime_utils import get_ist_now_isoformat


class InstallmentPlan(BaseModel):
    """Installment plan model"""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    customer_id: str
    customer_name: str
    total_amount: float
    installment_amount: float
    frequency: str  # "monthly", "weekly", "yearly", "custom"
    due_day: int  # Day of month (1-31) or week (1-7)
    custom_interval_days: Optional[int] = None  # For custom frequency
    start_date: str
    end_date: Optional[str] = None
    total_installments: Optional[int] = None
    paid_amount: float = 0.0
    remaining_amount: float = 0.0
    is_active: bool = True
    created_by: str
    created_at: str = Field(default_factory=lambda: get_ist_now_isoformat())
    # SECURITY: Optimistic locking version field to prevent concurrent modification conflicts
    version: int = Field(default=1, ge=1)
    # Multi-firm support: "NJ" (default) or "IE1". Missing = treated as "NJ".
    firm_id: Optional[str] = "NJ"

    class Config:
        # Ignore extra fields from database (like _id) but don't include them in output
        extra = "ignore"


class InstallmentPlanCreate(BaseModel):
    """Installment plan creation model"""
    customer_id: str
    total_amount: float = Field(..., gt=0, le=100_000_000)
    installment_amount: float = Field(..., gt=0, le=100_000_000)
    frequency: str
    due_day: int = Field(..., ge=1, le=31)
    custom_interval_days: Optional[int] = Field(None, ge=1, le=365)
    start_date: str
    end_date: Optional[str] = None
    # SECURITY: Version for optimistic locking
    version: Optional[int] = Field(None, ge=1)
    # Multi-firm support: "NJ" (default) or "IE1". Missing = treated as "NJ".
    firm_id: Optional[str] = "NJ"

    @validator('frequency')
    def validate_frequency(cls, v):
        valid_frequencies = ['monthly', 'weekly', 'yearly', 'custom']
        if v not in valid_frequencies:
            raise ValueError(f'Frequency must be one of: {", ".join(valid_frequencies)}')
        return v


class InstallmentPlanUpdate(BaseModel):
    """Installment plan update model (partial)"""
    total_amount: Optional[float] = None
    installment_amount: Optional[float] = None
    frequency: Optional[str] = None
    due_day: Optional[int] = None
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    is_active: Optional[bool] = None


class InstallmentSchedule(BaseModel):
    """Installment schedule model (generated installments)"""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    plan_id: str
    customer_id: str
    installment_number: int
    due_date: str
    due_amount: float
    status: str = "pending"  # "pending", "paid", "overdue", "partial"
    paid_amount: float = 0.0
    paid_date: Optional[str] = None
    days_overdue: int = 0
    created_at: str = Field(default_factory=lambda: get_ist_now_isoformat())

    class Config:
        # Ignore extra fields from database (like _id) but don't include them in output
        extra = "ignore"


class InstallmentPayment(BaseModel):
    """Installment payment model (actual payments)"""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    plan_id: str
    schedule_id: Optional[str] = None
    customer_id: str
    amount: float
    payment_date: str
    payment_type: str = "regular"  # "regular", "advance", "late", "partial"
    payment_method: Optional[str] = "cash"  # CRITICAL FIX: Add payment_method field to match Create model
    notes: Optional[str] = None
    created_by: str
    created_at: str = Field(default_factory=lambda: get_ist_now_isoformat())
    idempotency_key: Optional[str] = None

    class Config:
        # Ignore extra fields from database (like _id) but don't include them in output
        extra = "ignore"


class InstallmentPaymentCreate(BaseModel):
    """Installment payment creation model"""
    plan_id: str
    schedule_id: Optional[str] = None
    amount: float = Field(..., gt=0, le=100_000_000)
    payment_date: str
    payment_type: str = "regular"
    notes: Optional[str] = None
    payment_method: Optional[str] = "cash"
    idempotency_key: Optional[str] = None


def generate_installment_schedule(plan_data):
    """
    Generate installment schedule based on plan details

    Args:
        plan_data: Dictionary containing installment plan data

    Returns:
        List of InstallmentSchedule objects
    """
    schedules = []

    # Handle invalid date format gracefully
    try:
        start_date = datetime.fromisoformat(plan_data["start_date"]).date()
    except (ValueError, AttributeError, TypeError) as e:
        logging.error(f"Invalid start_date format: {plan_data.get('start_date')}: {e}")
        raise ValueError(f"Invalid start_date format. Expected ISO format (YYYY-MM-DD)")

    current_date = start_date
    installment_number = 1

    # Calculate total installments if not specified
    total_installments = plan_data.get("total_installments")
    if not total_installments:
        if plan_data["installment_amount"] <= 0:
            raise ValueError("Installment amount must be greater than 0")
        total_installments = int(plan_data["total_amount"] / plan_data["installment_amount"])
        if plan_data["total_amount"] % plan_data["installment_amount"] > 0:
            total_installments += 1

    # Hard limit: prevent memory exhaustion from huge schedule generation
    MAX_SCHEDULES = 500
    if total_installments > MAX_SCHEDULES:
        raise ValueError(
            f"Cannot create {total_installments} installment schedules. "
            f"Maximum allowed is {MAX_SCHEDULES}. "
            f"Increase installment amount or shorten the plan duration."
        )

    for i in range(total_installments):
        # Calculate due date
        if plan_data["frequency"] == "monthly":
            # Set to specific day of month
            due_date = current_date.replace(day=min(plan_data["due_day"], calendar.monthrange(current_date.year, current_date.month)[1]))
            if i == 0 and due_date <= start_date:
                # If first installment due date is before start date, move to next month
                due_date = (due_date.replace(day=1) + relativedelta(months=1)).replace(day=min(plan_data["due_day"], calendar.monthrange(due_date.year, due_date.month)[1]))
        else:
            # For weekly/yearly/custom, add the interval
            if plan_data["frequency"] == "weekly":
                due_date = current_date + relativedelta(weeks=i)
            elif plan_data["frequency"] == "custom":
                interval_days = plan_data.get("custom_interval_days", 30)
                due_date = current_date + timedelta(days=interval_days * i)
            else:  # yearly
                due_date = current_date + relativedelta(years=i)

        # Calculate installment amount (last installment might be different)
        if i == total_installments - 1:
            # Last installment - pay remaining amount
            remaining = plan_data["total_amount"] - (plan_data["installment_amount"] * (total_installments - 1))
            installment_amt = remaining if remaining > 0 else plan_data["installment_amount"]
        else:
            installment_amt = plan_data["installment_amount"]

        schedule = InstallmentSchedule(
            plan_id=plan_data["id"],
            customer_id=plan_data["customer_id"],
            installment_number=installment_number,
            due_date=due_date.isoformat(),
            due_amount=installment_amt
        )
        schedules.append(schedule)

        # Move to next period
        if plan_data["frequency"] == "monthly":
            current_date = (current_date.replace(day=1) + relativedelta(months=1))
        elif plan_data["frequency"] == "weekly":
            current_date = current_date + relativedelta(weeks=1)
        elif plan_data["frequency"] == "custom":
            interval_days = plan_data.get("custom_interval_days", 30)
            current_date = current_date + timedelta(days=interval_days)
        else:  # yearly
            current_date = current_date + relativedelta(years=1)

        installment_number += 1

    return schedules
