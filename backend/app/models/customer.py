"""Customer Models"""

import uuid
from datetime import date, datetime, timezone
from typing import List, Optional
from pydantic import BaseModel, Field, validator
from app.utils.datetime_utils import get_ist_now_isoformat


class Customer(BaseModel):
    """Customer model — extended with billing fields"""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str = Field(..., min_length=1, max_length=200)
    prefix: Optional[str] = Field(None, max_length=10)
    father_name: Optional[str] = Field(None, max_length=200)
    contact: Optional[str] = Field(None, max_length=20)
    birthday: Optional[str] = None
    anniversary: Optional[str] = None
    address: Optional[str] = Field(None, max_length=500)
    city: Optional[str] = Field(None, max_length=100)
    state: Optional[str] = Field(None, max_length=100)
    village: Optional[str] = Field(None, max_length=100)
    pincode: Optional[str] = Field(None, max_length=10)
    # Aadhar: stored unmasked, masked at API output for non-admin (no strict pattern on read to tolerate legacy data)
    aadhar: Optional[str] = Field(None, max_length=12)
    pan: Optional[str] = Field(None, max_length=10)
    # B2B / GST registered customer fields
    # GSTIN pattern is enforced via validator on CustomerCreate, not here, so legacy
    # documents with empty/invalid gstin can still be read out of the DB.
    gstin: Optional[str] = Field(None, max_length=15)
    business_name: Optional[str] = Field(None, max_length=200)
    # Community / religion — free-text with suggested options (Hindu / Muslim / Vora / custom)
    community: Optional[str] = Field(None, max_length=100)
    # Religion and caste are separate marketing segments. community is kept for
    # legacy rows; new writes set religion and leave community alone.
    religion: Optional[str] = Field(None, max_length=100)
    caste: Optional[str] = Field(None, max_length=100)
    # Household. One WhatsApp message per family_id (see plan_audience).
    family_id: Optional[str] = Field(None, max_length=64)
    # Which firm the customer transacted with. Customers created before this
    # field existed have none; imported old-shop customers are tagged NJ.
    firm_id: Optional[str] = Field(None, max_length=16)
    # Set only by the one-time Munim importer. munim_user_id makes re-runs
    # idempotent: the same old customer can never be inserted twice.
    munim_user_id: Optional[str] = Field(None, max_length=16)
    source: Optional[str] = Field(None, max_length=20)
    # Import provenance only (e.g. a shared family phone that could not be
    # stored on this row). Never edited from the customer form.
    source_note: Optional[str] = Field(None, max_length=300)
    # Purchase history copied from the old ERP as marketing context only.
    # These are NOT invoices and never touch billing or ledgers.
    legacy_invoice_count: Optional[int] = None
    legacy_total_spend: Optional[float] = None
    legacy_last_invoice_date: Optional[str] = Field(None, max_length=40)
    # Manual directory tags. Source tags (Old/New ERP) are derived, not stored.
    tags: List[str] = Field(default_factory=list)
    # Merge audit. Set on the duplicate that was merged away / on the keeper.
    merged_into: Optional[str] = Field(None, max_length=64)
    merged_count: Optional[int] = None
    # Default ghat per purity — auto-applied when billing this customer
    # Format: {"22K": {"type": "weight", "value": 0.2}, "18K": {"type": "amount", "value": 500}}
    # type "weight": ghat_amount = value grams × metal_rate  (taxable)
    # type "amount": ghat_amount = value rupees directly      (taxable)
    default_wastage: Optional[dict] = Field(default=None)
    created_at: str = Field(default_factory=lambda: get_ist_now_isoformat())
    deleted_at: Optional[str] = None

    @validator('tags', pre=True)
    def validate_tags_list(cls, value):
        """Legacy rows and create payloads may carry tags=None."""
        return value or []

    class Config:
        extra = "ignore"


