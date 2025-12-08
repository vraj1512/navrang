"""Settlement Models"""

import uuid
from datetime import datetime, timezone
from enum import Enum
from typing import Optional
from pydantic import BaseModel, Field, validator


class SettlementType(str, Enum):
    """Settlement type enumeration"""
    FINE_METAL = 'fine_metal'
    RATE_CUT = 'rate_cut'
    MONEY = 'money'


class Settlement(BaseModel):
    """Settlement model - No validation on read, accepts any data from DB"""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    supplier_id: str
    supplier_name: str
    settlement_date: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    settlement_type: SettlementType
    amount: float = Field(..., le=100_000_000)  # Increased limit for real jewellery business (₹10 crore)
    rate_per_gram: Optional[float] = Field(None, le=1_000_000)
    cash_paid: Optional[float] = Field(None, le=100_000_000)
    notes: Optional[str] = Field(None, max_length=1000)
    voucher_image: Optional[str] = Field(None, max_length=1000)  # Optional settlement receipt/voucher
    voucher_pdf_url: Optional[str] = Field(None, max_length=1000)  # Generated A4 voucher PDF
    voucher_generated_at: Optional[str] = None  # Timestamp when voucher was generated
    insurance_value: Optional[float] = Field(None, le=100_000_000)  # Insurance value for shipment
    courier: Optional[str] = Field(None, max_length=200)  # Courier service name
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

    class Config:
        # Allow extra fields from database that aren't in model (like _id)
        extra = "allow"
        # Don't validate on assignment (for reading from DB)
        validate_assignment = False
        # CRITICAL: Exclude extra fields when converting to dict (prevents ObjectId serialization error)
        json_encoders = {
            # MongoDB ObjectId is not JSON serializable, so we ignore it
        }

    def dict(self, **kwargs):
        """Override dict() to exclude extra fields like MongoDB's _id"""
        # Only include fields defined in the model, not extra fields from DB
        kwargs['exclude_unset'] = False
        kwargs['exclude_none'] = False
        d = super().dict(**kwargs)
        # Remove any MongoDB-specific fields
        d.pop('_id', None)
        return d

    @validator('amount', 'rate_per_gram', pre=True)
    def coerce_to_float(cls, v):
        if v is None or v == '':
            return None
        try:
            return float(v)
        except (ValueError, TypeError):
            raise ValueError(f"Invalid numeric value: {v}")

    @validator('amount')
    def validate_amount_non_negative(cls, v):
        if v < 0:
            raise ValueError('Amount cannot be negative')
        return v


class SettlementCreate(BaseModel):
    """Settlement creation model"""
    supplier_id: str
    supplier_name: str
    settlement_type: SettlementType
    amount: float = Field(..., gt=0, le=100_000_000)  # Increased limit for real jewellery business (₹10 crore)
    rate_per_gram: Optional[float] = Field(None, gt=0, le=1_000_000)
    cash_paid: Optional[float] = Field(None, ge=0, le=100_000_000)
    notes: Optional[str] = Field(None, max_length=1000)
    voucher_image: Optional[str] = Field(None, max_length=1000)  # Optional settlement receipt/voucher
    voucher_pdf_url: Optional[str] = Field(None, max_length=1000)  # Generated A4 voucher PDF
    voucher_generated_at: Optional[str] = None  # Timestamp when voucher was generated
    insurance_value: Optional[float] = Field(None, gt=0, le=100_000_000)  # Insurance value for shipment
    courier: Optional[str] = Field(None, max_length=200)  # Courier service name

    @validator('amount', 'rate_per_gram', 'insurance_value', pre=True)
    def coerce_to_float(cls, v):
        if v is None or v == '':
            return None
        try:
            return float(v)
        except (ValueError, TypeError):
            raise ValueError(f"Invalid numeric value: {v}")

    @validator('amount')
    def validate_amount_non_negative(cls, v):
        if v < 0:
            raise ValueError('Amount cannot be negative')
        return v


class LedgerSummary(BaseModel):
    """Ledger summary model"""
    supplier_id: str
    supplier_name: str
    total_fine_pending: float
    total_cash_pending: float
