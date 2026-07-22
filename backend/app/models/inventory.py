"""
Inventory Models - Phase 17

Track gold stock and link to orders:
- Gold stock by purity (22K, 18K, etc.)
- Gold purchases (in)
- Gold allocations to orders (out)
- Real-time balance tracking

EXAMPLE INVENTORY:
┌──────────────────────────────────────────────┐
│  GOLD INVENTORY - Live Stock                 │
├──────────────────────────────────────────────┤
│  24K: 500g  | 22K: 2,400g | 20K: 300g       │
│  18K: 1,800g| 14K: 150g                     │
├──────────────────────────────────────────────┤
│  Total Value: ₹1,85,00,000                   │
└──────────────────────────────────────────────┘
"""

import uuid
from datetime import datetime
from enum import Enum
from typing import Optional
from pydantic import BaseModel, Field
from app.utils.datetime_utils import get_ist_now_isoformat


class TransactionType(str, Enum):
    """Inventory transaction types"""
    PURCHASE = "purchase"  # Buying gold
    ORDER_ALLOCATION = "order_allocation"  # Allocating to order
    ORDER_RETURN = "order_return"  # Order cancelled, gold returned
    ADJUSTMENT = "adjustment"  # Manual adjustment
    WASTAGE = "wastage"  # Production wastage
    SALE = "sale"  # Direct gold sale


class GoldInventoryBalance(BaseModel):
    """
    Current gold stock balance by purity

    Maintained as aggregate view, updated via transactions
    """
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    purity: str  # "24K", "22K", "20K", "18K", "14K"

    # Stock tracking
    current_stock_grams: float = Field(default=0, ge=0)
    allocated_stock_grams: float = Field(default=0, ge=0)  # Reserved for orders
    available_stock_grams: float = Field(default=0, ge=0)  # current - allocated

    # Current market value (updated daily from gold rates)
    current_rate_per_gram: float = Field(default=0, ge=0)
    total_value: float = Field(default=0, ge=0)

    # Metadata
    last_updated: str = Field(default_factory=get_ist_now_isoformat)

    class Config:
        extra = "ignore"


class InventoryTransaction(BaseModel):
    """
    Individual inventory transaction (audit trail)

    Every gold movement is recorded:
    - Purchase from supplier
    - Allocation to order
    - Return from cancelled order
    - Manual adjustments
    """
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))

    # Transaction details
    transaction_type: TransactionType
    purity: str  # "24K", "22K", etc.
    quantity_grams: float = Field(..., description="Positive for IN, Negative for OUT")

    # Rate at transaction time
    rate_per_gram: float = Field(..., gt=0)
    transaction_value: float = Field(..., ge=0)

    # References
    order_id: Optional[str] = None
    order_number: Optional[str] = None
    supplier_id: Optional[str] = None
    supplier_name: Optional[str] = None
    reference_number: Optional[str] = None  # Invoice, voucher number
    reversal_of_transaction_id: Optional[str] = None

    # Metadata
    notes: Optional[str] = Field(None, max_length=500)
    created_by_id: str
    created_by_name: str
    created_at: str = Field(default_factory=get_ist_now_isoformat)

    # Balance after transaction (snapshot)
    balance_after_grams: float = Field(default=0, ge=0)

    class Config:
        extra = "ignore"


class CreateInventoryTransactionRequest(BaseModel):
    """Request to create inventory transaction"""
    transaction_type: TransactionType
    purity: str
    quantity_grams: float = Field(..., description="Positive for IN, Negative for OUT")
    rate_per_gram: float = Field(..., gt=0)

    # Optional references
    order_id: Optional[str] = None
    order_number: Optional[str] = None
    supplier_id: Optional[str] = None
    supplier_name: Optional[str] = None
    reference_number: Optional[str] = None
    notes: Optional[str] = None

    class Config:
        extra = "ignore"


class InventoryBalanceSnapshot(BaseModel):
    """Snapshot of all purity balances"""
    balances: list[GoldInventoryBalance]
    total_stock_grams: float
    total_allocated_grams: float
    total_available_grams: float
    total_value: float
    last_updated: str

    class Config:
        extra = "ignore"
