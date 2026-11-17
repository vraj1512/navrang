"""
Stock Item Model for KARAT ERP
Individual jewellery pieces with barcode tracking and full weight/pricing details.
Tracks individual jewellery pieces, tag numbers, printing and RFID identity.
"""

from pydantic import BaseModel, Field, model_validator
from typing import Any, Dict, List, Optional, Literal
from datetime import datetime
from enum import Enum


class StockStatus(str, Enum):
    """
    Stock item status lifecycle.

    New supplier piece:
      pending_hallmark → sent_for_hallmarking → in_stock → sold | reserved | on_approval | damaged
    Import (Online Munim / already hallmarked):
      starts directly as in_stock

    Terminal / special:
      returned   — transient after customer return; system flips to in_stock on completion
      melted     — admin-only; releases HUID to library
    """
    PENDING_HALLMARK = "pending_hallmark"       # New piece, waiting to go to BIS centre
    SENT_FOR_HALLMARKING = "sent_for_hallmarking"  # Dispatched to VAB/Shreeji
    IN_STOCK = "in_stock"                       # On shelf, ready to sell
    RESERVED = "reserved"                       # Held for a specific customer
    ON_APPROVAL = "on_approval"                 # With customer for trial; not yet sold
    SOLD = "sold"                               # Invoice finalised
    RETURNED = "returned"                       # Came back from customer (transient → in_stock)
    DAMAGED = "damaged"                         # Bent/broken; needs repair or melt
    MELTED = "melted"                           # Piece destroyed; HUID released to library


class StockLocation(str, Enum):
    """Physical location of stock"""
    SHOWROOM = "showroom"
    VAULT = "vault"
    KARIGAR = "karigar"  # With artisan for work
    OTHER = "other"


TagPrintIntent = Literal["print_now", "print_later", "existing_tag", "no_tag"]
TagPrintReason = Literal["under_2g", "has_huid", "manual", "deferred", "existing_tag", "bulk_print", "not_required"]
TagWorkflowState = Literal[
    "product_added",
    "print_queued",
    "printing",
    "tag_printed",
    "print_failed",
    "print_unknown",
    "attached_tallied",
    "allow_no_tag_sale",
]


class StockAddon(BaseModel):
    """A fixed addon carried with a stock piece and copied into POS."""

    addon_type: str
    label: str = ""
    quantity: int = Field(1, ge=0)
    weight: float = Field(0.0, ge=0)
    rate: float = Field(0.0, ge=0)
    amount: float = Field(0.0, ge=0)


def copper_core_weight(addons: List[StockAddon]) -> float:
    return sum(addon.weight for addon in addons if str(addon.addon_type).strip().lower() in {"copper core", "copper core pipe"})


class StockHuid(BaseModel):
    """One physical piece's Hallmark Unique ID and its hallmarking details.

    A single tag can group several pieces (e.g. a pendant set = 3 pieces), so a
    stock item may carry several HUIDs. When such an item is sold on an IE1
    invoice these entries are copied into the HUID Manager library —
    UNLESS bis_july2026 is True, in which case the BIS portal holds the image
    and an IE1 sale needs a separate admin review.
    """

    huid: str = Field("", max_length=6, description="6-char BIS Hallmark Unique ID, uppercase alphanumeric")
    weight_grams: float = Field(0.0, ge=0, description="Piece weight recorded on the HUID certificate")
    issue_date: Optional[str] = Field(None, description="HUID issue date, YYYY-MM-DD")
    centre: Optional[Literal["VAB", "SHREEJI", "OTHER"]] = Field(None, description="Hallmarking centre")
    category: Optional[str] = Field(None, max_length=100, description="HUID category for HUID Manager (e.g. RING, TOPS, PENDANT)")
    bis_july2026: bool = Field(False, description="True when issue_date >= 2026-07-01. BIS stores the image, so this piece cannot flow to HUID Manager and needs admin review before an IE1 sale.")


