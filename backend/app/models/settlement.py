"""Settlement Models"""

import uuid
from datetime import datetime, timezone
from enum import Enum
from typing import List, Optional
from pydantic import BaseModel, Field, root_validator, validator
from app.utils.datetime_utils import get_ist_now_isoformat


class SettlementType(str, Enum):
    """Settlement type enumeration"""
    FINE_METAL = 'fine_metal'
    RATE_CUT = 'rate_cut'
    MONEY = 'money'
    # Translation: cash payable is converted into fine payable at an agreed
    # rate. Cash goes down, fine goes up by the same value.
    MONEY_TO_FINE = 'money_to_fine'


class Settlement(BaseModel):
    """Settlement model - No validation on read, accepts any data from DB"""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    firm_id: Optional[str] = None
    voucher_number: Optional[str] = None  # Human-readable voucher number (e.g., SET-25-0001)
    supplier_id: str
    supplier_name: str
    settlement_date: str = Field(default_factory=lambda: get_ist_now_isoformat())
    settlement_type: SettlementType
    amount: float = Field(..., le=100_000_000)  # Increased limit for real jewellery business (₹10 crore)
    rate_per_gram: Optional[float] = Field(None, le=1_000_000)
    cash_paid: Optional[float] = Field(None, le=100_000_000)
    notes: Optional[str] = Field(None, max_length=1000)
    voucher_image: Optional[str] = Field(None, max_length=1000)  # Optional settlement receipt/voucher
    voucher_images: List[str] = Field(default_factory=list)  # Multiple voucher/receipt images (up to 20)
    voucher_pdf_url: Optional[str] = Field(None, max_length=1000)  # Generated A4 voucher PDF
    voucher_generated_at: Optional[str] = None  # Timestamp when voucher was generated
    insurance_value: Optional[float] = Field(None, le=100_000_000)  # Insurance value for shipment
    courier: Optional[str] = Field(None, max_length=200)  # Courier service name
    created_at: str = Field(default_factory=lambda: get_ist_now_isoformat())
    # Audit trail: Track who created this settlement (preserved through approval workflow)
    created_by: Optional[str] = None  # User ID of the creator
    created_by_name: Optional[str] = None  # Display name of the creator
    # Manual ledger ordering. None means "sort by date". Set only by
    # PATCH /ledger/supplier/{id}/order. Never affects balances.
    display_order: Optional[int] = None
    # SECURITY: Optimistic locking version field to prevent concurrent modification conflicts
    version: int = Field(default=1, ge=1)

    # Delivery tracking via QR code
    delivery_token: Optional[str] = None  # Unique token for QR code delivery confirmation
    delivery_status: str = "pending"  # pending, delivered, failed
    delivered_at: Optional[str] = None  # Timestamp when delivery was confirmed
    delivery_confirmed_by: Optional[str] = None  # Name/phone of person who confirmed delivery

    class Config:
        # Ignore extra fields from database (like _id) but don't include them in output
        extra = "ignore"  # Changed from "allow" to "ignore" - this prevents _id from being included

    @validator('amount', pre=True)
    def coerce_amount(cls, v):
        """Amount is grams for metal settlements and rupees for money.

        Grams need three decimals: 0.201 g is a real settlement, and rounding
        it to 0.20 g silently loses 0.5% of the metal.
        """
        if v is None or v == '':
            return None
        try:
            from decimal import Decimal, ROUND_HALF_UP
            return float(Decimal(str(v)).quantize(Decimal("0.001"), rounding=ROUND_HALF_UP))
        except (ValueError, TypeError, ArithmeticError):
            raise ValueError(f"Invalid numeric value: {v}")

    @validator('rate_per_gram', 'cash_paid', 'insurance_value', pre=True)
    def coerce_money(cls, v):
        if v is None or v == '':
            return None
        try:
            from decimal import Decimal, ROUND_HALF_UP
            return float(Decimal(str(v)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))
        except (ValueError, TypeError, ArithmeticError):
            raise ValueError(f"Invalid numeric value: {v}")

    @validator('amount')
    def validate_amount_non_negative(cls, v):
        if v < 0:
            raise ValueError('Amount cannot be negative')
        return v

    @root_validator(skip_on_failure=True)
    def round_money_amount(cls, values):
        """Money settlements store rupees, so they keep exact paise (2dp).

        Metal settlements keep the 3dp grams set by `coerce_amount`.
        """
        if values.get('settlement_type') == SettlementType.MONEY and values.get('amount') is not None:
            from decimal import Decimal, ROUND_HALF_UP
            values['amount'] = float(
                Decimal(str(values['amount'])).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            )
        return values

    @validator('voucher_images', pre=True)
    def normalize_voucher_images(cls, v):
        # Accept None, a single URL string, or a list; store as a clean list.
        if v is None:
            return []
        if isinstance(v, str):
            return [v] if v else []
        if isinstance(v, (list, tuple)):
            out = []
            for item in v:
                if isinstance(item, str) and item.strip():
                    out.append(item.strip())
                elif item is not None and not isinstance(item, str):
                    raise ValueError('voucher_images must be a list of URL strings')
            return out[:20]
        raise ValueError('voucher_images must be a list of URL strings')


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
    voucher_images: List[str] = Field(default_factory=list)  # Multiple voucher/receipt images (up to 20)
    voucher_pdf_url: Optional[str] = Field(None, max_length=1000)  # Generated A4 voucher PDF
    voucher_generated_at: Optional[str] = None  # Timestamp when voucher was generated
    insurance_value: Optional[float] = Field(None, gt=0, le=100_000_000)  # Insurance value for shipment
    courier: Optional[str] = Field(None, max_length=200)  # Courier service name

    @validator('amount', pre=True)
    def coerce_amount(cls, v):
        if v is None or v == '':
            return None
        try:
            from decimal import Decimal, ROUND_HALF_UP
            return float(Decimal(str(v)).quantize(Decimal("0.001"), rounding=ROUND_HALF_UP))
        except (ValueError, TypeError, ArithmeticError):
            raise ValueError(f"Invalid numeric value: {v}")

    @validator('rate_per_gram', 'cash_paid', 'insurance_value', pre=True)
    def coerce_money(cls, v):
        if v is None or v == '':
            return None
        try:
            from decimal import Decimal, ROUND_HALF_UP
            return float(Decimal(str(v)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))
        except (ValueError, TypeError, ArithmeticError):
            raise ValueError(f"Invalid numeric value: {v}")

    @validator('amount')
    def validate_amount_non_negative(cls, v):
        if v < 0:
            raise ValueError('Amount cannot be negative')
        return v

    @root_validator(skip_on_failure=True)
    def validate_money_to_fine(cls, values):
        if values.get('settlement_type') == SettlementType.MONEY_TO_FINE:
            amount = values.get('amount')
            cash_paid = values.get('cash_paid')
            if not cash_paid:
                raise ValueError('Money-to-fine settlement needs the cash amount')
            if amount and not values.get('rate_per_gram'):
                values['rate_per_gram'] = round(float(cash_paid) / float(amount), 2)
        return values

    @root_validator(skip_on_failure=True)
    def round_money_amount(cls, values):
        if values.get('settlement_type') == SettlementType.MONEY and values.get('amount') is not None:
            from decimal import Decimal, ROUND_HALF_UP
            values['amount'] = float(
                Decimal(str(values['amount'])).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            )
        return values

    @validator('voucher_images', pre=True)
    def normalize_voucher_images(cls, v):
        # Same normalization as Settlement: accept str / list, clean, cap at 20
        if v is None:
            return []
        if isinstance(v, str):
            return [v] if v else []
        if isinstance(v, (list, tuple)):
            out = []
            for item in v:
                if isinstance(item, str) and item.strip():
                    out.append(item.strip())
                elif item is not None and not isinstance(item, str):
                    raise ValueError('voucher_images must be a list of URL strings')
            return out[:20]
        raise ValueError('voucher_images must be a list of URL strings')


class LedgerSummary(BaseModel):
    """Ledger summary model"""
    supplier_id: str
    supplier_name: str
    total_fine_pending: float
    total_cash_pending: float

    class Config:
        # Ignore extra fields from database (like _id)
        extra = "ignore"
