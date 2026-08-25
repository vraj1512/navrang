"""
Gold Purchase / Period Reconciliation Models
Monthly cash deposit tracking + supplier purchase logging for GST input credit.
"""
import uuid
from pydantic import BaseModel, Field
from typing import List, Optional
from app.utils.datetime_utils import get_ist_now_isoformat


class CashDepositCreate(BaseModel):
    amount: float = Field(..., gt=0)
    deposit_date: str  # ISO date "2026-04-29"
    bank_account: Optional[str] = None
    reference: Optional[str] = None
    notes: Optional[str] = None

    class Config:
        extra = "ignore"


class CashDeposit(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    period_id: str
    amount: float
    deposit_date: str
    bank_account: Optional[str] = None
    reference: Optional[str] = None
    notes: Optional[str] = None
    cash_flow_entry_id: Optional[str] = None  # link to auto-created cash_flow record
    created_at: str = Field(default_factory=get_ist_now_isoformat)
    created_by: Optional[str] = None


class SupplierPurchaseCreate(BaseModel):
    supplier_id: Optional[str] = None
    supplier_name: str = Field(..., min_length=1)
    amount_paid: float = Field(..., gt=0, description="Total amount paid to supplier (incl 3% GST)")
    invoice_date: str  # ISO date
    invoice_number: Optional[str] = None
    notes: Optional[str] = None

    class Config:
        extra = "ignore"


class SupplierPurchase(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    supplier_id: Optional[str] = None
    supplier_name: str
    amount_paid: float
    # Auto-computed GST split (gold = 3% = 1.5% CGST + 1.5% SGST)
    taxable_amount: float
    cgst_amount: float
    sgst_amount: float
    total_gst: float
    invoice_date: str
    invoice_number: Optional[str] = None
    notes: Optional[str] = None
    period_id: Optional[str] = None  # auto-matched by date or manually linked
    created_at: str = Field(default_factory=get_ist_now_isoformat)
    created_by: Optional[str] = None
    deleted_at: Optional[str] = None
    deleted_by: Optional[str] = None


class PeriodSnapshot(BaseModel):
    """Frozen snapshot of sales totals at period creation time."""
    total_sales: float = 0.0
    total_cash: float = 0.0
    total_online: float = 0.0  # UPI + Card + Bank Transfer + Cheque + advance_amount
    output_cgst: float = 0.0
    output_sgst: float = 0.0
    output_gst: float = 0.0  # cgst + sgst
    invoice_count: int = 0
    invoice_ids: List[str] = []  # frozen list — period stays accurate even if invoice deleted


class ReconciliationPeriodCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    # Filter — at least one must be set
    start_invoice: Optional[int] = None  # numeric portion (e.g., 1 from NJ/1/INV/0001)
    end_invoice: Optional[int] = None
    start_date: Optional[str] = None  # ISO date
    end_date: Optional[str] = None
    buffer_percent: float = Field(default=10.0, ge=0, le=100)

    class Config:
        extra = "ignore"


class ReconciliationPeriod(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    start_invoice: Optional[int] = None
    end_invoice: Optional[int] = None
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    buffer_percent: float = 10.0
    snapshot: PeriodSnapshot
    status: str = "open"  # "open" | "closed"
    # User-managed invoice adjustments (applied on recompute)
    excluded_invoice_ids: List[str] = Field(default_factory=list)
    extra_invoice_ids: List[str] = Field(default_factory=list)
    created_at: str = Field(default_factory=get_ist_now_isoformat)
    created_by: Optional[str] = None
    closed_at: Optional[str] = None


class PeriodPatch(BaseModel):
    name: Optional[str] = None
    buffer_percent: Optional[float] = Field(default=None, ge=0, le=100)
    status: Optional[str] = None  # "open" | "closed"
    excluded_invoice_ids: Optional[List[str]] = None
    extra_invoice_ids: Optional[List[str]] = None

    class Config:
        extra = "ignore"
