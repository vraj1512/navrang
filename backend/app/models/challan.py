"""
Digital Delivery Challan Models
CGST Rule 55-compliant delivery challan for goods movement
(job work, payment, sale on approval, exhibition, branch transfer)
"""
import uuid
from typing import List, Optional
from pydantic import BaseModel, Field
from app.utils.datetime_utils import get_ist_now_isoformat

# HSN codes by purity/metal type
PURITY_HSN_MAP = {
    "22K": "7113", "18K": "7113", "14K": "7113", "9K": "7113",
    "Gold": "7113", "gold": "7113",
    "Unrefined Gold": "7108", "Dore": "7108",
    "Silver": "7114", "silver": "7114",
    "925 Silver": "7114", "92.5 Silver": "7114",
    "999 Silver": "7114", ".999 Silver": "7114",
    "98 Silver": "7114",
    "Platinum": "7115", "platinum": "7115",
}

PURPOSE_OPTIONS = [
    "Job Work",
    "Sale on Approval",
    "Payment",
    "Exhibition",
    "Branch Transfer",
    "Other",
]


class ChallanItem(BaseModel):
    description: str = Field(..., min_length=1, max_length=200)
    purity: str = Field(..., min_length=1, max_length=50)   # "Silver", "22K", "92.5 Silver" etc.
    hsn: str = "7114"                                        # auto-derived from purity
    gross_weight: float = Field(default=0.0, ge=0)
    net_weight: float = Field(default=0.0, ge=0)
    stone_weight: float = Field(default=0.0, ge=0)
    taxable_value: float = Field(default=0.0, ge=0)          # intended/insurance value in ₹

    class Config:
        extra = "ignore"


class ChallanItemReturned(BaseModel):
    """Tracks actual weight returned when closing a job-work challan."""
    item_idx: int                           # index into original items list
    returned_weight: float = Field(ge=0)   # actual NW returned
    finished_description: Optional[str] = None  # e.g. "14 Payal rings"

    class Config:
        extra = "ignore"


class DigitalChallan(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    challan_number: str                     # NJ/DC/2026/001

    # Date/Time of removal (mandatory per CGST Rule 55)
    challan_date: str = Field(default_factory=get_ist_now_isoformat)

    # Consignor — Navrang Jewellers (auto-filled)
    consignor_name: str = "Navrang Jewellers"
    consignor_gstin: str = "24AAKFN2459A1ZK"
    consignor_address: str = "Choksi Bazar, Junagadh, Gujarat - 362001"

    # Consignee — supplier / job-worker
    supplier_id: Optional[str] = None
    consignee_name: str
    consignee_gstin: Optional[str] = None
    consignee_address: Optional[str] = None
    consignee_contact: Optional[str] = None

    # Items
    items: List[ChallanItem] = Field(default_factory=list)

    # Purpose of supply
    purpose: str = "Job Work"               # from PURPOSE_OPTIONS
    purpose_detail: Optional[str] = None    # free-text: "Payal, Ring"

    # Logistics (what stops police from seizing the goods)
    vehicle_number: Optional[str] = None
    driver_name: Optional[str] = None
    driver_id: Optional[str] = None         # DL or Aadhaar
    transporter_gstin: Optional[str] = None
    security_seal: Optional[str] = None

    # CGST compliance
    place_of_supply: str = "Gujarat (24)"

    # Job-work return tracking
    expected_return_date: Optional[str] = None
    status: str = "open"                    # "open" | "dispatched" | "received" | "closed"

    # Delivery confirmation (QR system — reuses settlement delivery flow)
    delivery_token: Optional[str] = None
    delivery_status: str = "pending"        # "pending" | "delivered"
    delivered_at: Optional[str] = None
    delivery_confirmed_by: Optional[str] = None

    # Reconciliation when goods are returned
    return_date: Optional[str] = None
    return_notes: Optional[str] = None
    items_returned: List[ChallanItemReturned] = Field(default_factory=list)

    # Geo-tagging at issue point
    issue_latitude: Optional[float] = None
    issue_longitude: Optional[float] = None
    issue_location_captured_at: Optional[str] = None

    # Metadata
    firm_id: str = "NJ"
    created_by: str
    created_at: str = Field(default_factory=get_ist_now_isoformat)
    updated_at: Optional[str] = None
    deleted_at: Optional[str] = None

    class Config:
        extra = "ignore"


class DigitalChallanCreate(BaseModel):
    supplier_id: Optional[str] = None
    consignee_name: str = Field(..., min_length=1, max_length=200)
    consignee_gstin: Optional[str] = None
    consignee_address: Optional[str] = None
    consignee_contact: Optional[str] = None

    items: List[ChallanItem] = Field(..., min_items=1)

    purpose: str = "Job Work"
    purpose_detail: Optional[str] = Field(default=None, max_length=200)

    vehicle_number: Optional[str] = Field(default=None, max_length=20)
    driver_name: Optional[str] = Field(default=None, max_length=100)
    driver_id: Optional[str] = Field(default=None, max_length=20)
    transporter_gstin: Optional[str] = Field(default=None, max_length=15)
    security_seal: Optional[str] = Field(default=None, max_length=50)

    place_of_supply: str = "Gujarat (24)"
    expected_return_date: Optional[str] = None

    firm_id: str = "NJ"

    # Geo-tag from browser
    issue_latitude: Optional[float] = None
    issue_longitude: Optional[float] = None

    class Config:
        extra = "ignore"


class ChallanClose(BaseModel):
    return_date: str
    return_notes: Optional[str] = None
    items_returned: List[ChallanItemReturned] = Field(default_factory=list)

    class Config:
        extra = "ignore"