class CustomerCreate(BaseModel):
    """Customer creation model"""
    name: str = Field(..., min_length=1, max_length=200)
    contact: Optional[str] = Field(None, max_length=20)
    birthday: Optional[str] = None
    anniversary: Optional[str] = None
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
    # GSTIN format validated by @validator below — Field-level pattern would reject
    # empty strings before our validator gets a chance to coerce them to None.
    gstin: Optional[str] = Field(None, max_length=15)
    business_name: Optional[str] = Field(None, max_length=200)
    community: Optional[str] = Field(None, max_length=100)
    religion: Optional[str] = Field(None, max_length=100)
    caste: Optional[str] = Field(None, max_length=100)
    family_id: Optional[str] = Field(None, max_length=64)
    tags: Optional[List[str]] = None
    # Default ghat — same format as Customer.default_wastage
    default_wastage: Optional[dict] = Field(default=None)

    @validator('birthday', 'anniversary', pre=True)
    def validate_special_date(cls, value):
        if value is None or value == '':
            return None
        if not isinstance(value, str):
            raise ValueError('Date must be in YYYY-MM-DD format')
        try:
            parsed = date.fromisoformat(value)
            if parsed.isoformat() != value:
                raise ValueError
        except ValueError:
            raise ValueError('Date must be a valid date in YYYY-MM-DD format')
        return value

    @validator('contact', pre=True)
    def validate_contact(cls, v):
        if v is None:
            return None
        # Some clients stringify an empty field or a null as "None"/"null".
        # Treat those as "no phone" instead of storing a fake number or
        # rejecting the form, so they can never collide on the unique index.
        text = str(v).strip()
        if text == '' or text.lower() in {'none', 'null', 'nan', 'undefined'}:
            return None
        if not text.replace('+', '').replace('-', '').replace(' ', '').isdigit():
            raise ValueError('Contact must contain only digits, +, -, and spaces')
        return v

    @validator('aadhar', pre=True)
    def validate_aadhar(cls, v):
        if v is None or v == '':
            return None
        # Strip spaces/dashes that customers commonly type
        v_clean = str(v).replace(' ', '').replace('-', '')
        if not v_clean:
            return None
        # Be lenient on partial input: only validate when length matches expected (12 digits).
        # Anything shorter is treated as "not yet entered" and saved as None.
        if len(v_clean) < 12:
            return None
        import re as _re
        if not _re.match(r'^[0-9]{12}$', v_clean):
            raise ValueError('Aadhar must be exactly 12 digits')
        return v_clean

    @validator('pan', pre=True)
    def validate_pan(cls, v):
        if v is None or v == '':
            return None
        v_clean = str(v).upper().strip()
        if not v_clean:
            return None
        # Tolerate partial input — incomplete PAN saved as None instead of rejecting the whole save.
        if len(v_clean) < 10:
            return None
        import re as _re
        if not _re.match(r'^[A-Z]{5}[0-9]{4}[A-Z]{1}$', v_clean):
            raise ValueError('PAN must be in format AAAAA9999A (5 letters, 4 digits, 1 letter)')
        return v_clean

    @validator('gstin', pre=True)
    def validate_gstin(cls, v):
        if v is None or v == '':
            return None
        v_clean = str(v).upper().strip()
        if not v_clean:
            return None
        # Tolerate partial input — incomplete GSTIN saved as None.
        if len(v_clean) < 15:
            return None
        import re as _re
        if not _re.match(r'^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$', v_clean):
            raise ValueError('GSTIN must be in format 22AAAAA0000A1Z5 (15 chars)')
        return v_clean

    @validator('tags', pre=True)
    def validate_tags(cls, value):
        if value is None:
            return None
        if not isinstance(value, list):
            raise ValueError('tags must be a list')
        import re as _re
        clean = []
        for raw in value[:12]:
            tag = str(raw or '').strip().lower()
            if not tag:
                continue
            if tag in {'old-erp', 'new-erp', 'merged', 'duplicate'}:
                raise ValueError('That tag is reserved')
            if not _re.match(r'^[a-z0-9][a-z0-9-]{1,23}$', tag):
                raise ValueError('Tags use lowercase letters, digits and hyphen, 2-24 chars')
            if tag not in clean:
                clean.append(tag)
        return clean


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
