"""
Gold Rate Management Models

Daily gold rate tracking for:
- Manual rate entry
- Rate locking for orders
- Historical rate lookup
- Future: Radhika API integration
"""

import uuid
from datetime import datetime
from typing import Optional, List
from pydantic import BaseModel, Field, validator
from app.utils.datetime_utils import get_ist_now, get_ist_now_isoformat
from app.utils.gold_rates import gold_21k_rate_rounded


class GoldRate(BaseModel):
    """Daily gold rate entry"""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))

    # Date for this rate
    rate_date: str  # YYYY-MM-DD format

    # Rates per gram for different purities
    rate_24k: float = Field(..., gt=0, le=100000, description="24K rate per gram")
    rate_24k_gst: Optional[float] = Field(None, gt=0, le=100000, description="24K GST rate per gram")
    rate_22k_gst: Optional[float] = Field(None, gt=0, le=100000, description="22K GST rate per gram")
    cash_10g: Optional[float] = Field(None, gt=0, le=1000000, description="Radhika cash rate per 10 grams")
    gst_10g: Optional[float] = Field(None, gt=0, le=1000000, description="Radhika GST rate per 10 grams")
    rate_22k: float = Field(..., gt=0, le=100000, description="22K rate per gram")
    rate_20k: Optional[float] = Field(None, description="20K rate per gram")
    rate_18k: Optional[float] = Field(None, description="18K rate per gram")
    rate_14k: Optional[float] = Field(None, description="14K rate per gram")

    # Silver rate (optional)
    silver_rate: Optional[float] = Field(None, gt=0, le=500000, description="Silver rate per kg (not gram)")

    # Source of rate
    source: str = "manual"  # "manual", "radhika_api", "imported"
    source_reference: Optional[str] = None  # API response ID or reference
    source_updated_at: Optional[str] = None

    # Market info
    market_name: Optional[str] = "Ahmedabad"  # Which market rate
    trend: Optional[str] = None  # "up", "down", "stable"
    change_from_yesterday: Optional[float] = None  # +/- amount

    # Notes
    notes: Optional[str] = Field(None, max_length=500)

    # Audit
    created_by: str
    created_by_name: Optional[str] = None
    created_at: str = Field(default_factory=get_ist_now_isoformat)
    updated_at: Optional[str] = None

    class Config:
        extra = "ignore"

    @validator('rate_date')
    def validate_rate_date(cls, v):
        try:
            datetime.strptime(v, '%Y-%m-%d')
        except ValueError:
            raise ValueError('Rate date must be in YYYY-MM-DD format')
        return v


class GoldRateCreate(BaseModel):
    """Gold rate creation model"""
    rate_date: Optional[str] = None  # Defaults to today

    rate_24k: float = Field(..., gt=0, le=100000)
    rate_24k_gst: Optional[float] = Field(None, gt=0, le=100000)
    rate_22k_gst: Optional[float] = Field(None, gt=0, le=100000)
    rate_22k: float = Field(..., gt=0, le=100000)
    rate_20k: Optional[float] = Field(None)
    rate_18k: Optional[float] = Field(None)
    rate_14k: Optional[float] = Field(None)
    silver_rate: Optional[float] = Field(None, gt=0, le=500000)

    market_name: Optional[str] = "Ahmedabad"
    notes: Optional[str] = None

    @validator('rate_date', pre=True, always=True)
    def set_rate_date(cls, v):
        if v is None:
            return get_ist_now().date().isoformat()
        return v

    @validator('rate_20k', 'rate_18k', 'rate_14k', 'silver_rate', pre=True)
    def convert_zero_to_none(cls, v):
        """Convert 0 to None for optional rates"""
        if v == 0 or v == 0.0:
            return None
        if v is not None and v < 0:
            raise ValueError('Rate cannot be negative')
        return v

    @validator('rate_22k')
    def validate_22k_rate(cls, v, values):
        """22K should be less than 24K"""
        if 'rate_24k' in values and v >= values['rate_24k']:
            raise ValueError('22K rate should be less than 24K rate')
        return v


class GoldRateUpdate(BaseModel):
    """Gold rate update model"""
    rate_24k: Optional[float] = Field(None, gt=0, le=100000)
    rate_24k_gst: Optional[float] = Field(None, gt=0, le=100000)
    rate_22k_gst: Optional[float] = Field(None, gt=0, le=100000)
    rate_22k: Optional[float] = Field(None, gt=0, le=100000)
    rate_20k: Optional[float] = Field(None)
    rate_18k: Optional[float] = Field(None)
    rate_14k: Optional[float] = Field(None)
    silver_rate: Optional[float] = Field(None, gt=0, le=500000)
    notes: Optional[str] = None

    @validator('rate_20k', 'rate_18k', 'rate_14k', 'silver_rate', pre=True)
    def convert_zero_to_none(cls, v):
        """Convert 0 to None for optional rates"""
        if v == 0 or v == 0.0:
            return None
        if v is not None and v < 0:
            raise ValueError('Rate cannot be negative')
        return v


class GoldRateHistory(BaseModel):
    """Gold rate history response"""
    rates: List[GoldRate]
    start_date: str
    end_date: str
    average_24k: float
    average_22k: float
    min_24k: float
    max_24k: float
    min_22k: float
    max_22k: float


class TodayRateResponse(BaseModel):
    """Today's rate response"""
    date: str
    rate_24k: float
    rate_24k_gst: Optional[float] = None
    rate_22k_gst: Optional[float] = None
    cash_10g: Optional[float] = None
    gst_10g: Optional[float] = None
    rate_22k: float
    rate_20k: Optional[float] = None
    rate_18k: Optional[float] = None
    rate_14k: Optional[float] = None
    silver_rate: Optional[float] = None
    market_name: str
    trend: Optional[str] = None
    change_from_yesterday: Optional[float] = None
    last_updated: str
    source: str
    source_updated_at: Optional[str] = None
    # Set when the response was computed from a rate profile rather than
    # the stored 24K/22K columns.
    profile: Optional[str] = None
    profile_plan: Optional[str] = None

    # Helper method to get rate by purity
    def get_rate(self, purity: str) -> float:
        """Get rate for a specific purity"""
        purity = purity.upper().replace(' ', '')
        if purity in ['24K', '24']:
            return self.rate_24k
        elif purity in ['22K', '22', '916']:
            return self.rate_22k
        elif purity in ['21K', '21', '875', '87.5']:
            return float(gold_21k_rate_rounded(self.rate_24k))
        elif purity in ['20K', '20', '833'] and self.rate_20k is not None:
            return self.rate_20k
        elif purity in ['18K', '18', '750'] and self.rate_18k:
            return self.rate_18k
        elif purity in ['14K', '14', '585'] and self.rate_14k:
            return self.rate_14k
        else:
            # Calculate based on 24K
            if purity in ['18K', '18', '750']:
                return self.rate_24k * 0.75
            elif purity in ['20K', '20', '833']:
                return round(self.rate_24k * 0.89, 2)
            elif purity in ['14K', '14', '585']:
                return self.rate_24k * 0.585
            else:
                return self.rate_22k  # Default to 22K


class RateLockInfo(BaseModel):
    """Information about a locked rate for an order"""
    locked_rate: float
    lock_date: str
    purity: str
    current_rate: float
    rate_difference: float  # Positive = customer saved, Negative = customer lost
    market_name: str
