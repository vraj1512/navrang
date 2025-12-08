"""Supplier Models"""

import uuid
from datetime import datetime, timezone
from typing import Optional
from pydantic import BaseModel, Field, validator


class Supplier(BaseModel):
    """Supplier model - No validation on read, accepts any data from DB"""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    contact: Optional[str] = None
    gst_number: Optional[str] = None
    address: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    pin_code: Optional[str] = None
    default_wastage: Optional[dict] = Field(default_factory=dict)
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    deleted_at: Optional[str] = None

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


class SupplierCreate(BaseModel):
    """Supplier creation model"""
    name: str = Field(..., min_length=1, max_length=200)
    contact: Optional[str] = Field(None, max_length=20)
    gst_number: Optional[str] = Field(None, max_length=15)
    address: Optional[str] = Field(None, max_length=500)
    city: Optional[str] = Field(None, max_length=100)
    state: Optional[str] = Field(None, max_length=100)
    pin_code: Optional[str] = Field(None, max_length=6)
    default_wastage: Optional[dict] = Field(default_factory=dict)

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
                normalized_purity = str(purity_val / 10 if purity_val > 100 else purity_val)
                normalized[normalized_purity] = wastage_val
            except (ValueError, TypeError):
                raise ValueError(f'Invalid wastage setting: {purity}={wastage}')
        return normalized
