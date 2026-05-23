"""HUID Entry Models"""

import re
import uuid
from typing import Optional, Literal
from pydantic import BaseModel, Field, validator
from app.utils.datetime_utils import get_ist_now_isoformat


class HUIDEntry(BaseModel):
    """HUID entry read model — returned by API responses"""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    huid: str
    weight_grams: float
    purity: Literal["916", "833", "750"]
    category: str
    centre: Optional[Literal["VAB", "SHREEJI", "OTHER"]] = None  # hallmarking centre
    issue_date: str                        # "YYYY-MM-DD"
    notes: Optional[str] = None
    created_at: str = Field(default_factory=lambda: get_ist_now_isoformat())
    created_by: Optional[str] = None
    created_by_name: Optional[str] = None
    updated_at: Optional[str] = None
    updated_by: Optional[str] = None
    deleted_at: Optional[str] = None
    deleted_by: Optional[str] = None

    class Config:
        extra = "ignore"


class HUIDEntryCreate(BaseModel):
    """HUID entry creation model — strict validation"""
    huid: str = Field(..., min_length=6, max_length=6)
    weight_grams: float = Field(..., gt=0)
    purity: Literal["916", "833", "750"]
    category: str = Field(..., min_length=1, max_length=100)
    centre: Optional[Literal["VAB", "SHREEJI", "OTHER"]] = None
    issue_date: str
    notes: Optional[str] = Field(None, max_length=500)

    @validator("huid")
    def huid_alphanumeric(cls, v):
        v = v.upper().strip()
        if not re.match(r'^[A-Z0-9]{6}$', v):
            raise ValueError("HUID must be exactly 6 alphanumeric characters (A-Z, 0-9)")
        return v

    @validator("weight_grams")
    def round_weight(cls, v):
        return round(v, 3)


class HUIDEntryUpdate(BaseModel):
    """HUID entry update model — all optional; huid is immutable after create"""
    weight_grams: Optional[float] = Field(None, gt=0)
    purity: Optional[Literal["916", "833", "750"]] = None
    category: Optional[str] = Field(None, min_length=1, max_length=100)
    centre: Optional[Literal["VAB", "SHREEJI", "OTHER"]] = None
    issue_date: Optional[str] = None
    notes: Optional[str] = Field(None, max_length=500)

    @validator("weight_grams")
    def round_weight(cls, v):
        return round(v, 3) if v is not None else v
