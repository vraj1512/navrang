"""
Stock Item Model for KARAT ERP
Individual jewellery pieces with barcode tracking and full weight/pricing details.
Design based on STOCK_BARCODE_DESIGN.md - February 2026
"""

from pydantic import BaseModel, Field
from typing import List, Optional
from datetime import datetime
from enum import Enum


class StockStatus(str, Enum):
    """Stock item status lifecycle"""
    IN_STOCK = "in_stock"
    SOLD = "sold"
    RESERVED = "reserved"
    ON_APPROVAL = "on_approval"
    RETURNED = "returned"
    DAMAGED = "damaged"


class StockLocation(str, Enum):
    """Physical location of stock"""
    SHOWROOM = "showroom"
    VAULT = "vault"
    KARIGAR = "karigar"  # With artisan for work
    OTHER = "other"


class StockItemBase(BaseModel):
    """Base fields for stock item"""

    # Basic Info
    item_name: str = Field(..., description="Product name e.g. '22K Necklace Set with Ruby'")
    category: str = Field(..., description="Primary category e.g. 'Necklace Set'")
    subcategory: Optional[str] = Field(None, description="Subcategory e.g. 'Wedding Collection'")

    # Gold Details
    purity: str = Field(..., description="Gold purity e.g. '22K', '18K', '20K'")
    touch: str = Field(..., description="Touch/purity number e.g. '916', '833', '750'")
    gross_weight_grams: float = Field(..., ge=0, description="Total weight including stones")
    net_weight_grams: float = Field(..., ge=0, description="Gold weight excluding stones")
    stone_weight_grams: float = Field(0.0, ge=0, description="Weight of stones/diamonds")
    melting_ghat_grams: float = Field(0.0, ge=0, description="Melting loss during manufacturing")

    # Pricing (Locked at Entry)
    gold_rate_per_gram: float = Field(..., gt=0, description="Day's gold rate when entered")
    making_code: str = Field(..., description="Making charge code e.g. 'AJ9.5', 'SK800'")
    making_charges: float = Field(0.0, ge=0, description="Calculated making charges")
    diamond_charges: float = Field(0.0, ge=0, description="Diamond setting charges")
    rhodium_charges: float = Field(0.0, ge=0, description="Rhodium plating charges")
    hallmark_charges: float = Field(0.0, ge=0, description="BIS hallmarking charges")
    other_charges: float = Field(0.0, ge=0, description="Any other charges")
    other_charges_desc: Optional[str] = Field(None, description="Description of other charges")

    # Hallmark
    huid: Optional[str] = Field(None, max_length=10, description="Hallmark Unique ID")
    has_bis_hallmark: bool = Field(False, description="Whether BIS hallmarked")

    # Size (if applicable)
    size: Optional[str] = Field(None, description="Size e.g. '16', 'S', 'M', 'L'")

    # Images
    image_urls: List[str] = Field(default_factory=list, description="Product images")
    thumbnail_url: Optional[str] = Field(None, description="Thumbnail image URL")

    # Status & Location
    status: StockStatus = Field(StockStatus.IN_STOCK, description="Current status")
    location: StockLocation = Field(StockLocation.SHOWROOM, description="Physical location")
    shelf: Optional[str] = Field(None, description="Shelf/location code e.g. 'A-15'")

    # Supplier Info
    supplier_id: Optional[str] = Field(None, description="Supplier reference")
    supplier_batch: Optional[str] = Field(None, description="Batch identifier")
    po_number: Optional[str] = Field(None, description="Purchase order number")

    # Additional Info
    notes: Optional[str] = Field(None, description="Any additional notes")


class StockItemCreate(StockItemBase):
    """Fields for creating a new stock item"""
    pass


