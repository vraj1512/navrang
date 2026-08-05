"""Customer relationship management models.

These records supplement customer, billing, and order data. They must never become
an alternate source of truth for payments, invoices, stock, or KYC fields.
"""

import uuid
from datetime import datetime
from enum import Enum
from typing import Optional

from pydantic import BaseModel, Field, validator

from app.utils.datetime_utils import get_ist_now_isoformat


class CustomerInteractionType(str, Enum):
    SHOWROOM_VISIT = "showroom_visit"
    PHONE_CALL = "phone_call"
    WHATSAPP = "whatsapp"
    ORDER_DISCUSSION = "order_discussion"
    PAYMENT_FOLLOW_UP = "payment_follow_up"
    SERVICE = "service"
    NOTE = "note"


class CustomerInteractionOutcome(str, Enum):
    OPEN = "open"
    FOLLOW_UP = "follow_up"
    COMPLETED = "completed"
    NOT_INTERESTED = "not_interested"


class CustomerInteractionCreate(BaseModel):
    interaction_type: CustomerInteractionType
    summary: str = Field(..., min_length=3, max_length=1000)
    outcome: CustomerInteractionOutcome = CustomerInteractionOutcome.OPEN
    follow_up_at: Optional[str] = Field(None, max_length=40)
    follow_up_note: Optional[str] = Field(None, max_length=300)
    order_id: Optional[str] = Field(None, max_length=100)
    invoice_id: Optional[str] = Field(None, max_length=100)

    @validator("follow_up_at", always=True)
    def validate_follow_up_at(cls, value, values):
        value = value.strip() if value else None
        if values.get("outcome") == CustomerInteractionOutcome.FOLLOW_UP and not value:
            raise ValueError("A follow-up date is required when the outcome is follow-up")
        if value:
            try:
                datetime.fromisoformat(value.replace("Z", "+00:00"))
            except ValueError:
                raise ValueError("Follow-up date must be a valid ISO date")
        return value

    @validator("follow_up_note")
    def normalize_follow_up_note(cls, value):
        return value.strip() if value else None


class CustomerInteraction(CustomerInteractionCreate):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    customer_id: str
    customer_name: str
    firm_id: str = "NJ"
    status: str = "open"
    completed_at: Optional[str] = None
    created_at: str = Field(default_factory=get_ist_now_isoformat)
    created_by_id: Optional[str] = None
    created_by_name: Optional[str] = None
    updated_at: Optional[str] = None
    updated_by_id: Optional[str] = None
    updated_by_name: Optional[str] = None

    class Config:
        extra = "ignore"


class CustomerInteractionComplete(BaseModel):
    completion_note: Optional[str] = Field(None, max_length=1000)


class CustomerAIProposalKind(str, Enum):
    FOLLOW_UP = "follow_up"
    WHATSAPP_DRAFT = "whatsapp_draft"
    CUSTOMER_SUMMARY = "customer_summary"


class CustomerAIProposalCreate(BaseModel):
    kind: CustomerAIProposalKind
    proposed_text: str = Field(..., min_length=3, max_length=2000)
    source_interaction_id: Optional[str] = Field(None, max_length=100)


class CustomerAIProposal(CustomerAIProposalCreate):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    customer_id: str
    customer_name: str
    firm_id: str = "NJ"
    status: str = "pending_review"
    created_at: str = Field(default_factory=get_ist_now_isoformat)
    created_by_id: Optional[str] = None
    created_by_name: Optional[str] = None
    reviewed_at: Optional[str] = None
    reviewed_by_id: Optional[str] = None
    reviewed_by_name: Optional[str] = None
    review_note: Optional[str] = None

    class Config:
        extra = "ignore"


class CustomerAIProposalReview(BaseModel):
    decision: str = Field(..., pattern="^(approved|dismissed)$")
    review_note: Optional[str] = Field(None, max_length=500)
