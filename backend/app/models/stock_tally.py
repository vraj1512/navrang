"""Persistent RFID stock tally request and response models."""

from typing import List, Literal, Optional

from pydantic import BaseModel, Field, field_validator


TallyLocationScope = Literal["showroom", "vault", "karigar", "other", "all"]
TallyCreateLocationScope = TallyLocationScope
TallyStatus = Literal["active", "completed"]


class StockTallyCreateRequest(BaseModel):
    name: str = Field("Stock Tally", min_length=1, max_length=120)
    location_scope: TallyCreateLocationScope = "showroom"
    idempotency_key: str = Field(..., min_length=8, max_length=120)
    notes: Optional[str] = Field(None, max_length=500)
    categories: Optional[List[str]] = Field(None, max_length=30)

    @field_validator("categories", mode="before")
    @classmethod
    def _normalize_categories(cls, value):
        if not isinstance(value, list):
            return value
        normalized = []
        seen = set()
        for entry in value:
            if not isinstance(entry, str):
                normalized.append(entry)
                continue
            entry = entry.strip()
            if not entry:
                continue
            if len(entry) > 80:
                raise ValueError("Category names must be at most 80 characters")
            key = entry.casefold()
            if key not in seen:
                seen.add(key)
                normalized.append(entry)
        return normalized or None


class StockTallyScanBatchRequest(BaseModel):
    batch_id: str = Field(..., min_length=8, max_length=120)
    epcs: List[str] = Field(..., min_length=1, max_length=500)
    tid_by_epc: dict[str, str] = Field(default_factory=dict)
    tids_by_epc: dict[str, List[str]] = Field(default_factory=dict)


class TallyExpectedItem(BaseModel):
    tag_number: int
    expected_epc: str
    item_name: str
    category: str
    metal: str = "Unknown"
    purity: str
    location: str
    status: str
    shelf: Optional[str] = None
    huid: Optional[str] = None
    image_urls: List[str] = Field(default_factory=list)
    thumbnail_url: Optional[str] = None
    rfid_encoded: bool = False


class TallyUnexpectedRead(BaseModel):
    epc: str
    decoded_tag_number: Optional[int] = None
    reason: str
    status: Optional[str] = None


class TallyInvalidRead(BaseModel):
    epc: str
    reason: str


class TallyCounts(BaseModel):
    expected: int
    scanned: int
    missing: int
    unexpected: int
    duplicate: int
    invalid: int


class TallyBreakdownRow(BaseModel):
    value: str
    expected: int
    scanned: int
    missing: int


class TallyBreakdown(BaseModel):
    metal: List[TallyBreakdownRow] = Field(default_factory=list)
    category: List[TallyBreakdownRow] = Field(default_factory=list)
    purity: List[TallyBreakdownRow] = Field(default_factory=list)
    location: List[TallyBreakdownRow] = Field(default_factory=list)


class StockTallySummary(BaseModel):
    id: str
    name: str
    location_scope: TallyLocationScope
    categories: Optional[List[str]] = None
    status: TallyStatus
    counts: TallyCounts
    scan_batch_count: int
    created_at: str
    created_by: str
    completed_at: Optional[str] = None


class StockTallyDetail(StockTallySummary):
    eligibility_rule: str
    notes: Optional[str] = None
    expected_snapshot: List[TallyExpectedItem]
    scanned_items: List[TallyExpectedItem]
    missing_items: List[TallyExpectedItem]
    unexpected_reads: List[TallyUnexpectedRead]
    invalid_reads: List[TallyInvalidRead]
    duplicate_epcs: List[str]
    breakdown: TallyBreakdown
    last_scanned_at: Optional[str] = None
    completed_by: Optional[str] = None


class StockTallyListResponse(BaseModel):
    items: List[StockTallySummary]
    total: int


class StockTallyCategoryCount(BaseModel):
    category: str
    expected: int


class StockTallyCategoriesResponse(BaseModel):
    items: List[StockTallyCategoryCount]


class StockTallyMutationResponse(BaseModel):
    session: StockTallyDetail
    idempotent_replay: bool = False