class StockItem(StockItemBase):
    """Complete stock item with system-generated fields"""

    # Identity (auto-generated)
    id: str = Field(..., description="Primary key - same as barcode")
    barcode: str = Field(..., description="Full barcode e.g. 'NAV-26-00013321'")
    barcode_short: str = Field(..., description="Short code for manual entry e.g. '00013321'")
    barcode_year: int = Field(..., description="Year part of barcode e.g. 26")
    barcode_sequence: int = Field(..., description="Sequence number e.g. 13321")

    # Calculated Pricing
    gold_value: float = Field(0.0, description="net_weight x gold_rate")
    total_amount: float = Field(0.0, description="Sum of all charges before GST")
    gst_amount: float = Field(0.0, description="GST at 3%")
    customer_price: float = Field(0.0, description="Final price including GST")

    # Sale Info (populated when sold)
    invoice_id: Optional[str] = Field(None, description="Invoice number when sold")
    invoice_date: Optional[str] = Field(None, description="Date of sale")
    customer_id: Optional[str] = Field(None, description="Customer reference")
    sale_price: Optional[float] = Field(None, description="Actual sale price")

    # Audit
    entry_date: str = Field(default_factory=lambda: datetime.utcnow().isoformat())
    entered_by: str = Field(..., description="User who entered this item")
    last_modified: str = Field(default_factory=lambda: datetime.utcnow().isoformat())
    modified_by: Optional[str] = Field(None)

    class Config:
        json_schema_extra = {
            "example": {
                "id": "NAV-26-00013321",
                "barcode": "NAV-26-00013321",
                "barcode_short": "00013321",
                "barcode_year": 26,
                "barcode_sequence": 13321,
                "item_name": "22K Necklace Set with Ruby",
                "category": "Necklace Set",
                "subcategory": "Wedding Collection",
                "purity": "22K",
                "touch": "916",
                "gross_weight_grams": 15.550,
                "net_weight_grams": 15.450,
                "stone_weight_grams": 0.100,
                "melting_ghat_grams": 0.0,
                "gold_rate_per_gram": 7200.0,
                "gold_value": 111240.0,
                "making_code": "AJ9.5",
                "making_charges": 10519.0,
                "diamond_charges": 150.0,
                "rhodium_charges": 95.0,
                "hallmark_charges": 350.0,
                "other_charges": 0.0,
                "other_charges_desc": None,
                "total_amount": 122354.0,
                "gst_amount": 3670.62,
                "customer_price": 126024.62,
                "huid": "ABC123",
                "has_bis_hallmark": True,
                "size": None,
                "image_urls": [],
                "thumbnail_url": None,
                "status": "in_stock",
                "location": "showroom",
                "shelf": "A-15",
                "supplier_id": "SUP001",
                "supplier_batch": "BATCH-2026-02-19",
                "po_number": None,
                "invoice_id": None,
                "invoice_date": None,
                "customer_id": None,
                "sale_price": None,
                "entry_date": "2026-02-20T10:30:00",
                "entered_by": "vraj",
                "last_modified": "2026-02-20T10:30:00",
                "modified_by": None,
                "notes": None
            }
        }


class StockItemUpdate(BaseModel):
    """Fields that can be updated on a stock item"""
    item_name: Optional[str] = None
    category: Optional[str] = None
    subcategory: Optional[str] = None
    purity: Optional[str] = None
    touch: Optional[str] = None
    gross_weight_grams: Optional[float] = None
    net_weight_grams: Optional[float] = None
    stone_weight_grams: Optional[float] = None
    melting_ghat_grams: Optional[float] = None
    gold_rate_per_gram: Optional[float] = None
    making_code: Optional[str] = None
    making_charges: Optional[float] = None
    diamond_charges: Optional[float] = None
    rhodium_charges: Optional[float] = None
    hallmark_charges: Optional[float] = None
    other_charges: Optional[float] = None
    other_charges_desc: Optional[str] = None
    huid: Optional[str] = None
    has_bis_hallmark: Optional[bool] = None
    size: Optional[str] = None
    image_urls: Optional[List[str]] = None
    thumbnail_url: Optional[str] = None
    status: Optional[StockStatus] = None
    location: Optional[StockLocation] = None
    shelf: Optional[str] = None
    supplier_id: Optional[str] = None
    supplier_batch: Optional[str] = None
    po_number: Optional[str] = None
    notes: Optional[str] = None


class StockItemSummary(BaseModel):
    """Lightweight stock item for lists and lookups"""
    id: str
    barcode: str
    barcode_short: str
    item_name: str
    category: str
    purity: str
    gross_weight_grams: float
    net_weight_grams: float
    customer_price: float
    status: StockStatus
    location: StockLocation
    huid: Optional[str]
    image_urls: List[str]


class StockListResponse(BaseModel):
    """Paginated stock list response"""
    items: List[StockItem]
    total: int
    page: int
    page_size: int
    total_pages: int


class BarcodeGenerateResponse(BaseModel):
    """Response from barcode generation"""
    barcode: str
    barcode_short: str
    barcode_year: int
    barcode_sequence: int
    message: str
