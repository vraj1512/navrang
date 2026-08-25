"""Models for sending stock to a hallmarking centre and recording returns."""

from datetime import date
from typing import List, Literal, Optional

from pydantic import BaseModel, Field, field_validator, model_validator


CentreCode = Literal["VAB", "SHREEJI", "OTHER"]


class HallmarkCentre(BaseModel):
    code: CentreCode
    name: str = Field(..., min_length=1, max_length=160)
    phone: str = Field(..., min_length=1, max_length=40)
    address: str = Field(..., min_length=1, max_length=500)

    @field_validator("name", "phone", "address", mode="before")
    @classmethod
    def clean_text(cls, value):
        return str(value or "").strip()


class HallmarkCandidateRequest(BaseModel):
    batch_ids: List[str] = Field(default_factory=list, max_length=100)
    tag_numbers: List[int] = Field(default_factory=list, max_length=500)
    search: Optional[str] = Field(None, max_length=120)

    @field_validator("batch_ids", mode="before")
    @classmethod
    def clean_batch_ids(cls, values):
        cleaned = [str(value or "").strip() for value in (values or [])]
        return list(dict.fromkeys(value for value in cleaned if value))

    @field_validator("tag_numbers", mode="before")
    @classmethod
    def unique_tag_numbers(cls, values):
        return list(dict.fromkeys(int(value) for value in (values or [])))

    @field_validator("search", mode="before")
    @classmethod
    def clean_search(cls, value):
        cleaned = str(value or "").strip()
        return cleaned or None

    @model_validator(mode="after")
    def require_selector(self):
        if not self.batch_ids and not self.tag_numbers and not self.search:
            raise ValueError("Choose a batch, stock tag, or search term")
        return self


class HallmarkDispatchExclusionRequest(BaseModel):
    tag_numbers: List[int] = Field(default_factory=list, max_length=500)
    whole_batch: bool = False
    excluded: bool = True

    @field_validator("tag_numbers", mode="before")
    @classmethod
    def unique_tag_numbers(cls, values):
        return list(dict.fromkeys(int(value) for value in (values or [])))

    @model_validator(mode="after")
    def require_selection(self):
        if not self.whole_batch and not self.tag_numbers:
            raise ValueError("Select at least one stock product")
        return self


class HallmarkDispatchAssignment(BaseModel):
    centre: HallmarkCentre
    tag_numbers: List[int] = Field(..., min_length=1, max_length=500)

    @field_validator("tag_numbers", mode="before")
    @classmethod
    def unique_tag_numbers(cls, values):
        return list(dict.fromkeys(int(value) for value in (values or [])))


class HallmarkDispatchCreate(BaseModel):
    batch_ids: List[str] = Field(..., min_length=1, max_length=100)
    tag_numbers: List[int] = Field(..., min_length=1, max_length=500)
    include_stamped_tag_numbers: List[int] = Field(default_factory=list, max_length=500)
    include_huid_assigned_tag_numbers: List[int] = Field(default_factory=list, max_length=500)
    centre: Optional[HallmarkCentre] = None
    assignments: List[HallmarkDispatchAssignment] = Field(default_factory=list, max_length=20)
    dispatch_date: date
    reference: Optional[str] = Field(None, max_length=120)
    notes: Optional[str] = Field(None, max_length=1000)
    allow_unverified_tags: bool = False
    send_now: bool = True

    @field_validator("batch_ids", mode="before")
    @classmethod
    def clean_batch_ids(cls, values):
        cleaned = [str(value or "").strip() for value in (values or [])]
        return list(dict.fromkeys(value for value in cleaned if value))

    @field_validator(
        "tag_numbers",
        "include_stamped_tag_numbers",
        "include_huid_assigned_tag_numbers",
        mode="before",
    )
    @classmethod
    def unique_tag_numbers(cls, values):
        return list(dict.fromkeys(int(value) for value in (values or [])))

    @field_validator("reference", "notes", mode="before")
    @classmethod
    def clean_optional_text(cls, value):
        cleaned = str(value or "").strip()
        return cleaned or None

    @model_validator(mode="after")
    def stamped_tags_must_be_selected(self):
        selected = set(self.tag_numbers)
        unexpected = (
            set(self.include_stamped_tag_numbers)
            | set(self.include_huid_assigned_tag_numbers)
        ) - selected
        if unexpected:
            raise ValueError("Explicit hallmark tags must also be selected for dispatch")
        if self.assignments:
            assigned = [tag for assignment in self.assignments for tag in assignment.tag_numbers]
            if len(assigned) != len(set(assigned)):
                raise ValueError("A stock tag can only be assigned to one hallmarking centre")
            if set(assigned) != selected:
                raise ValueError("Every selected stock tag must be assigned to a hallmarking centre")
        elif self.centre is None:
            raise ValueError("Choose at least one hallmarking centre")
        return self


class HallmarkReturnPiece(BaseModel):
    huid: str = Field(..., min_length=6, max_length=6)
    weight_grams: float = Field(..., gt=0)
    issue_date: date
    category: str = Field(..., min_length=1, max_length=100)
    centre: Optional[CentreCode] = None

    @field_validator("huid", mode="before")
    @classmethod
    def normalize_huid(cls, value):
        return str(value or "").strip().upper()

    @field_validator("category", mode="before")
    @classmethod
    def clean_category(cls, value):
        return str(value or "").strip()


class HallmarkReturnItem(BaseModel):
    tag_number: int
    pieces: List[HallmarkReturnPiece] = Field(..., min_length=1, max_length=20)


class HallmarkReturnRequest(BaseModel):
    items: List[HallmarkReturnItem] = Field(..., min_length=1, max_length=100)
    notes: Optional[str] = Field(None, max_length=1000)

    @field_validator("notes", mode="before")
    @classmethod
    def clean_notes(cls, value):
        cleaned = str(value or "").strip()
        return cleaned or None

    @model_validator(mode="after")
    def unique_tags(self):
        tags = [item.tag_number for item in self.items]
        if len(tags) != len(set(tags)):
            raise ValueError("A tag can only be returned once in the same request")
        return self
