"""
Order Management Models

Complete order lifecycle management for jewellery orders:
- MULTI-ITEM ORDERS (different purities, weights, rates per item)
- Order booking with rate locking
- Payment tracking (Jama Chitti)
- Design change logging
- Karigar assignment
- Delivery tracking

EXAMPLE ORDER (Single voucher with multiple items):
┌─────────────────────────────────────────────────────────────────┐
│  Order #NJ-2025-0047 - રમેશભાઈ પટેલ (Wedding Order)            │
├─────────────────────────────────────────────────────────────────┤
│  Item 1: 40 gram 20K Half-Set (Necklace + Earrings)            │
│          Rate: ₹6,800/gm | Making: ₹500/gm | Total: ₹2,92,000  │
│                                                                 │
│  Item 2: 10 gram Ring Set (5 rings, different sizes)           │
│          22K | Rate: ₹7,200/gm | Making: ₹400/gm               │
│          Stones: Ruby + CZ (₹15,000)                           │
│          Total: ₹91,000                                         │
│                                                                 │
│  Item 3: 12 gram Zumar Tops in 22K                              │
│          Rate: ₹7,200/gm | Making: ₹600/gm | Total: ₹93,600    │
│                                                                 │
│  Item 4: 8 gram 18K Diamond Pendant                             │
│          Rate: ₹5,400/gm | Diamond: ₹45,000                    │
│          Making: Fixed ₹8,000 | Total: ₹96,200                 │
├─────────────────────────────────────────────────────────────────┤
│  TOTAL: 70 grams | ₹5,72,800                                   │
│  Discount: 5% (₹28,640)                                        │
│  GRAND TOTAL: ₹5,44,160                                        │
│  Advance Paid: ₹1,00,000 | Balance: ₹4,44,160                  │
│  Delivery: 15 June 2025 (5 months)                             │
└─────────────────────────────────────────────────────────────────┘
"""

import uuid
from datetime import datetime, date
from enum import Enum
from typing import List, Optional
from pydantic import BaseModel, Field, validator, root_validator
from app.utils.datetime_utils import get_ist_now_isoformat


# ============== ENUMS ==============

class OrderStatus(str, Enum):
    """Order status enumeration"""
    BOOKED = "booked"           # Order placed, rate locked
    IN_PROGRESS = "in_progress"  # Production started
    READY = "ready"             # Jewellery complete, awaiting delivery
    DELIVERED = "delivered"      # Customer collected
    ON_HOLD = "on_hold"         # Customer requested pause
    CANCELLED = "cancelled"      # Order cancelled
    DISPUTE = "dispute"          # Payment/design dispute


class ItemType(str, Enum):
    """Jewellery item types"""
    NECKLACE = "necklace"
    NECKLACE_SET = "necklace_set"
    HALF_SET = "half_set"
    FULL_SET = "full_set"
    RING = "ring"
    BANGLES = "bangles"
    CHAIN = "chain"
    PENDANT = "pendant"
    EARRINGS = "earrings"
    TOPS = "tops"  # Zumar/Ear tops
    BRACELET = "bracelet"
    MANGALSUTRA = "mangalsutra"
    PAYAL = "payal"  # Anklet
    NOSE_RING = "nose_ring"
    MAANG_TIKKA = "maang_tikka"
    HAAR = "haar"  # Heavy necklace
    RANI_HAAR = "rani_haar"
    CUSTOM = "custom"
    OTHER = "other"


class PaymentMethod(str, Enum):
    """Payment methods"""
    CASH = "cash"
    UPI = "upi"
    BANK_TRANSFER = "bank"
    CHEQUE = "cheque"
    GOLD = "gold"  # Payment in old gold
    RTGS = "rtgs"
    NEFT = "neft"


class ChangeType(str, Enum):
    """Order change types"""
    DESIGN = "design"
    WEIGHT = "weight"
    PURITY = "purity"
    ITEM_ADDED = "item_added"
    ITEM_REMOVED = "item_removed"
    ITEM_MODIFIED = "item_modified"
    DELIVERY_DATE = "delivery_date"
    AMOUNT = "amount"
    DISCOUNT = "discount"
    OTHER = "other"


class ItemStatus(str, Enum):
    """Individual item status"""
    PENDING = "pending"
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"
    QUALITY_CHECK = "quality_check"
    READY = "ready"