class StockItemBase(BaseModel):
    """Base fields for stock item"""

    # Basic Info
    item_name: str = Field(..., description="Product name e.g. '22K Necklace Set with Ruby'")
    category: str = Field(..., description="Primary category e.g. 'Necklace Set'")
    subcategory: Optional[str] = Field(None, description="Subcategory e.g. 'Wedding Collection'")
    metal: Literal["Gold", "Silver"] = Field("Gold", description="Physical metal family")
    piece_count: int = Field(1, ge=1, description="Pieces grouped under this physical tag")

    # Gold Details
    purity: str = Field(..., description="Gold purity e.g. '22K', '18K', '20K'")
    touch: str = Field(..., description="Touch/purity number e.g. '916', '833', '750'")
    melting: Optional[float] = Field(None, ge=0, le=100, description="Melting percentage for silver items (purchase price basis)")
    gross_weight_grams: float = Field(..., ge=0, description="Total weight as shown on the scale (required)")
    less_weight_grams: float = Field(0.0, ge=0, description="Stones, diamonds, meenakari, fitting parts combined (optional)")
    packaging_weight_grams: float = Field(0.0, ge=0, description="Thread, box, fastener — non-piece materials (optional)")
    melting_ghat_grams: float = Field(0.0, ge=0, description="Gold dust/powder lost during casting, charged by some suppliers (optional)")
    net_weight_grams: float = Field(0.0, ge=0, description="Auto-calculated: gross - less - packaging - melting_ghat. Pure gold weight.")
    og_net_weight_grams: Optional[float] = Field(
        None,
        ge=0,
        description=(
            "OG (original) net weight: the true metal weight without bed/stones, kept for "
            "internal records when a supplier's stated NW differs (e.g. antique purchases). "
            "Informational only — selling NW, tags, POS and invoices never use this value. "
            "None means not recorded."
        ),
    )

    # Making Charges (fixed shop decisions — locked at stock entry)
    # Gold rate is NOT stored here. It is fetched live at POS (today's rate).
    making_code: Optional[str] = Field(None, description="Making charge code e.g. 'AJ9.5', 'SK800'")
    making_charges: float = Field(0.0, ge=0, description="Making charge amount (per gram / flat / % — see making_code)")
    making_charge_type: Literal["Fixed", "/g", "%"] = Field("Fixed", description="POS making charge calculation method")
    making_charge_rate: float = Field(0.0, ge=0, description="POS making charge rate in the selected method")
    wastage_percent: float = Field(0.0, ge=0, le=50, description="Supplier wastage percentage retained for valuation")
    diamond_charges: float = Field(0.0, ge=0, description="Diamond setting charges")
    rhodium_charges: float = Field(0.0, ge=0, description="Rhodium plating charges")
    hallmark_charges: float = Field(0.0, ge=0, description="BIS hallmarking charges")
    other_charges: float = Field(0.0, ge=0, description="Any other charges")
    other_charges_desc: Optional[str] = Field(None, description="Server-generated legacy summary of detailed non-diamond/rhodium/hallmark charges")
    addons: List[StockAddon] = Field(default_factory=list, description="Authoritative detailed charge rows copied into POS")

    # Hallmark
    huid: Optional[str] = Field(None, max_length=100, description="One or more comma-separated Hallmark Unique IDs. Derived from huids[] when pieces carry per-piece HUIDs.")
    huids: List[StockHuid] = Field(default_factory=list, description="Per-piece HUID records (one per physical piece). Sold IE1 items copy these into the HUID Manager.")
    has_bis_hallmark: bool = Field(False, description="Whether the BIS triangle hallmark is visible")
    hallmark_state: Literal["not_hallmarked", "stamped_no_huid", "huid_done"] = Field(
        "not_hallmarked",
        description=(
            "not_hallmarked — no BIS stamp, needs to go to centre. "
            "stamped_no_huid — a hallmark is visible but no HUID is recorded; "
            "has_bis_hallmark distinguishes BIS triangle from a non-BIS hallmark. "
            "huid_done — at least one HUID code is saved for this item. "
            "Auto-set to huid_done when any huids[] entry has a code."
        ),
    )

    # Size (if applicable)
    size: Optional[str] = Field(None, description="Size e.g. '16', 'S', 'M', 'L'")

    # Images
    image_urls: List[str] = Field(default_factory=list, description="Product images")
    image_rotations: List[int] = Field(default_factory=list, description="Clockwise quarter-turn orientation for each product image")
    thumbnail_url: Optional[str] = Field(None, description="Thumbnail image URL")
    supplier_tag_image_url: Optional[str] = Field(None, description="Photo of the supplier's physical tag")
    supplier_tag_image_urls: List[str] = Field(default_factory=list, description="Extra supplier tag photos, such as the back")
    supplier_tag_image_rotations: List[int] = Field(default_factory=list, description="Clockwise quarter-turn orientation for supplier tag photos")

    # Status & Location
    status: StockStatus = Field(StockStatus.PENDING_HALLMARK, description="Current status. Default is pending_hallmark for new supplier pieces. Import tool sets in_stock directly.")
    location: StockLocation = Field(StockLocation.SHOWROOM, description="Physical location")
    shelf: Optional[str] = Field(None, description="Shelf/location code e.g. 'A-15'")

    # Supplier Info
    supplier_id: Optional[str] = Field(None, description="Supplier reference")
    supplier_name: Optional[str] = Field(None, description="Supplier name copied at entry time")
    supplier_purity: Optional[float] = Field(None, ge=0, le=999, description="Supplier-accounting purity such as 92, legacy 87.5, or 84")
    supplier_batch: Optional[str] = Field(None, description="Batch identifier")
    po_number: Optional[str] = Field(None, description="Purchase order number")

    # Batch and physical storage
    batch_id: Optional[str] = Field(None, max_length=80, description="Mixed stock-entry batch identifier")
    storage_location_name: Optional[str] = Field(None, max_length=80, description="Current named tray or stock box")

    # Additional Info
    notes: Optional[str] = Field(None, description="Any additional notes")

    # Set / combination grouping (e.g. half set + tops sold together or separately)
    set_group_id: Optional[str] = Field(
        None,
        max_length=60,
        description=(
            "Shared identifier linking pieces that form one sellable set "
            "(e.g. half set 14646 + tops 14647). None when the piece is standalone."
        ),
    )
    set_member_tags: List[int] = Field(
        default_factory=list,
        description="All tag numbers in the set, including this item's own tag. Empty when standalone.",
    )
    set_note: Optional[str] = Field(
        None,
        max_length=100,
        description="Optional human label for the set, e.g. 'Half set + tops'",
    )


