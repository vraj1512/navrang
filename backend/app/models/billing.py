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


class InvoiceLineItem(BaseModel):
    item_id: Optional[str] = None # Can be a stock item ID or barcode
    barcode: Optional[str] = None
    description: str
    sub_description: Optional[str] = None
    category: Optional[str] = None
    qty: int = 1
    hsn: Optional[str] = "7113"
    purity: str = "22K"
    making_charge_type: Optional[str] = None  # 'Fixed', '/g', '%'
    cgst_amount: float = 0.0
    sgst_amount: float = 0.0
    gross_weight: float
    net_weight: float
    metal_rate: float # per gram
    metal_value: float
    making_charge_code: Optional[str] = None # e.g., 'AJ9.5', 'NM500'
    making_charge_amount: float
    stone_charge: float = 0.0
    other_charges: float = 0.0
    total_value_before_tax: float
    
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
    reference_number: Optional[str] = None # UTR or Card Auth code
    notes: Optional[str] = None


class OldGoldExchange(BaseModel):
    gross_weight: float
    net_weight: float # after melting/testing
    purity_tested: str
    exchange_rate: float
    exchange_value: float
    hallmark_verified: bool = False
    notes: Optional[str] = None


class Invoice(BaseModel):
    id: Optional[PyObjectId] = Field(default_factory=PyObjectId, alias="_id")
    invoice_number: Optional[str] = None # Generated upon finalization e.g., NJ-INV-26-000001
    status: InvoiceStatus = InvoiceStatus.DRAFT
    
    customer_id: Optional[str] = None
    customer_name: str
    customer_phone: Optional[str] = None
    
    items: List[InvoiceLineItem] = []
    
    subtotal: float = 0.0
    discount_amount: float = 0.0
    tax_details: TaxDetails = Field(default_factory=TaxDetails)
    
    old_gold_exchange: Optional[OldGoldExchange] = None
    
    grand_total: float = 0.0
    payments: List[PaymentDetail] = []
    balance_due: float = 0.0
    
    customer_address: Optional[str] = None
    customer_aadhar: Optional[str] = None
    customer_pan: Optional[str] = None

    created_at: datetime = Field(default_factory=datetime.utcnow)
    updated_at: datetime = Field(default_factory=datetime.utcnow)
    created_by: Optional[str] = None  # set server-side
    
    notes: Optional[str] = None

    class Config:
        populate_by_name = True
        arbitrary_types_allowed = True
        json_encoders = {ObjectId: str}