class ReminderType(str, Enum):
    """Reminder types"""
    START_PRODUCTION = "start_production"
    PRODUCTION_FOLLOWUP = "production_followup"
    ORDER_READY_CHECK = "order_ready_check"
    DELIVERY_TOMORROW = "delivery_tomorrow"
    DELIVERY_TODAY = "delivery_today"
    PAYMENT_DUE = "payment_due"
    PAYMENT_OVERDUE = "payment_overdue"
    LOW_ADVANCE_WARNING = "low_advance_warning"
    CUSTOM = "custom"


# ============== HELPER FUNCTIONS ==============

def normalize_purity(v: str) -> str:
    """Normalize purity to standard format"""
    v_upper = v.upper().replace(' ', '').replace('KT', 'K').replace('KARAT', 'K')
    purity_map = {
        '24': '24K', '24K': '24K', '999': '24K',
        '22': '22K', '22K': '22K', '916': '22K',
        '21': '21K', '21K': '21K',
        '20': '20K', '20K': '20K', '833': '20K',
        '18': '18K', '18K': '18K', '750': '18K',
        '14': '14K', '14K': '14K', '585': '14K',
    }
    return purity_map.get(v_upper, v_upper)


def clean_phone_number(v: str) -> str:
    """Clean phone number to 10 digits"""
    if v:
        cleaned = ''.join(filter(str.isdigit, str(v)))
        if len(cleaned) == 12 and cleaned.startswith('91'):
            cleaned = cleaned[2:]
        return cleaned
    return v


# ============== ORDER ITEM MODEL ==============

class OrderItem(BaseModel):
    """
    Individual item in an order.
    One order can have multiple items with different specifications.

    Each item tracks:
    - Type, description, purity, weight
    - Individual gold rate (locked at order time)
    - Making charges (per gram or fixed)
    - Stone/diamond charges
    - Hallmark & other charges
    - Design images specific to this item
    - Production status and karigar assignment
    """
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))

    # ========== ITEM DETAILS ==========
    item_type: ItemType = ItemType.CUSTOM
    item_type_custom: Optional[str] = None
    description: str = Field(..., min_length=1, max_length=500)
    description_english: Optional[str] = Field(None, max_length=500)

    # ========== SPECIFICATIONS ==========
    purity: str = Field(..., description="22K, 18K, 20K, 24K, 14K")
    estimated_weight_grams: float = Field(..., gt=0, le=5000)
    actual_weight_grams: Optional[float] = Field(None, gt=0, le=5000)
    
    # ✨ CUSTOM FEATURE: Billable weight for making charges (auto-calculated)
    # Example: 5.25g → billable_making_weight = 5.5g
    billable_making_weight: Optional[float] = Field(None, gt=0, le=5000)

    # Size/Variant (for rings, bangles, etc.)
    size: Optional[str] = Field(None, max_length=50)  # "16", "2.6", "L"
    quantity: int = Field(default=1, ge=1, le=100)  # Bangles set, multiple rings

    # ========== STONE/DIAMOND DETAILS ==========
    has_stones: bool = False
    stone_type: Optional[str] = None  # "Diamond", "Ruby", "Emerald", "CZ"
    stone_color: Optional[str] = None
    stone_weight_carats: Optional[float] = None
    stone_count: Optional[int] = None
    stone_details: Optional[str] = Field(None, max_length=500)  # Additional notes

    # ========== RATE & PRICING ==========
    locked_gold_rate: float = Field(..., gt=0, le=100000)
    rate_lock_date: str = Field(default_factory=get_ist_now_isoformat)

    # Gold value = weight × rate
    gold_value: float = Field(default=0, ge=0, le=100_000_000)

    # Making charges
    making_charge_type: str = "per_gram"  # "per_gram" or "fixed"
    making_rate_per_gram: Optional[float] = Field(None, ge=0, le=10000)
    making_charges_fixed: Optional[float] = Field(None, ge=0, le=1_000_000)
    making_charges: float = Field(default=0, ge=0, le=10_000_000)

    # Other charges
    stone_charges: float = Field(default=0, ge=0, le=10_000_000)
    hallmark_charges: float = Field(default=0, ge=0, le=50000)
    other_charges: float = Field(default=0, ge=0, le=10_000_000)
    other_charges_description: Optional[str] = None

    # ========== ITEM TOTAL ==========
    item_total: float = Field(default=0, ge=0, le=100_000_000)

    # ========== DESIGN (Item-specific) ==========
    design_images: List[str] = Field(default_factory=list)
    design_notes: Optional[str] = Field(None, max_length=1000)

    # ========== PRODUCTION STATUS ==========
    item_status: ItemStatus = ItemStatus.PENDING
    assigned_karigar_id: Optional[str] = None
    assigned_karigar_name: Optional[str] = None
    production_started_at: Optional[str] = None
    production_completed_at: Optional[str] = None
    karigar_notes: Optional[str] = None

    class Config:
        extra = "ignore"

    @validator('purity')
    def validate_purity(cls, v):
        return normalize_purity(v)

    @root_validator(skip_on_failure=True)
    def calculate_item_total(cls, values):
        """
        🔒 P1 FIX: Calculate totals using Decimal precision + custom making weight
        
        FEATURES:
        1. Uses Decimal for all money calculations (no float errors)
        2. Auto-calculates billable_making_weight based on custom rounding rules
        3. Gold value uses actual weight, making uses billable weight
        """
        from decimal import Decimal
        from app.utils.money_utils import calculate_order_totals, to_decimal
        
        weight = values.get('estimated_weight_grams', 0)
        rate = values.get('locked_gold_rate', 0)
        quantity = values.get('quantity', 1)
        
        # Calculate totals using Decimal precision
        totals = calculate_order_totals(
            weight_grams=weight,
            gold_rate_per_gram=rate,
            making_rate_per_gram=values.get('making_rate_per_gram', 0) or 0,
            making_charges_fixed=values.get('making_charges_fixed', 0) or 0,
            stone_charges=values.get('stone_charges', 0) or 0,
            hallmark_charges=values.get('hallmark_charges', 0) or 0,
            other_charges=values.get('other_charges', 0) or 0
        )
        
        # Store billable weight (for transparency)
        values['billable_making_weight'] = float(totals['billable_making_weight'])
        
        # Apply quantity multiplier — Issue 4: re-quantize after multiplying so
        # qty can never reintroduce float dust (e.g. 42475.00 * 3 stored wobbly)
        from app.utils.money_utils import money_round
        qty = to_decimal(quantity)
        values['gold_value'] = float(money_round(totals['gold_value'] * qty))
        values['making_charges'] = float(money_round(totals['making_charges'] * qty))
        values['stone_charges'] = float(money_round(totals['stone_charges'] * qty))
        values['hallmark_charges'] = float(money_round(totals['hallmark_charges'] * qty))
        values['other_charges'] = float(money_round(totals['other_charges'] * qty))
        values['item_total'] = float(money_round(totals['total'] * qty))

        return values


