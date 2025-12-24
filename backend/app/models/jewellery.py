"""Jewellery Models"""

import uuid
from datetime import datetime, timezone
from typing import List, Optional
from pydantic import BaseModel, Field, validator
from app.utils.datetime_utils import get_ist_now_isoformat, get_ist_now


class JewelleryItem(BaseModel):
    """Jewellery item model"""
    supplier_id: str
    supplier_name: str
    purity: float
    gross_weight: float = Field(..., le=100000)
    net_weight: float = Field(..., le=100000)
    wastage_percent: float = Field(default=0, le=50)
    ghat_weight: float = Field(default=0, le=10000)
    fine_payable: float = Field(..., le=100000)
    extra_charges: float = Field(default=0, le=100_000_000)
    jewellery_image: Optional[str] = None
    item_description: Optional[str] = Field(None, max_length=2000)  # Increased for bulk entries

    class Config:
        extra = "ignore"

    @validator('purity', 'gross_weight', 'net_weight', 'wastage_percent',
               'ghat_weight', 'fine_payable', 'extra_charges', pre=True)
    def coerce_to_float(cls, v):
        if v is None or v == '':
            return 0.0
        try:
            return float(v)
        except (ValueError, TypeError):
            raise ValueError(f"Invalid numeric value: {v}")

    @validator('gross_weight', 'net_weight', 'wastage_percent', 'ghat_weight',
               'fine_payable', 'extra_charges')
    def validate_non_negative(cls, v):
        if v < 0:
            raise ValueError('Value cannot be negative')
        return v

    @validator('purity')
    def validate_purity(cls, v):
        if v < 0 or v > 999:
            raise ValueError('Purity must be between 0 and 999')
        if v > 100:
            return v / 10
        return v

    @validator('wastage_percent')
    def validate_wastage_percent(cls, v):
        if v < 0:
            raise ValueError('Wastage cannot be negative')
        if v > 50:
            raise ValueError('Wastage percentage cannot exceed 50%')
        return v

    @validator('net_weight')
    def validate_net_weight(cls, v, values):
        gross_weight = values.get('gross_weight', 0)
        tolerance = 0.5
        if v > gross_weight + tolerance:
            raise ValueError(f'Net weight ({v}g) cannot exceed gross weight ({gross_weight}g)')
        return v


class JewelleryEntry(BaseModel):
    """Jewellery entry model"""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    entry_date: str = Field(default_factory=get_ist_now_isoformat)
    # 🚨 P1 FIX: Add max length to prevent DoS via huge item arrays
    items: List[JewelleryItem] = Field(..., min_items=1, max_items=100)
    # Support both single and multiple voucher images for backward compatibility
    voucher_image: Optional[str] = None  # Deprecated but kept for backward compatibility
    voucher_images: Optional[List[str]] = None  # New: Support multiple voucher pages
    notes: Optional[str] = None
    status: str = "pending"
    created_at: str = Field(default_factory=get_ist_now_isoformat)

    @validator('voucher_images', 'voucher_image', pre=True, always=True)
    def validate_voucher_images(cls, v, values, field):
        """Ensure at least one voucher image (either voucher_image or voucher_images)"""
        if field.name == 'voucher_images':
            # If voucher_images is provided, validate it
            if v:
                if not isinstance(v, list):
                    raise ValueError('voucher_images must be a list')
                if len(v) == 0:
                    raise ValueError('voucher_images cannot be empty')
                if len(v) > 10:
                    raise ValueError('Maximum 10 voucher images allowed')
                return v
            # If voucher_images not provided, check if voucher_image exists
            voucher_image = values.get('voucher_image')
            if not voucher_image:
                # Neither provided - will be caught by validation below
                return None
            # Convert single voucher_image to list
            return [voucher_image]
        return v

    class Config:
        extra = "ignore"


class JewelleryEntryCreate(BaseModel):
    """Jewellery entry creation model"""
    # 🚨 P1 FIX: Add max length to prevent DoS via huge item arrays
    items: List[JewelleryItem] = Field(..., min_items=1, max_items=100)
    # Support both single and multiple voucher images
    voucher_image: Optional[str] = None  # Backward compatibility
    voucher_images: Optional[List[str]] = None  # New: Multiple voucher pages
    notes: Optional[str] = None
    status: str = "pending"
    entry_date: Optional[str] = None  # Allow updating entry_date for backdating entries

    @validator('voucher_images', 'voucher_image', pre=True, always=True)
    def validate_at_least_one_voucher(cls, v, values, field):
        """Ensure at least one voucher image is provided"""
        if field.name == 'voucher_images':
            # Check if either voucher_images or voucher_image is provided
            if v:
                if not isinstance(v, list):
                    raise ValueError('voucher_images must be a list')
                if len(v) == 0:
                    raise ValueError('At least one voucher image is required')
                if len(v) > 10:
                    raise ValueError('Maximum 10 voucher images allowed')
                return v
            voucher_image = values.get('voucher_image')
            if not voucher_image and field.name == 'voucher_images':
                raise ValueError('At least one voucher image is required (voucher_image or voucher_images)')
            if voucher_image and field.name == 'voucher_images':
                # Convert single to list
                return [voucher_image]
        return v

    @validator('entry_date')
    def validate_entry_date(cls, v):
        """
        🚨 P1 FIX: Validate entry date is not in the future
        Prevents accidental future-dated entries that could cause reporting issues
        """
        if v:
            try:
                from datetime import timedelta
                # Parse the entry date and ensure it's timezone-aware
                entry_dt = datetime.fromisoformat(v.replace('Z', '+00:00'))

                # If entry_dt is timezone-naive, make it timezone-aware (assume IST)
                if entry_dt.tzinfo is None:
                    from app.utils.datetime_utils import IST
                    entry_dt = IST.localize(entry_dt)

                # Get current time in IST (always timezone-aware)
                now = get_ist_now()

                # Allow up to 1 day in the future (for timezone tolerance)
                if entry_dt > now + timedelta(days=1):
                    raise ValueError(f'Entry date cannot be more than 1 day in the future')
            except ValueError as e:
                if 'future' in str(e):
                    raise
                # If it's a parse error, let it through (will be caught elsewhere)
        return v

    @validator('items')
    def validate_items_not_empty(cls, v):
        if not v or len(v) == 0:
            raise ValueError('Entry must have at least one item')
        return v
