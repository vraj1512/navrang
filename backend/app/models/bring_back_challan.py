"""
Bring Back Challan Models
For tracking jewelry being brought back from suppliers to Navrang Jewellers.
Provides delivery documentation for insurance and government compliance.
"""
import uuid
from typing import List, Optional
from pydantic import BaseModel, Field
from app.utils.datetime_utils import get_ist_now_isoformat


class BringBackItem(BaseModel):
    """Item being brought back from supplier"""
    description: str = Field(..., min_length=1, max_length=200)
    purity: str = Field(..., min_length=1, max_length=50)  # "22K", "18K", "Silver" etc.
    weight_grams: float = Field(..., gt=0, le=50000)  # Max 50kg per item
    quantity: int = Field(default=1, ge=1, le=10000)
    remarks: Optional[str] = Field(None, max_length=200)

    class Config:
        extra = "ignore"


class BringBackChallan(BaseModel):
    """Bring Back Challan - jewelry being brought FROM supplier TO Navrang"""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    challan_number: str  # BB/NJ/2026/001 or BB/IE1/2026/001

    # Supplier (FROM whom we are bringing back)
    supplier_id: str
    supplier_name: str
    supplier_address: Optional[str] = None
    supplier_contact: Optional[str] = None
    supplier_gstin: Optional[str] = None

    # Items being brought back
    items: List[BringBackItem] = Field(default_factory=list, min_items=1)

    # Total insurance value for the shipment
    insurance_value: float = Field(..., gt=0, le=100_000_000)  # Max ₹10 crore

    # Delivery person details
    delivery_person_name: str = Field(..., min_length=1, max_length=100)  # Jayeshbhai, Maheshbhai, etc.
    delivery_person_phone: Optional[str] = Field(None, max_length=20)
    vehicle_number: Optional[str] = Field(None, max_length=20)

    # Purpose and payment info
    purpose: str = "Bring Back"  # Fixed purpose
    is_order: bool = False  # True if this is an order being fulfilled
    is_paid: bool = False  # True if payment made
    payment_amount: Optional[float] = Field(None, ge=0, le=100_000_000)
    payment_mode: Optional[str] = Field(None, max_length=50)  # Cash, UPI, NEFT, etc.
    
    # Additional details
    remarks: Optional[str] = Field(None, max_length=500)
    expected_arrival_date: Optional[str] = None

    # Delivery confirmation (QR code system)
    delivery_token: Optional[str] = None
    delivery_status: str = "pending"  # "pending" | "delivered" | "failed"
    delivered_at: Optional[str] = None
    delivery_confirmed_by: Optional[str] = None

    # PDF generation tracking
    pdf_generated_at: Optional[str] = None

    # Firm isolation
    firm_id: str = "NJ"

    # Metadata
    created_by: str
    created_by_name: Optional[str] = None
    created_at: str = Field(default_factory=get_ist_now_isoformat)
    updated_at: Optional[str] = None
    deleted_at: Optional[str] = None

    class Config:
        extra = "ignore"


class BringBackChallanCreate(BaseModel):
    """Create payload for Bring Back Challan"""
    supplier_id: str = Field(..., min_length=1)
    supplier_name: str = Field(..., min_length=1, max_length=200)
    supplier_address: Optional[str] = Field(None, max_length=500)
    supplier_contact: Optional[str] = Field(None, max_length=20)
    supplier_gstin: Optional[str] = Field(None, max_length=15)

    items: List[BringBackItem] = Field(..., min_items=1, max_items=100)

    insurance_value: float = Field(..., gt=0, le=100_000_000)

    delivery_person_name: str = Field(..., min_length=1, max_length=100)
    delivery_person_phone: Optional[str] = Field(None, max_length=20)
    vehicle_number: Optional[str] = Field(None, max_length=20)

    is_order: bool = False
    is_paid: bool = False
    payment_amount: Optional[float] = Field(None, ge=0, le=100_000_000)
    payment_mode: Optional[str] = Field(None, max_length=50)

    remarks: Optional[str] = Field(None, max_length=500)
    expected_arrival_date: Optional[str] = None

    firm_id: str = "NJ"

    class Config:
        extra = "ignore"