class OrderItemCreate(BaseModel):
    """Order item creation model"""
    item_type: ItemType = ItemType.CUSTOM
    item_type_custom: Optional[str] = None
    description: str = Field(..., min_length=1, max_length=500)
    description_english: Optional[str] = None

    purity: str
    estimated_weight_grams: float = Field(..., gt=0, le=5000)
    size: Optional[str] = None
    quantity: int = Field(default=1, ge=1, le=100)

    # Stones
    has_stones: bool = False
    stone_type: Optional[str] = None
    stone_color: Optional[str] = None
    stone_weight_carats: Optional[float] = None
    stone_count: Optional[int] = None
    stone_details: Optional[str] = None

    # Rate (if not provided, will use today's rate for this purity)
    locked_gold_rate: Optional[float] = None

    # Charges
    making_charge_type: str = "per_gram"
    making_rate_per_gram: Optional[float] = None
    making_charges_fixed: Optional[float] = None
    stone_charges: float = Field(default=0, ge=0)
    hallmark_charges: float = Field(default=0, ge=0)
    other_charges: float = Field(default=0, ge=0)
    other_charges_description: Optional[str] = None

    # Design
    design_images: List[str] = Field(default_factory=list)
    design_notes: Optional[str] = None

    @validator('purity')
    def validate_purity(cls, v):
        return normalize_purity(v)