HUID_CODE_PATTERN = __import__("re").compile(r"^[A-Z0-9]{6}$")


def normalize_stock_huids(huids: Optional[List["StockHuid"]]) -> List["StockHuid"]:
    """Uppercase, validate and drop blank per-piece HUID rows.

    A blank huid string is allowed (piece not hallmarked yet); a non-blank one
    must be exactly 6 alphanumeric characters. Weight/date/centre are kept as-is,
    category is trimmed and capped, and bis_july2026 is auto-set True when
    issue_date >= 2026-07-01.
    """
    cleaned: List[StockHuid] = []
    cutoff_date = "2026-07-01"
    for entry in (huids or []):
        code = (entry.huid or "").strip().upper()
        if code and not HUID_CODE_PATTERN.match(code):
            raise ValueError(f"HUID '{code}' must be exactly 6 letters or digits (A-Z, 0-9)")
        bis_july = bool(entry.issue_date and entry.issue_date >= cutoff_date)
        cleaned.append(StockHuid(
            huid=code,
            weight_grams=entry.weight_grams,
            issue_date=(entry.issue_date or None),
            centre=entry.centre,
            category=(entry.category or "").strip()[:100] or None,
            bis_july2026=bis_july,
        ))
    return cleaned


def derive_huid_string(huids: List["StockHuid"], fallback: Optional[str]) -> Optional[str]:
    """Comma-join the filled per-piece HUID codes; fall back to the plain field."""
    codes = [h.huid for h in huids if h.huid]
    if codes:
        return ", ".join(codes)
    return fallback


def normalize_stock_image_rotations(rotations: Optional[List[int]], image_count: Optional[int] = None) -> List[int]:
    """Keep stock-photo orientation metadata to supported quarter turns."""
    cleaned: List[int] = []
    for value in rotations or []:
        try:
            rotation = int(value)
        except (TypeError, ValueError) as exc:
            raise ValueError("Image rotation must be 0, 90, 180, or 270 degrees") from exc
        if rotation not in (0, 90, 180, 270):
            raise ValueError("Image rotation must be 0, 90, 180, or 270 degrees")
        cleaned.append(rotation)
    if image_count is not None:
        cleaned = cleaned[:image_count]
        cleaned.extend([0] * max(0, image_count - len(cleaned)))
    return cleaned


