"""Jewellery Models"""

import uuid
from datetime import datetime, timezone
from typing import List, Optional
from pydantic import BaseModel, Field, field_validator, model_validator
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
    jewellery_images: Optional[List[str]] = None  # 🚨 SENTINEL: Multi-image support
    item_description: Optional[str] = Field(None, max_length=2000)  # Increased for bulk entries

    class Config:
        extra = "ignore"

    @model_validator(mode='after')
    def normalize_jewellery_images(self):
        """Convert single jewellery_image to jewellery_images list for backward compatibility"""
        if self.jewellery_images is None and self.jewellery_image:
            self.jewellery_images = [self.jewellery_image]
        return self

    @field_validator('purity', 'gross_weight', 'net_weight', 'wastage_percent',
                     'ghat_weight', 'fine_payable', 'extra_charges', mode='before')
    @classmethod
    def coerce_to_float(cls, v):
        if v is None or v == '':
            return 0.0
        try:
            return float(v)
        except (ValueError, TypeError):
            raise ValueError(f"Invalid numeric value: {v}")

    @field_validator('gross_weight', 'net_weight', 'wastage_percent', 'ghat_weight',
                     'fine_payable', 'extra_charges')
    @classmethod
    def validate_non_negative(cls, v):
        if v < 0:
            raise ValueError('Value cannot be negative')
        return v

    @field_validator('purity')
    @classmethod
    def validate_purity(cls, v):
        if v < 0 or v > 999:
            raise ValueError('Purity must be between 0 and 999')
        if v > 100:
            return v / 10
        return v

    @field_validator('wastage_percent')
    @classmethod
    def validate_wastage_percent(cls, v):
        if v < 0:
            raise ValueError('Wastage cannot be negative')
        if v > 50:
            raise ValueError('Wastage percentage cannot exceed 50%')
        return v

    @model_validator(mode='after')
    def validate_net_weight(self):
        gross_weight = self.gross_weight
        net_weight = self.net_weight
        tolerance = 0.5
        if net_weight > gross_weight + tolerance:
            raise ValueError(f'Net weight ({net_weight}g) cannot exceed gross weight ({gross_weight}g)')
        return self

    @model_validator(mode='after')
    def validate_fine_payable(self):
        """
        🚨 SENTINEL FIX: Validate fine_payable matches formula
        Prevents frontend manipulation of gold accounting
        Formula: ((Net Wt * (Purity + Wastage) / 100) + Ghat Wt)
        """
        net_weight = self.net_weight
        purity = self.purity
        wastage = self.wastage_percent
        ghat_weight = self.ghat_weight
        fine_payable = self.fine_payable

        # Skip validation if essential values are missing (handled by field validators)
        if net_weight is None or purity is None:
            return self

        expected_fine = 0.0

        # Special case for 999 purity (Net + Ghat)
        if purity >= 99.9:
            expected_fine = net_weight + ghat_weight
        else:
            expected_fine = (net_weight * (purity + wastage) / 100) + ghat_weight

        # Allow tolerance for floating point differences and edge cases (0.02g ≈ ₹150)
        # Frontend uses .toFixed(3) which rounds, so we need to be slightly flexible
        # Increased from 0.005g to 0.02g to handle edge cases
        tolerance = 0.02

        if abs(fine_payable - expected_fine) > tolerance:
            # Check if it matches rounded version (since frontend rounds to 3 decimals)
            rounded_expected = round(expected_fine, 3)
            if abs(fine_payable - rounded_expected) > tolerance:
                raise ValueError(
                    f"Fine payable calculation mismatch. "
                    f"Based on Net {net_weight}g, Purity {purity}%, Wastage {wastage}%, Ghat {ghat_weight}g: "
                    f"Expected ~{rounded_expected}g, got {fine_payable}g"
                )

        return self


class JewelleryEntry(BaseModel):
    """Jewellery entry model"""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    firm_id: Optional[str] = None
    entry_date: str = Field(default_factory=get_ist_now_isoformat)
    # 🚨 P1 FIX: Add max length to prevent DoS via huge item arrays
    items: List[JewelleryItem] = Field(..., min_items=1, max_items=100)
    # Support both single and multiple voucher images for backward compatibility
    voucher_image: Optional[str] = None  # Deprecated but kept for backward compatibility
    voucher_images: Optional[List[str]] = None  # New: Support multiple voucher pages
    notes: Optional[str] = None
    status: str = "pending"
    # Manual ledger ordering. None means "sort by date". Set only by
    # PATCH /ledger/supplier/{id}/order. Never affects balances.
    display_order: Optional[int] = None
    created_at: str = Field(default_factory=get_ist_now_isoformat)
    # Audit trail: Track who created this entry (preserved through approval workflow)
    created_by: Optional[str] = None  # User ID of the creator
    created_by_name: Optional[str] = None  # Display name of the creator

    @field_validator('voucher_images', mode='before')
    @classmethod
    def validate_voucher_images_field(cls, v):
        """Validate voucher_images is a list with at most 10 items (may be empty).

        Owner-created entries can legitimately have no voucher at all.
        """
        if v is not None:
            if not isinstance(v, list):
                raise ValueError('voucher_images must be a list')
            if len(v) > 10:
                raise ValueError('Maximum 10 voucher images allowed')
        return v

    @model_validator(mode='after')
    def normalize_voucher_images(self):
        """Convert single voucher_image to voucher_images list for backward compatibility"""
        if self.voucher_images is None and self.voucher_image:
            self.voucher_images = [self.voucher_image]
        return self

    class Config:
        extra = "ignore"


class JewelleryEntryCreate(BaseModel):
    """Jewellery entry creation model"""
    # 🚨 P1 FIX: Add max length to prevent DoS via huge item arrays
    items: List[JewelleryItem] = Field(..., min_items=1, max_items=100)
    # Support both single and multiple voucher images. Voucher REQUIRED-ness is
    # enforced in the router (who can skip vouchers is a policy of the caller,
    # not of the payload shape) — see routers/jewellery.py _validate_voucher_policy.
    voucher_image: Optional[str] = None  # Backward compatibility
    voucher_images: Optional[List[str]] = None  # New: Multiple voucher pages
    notes: Optional[str] = None
    status: str = "pending"
    entry_date: Optional[str] = None  # Allow updating entry_date for backdating entries

    @field_validator('voucher_images', mode='before')
    @classmethod
    def validate_voucher_images_field(cls, v):
        """Validate voucher_images is a list with at most 10 items (may be empty).

        The owner (vrajanandpara) may create entries WITHOUT any voucher, so an
        empty/missing voucher_images is a legitimate stored state. Shape rules
        (must be a list, max 10) stay in the model; the voucher-REQUIRED rule
        lives in the router where the caller's identity is known
        (see routers/jewellery.py _validate_voucher_policy).
        """
        if v is not None:
            if not isinstance(v, list):
                raise ValueError('voucher_images must be a list')
            if len(v) > 10:
                raise ValueError('Maximum 10 voucher images allowed')
        return v

    @model_validator(mode='after')
    def normalize_voucher_images(self):
        """Convert single voucher_image to voucher_images list for backward compatibility"""
        if self.voucher_images is None and self.voucher_image:
            self.voucher_images = [self.voucher_image]
        return self

    @field_validator('entry_date')
    @classmethod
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

    @field_validator('items')
    @classmethod
    def validate_items_not_empty(cls, v):
        if not v or len(v) == 0:
            raise ValueError('Entry must have at least one item')
        return v