class OrderItemUpdate(BaseModel):
    """Order item update model"""
    item_type: Optional[ItemType] = None
    item_type_custom: Optional[str] = None
    description: Optional[str] = None
    description_english: Optional[str] = None

    purity: Optional[str] = None
    estimated_weight_grams: Optional[float] = None
    actual_weight_grams: Optional[float] = None
    size: Optional[str] = None
    quantity: Optional[int] = None

    has_stones: Optional[bool] = None
    stone_type: Optional[str] = None
    stone_color: Optional[str] = None
    stone_details: Optional[str] = None

    making_charge_type: Optional[str] = None
    making_rate_per_gram: Optional[float] = None
    making_charges_fixed: Optional[float] = None
    stone_charges: Optional[float] = None
    hallmark_charges: Optional[float] = None
    other_charges: Optional[float] = None
    other_charges_description: Optional[str] = None

    design_images: Optional[List[str]] = None
    design_notes: Optional[str] = None

    item_status: Optional[ItemStatus] = None
    assigned_karigar_id: Optional[str] = None
    karigar_notes: Optional[str] = None


# ============== MAIN ORDER MODEL ==============

class Order(BaseModel):
    """
    Complete order model - Contains MULTIPLE OrderItems.

    This is the main order "voucher" that a customer books.
    Can contain 1-50 individual jewellery items, each with
    different specifications, purities, and pricing.
    """
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    order_number: str = Field(..., description="NJ-2025-0001")

    # ========== CUSTOMER INFO ==========
    customer_id: Optional[str] = None
    customer_name: str = Field(..., min_length=1, max_length=200)
    customer_phone: str = Field(..., min_length=10, max_length=15)
    customer_address: Optional[str] = Field(None, max_length=500)
    customer_whatsapp: Optional[str] = Field(None, max_length=15)

    # ========== ORDER CONTEXT ==========
    occasion: Optional[str] = Field(None, max_length=100)  # Wedding, Engagement
    order_notes: Optional[str] = Field(None, max_length=2000)
    special_instructions: Optional[str] = Field(None, max_length=1000)
    reference_images: List[str] = Field(default_factory=list)

    # ========== ITEMS (1-50) ==========
    items: List[OrderItem] = Field(..., min_items=1, max_items=50)

    # ========== AGGREGATED TOTALS ==========
    total_items_count: int = Field(default=0, ge=0)
    total_weight_grams: float = Field(default=0, ge=0)
    total_gold_value: float = Field(default=0, ge=0)
    total_making_charges: float = Field(default=0, ge=0)
    total_stone_charges: float = Field(default=0, ge=0)
    total_hallmark_charges: float = Field(default=0, ge=0)
    total_other_charges: float = Field(default=0, ge=0)

    # ========== DISCOUNTS ==========
    discount_percent: Optional[float] = Field(None, ge=0, le=100)
    discount_amount: float = Field(default=0, ge=0, le=100_000_000)
    discount_reason: Optional[str] = None

    # ========== FINAL AMOUNTS ==========
    subtotal: float = Field(default=0, ge=0, le=100_000_000)
    grand_total: float = Field(default=0, ge=0, le=100_000_000)

    # ========== PAYMENT TRACKING ==========
    total_paid: float = Field(default=0.0, ge=0)
    balance_remaining: float = Field(default=0.0, ge=0)
    payment_percentage: float = Field(default=0.0, ge=0, le=100)
    payment_count: int = Field(default=0, ge=0)

    # ========== TIMELINE ==========
    order_date: str = Field(default_factory=get_ist_now_isoformat)
    expected_delivery_date: str
    promised_delivery_date: Optional[str] = None
    actual_delivery_date: Optional[str] = None

    # ========== STATUS ==========
    status: OrderStatus = OrderStatus.BOOKED
    status_history: List[dict] = Field(default_factory=list)

    # ========== PRODUCTION ==========
    production_started_at: Optional[str] = None
    production_completed_at: Optional[str] = None
    all_items_ready: bool = False
    quality_check_passed: Optional[bool] = None
    quality_check_notes: Optional[str] = None

    # ========== DELIVERY ==========
    delivery_scheduled_time: Optional[str] = None
    delivery_confirmed_at: Optional[str] = None
    delivery_confirmed_by: Optional[str] = None
    delivery_signature_image: Optional[str] = None
    delivery_photos: List[str] = Field(default_factory=list)
    delivery_notes: Optional[str] = None
    final_weight_verification: Optional[dict] = None  # {item_id: {estimated: X, actual: Y}}
    customer_feedback: Optional[str] = None
    customer_rating: Optional[int] = None  # 1-5 stars

    # ========== SOURCE & AI ==========
    source: str = "manual"  # manual, voice, scan, whatsapp
    voice_recordings: List[str] = Field(default_factory=list)
    scanned_order_image: Optional[str] = None
    ai_extracted_data: Optional[dict] = None

    # ========== REMINDERS ==========
    reminder_settings: dict = Field(default_factory=lambda: {
        "production_reminder_days": 30,
        "ready_check_days": 7,
        "delivery_reminder_enabled": True,
        "payment_reminder_enabled": True,
        "low_advance_threshold": 30  # Warn if less than 30% paid
    })
    last_reminder_sent: Optional[str] = None
    next_reminder_date: Optional[str] = None

    # ========== AUDIT ==========
    created_by: str
    created_by_name: Optional[str] = None
    created_at: str = Field(default_factory=get_ist_now_isoformat)
    updated_at: Optional[str] = None
    updated_by: Optional[str] = None

    # Soft delete
    deleted_at: Optional[str] = None
    deleted_by: Optional[str] = None
    cancellation_reason: Optional[str] = None

    # 🔒 LOW FIX: Optimistic locking version field
    # Incremented on every update to detect concurrent modifications
    version: int = Field(default=1, ge=1)

    # Multi-firm support: "NJ" (default) or "IE1". Missing = treated as "NJ".
    firm_id: Optional[str] = "NJ"

    class Config:
        extra = "ignore"

    @validator('customer_phone', 'customer_whatsapp', pre=True)
    def clean_phone(cls, v):
        return clean_phone_number(v)

    @root_validator(skip_on_failure=True)
    def calculate_order_totals(cls, values):
        """Calculate all totals from items"""
        items = values.get('items', [])
        if items:
            # Count and weight
            values['total_items_count'] = len(items)
            values['total_weight_grams'] = round(
                sum(item.estimated_weight_grams * item.quantity for item in items), 3
            )

            # Individual totals
            values['total_gold_value'] = round(sum(item.gold_value for item in items), 2)
            values['total_making_charges'] = round(sum(item.making_charges for item in items), 2)
            values['total_stone_charges'] = round(sum(item.stone_charges for item in items), 2)
            values['total_hallmark_charges'] = round(sum(item.hallmark_charges for item in items), 2)
            values['total_other_charges'] = round(sum(item.other_charges for item in items), 2)

            # Subtotal (sum of all item totals)
            subtotal = sum(item.item_total for item in items)
            values['subtotal'] = round(subtotal, 2)

            # Discount
            discount_amount = values.get('discount_amount', 0) or 0
            discount_percent = values.get('discount_percent')

            # 🔒 P0 FIX: Prevent double discount definition
            if discount_percent and discount_amount > 0:
                raise ValueError("Cannot provide both discount amount and percentage. Please choose one.")

            if discount_percent:
                discount = subtotal * discount_percent / 100
                values['discount_amount'] = round(discount, 2)
            else:
                discount = discount_amount

            # 🔒 P1 FIX: Validation - discount <= subtotal
            if discount > subtotal:
                 raise ValueError(f"Discount ({discount}) cannot exceed subtotal ({subtotal})")

            # Grand total
            grand_total = subtotal - discount
            values['grand_total'] = round(grand_total, 2)

            # Balance
            total_paid = values.get('total_paid', 0) or 0
            values['balance_remaining'] = round(grand_total - total_paid, 2)

            # Payment percentage
            if grand_total > 0:
                values['payment_percentage'] = round((total_paid / grand_total) * 100, 2)

            # Check if all items ready
            values['all_items_ready'] = all(
                item.item_status in [ItemStatus.COMPLETED, ItemStatus.READY]
                for item in items
            )

        return values


