"""
Billing & POS Models
Uses UUID string IDs consistent with the rest of the codebase.
"""
import uuid
from pydantic import BaseModel, Field, model_validator
from typing import List, Optional
from enum import Enum
from app.utils.datetime_utils import get_ist_now_isoformat


class PaymentMethod(str, Enum):
    CASH = "Cash"
    UPI = "UPI"
    CARD = "Card"
    CHEQUE = "Cheque"
    BANK_TRANSFER = "Bank Transfer"
    OLD_GOLD_EXCHANGE = "Old Gold Exchange"
    NET_BANKING = "Net Banking"
    WALLET = "Wallet"


class InvoiceStatus(str, Enum):
    DRAFT = "Draft"
    ESTIMATE = "Estimate"
    FINALIZED = "Finalized"
    CANCELLED = "Cancelled"


class ItemAddon(BaseModel):
    """Per-item addon charge (Diamond, Rhodium, Kundan, Hallmark, Other)"""
    addon_type: str  # 'Diamond', 'Rhodium', 'Kundan', 'Hallmark', 'Other'
    label: Optional[str] = None
    quantity: int = Field(default=1, ge=0)
    weight: float = Field(default=0.0, ge=0)
    rate: float = Field(default=0.0, ge=0)
    amount: float = Field(default=0.0, ge=0)
    percent: Optional[float] = Field(default=None, ge=0)


class RateSplit(BaseModel):
    weight: float = Field(..., gt=0)
    rate: float = Field(..., gt=0)


class InvoiceLineItem(BaseModel):
    item_id: Optional[str] = None
    barcode: Optional[str] = None
    description: str
    sub_description: Optional[str] = None
    category: Optional[str] = None
    qty: int = Field(default=1, ge=1)
    hsn: Optional[str] = "7113"
    purity: str = "22K"
    making_charge_type: Optional[str] = None
    making_charge_rate: Optional[float] = Field(default=None, ge=0)
    # BUG 5 FIX: All financial amounts must be >= 0 to prevent negative totals
    cgst_amount: float = Field(default=0.0, ge=0)
    sgst_amount: float = Field(default=0.0, ge=0)
    igst_amount: float = Field(default=0.0, ge=0)  # for inter-state B2B
    gross_weight: float = Field(default=0.0, ge=0)
    less_weight: float = Field(default=0.0, ge=0)
    net_weight: float = Field(default=0.0, ge=0)
    metal_rate: float = Field(default=0.0, ge=0)
    rate_splits: List[RateSplit] = Field(default_factory=list)
    metal_value: float = Field(default=0.0, ge=0)
    making_charge_code: Optional[str] = None
    making_charge_amount: float = Field(default=0.0, ge=0)
    addons: List[ItemAddon] = []
    addons_total: float = Field(default=0.0, ge=0)
    stone_charge: float = Field(default=0.0, ge=0)
    other_charges: float = Field(default=0.0, ge=0)
    total_value_before_tax: float = Field(default=0.0, ge=0)
    total_value: float = Field(default=0.0, ge=0)
    # Ghat — extra charge added to taxable subtotal (GST applies)
    # ghat_type: "weight" → ghat_value grams × metal_rate = ghat_amount
    #            "amount" → ghat_value rupees directly = ghat_amount
    #            None     → no ghat
    ghat_type: Optional[str] = None
    ghat_value: float = Field(default=0.0, ge=0)    # grams OR rupees depending on ghat_type
    ghat_amount: float = Field(default=0.0, ge=0)   # computed ₹ ghat (always rupees, taxable)
    huid: Optional[str] = None
    huid_exempt: bool = False  # BIS-exempt (e.g. silver, copper alloy, jadtar) — excluded from missing-HUID compliance check
    is_unstock: bool = False  # off-book item, don't track in inventory
    quote_clone_source_barcode: Optional[str] = None  # Source tag copied into a fully editable quotation option
    item_image: Optional[str] = None  # URL to item image in R2
    item_images: List[str] = Field(default_factory=list, max_length=5)  # Primary stock photo + optional POS photos

    @model_validator(mode="after")
    def validate_rate_splits(self):
        if not self.rate_splits:
            return self
        if len(self.rate_splits) < 2:
            raise ValueError("Split rate requires at least two portions")
        split_weight = sum(part.weight for part in self.rate_splits)
        if abs(split_weight - self.net_weight) > 0.001:
            raise ValueError("Split weights must equal net weight")
        weighted_rate = sum(part.weight * part.rate for part in self.rate_splits) / split_weight
        if abs(weighted_rate - self.metal_rate) > 0.011:
            raise ValueError("Metal rate must equal the weighted split rate")
        self.metal_value = sum(part.weight * part.rate for part in self.rate_splits)
        return self


class TaxDetails(BaseModel):
    cgst_percent: float = 1.5
    cgst_amount: float = 0.0
    sgst_percent: float = 1.5
    sgst_amount: float = 0.0
    igst_percent: float = 0.0
    igst_amount: float = 0.0
    total_tax: float = 0.0


