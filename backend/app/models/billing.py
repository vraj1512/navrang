from pydantic import BaseModel, Field, GetCoreSchemaHandler
from pydantic_core import core_schema as pydantic_core_schema
from typing import List, Optional, Dict, Any
from datetime import datetime
from enum import Enum
from bson import ObjectId

class PyObjectId(ObjectId):
    @classmethod
    def __get_pydantic_core_schema__(cls, source_type, handler: GetCoreSchemaHandler):
        return pydantic_core_schema.no_info_plain_validator_function(cls.validate)

    @classmethod
    def validate(cls, v):
        if not ObjectId.is_valid(v):
            raise ValueError("Invalid objectid")
        return ObjectId(v)

    @classmethod
    def __get_pydantic_json_schema__(cls, field_schema, handler):
        field_schema.update(type="string")
        return field_schema


class PaymentMethod(str, Enum):
    CASH = "Cash"
    UPI = "UPI"
    CARD = "Card"
    CHEQUE = "Cheque"
    BANK_TRANSFER = "Bank Transfer"
    OLD_GOLD_EXCHANGE = "Old Gold Exchange"


class InvoiceStatus(str, Enum):
    DRAFT = "Draft"
    ESTIMATE = "Estimate"
    FINALIZED = "Finalized"
    CANCELLED = "Cancelled"


class ItemAddon(BaseModel):
    """Per-item addon charge (Diamond, Rhodium, Kundan, Hallmark, Other)"""
    addon_type: str  # 'Diamond', 'Rhodium', 'Kundan', 'Hallmark', 'Other'
    label: Optional[str] = None  # custom label for 'Other'
    quantity: int = 1
    weight: float = 0.0  # grams (optional — rhodium has no weight)
    rate: float = 0.0  # per gram or per piece
    amount: float = 0.0  # final amount (can be manually entered)


class InvoiceLineItem(BaseModel):
    item_id: Optional[str] = None
    barcode: Optional[str] = None
    description: str
    sub_description: Optional[str] = None
    category: Optional[str] = None
    qty: int = 1
    hsn: Optional[str] = "7113"
    purity: str = "22K"
    making_charge_type: Optional[str] = None  # 'Fixed', '/g', '%'
    making_charge_rate: Optional[float] = None  # the input rate value
    cgst_amount: float = 0.0
    sgst_amount: float = 0.0
    gross_weight: float = 0.0
    less_weight: float = 0.0
    net_weight: float = 0.0
    metal_rate: float = 0.0  # per gram
    metal_value: float = 0.0
    making_charge_code: Optional[str] = None  # e.g., 'AJ9.5', 'NM500'
    making_charge_amount: float = 0.0
    # Addon charges (diamond, rhodium, kundan, hallmark, other)
    addons: List[ItemAddon] = []
    addons_total: float = 0.0  # computed sum of all addon amounts
    # Legacy fields — kept for backward compat, computed from addons
    stone_charge: float = 0.0
    other_charges: float = 0.0
    total_value_before_tax: float = 0.0
    # HUID for tracking and hallmarking
    huid: Optional[str] = None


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
    amount: float
    reference_number: Optional[str] = None  # UTR or Card Auth code
    notes: Optional[str] = None


class OldGoldExchange(BaseModel):
    gross_weight: float
    net_weight: float  # after melting/testing
    purity_tested: str
    exchange_rate: float
    exchange_value: float
    hallmark_verified: bool = False
    notes: Optional[str] = None


class Invoice(BaseModel):
    id: Optional[PyObjectId] = Field(default_factory=PyObjectId, alias="_id")
    invoice_number: Optional[str] = None
    status: InvoiceStatus = InvoiceStatus.DRAFT

    # Customer — linked or inline
    customer_id: Optional[str] = None  # link to customers collection
    customer_name: str
    customer_whatsapp: Optional[str] = None  # primary WhatsApp (mandatory in UI)
    customer_phone: Optional[str] = None  # secondary phone (optional)
    customer_address: Optional[str] = None
    customer_city: Optional[str] = None
    customer_state: Optional[str] = None
    customer_village: Optional[str] = None
    customer_pincode: Optional[str] = None
    customer_aadhar: Optional[str] = None  # 12 digits
    customer_pan: Optional[str] = None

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

    created_at: datetime = Field(default_factory=datetime.utcnow)
    updated_at: datetime = Field(default_factory=datetime.utcnow)
    created_by: Optional[str] = None

    notes: Optional[str] = None

    class Config:
        populate_by_name = True
        arbitrary_types_allowed = True
        json_encoders = {ObjectId: str}
