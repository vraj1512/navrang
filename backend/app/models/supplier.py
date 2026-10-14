"""Supplier Models"""

import uuid
from datetime import datetime, timezone
from typing import List, Optional
from pydantic import BaseModel, Field, validator
from app.utils.datetime_utils import get_ist_now_isoformat


class Supplier(BaseModel):
    """Supplier model - No validation on read, accepts any data from DB"""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    contact: Optional[str] = None
    alternate_contact: Optional[str] = None
    gst_number: Optional[str] = None
    address: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    pin_code: Optional[str] = None
    default_wastage: Optional[dict] = Field(default_factory=dict)
    # Exhibition capture (Option A). These MUST be declared here: this is the
    # model that is actually written to Mongo, and with extra="ignore" any
    # field missing from it is silently dropped on save.
    specialities: List[str] = Field(default_factory=list)
    booth: Optional[str] = None
    event: Optional[str] = None
    making_charge: Optional[float] = None
    wastage_percent: Optional[float] = None
    follow_up_on: Optional[str] = None
    notes: Optional[str] = None
    card_images: List[str] = Field(default_factory=list)
    # Full OCR text of the captured card(s), so nothing the camera read is lost.
    card_raw_text: Optional[str] = None
    created_at: str = Field(default_factory=lambda: get_ist_now_isoformat())
    deleted_at: Optional[str] = None

    class Config:
        # Ignore extra fields from database (like _id) but don't include them in output
        extra = "ignore"  # Changed from "allow" to "ignore" - this prevents _id from being included


class SupplierCreate(BaseModel):
    """Supplier creation model"""
    name: str = Field(..., min_length=1, max_length=200)
    contact: Optional[str] = Field(None, max_length=20)
    alternate_contact: Optional[str] = Field(None, max_length=20)
    gst_number: Optional[str] = Field(None, max_length=15)
    address: Optional[str] = Field(None, max_length=500)
    city: Optional[str] = Field(None, max_length=100)
    state: Optional[str] = Field(None, max_length=100)
    pin_code: Optional[str] = Field(None, max_length=6)
    default_wastage: Optional[dict] = Field(default_factory=dict)
    # Exhibition capture (Option A): what the card is, beyond contact details.
    specialities: List[str] = Field(default_factory=list, description="Product categories this supplier makes, e.g. RING, MANGALSUTRA")
    booth: Optional[str] = Field(None, max_length=40, description="Exhibition booth/stall number")
    event: Optional[str] = Field(None, max_length=80, description="Where we met them, e.g. GGJS 2026")
    making_charge: Optional[float] = Field(None, ge=0, description="Quoted making charge (₹/g or flat, as told)")
    wastage_percent: Optional[float] = Field(None, ge=0, le=50, description="Quoted wastage %")
    follow_up_on: Optional[str] = Field(None, max_length=10, description="YYYY-MM-DD when to call back")
    notes: Optional[str] = Field(None, max_length=2000, description="Voice-note transcript or freeform notes")
    card_images: List[str] = Field(default_factory=list, description="R2 URLs of card/design photos")
    card_raw_text: Optional[str] = Field(None, max_length=12000, description="Full OCR text of the captured card")

    @validator('name')
    def validate_name(cls, v):
        if not v or not v.strip():
            raise ValueError('Supplier name cannot be empty or whitespace only')
        return v.strip()

    @validator('contact')
    def validate_contact(cls, v):
        if v and v.strip():
            # Remove any non-digit characters for validation
            digits = ''.join(filter(str.isdigit, v))
            if len(digits) != 10:
                raise ValueError('Contact number must be 10 digits')
        return v

    @validator('gst_number')
    def validate_gst_number(cls, v):
        if v and v.strip():
            # GST format: 2 digits + 5 uppercase letters + 4 digits + 1 letter + 1 alphanumeric + Z + 1 alphanumeric
            # Example: 24AAKFN2459A1ZK
            import re
            gst_pattern = r'^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$'
            if len(v) != 15:
                raise ValueError('GST number must be exactly 15 characters')
            if not re.match(gst_pattern, v):
                raise ValueError('Invalid GST number format (e.g., 24AAKFN2459A1ZK)')
        return v.upper() if v else v

    @validator('pin_code')
    def validate_pin_code(cls, v):
        if v and v.strip():
            if not v.isdigit() or len(v) != 6:
                raise ValueError('PIN code must be exactly 6 digits')
        return v

    @validator('default_wastage')
    def validate_default_wastage(cls, v):
        if not v:
            return {}
        normalized = {}
        for purity, wastage in v.items():
            try:
                purity_val = float(purity)
                wastage_val = float(wastage)
                if purity_val < 0 or purity_val > 999:
                    raise ValueError(f'Purity {purity} must be between 0 and 999')
                if wastage_val < 0 or wastage_val > 50:
                    raise ValueError(f'Wastage {wastage} must be between 0 and 50')
                purity_stored = purity_val / 10 if purity_val > 100 else purity_val
                normalized_purity = str(int(purity_stored)) if purity_stored == int(purity_stored) else str(purity_stored)
                normalized[normalized_purity] = wastage_val
            except (ValueError, TypeError):
                raise ValueError(f'Invalid wastage setting: {purity}={wastage}')
        return normalized