class PaymentDetail(BaseModel):
    method: PaymentMethod
    amount: float = Field(..., gt=0)  # BUG 5 FIX: payment amount must be positive
    reference_number: Optional[str] = None
    notes: Optional[str] = None
    source: Optional[str] = None
    provider: Optional[str] = None
    verified: bool = False
    cf_payment_id: Optional[str] = None
    cashfree_order_id: Optional[str] = None
    payment_group: Optional[str] = None
    bank_reference: Optional[str] = None
    payment_time: Optional[str] = None
    settlement_utr: Optional[str] = None
    settlement_confirmed_at: Optional[str] = None
    refunded_amount: float = Field(default=0.0, ge=0)


class OldGoldExchange(BaseModel):
    gross_weight: float = Field(..., ge=0)
    net_weight: float = Field(..., ge=0)
    purity_tested: str
    exchange_rate: float = Field(..., ge=0)
    exchange_value: float = Field(..., ge=0)
    hallmark_verified: bool = False
    notes: Optional[str] = None


class InvoiceCreate(BaseModel):
    """What the frontend sends to create a draft invoice"""
    customer_name: str
    customer_prefix: Optional[str] = None  # Mr/Mrs/Ms/Shri/Smt
    customer_whatsapp: Optional[str] = None
    customer_phone: Optional[str] = None
    customer_address: Optional[str] = None
    customer_city: Optional[str] = None
    customer_state: Optional[str] = None
    customer_village: Optional[str] = None
    customer_pincode: Optional[str] = None
    customer_aadhar: Optional[str] = None
    customer_pan: Optional[str] = None
    customer_father_name: Optional[str] = None
    customer_id: Optional[str] = None
    customer_community: Optional[str] = None
    customer_birthday: Optional[str] = None
    customer_anniversary: Optional[str] = None
    delivery_location: Optional[str] = "Gujarat"  # Place of Supply for GST (where goods delivered)
    # B2B / GST fields
    customer_gstin: Optional[str] = None
    customer_business_name: Optional[str] = None
    is_b2b: bool = False
    place_of_supply: Optional[str] = None
    place_of_supply_code: Optional[str] = None

    items: List[InvoiceLineItem] = []

    subtotal: float = Field(default=0.0, ge=0)
    # BUG 5 FIX: discount_percent and discount_amount must be >= 0
    discount_percent: Optional[float] = Field(default=None, ge=0, le=100)
    discount_amount: float = Field(default=0.0, ge=0)
    tax_details: TaxDetails = Field(default_factory=TaxDetails)

    old_gold_exchange: Optional[OldGoldExchange] = None

    grand_total: float = Field(default=0.0, ge=0)
    round_off: float = 0.0
    payments: List[PaymentDetail] = []
    balance_due: float = 0.0  # Can be negative only if advance > grand_total (handled in finalize)
    advance_amount: float = Field(default=0.0, ge=0)  # BUG 5 FIX: must be >= 0
    udhar_amount: float = Field(default=0.0, ge=0)  # Customer previous outstanding added to bill total
    idempotency_key: Optional[str] = Field(None, max_length=255)  # Deduplicate network retries on draft creation

    notes: Optional[str] = None
    status: Optional[str] = None
    payment_due_date: Optional[str] = None  # ISO date e.g. "2026-05-15" — reminder date for outstanding balance
    advance_payment_method: Optional[str] = None
    advance_reference: Optional[str] = None

    # Multi-firm support: "NJ" (default) or "IE1". Missing = treated as "NJ".
    firm_id: Optional[str] = "NJ"

    class Config:
        extra = "ignore"


class FinalizedInvoiceCorrection(BaseModel):
    """Complete, server-recalculated correction for one finalized invoice."""

    expected_updated_at: str = Field(..., min_length=1)
    customer_id: Optional[str] = None
    customer_name: Optional[str] = None
    customer_prefix: Optional[str] = None
    customer_whatsapp: Optional[str] = None
    customer_phone: Optional[str] = None
    customer_address: Optional[str] = None
    customer_city: Optional[str] = None
    customer_state: Optional[str] = None
    customer_village: Optional[str] = None
    customer_pincode: Optional[str] = None
    customer_aadhar: Optional[str] = None
    customer_pan: Optional[str] = None
    customer_father_name: Optional[str] = None
    customer_gstin: Optional[str] = None
    customer_business_name: Optional[str] = None
    customer_community: Optional[str] = None
    customer_birthday: Optional[str] = None
    customer_anniversary: Optional[str] = None
    delivery_location: Optional[str] = None  # Place of Supply for GST (where goods delivered)
    is_b2b: Optional[bool] = None
    place_of_supply: Optional[str] = None
    place_of_supply_code: Optional[str] = None
    items: Optional[List[InvoiceLineItem]] = None
    discount_percent: Optional[float] = Field(default=None, ge=0, le=100)
    discount_amount: Optional[float] = Field(default=None, ge=0)
    tax_mode: Optional[str] = None
    old_gold_exchange: Optional[OldGoldExchange] = None
    payments: Optional[List[PaymentDetail]] = None
    advance_amount: Optional[float] = Field(default=None, ge=0)
    udhar_amount: Optional[float] = Field(default=None, ge=0)  # Customer previous outstanding added to bill total
    advance_payment_method: Optional[str] = None
    advance_reference: Optional[str] = None
    payment_due_date: Optional[str] = None
    notes: Optional[str] = None
    created_at: Optional[str] = None

    class Config:
        extra = "forbid"