class OrderCreate(BaseModel):
    """Order creation model"""
    # Customer
    customer_id: Optional[str] = None
    customer_name: str = Field(..., min_length=1, max_length=200)
    customer_phone: str = Field(..., min_length=10, max_length=15)
    customer_address: Optional[str] = Field(None, max_length=500)
    customer_whatsapp: Optional[str] = None
    create_customer_record: bool = False

    # Context
    occasion: Optional[str] = None
    order_notes: Optional[str] = None
    special_instructions: Optional[str] = None
    reference_images: List[str] = Field(default_factory=list)

    # Items (1-50)
    items: List[OrderItemCreate] = Field(..., min_items=1, max_items=50)

    # Discount
    discount_percent: Optional[float] = Field(None, ge=0, le=100)
    discount_amount: Optional[float] = Field(None, ge=0, le=100_000_000)
    discount_reason: Optional[str] = None

    # Advance payment
    advance_amount: Optional[float] = Field(None, ge=0, le=100_000_000)
    advance_payment_method: PaymentMethod = PaymentMethod.CASH
    advance_notes: Optional[str] = None

    # Timeline
    expected_delivery_date: str

    # Source
    source: str = "manual"
    voice_recordings: List[str] = Field(default_factory=list)
    scanned_order_image: Optional[str] = None

    # Multi-firm support: "NJ" (default) or "IE1". Missing = treated as "NJ".
    firm_id: Optional[str] = "NJ"

    @validator('customer_phone', 'customer_whatsapp', pre=True)
    def clean_phone(cls, v):
        return clean_phone_number(v)

    @validator('expected_delivery_date')
    def validate_delivery_date(cls, v):
        try:
            if 'T' in v:
                delivery_date = datetime.fromisoformat(v.replace('Z', '+00:00')).date()
            else:
                delivery_date = datetime.strptime(v, '%Y-%m-%d').date()
            if delivery_date < date.today():
                raise ValueError('Expected delivery date cannot be in the past')
        except ValueError as e:
            if 'past' in str(e):
                raise
            raise ValueError('Invalid date format. Use YYYY-MM-DD')
        return v


