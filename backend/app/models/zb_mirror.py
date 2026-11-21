"""
Zaveri Bazaar Mirror models — the shape of data stored in `navrang_zb_mirror`.

VERIFIED field names come from the Dart AOT string-pool analysis of
in.co.zaveribazaar.retailer (see zaveri-re/FINDINGS.md). Exact request/
response payload shapes are still being captured (mitmproxy); therefore the
raw ZB payload is always stored verbatim (`raw`) and the normalized fields
only carry what the UI flow proved.

Datetime convention matches the rest of the ERP: ISO strings via
`get_ist_now_isoformat`.
"""
import uuid
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field
from app.utils.datetime_utils import get_ist_now_isoformat


class ZbAuthState(BaseModel):
    """Navrang's own Zaveri Bazaar account credentials (mirror DB only)."""
    phone: str
    token: Optional[str] = None
    refresh_token: Optional[str] = None
    device_id: Optional[str] = None
    fcm_token: Optional[str] = None
    user_id: Optional[str] = None
    token_updated_at: Optional[str] = None
    created_at: str = Field(default_factory=get_ist_now_isoformat)
    updated_at: str = Field(default_factory=get_ist_now_isoformat)

    class Config:
        extra = "ignore"


class ZbCatalogItem(BaseModel):
    """One wholesaler-posted design, mirrored verbatim + normalized."""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    zb_product_id: str  # ZB's own product id (source of truth for sync)
    post_id: Optional[str] = None

    # Normalized fields (populated by the sync adapter)
    metal: Optional[str] = None              # GOLD / SILVER / PLATINUM / DIAMOND
    purity: Optional[str] = None             # "melting": 22K, 18K...
    category: Optional[str] = None           # Necklace, Mangalsutra...
    subcategory: Optional[str] = None
    weight_grams: Optional[str] = None       # range as posted, e.g. "5-5"
    images: List[str] = Field(default_factory=list)
    video_url: Optional[str] = None
    brand: Optional[str] = None
    dealer_id: Optional[str] = None
    firm_id: Optional[str] = None
    firm_name: Optional[str] = None

    # Sync bookkeeping
    raw: Dict[str, Any] = Field(default_factory=dict)   # verbatim ZB payload
    ingestor: str = "capture"                            # capture | pull
    first_synced_at: str = Field(default_factory=get_ist_now_isoformat)
    last_synced_at: str = Field(default_factory=get_ist_now_isoformat)
    is_stale: bool = False

    class Config:
        extra = "ignore"


class ZbSupplier(BaseModel):
    """A Zaveri Bazaar wholesaler firm (mirror only; NOT the ERP Supplier)."""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    zb_firm_id: str
    name: Optional[str] = None
    contact: Optional[str] = None
    whatsapp: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    specialities: List[str] = Field(default_factory=list)
    making_charge: Optional[float] = None
    raw: Dict[str, Any] = Field(default_factory=dict)
    first_synced_at: str = Field(default_factory=get_ist_now_isoformat)
    last_synced_at: str = Field(default_factory=get_ist_now_isoformat)

    class Config:
        extra = "ignore"


class ZbOrderRef(BaseModel):
    """Mirror-side record of procurement from a ZB supplier.

    A production OrderItem may hold ONLY `zb_sourcing_ref = this id`;
    it never embeds ZB payloads.
    """
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    status: str = "pending_quote"   # pending_quote | po_placed | shipped | received | failed
    zb_order_ref: Optional[str] = None
    mirror_item_ids: List[str] = Field(default_factory=list)
    supplier_firm_ids: List[str] = Field(default_factory=list)
    channel: str = "whatsapp"       # api | whatsapp | manual
    wholesale_cost: Optional[float] = None
    notes: Optional[str] = None
    created_at: str = Field(default_factory=get_ist_now_isoformat)
    updated_at: str = Field(default_factory=get_ist_now_isoformat)

    class Config:
        extra = "ignore"


class ZbApiLog(BaseModel):
    """Append-only evidence trail of every ZB API call made by the sync worker."""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    ts: str = Field(default_factory=get_ist_now_isoformat)
    method: str
    url: str
    status: Optional[int] = None
    latency_ms: Optional[int] = None
    request_headers: Dict[str, str] = Field(default_factory=dict)
    request_body: Optional[str] = None
    response_body: Optional[str] = None
    error: Optional[str] = None

    class Config:
        extra = "ignore"