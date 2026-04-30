"""Customer Models"""

import uuid
from datetime import datetime, timezone
from typing import Optional
from pydantic import BaseModel, Field, validator
from app.utils.datetime_utils import get_ist_now_isoformat


class Customer(BaseModel):
    """Customer model — extended with billing fields"""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str = Field(..., min_length=1, max_length=200)
    prefix: Optional[str] = Field(None, max_length=10)
    father_name: Optional[str] = Field(None, max_length=200)
    contact: Optional[str] = Field(None, max_length=20)
    address: Optional[str] = Field(None, max_length=500)
    city: Optional[str] = Field(None, max_length=100)
    state: Optional[str] = Field(None, max_length=100)
    village: Optional[str] = Field(None, max_length=100)
    pincode: Optional[str] = Field(None, max_length=10)
    # Aadhar: stored unmasked, masked at API output for non-admin (no strict pattern on read to tolerate legacy data)
    aadhar: Optional[str] = Field(None, max_length=12)
    pan: Optional[str] = Field(None, max_length=10)
    # B2B / GST registered customer fields
    gstin: Optional[str] = Field(None, max_length=15, pattern=r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$")
    business_name: Optional[str] = Field(None, max_length=200)
    created_at: str = Field(default_factory=lambda: get_ist_now_isoformat())
    deleted_at: Optional[str] = None

    class Config:
        extra = "ignore"


class CustomerCreate(BaseModel):
    """Customer creation model"""
    name: str = Field(..., min_length=1, max_length=200)
    contact: Optional[str] = Field(None, max_length=20)
    address: Optional[str] = Field(None, max_length=500)
    prefix: Optional[str] = Field(None, max_length=10)
    father_name: Optional[str] = Field(None, max_length=200)
    city: Optional[str] = Field(None, max_length=100)
    state: Optional[str] = Field(None, max_length=100)
    village: Optional[str] = Field(None, max_length=100)
    pincode: Optional[str] = Field(None, max_length=10)
    # Strict validation on CREATE/UPDATE: Aadhar must be exactly 12 digits, PAN must match AAAAA9999A
    aadhar: Optional[str] = Field(None, max_length=12)
    pan: Optional[str] = Field(None, max_length=10)
    gstin: Optional[str] = Field(None, max_length=15, pattern=r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$")
    business_name: Optional[str] = Field(None, max_length=200)

    @validator('contact')
    def validate_contact(cls, v):
        if v and not v.replace('+', '').replace('-', '').replace(' ', '').isdigit():
            raise ValueError('Contact must contain only digits, +, -, and spaces')
        return v

    @validator('aadhar')
    def validate_aadhar(cls, v):
        if v is None or v == '':
            return None
        # Strip spaces/dashes that customers commonly type
        v_clean = v.replace(' ', '').replace('-', '')
        import re as _re
        if not _re.match(r'^[0-9]{12}$', v_clean):
            raise ValueError('Aadhar must be exactly 12 digits')
        return v_clean

    @validator('pan')
    def validate_pan(cls, v):
        if v is None or v == '':
            return None
        v_clean = v.upper().strip()
        import re as _re
        if not _re.match(r'^[A-Z]{5}[0-9]{4}[A-Z]{1}$', v_clean):
            raise ValueError('PAN must be in format AAAAA9999A (5 letters, 4 digits, 1 letter)')
        return v_clean


class SalesEntry(BaseModel):
    """Sales entry model"""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    customer_id: str
    customer_name: str
    transaction_type: str  # "credit" or "debit"
    amount: float = Field(..., gt=0, le=100_000_000)
    description: str = Field(..., min_length=1, max_length=1000)
    created_by: str
    created_at: str = Field(default_factory=lambda: get_ist_now_isoformat())

    class Config:
        extra = "ignore"


class SalesEntryCreate(BaseModel):
    """Sales entry creation model"""
    customer_id: str
    transaction_type: str
    amount: float = Field(..., gt=0, le=100_000_000)
    description: str = Field(..., min_length=1, max_length=1000)

    @validator('transaction_type')
    def validate_transaction_type(cls, v):
        if v not in ['credit', 'debit']:
            raise ValueError('transaction_type must be either "credit" or "debit"')
        return v