class OrderUpdate(BaseModel):
    """Order update model (partial)"""
    customer_name: Optional[str] = None
    customer_phone: Optional[str] = None
    customer_address: Optional[str] = None
    customer_whatsapp: Optional[str] = None

    occasion: Optional[str] = None
    order_notes: Optional[str] = None
    special_instructions: Optional[str] = None
    reference_images: Optional[List[str]] = None

    discount_percent: Optional[float] = None
    discount_amount: Optional[float] = None
    discount_reason: Optional[str] = None

    expected_delivery_date: Optional[str] = None
    promised_delivery_date: Optional[str] = None

    status: Optional[OrderStatus] = None
    status_notes: Optional[str] = None

    quality_check_passed: Optional[bool] = None
    quality_check_notes: Optional[str] = None

    reminder_settings: Optional[dict] = None

    # 🔒 LOW FIX: Version for optimistic locking
    # Client must send current version; update fails if version mismatch
    version: Optional[int] = None


# ============== ORDER PAYMENT (JAMA CHITTI) ==============

class OrderPayment(BaseModel):
    """
    Order payment record (Jama Chitti / જમા ચીઠ્ઠી)

    Each payment against an order generates:
    1. A payment record in the database
    2. A professional PDF receipt (Jama Chitti)
    3. Updated order balance
    """
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    order_id: str
    order_number: str

    # Customer info (denormalized)
    customer_name: str
    customer_phone: str

    # Payment details
    payment_date: str = Field(default_factory=lambda: date.today().isoformat())
    amount: float = Field(..., gt=0, le=100_000_000)
    payment_method: PaymentMethod = PaymentMethod.CASH

    # Receipt
    receipt_number: str  # JC-2025-0001
    receipt_image: Optional[str] = None

    # Running totals (at time of payment)
    order_total: float  # Grand total of order
    previous_paid: float  # Amount paid before this payment
    total_paid_after: float  # Total paid after this payment
    balance_after: float  # Remaining balance

    # Notes
    notes: Optional[str] = Field(None, max_length=500)

    # Gold payment (if paying with old gold)
    is_gold_payment: bool = False
    gold_weight_grams: Optional[float] = None
    gold_purity: Optional[str] = None
    gold_rate_used: Optional[float] = None
    gold_value: Optional[float] = None  # Calculated value of gold

    # Audit
    received_by: str
    received_by_name: Optional[str] = None
    idempotency_key: Optional[str] = Field(None, max_length=255)
    created_at: str = Field(default_factory=get_ist_now_isoformat)

    # PDF
    pdf_generated: bool = False
    pdf_url: Optional[str] = None
    pdf_generated_at: Optional[str] = None

    class Config:
        extra = "ignore"


