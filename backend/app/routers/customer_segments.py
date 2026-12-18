"""Named directory filter sets. Membership is always resolved at use time."""
import uuid
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, validator

from app import database
from app.dependencies import require_customer_access
from app.utils.datetime_utils import get_ist_now_isoformat
from app.services.customer_directory_filters import VIEWS

router = APIRouter(prefix="/customer-segments", tags=["Customer Segments"])


# family_no_address is resolved with a household query in the directory endpoint,
# not by build_directory_query, so it cannot be stored as a reusable segment.
SEGMENT_VIEWS = tuple(view for view in VIEWS if view != "family_no_address")


class DirectoryFilters(BaseModel):
    q: Optional[str] = Field(None, max_length=80)
    view: str = "all"
    city: Optional[str] = Field(None, max_length=60)
    tag: Optional[str] = Field(None, max_length=80)
    sort: Literal["name", "created", "spend", "last_bill", "bills"] = "name"
    direction: Literal["asc", "desc"] = "asc"

    @validator("view")
    def known_view(cls, value):
        if value not in SEGMENT_VIEWS:
            raise ValueError(f"view must be one of: {', '.join(SEGMENT_VIEWS)}")
        return value

    class Config:
        extra = "forbid"


class SegmentSpec(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    filters: DirectoryFilters

    @validator("name")
    def nonblank_name(cls, value):
        value = value.strip()
        if not value:
            raise ValueError("Name cannot be blank")
        return value


@router.get("")
async def list_segments(_: dict = Depends(require_customer_access)):
    rows = [row async for row in database.db.customer_segments.find({}, {"_id": 0}).sort("created_at", -1)]
    return {"segments": rows}


@router.post("")
async def create_segment(spec: SegmentSpec, current_user: dict = Depends(require_customer_access)):
    segment = {"id": str(uuid.uuid4()), "name": spec.name, "filters": spec.filters.model_dump(exclude_none=True),
               "created_at": get_ist_now_isoformat(), "created_by": (current_user or {}).get("username")}
    await database.db.customer_segments.insert_one(dict(segment))
    return {"segment": segment}


@router.get("/{segment_id}")
async def get_segment(segment_id: str, _: dict = Depends(require_customer_access)):
    segment = await database.db.customer_segments.find_one({"id": segment_id}, {"_id": 0})
    if not segment:
        raise HTTPException(status_code=404, detail="Segment not found")
    return {"segment": segment}


@router.delete("/{segment_id}")
async def delete_segment(segment_id: str, _: dict = Depends(require_customer_access)):
    result = await database.db.customer_segments.delete_one({"id": segment_id})
    if not result.deleted_count:
        raise HTTPException(status_code=404, detail="Segment not found")
    return {"deleted": True}
