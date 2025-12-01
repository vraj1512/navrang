"""Supplier Models"""

import uuid
from datetime import datetime, timezone
from typing import Optional
from pydantic import BaseModel, Field, validator


class Supplier(BaseModel):
    """Supplier model"""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    contact: Optional[str] = None
    default_wastage: Optional[dict] = Field(default_factory=dict)
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    deleted_at: Optional[str] = None


class SupplierCreate(BaseModel):
    """Supplier creation model"""
    name: str = Field(..., min_length=1, max_length=200)
    contact: Optional[str] = Field(None, max_length=20)
    default_wastage: Optional[dict] = Field(default_factory=dict)

    @validator('name')
    def validate_name(cls, v):
        if not v or not v.strip():
            raise ValueError('Supplier name cannot be empty or whitespace only')
        return v.strip()

    @validator('default_wastage')
    def validate_default_wastage(cls, v):
        if not v:
            return {}
        normalized = {}
        for purity, wastage in v.items():
            try:
                purity_val = float(purity)
                wastage_val = float(wastage)
                if purity_val < 0 or purity_val > 999:
                    raise ValueError(f'Purity {purity} must be between 0 and 999')
                if wastage_val < 0 or wastage_val > 50:
                    raise ValueError(f'Wastage {wastage} must be between 0 and 50')
                normalized_purity = str(purity_val / 10 if purity_val > 100 else purity_val)
                normalized[normalized_purity] = wastage_val
            except (ValueError, TypeError):
                raise ValueError(f'Invalid wastage setting: {purity}={wastage}')
        return normalized