class OrderPaymentCreate(BaseModel):
    """Order payment creation model - order_id comes from URL path parameter"""
    amount: float = Field(..., gt=0, le=100_000_000)
    payment_date: Optional[str] = None
    payment_method: PaymentMethod = PaymentMethod.CASH
    notes: Optional[str] = None

    # Gold payment
    is_gold_payment: bool = False
    gold_weight_grams: Optional[float] = None
    gold_purity: Optional[str] = None
    gold_rate_used: Optional[float] = None

    # SECURITY: Idempotency key to prevent duplicate payments on network retries
    # If provided, a payment with the same key for the same order will be returned instead of creating a duplicate
    idempotency_key: Optional[str] = Field(None, max_length=255)

    @validator('payment_date', pre=True, always=True)
    def set_payment_date(cls, v):
        return v or date.today().isoformat()


# ============== ORDER CHANGE LOG ==============

class OrderChange(BaseModel):
    """
    Order change/modification record.

    Tracks ALL changes to orders:
    - Design changes
    - Weight modifications
    - Item additions/removals
    - Delivery date changes
    - Amount adjustments
    """
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    order_id: str
    order_number: str

    change_date: str = Field(default_factory=get_ist_now_isoformat)
    change_type: ChangeType

    # What changed
    item_id: Optional[str] = None  # If change is to specific item
    field_name: str
    old_value: Optional[str] = None
    new_value: str

    # Context
    reason: Optional[str] = Field(None, max_length=500)
    requested_by: str = "customer"  # customer, shop

    # Supporting docs
    images: List[str] = Field(default_factory=list)
    voice_note: Optional[str] = None

    # Audit
    created_by: str
    created_by_name: Optional[str] = None
    created_at: str = Field(default_factory=get_ist_now_isoformat)

    class Config:
        extra = "ignore"


class OrderChangeCreate(BaseModel):
    """Order change creation model"""
    order_id: str
    change_type: ChangeType
    item_id: Optional[str] = None
    field_name: str
    old_value: Optional[str] = None
    new_value: str
    reason: Optional[str] = None
    requested_by: str = "customer"
    images: List[str] = Field(default_factory=list)
    voice_note: Optional[str] = None


# ============== ORDER REMINDER ==============

class OrderReminder(BaseModel):
    """Order reminder for notifications"""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    order_id: str
    order_number: str
    customer_name: str
    customer_phone: Optional[str] = None

    reminder_type: ReminderType
    reminder_date: str
    target: str = "shop"  # shop, customer, karigar
    target_phone: Optional[str] = None

    message: str
    message_gujarati: Optional[str] = None

    status: str = "pending"  # pending, sent, failed, acknowledged
    channel: str = "whatsapp"  # whatsapp, push, sms

    sent_at: Optional[str] = None
    acknowledged_at: Optional[str] = None
    retry_count: int = 0
    last_error: Optional[str] = None

    created_at: str = Field(default_factory=get_ist_now_isoformat)

    class Config:
        extra = "ignore"


# ============== DASHBOARD MODELS ==============

class OrderSummary(BaseModel):
    """Order dashboard summary"""
    # Status counts
    total_orders: int = 0
    booked: int = 0
    in_progress: int = 0
    ready: int = 0
    delivered: int = 0
    on_hold: int = 0
    cancelled: int = 0

    # Active orders (booked + in_progress + ready)
    active_orders_count: int = 0
    active_orders_value: float = 0.0

    # Financial totals
    total_order_value: float = 0.0
    total_collected: float = 0.0
    total_pending: float = 0.0
    pending_collections: float = 0.0  # Same as total_pending

    # Due counts
    due_this_week: int = 0
    due_this_month: int = 0
    overdue: int = 0
    overdue_count: int = 0  # Same as overdue
    low_advance_orders: int = 0

    # Inventory metrics
    inventory_weight: float = 0.0
    inventory_22k: float = 0.0
    inventory_18k: float = 0.0
    inventory_24k: float = 0.0
    inventory_20k: float = 0.0

    # Production metrics
    production_percentage: float = 0.0  # Percentage of orders on schedule


class OrderDueItem(BaseModel):
    """Order due item for dashboard list"""
    id: str
    order_number: str
    customer_name: str
    customer_phone: str
    items_summary: str  # "3 items: Half-set, Ring, Tops"
    total_weight: float
    grand_total: float
    balance_remaining: float
    payment_percentage: float
    expected_delivery_date: str
    days_until_delivery: int
    status: str
    is_overdue: bool
    is_low_advance: bool
    urgent_level: str  # "critical", "warning", "normal"