class StockItemCreate(StockItemBase):
    """Fields for creating a new stock item"""

    huid_manager_entry_ids: List[str] = Field(
        default_factory=list,
        max_length=100,
        description=(
            "Create-only HUID Manager record IDs selected for this stock item. "
            "The server validates them against huids[] and permanently removes "
            "the Manager records in the same transaction as the stock insert."
        ),
    )

    tag_print_intent: Optional[TagPrintIntent] = Field(
        None,
        description=(
            "Physical-tag decision. Omitted keeps the existing single-item behavior "
            "and requires a tag; batch entry sends print_now, print_later, or no_tag."
        ),
    )

    # This is intentionally create-only. The server validates a pending Munim
    # staging record before accepting it, which permits the legacy workflow to
    # save and print first, then capture photos on a phone by tag number.
    migration_source: Optional[Dict[str, Any]] = Field(
        None,
        description="Traceability for a validated legacy import, for example {'type': 'munim_import', 'munim_ref': 'RING714'}.",
    )

    @model_validator(mode="after")
    def calculate_and_validate_net_weight(self):
        # One canonical spelling prevents Ring/RING and Mangalsutra/MANGALSUTRA
        # from becoming separate categories in every stock-entry workflow.
        self.item_name = " ".join(self.item_name.split()).upper()
        self.category = " ".join(self.category.split()).upper()
        normalized_manager_ids = [str(value or "").strip() for value in self.huid_manager_entry_ids]
        if any(not value for value in normalized_manager_ids):
            raise ValueError("HUID Manager entry IDs cannot be blank")
        if len(set(normalized_manager_ids)) != len(normalized_manager_ids):
            raise ValueError("A HUID Manager entry can only be selected once")
        self.huid_manager_entry_ids = normalized_manager_ids
        category_text = f"{self.category or ''} {self.item_name or ''}".lower()
        inferred_count = 1
        if any(keyword in category_text for keyword in ('pendant set', 'pendal set', 'pendent set', 'necklace set', 'bridal set', 'layered set', 'choker set')):
            inferred_count = 3
        elif any(keyword in category_text for keyword in ('tops', 'earring', 'earing', 'jhumka', 'butti', 'bali', 'bangle', 'bangles', 'kada', 'kadi', 'payal', 'anklet', 'pair')):
            inferred_count = 2
        huid_count = sum(1 for huid in self.huids if str(huid.huid or '').strip())
        self.piece_count = max(self.piece_count, inferred_count, huid_count, 1)
        net_weight = round(
            self.gross_weight_grams
            - self.less_weight_grams
            - self.packaging_weight_grams
            - self.melting_ghat_grams
            - copper_core_weight(self.addons),
            4,
        )
        if net_weight <= 0:
            raise ValueError("Net weight must be greater than zero after deductions")
        self.net_weight_grams = net_weight
        # Zero is never a meaningful OG weight; treat it as "not recorded".
        if self.og_net_weight_grams is not None and self.og_net_weight_grams <= 0:
            self.og_net_weight_grams = None
        self.huids = normalize_stock_huids(self.huids)
        if copper_core_weight(self.addons) > 0:
            self.huids = []
            self.huid = None
            self.hallmark_state = "stamped_no_huid"
            self.has_bis_hallmark = False
        self.image_rotations = normalize_stock_image_rotations(self.image_rotations, len(self.image_urls))
        derived = derive_huid_string(self.huids, self.huid)
        if derived:
            self.huid = derived
        if any(h.huid for h in self.huids):
            self.hallmark_state = "huid_done"
            self.has_bis_hallmark = True
        elif self.hallmark_state == "huid_done":
            self.hallmark_state = "stamped_no_huid"
        elif self.has_bis_hallmark:
            self.hallmark_state = "stamped_no_huid"
        elif self.hallmark_state == "not_hallmarked":
            self.has_bis_hallmark = False
        return self