class FinalizedInvoicePaymentAppend(BaseModel):
    """Append one manual payment without recalculating legacy invoice items."""

    expected_updated_at: str = Field(..., min_length=1)
    payment: PaymentDetail

    class Config:
        extra = "forbid"


class InvoiceSplitPaymentAllocation(BaseModel):
    payment_index: int = Field(..., ge=0)
    amount: float = Field(..., ge=0)


class FinalizedInvoiceSplit(BaseModel):
    """Move selected source lines into one new finalized invoice."""

    expected_updated_at: str = Field(..., min_length=1)
    item_indexes: List[int] = Field(..., min_length=1)
    new_invoice_discount_amount: float = Field(default=0.0, ge=0)
    new_invoice_advance_amount: float = Field(default=0.0, ge=0)
    payment_allocations: List[InvoiceSplitPaymentAllocation] = Field(default_factory=list)
    new_invoice_notes: Optional[str] = None

    class Config:
        extra = "forbid"


class Invoice(BaseModel):
    """Full invoice model (stored in DB)"""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    invoice_number: Optional[str] = None
    quotation_number: Optional[str] = None   # e.g. NJ/1/QUO/0001, set when Draft → Estimate
    status: str = InvoiceStatus.DRAFT.value

    customer_id: Optional[str] = None
    customer_name: str
    customer_prefix: Optional[str] = None
    customer_whatsapp: Optional[str] = None
    customer_phone: Optional[str] = None
    customer_address: Optional[str] = None
    customer_city: Optional[str] = None
    customer_state: Optional[str] = None
    customer_village: Optional[str] = None
    customer_pincode: Optional[str] = None
    customer_aadhar: Optional[str] = None
    customer_pan: Optional[str] = None
    customer_father_name: Optional[str] = None
    customer_community: Optional[str] = None
    customer_birthday: Optional[str] = None
    customer_anniversary: Optional[str] = None

    items: List[InvoiceLineItem] = []

    subtotal: float = 0.0
    discount_percent: Optional[float] = None
    discount_amount: float = 0.0
    tax_details: TaxDetails = Field(default_factory=TaxDetails)

    old_gold_exchange: Optional[OldGoldExchange] = None

    grand_total: float = 0.0
    round_off: float = 0.0
    payments: List[PaymentDetail] = []
    balance_due: float = 0.0
    advance_amount: float = 0.0
    udhar_amount: float = 0.0  # Customer previous outstanding added to bill total
    advance_payment_method: Optional[str] = None  # how advance was collected (Cash/UPI/Card/etc.)
    advance_reference: Optional[str] = None  # UTR / receipt no. for the advance
    payment_due_date: Optional[str] = None  # ISO date — system reminder for outstanding balance

    created_at: str = Field(default_factory=get_ist_now_isoformat)
    updated_at: str = Field(default_factory=get_ist_now_isoformat)
    created_by: Optional[str] = None

    notes: Optional[str] = None
    connected_bills: List[str] = []  # list of linked invoice IDs (family splitting)

    # ── B2B / GST e-invoice fields ────────────────────────────────────────────
    customer_gstin: Optional[str] = None  # buyer GSTIN if registered
    customer_business_name: Optional[str] = None  # legal business name
    is_b2b: bool = False  # auto-set when customer_gstin is present
    place_of_supply: Optional[str] = None  # state name (auto from GSTIN or buyer state)
    place_of_supply_code: Optional[str] = None  # 2-digit numeric state code

    # E-invoice IRP response (filled in after manual upload to einvoice1.gst.gov.in)
    irn: Optional[str] = None  # 64-char Invoice Reference Number from IRP
    ack_no: Optional[str] = None  # acknowledgement number
    ack_date: Optional[str] = None  # acknowledgement date (DD/MM/YYYY HH:MM:SS)
    e_invoice_signed_qr: Optional[str] = None  # signed QR code data from IRP
    e_invoice_status: Optional[str] = None  # None | "Pending" | "Generated" | "Cancelled"
    e_invoice_generated_at: Optional[str] = None  # when IRN was saved into our DB

    # Multi-firm support: "NJ" (default) or "IE1". Missing = treated as "NJ".
    firm_id: Optional[str] = "NJ"

    # Deduplicate draft creation across network retries.
    idempotency_key: Optional[str] = None

    class Config:
        extra = "ignore"