class StockItem(StockItemBase):
    """Complete stock item with system-generated fields"""

    # Identity (auto-generated)
    # id = str(tag_number) — tag number IS the record ID and the number on the physical label.
    # POS lookup: db.stock_items.find_one({"tag_number": 1058})
    id: str = Field(..., description="Primary key — str(tag_number). e.g. '1058'.")
    tag_number: int = Field(..., description="Short integer on the physical tag (e.g. 1058). Primary POS lookup field. id = str(tag_number).")

    # RFID (populated after tag is encoded on the TH340R printer)
    rfid_epc: Optional[str] = Field(None, description="RFID EPC. New stock uses 4E4A plus its eight-digit decimal tag number.")
    rfid_tid: Optional[str] = Field(None, description="Factory-burned TID read back from chip after encode. Used for anti-counterfeit scan at POS.")
    rfid_encoded_at: Optional[str] = Field(None, description="IST timestamp of last successful RFID encode")

    # Independent operational workflow. This must not be mixed with the jewellery
    # lifecycle status above (hallmark, in-stock, sold, and so on).
    tag_workflow_required: bool = Field(False, description="Whether this item must complete the RFID tag workflow before it is ready")
    tag_workflow_state: Optional[TagWorkflowState] = Field(None, description="Current product-to-physical-tag workflow stage. 'allow_no_tag_sale' means an admin explicitly allowed POS sales without the RFID tag attached.")
    tag_print_intent: TagPrintIntent = Field("print_now", description="Operator decision for physical tag handling")
    tag_print_recommended: bool = Field(False, description="Whether the receiving rule recommends printing this tag")
    tag_print_reason: TagPrintReason = Field("manual", description="Reason for the current print decision")
    tag_print_rule_version: str = Field("gross-under-2-or-huid-v1", description="Receiving print-rule version applied at creation")
    tag_print_threshold_grams: float = Field(2.0, ge=0, description="Gross-weight threshold used by the receiving print rule")
    tag_print_decided_at: Optional[str] = None
    tag_print_decided_by: Optional[str] = None
    tag_print_job_id: Optional[str] = Field(None, description="Most recent RFID print job")
    tag_no_tag_sale_allowed_at: Optional[str] = Field(None, description="When an admin allowed POS sale without the RFID tag attached")
    tag_no_tag_sale_allowed_by: Optional[str] = Field(None, description="Admin who allowed POS sale without the RFID tag attached")
    tag_printed_at: Optional[str] = Field(None, description="Printer-confirmed tag completion time")
    tag_verified_at: Optional[str] = Field(None, description="Time the attached tag was physically scanned and verified")

    # Legacy hallmark-centre completion recorded after this module was introduced.
    hallmark_dispatch_excluded: bool = Field(False, description="Whether this item was already completed before hallmark dispatch tracking")
    hallmark_dispatch_excluded_reason: Optional[str] = None
    hallmark_dispatch_excluded_at: Optional[str] = None
    hallmark_dispatch_excluded_by: Optional[str] = None
    hallmark_dispatch_exclusion_history: List[Dict[str, Any]] = Field(default_factory=list)

    # Sale Info (populated when sold)
    invoice_id: Optional[str] = Field(None, description="Invoice number when sold")
    invoice_date: Optional[str] = Field(None, description="Date of sale")
    customer_id: Optional[str] = Field(None, description="Customer reference")
    sale_price: Optional[float] = Field(None, description="Actual sale price")

    # Admin invoice-link override (e.g. hook removed, weight changed after sale)
    billed_gross_weight_grams: Optional[float] = Field(None, ge=0, description="Gross weight actually billed on the linked invoice (when different from stock weight)")
    billed_net_weight_grams: Optional[float] = Field(None, ge=0, description="Net weight actually billed on the linked invoice (when different from stock weight)")
    weight_link_reason: Optional[str] = Field(None, description="Reason for weight difference / manual invoice link")
    weight_linked_by: Optional[str] = Field(None, description="Admin who linked this stock item to the invoice")
    weight_linked_at: Optional[str] = Field(None, description="IST timestamp when the invoice link was created")

    # Approved weight change (gold hook removed / length altered / pech removed).
    # The current gross/net weights become the approved ones; these keep the
    # original scale weight so both stay readable forever.
    original_gross_weight_grams: Optional[float] = Field(None, ge=0, description="Gross weight from before the first approved weight change")
    original_net_weight_grams: Optional[float] = Field(None, ge=0, description="Net weight from before the first approved weight change")
    weight_change_history: List[Dict[str, Any]] = Field(default_factory=list, description="One entry per approved weight change (reason, note, approver, from/to weights)")

    # Audit
    entry_date: str = Field(default_factory=lambda: datetime.utcnow().isoformat())
    entered_by: str = Field(..., description="User who entered this item")
    last_modified: str = Field(default_factory=lambda: datetime.utcnow().isoformat())
    modified_by: Optional[str] = Field(None)
    storage_location_updated_at: Optional[str] = None
    storage_location_updated_by: Optional[str] = None
    storage_location_history: List[Dict[str, Any]] = Field(default_factory=list)
    migration_source: Optional[Dict[str, Any]] = Field(None, description="Traceability for one-time legacy imports")

    class Config:
        json_schema_extra = {
            "example": {
                "id": "13229",
                "tag_number": 13229,
                "item_name": "22K Necklace Set with Ruby",
                "category": "Necklace Set",
                "subcategory": "Wedding Collection",
                "purity": "22K",
                "touch": "916",
                "gross_weight_grams": 15.550,
                "less_weight_grams": 0.100,
                "packaging_weight_grams": 0.0,
                "melting_ghat_grams": 0.0,
                "net_weight_grams": 15.450,
                "making_code": "AJ9.5",
                "making_charges": 10519.0,
                "diamond_charges": 150.0,
                "rhodium_charges": 95.0,
                "hallmark_charges": 350.0,
                "other_charges": 0.0,
                "other_charges_desc": None,
                "huid": "ABC123",
                "has_bis_hallmark": True,
                "size": None,
                "image_urls": [],
                "thumbnail_url": None,
                "status": "pending_hallmark",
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
    metal: Optional[Literal["Gold", "Silver"]] = None
    piece_count: Optional[int] = Field(None, ge=1)
    purity: Optional[str] = None
    touch: Optional[str] = None
    gross_weight_grams: Optional[float] = Field(None, ge=0)
    less_weight_grams: Optional[float] = Field(None, ge=0)
    packaging_weight_grams: Optional[float] = Field(None, ge=0)
    melting_ghat_grams: Optional[float] = Field(None, ge=0)
    net_weight_grams: Optional[float] = Field(None, ge=0)
    og_net_weight_grams: Optional[float] = Field(None, ge=0, description="OG net weight (true metal weight without bed/stones) for internal records; informational only")
    making_code: Optional[str] = None
    making_charges: Optional[float] = Field(None, ge=0)
    making_charge_type: Optional[Literal["Fixed", "/g", "%"]] = None
    making_charge_rate: Optional[float] = Field(None, ge=0)
    wastage_percent: Optional[float] = Field(None, ge=0, le=50)
    diamond_charges: Optional[float] = Field(None, ge=0)
    rhodium_charges: Optional[float] = Field(None, ge=0)
    hallmark_charges: Optional[float] = Field(None, ge=0)
    other_charges: Optional[float] = Field(None, ge=0)
    other_charges_desc: Optional[str] = None
    addons: Optional[List[StockAddon]] = None
    huid: Optional[str] = None
    huids: Optional[List[StockHuid]] = None
    has_bis_hallmark: Optional[bool] = None
    hallmark_state: Optional[Literal["not_hallmarked", "stamped_no_huid", "huid_done"]] = None
    size: Optional[str] = None
    image_urls: Optional[List[str]] = None
    image_rotations: Optional[List[int]] = None
    thumbnail_url: Optional[str] = None
    supplier_tag_image_url: Optional[str] = None
    supplier_tag_image_urls: Optional[List[str]] = None
    supplier_tag_image_rotations: Optional[List[int]] = None
    status: Optional[StockStatus] = None
    location: Optional[StockLocation] = None
    shelf: Optional[str] = None
    supplier_id: Optional[str] = None
    supplier_name: Optional[str] = None
    supplier_purity: Optional[float] = Field(None, ge=0, le=999)
    supplier_batch: Optional[str] = None
    po_number: Optional[str] = None
    tag_print_intent: Optional[TagPrintIntent] = None
    tag_workflow_required: Optional[bool] = None
    tag_workflow_state: Optional[TagWorkflowState] = None
    tag_no_tag_sale_allowed: Optional[bool] = Field(None, description="Admin convenience flag: when true, sets workflow to allow_no_tag_sale so the piece can be sold in POS before its tag is attached. Admin-only.")
    batch_id: Optional[str] = None
    storage_location_name: Optional[str] = None
    notes: Optional[str] = None
    set_group_id: Optional[str] = Field(None, max_length=60)
    set_member_tags: Optional[List[int]] = None
    set_note: Optional[str] = Field(None, max_length=100)
    rfid_epc: Optional[str] = None
    rfid_tid: Optional[str] = None
    rfid_encoded_at: Optional[str] = None

    # Admin invoice-link override fields (update allowed only by admin link endpoint)
    billed_gross_weight_grams: Optional[float] = Field(None, ge=0)
    billed_net_weight_grams: Optional[float] = Field(None, ge=0)
    weight_link_reason: Optional[str] = None
    weight_linked_by: Optional[str] = None
    weight_linked_at: Optional[str] = None


class StockItemSummary(BaseModel):
    """Lightweight stock item for lists and lookups"""
    id: str
    tag_number: int
    item_name: str
    category: str
    purity: str
    gross_weight_grams: float
    net_weight_grams: float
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
    batch: Optional[Dict[str, Any]] = None


class StockBatchUpdate(BaseModel):
    """Receiving reconciliation details for a mixed supplier batch."""

    declared_gross_weight_grams: Optional[float] = Field(None, ge=0)
    expected_item_count: Optional[int] = Field(None, ge=1, le=500)
    discrepancy_reason: Optional[str] = Field(None, max_length=500)


class RfidScanRequest(BaseModel):
    epcs: List[str] = Field(..., min_length=1, max_length=500)
    expected_tag_numbers: List[int] = Field(default_factory=list)
    tid_by_epc: dict[str, str] = Field(default_factory=dict)


class RfidMissingItem(BaseModel):
    tag_number: int
    expected_epc: str


class RfidUnexpectedRead(BaseModel):
    epc: str
    decoded_tag_number: Optional[int] = None
    reason: str


class RfidInvalidRead(BaseModel):
    epc: str
    reason: str


class RfidScanResponse(BaseModel):
    present: List[StockItem]
    missing: List[RfidMissingItem]
    unexpected: List[RfidUnexpectedRead]
    invalid: List[RfidInvalidRead]
    duplicate_epcs: List[str]
    verification_tokens: dict[str, str] = Field(default_factory=dict)


class RfidVerifyRequest(BaseModel):
    rfid_epc: str
    verification_token: str = Field(..., min_length=32, max_length=200)
    rfid_tid: Optional[str] = None
    source: Optional[Literal["utouch2", "manual", "print_bridge"]] = "manual"


class PrintQueueRequest(BaseModel):
    tag_number: int
    copies: int = Field(1, ge=1, le=1)
    force_reprint: bool = False
    reason: Optional[str] = None
    profile: Optional[str] = Field(
        None,
        max_length=60,
        description="Label profile name to print with. Defaults to the active profile.",
    )


class BulkPrintQueueRequest(BaseModel):
    tag_numbers: List[int] = Field(..., min_length=1, max_length=500)


class BulkRfidVerifyItem(BaseModel):
    tag_number: int
    rfid_epc: str
    verification_token: str = Field(..., min_length=32, max_length=200)
    rfid_tid: str


class BulkRfidVerifyRequest(BaseModel):
    items: List[BulkRfidVerifyItem] = Field(..., min_length=1, max_length=500)
    source: Literal["utouch2", "manual"] = "utouch2"


class BulkLocationAssignRequest(BaseModel):
    location_name: str = Field(..., min_length=1, max_length=80)
    epcs: List[str] = Field(..., min_length=1, max_length=500)
    tid_by_epc: dict[str, str] = Field(default_factory=dict)


class PrintJobStatusUpdate(BaseModel):
    status: Literal["printed", "failed", "unknown"]
    error: Optional[str] = None


class TagNumberGenerateResponse(BaseModel):
    """Response from tag number generation"""
    tag_number: int
    id: str
    message: str
