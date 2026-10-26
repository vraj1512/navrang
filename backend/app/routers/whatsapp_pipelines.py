"""Deal pipelines for the WhatsApp hub.

Lane C of the wacrm parity phase: a small sales board where each deal is tied to
a phone number and moves through New, Contacted, Quoted, Negotiation, Won, and
Lost. The board is inert data. The router only decides who may read or write it
and turns service errors into HTTP shapes: a ValueError becomes a 400 carrying
the human message, and a missing row becomes a 404.
"""

from __future__ import annotations

import logging
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app.dependencies import require_admin, require_billing_view
from app.services.whatsapp_pipelines_service import (
    create_deal,
    delete_deal,
    list_deals,
    update_deal,
)

router = APIRouter(prefix="/whatsapp", tags=["WhatsApp Pipelines"])
logger = logging.getLogger(__name__)


class DealSpec(BaseModel):
    title: str = ""
    phone: Optional[str] = ""
    stage: str = "New"
    value: Any = 0
    notes: str = ""


class DealPatch(BaseModel):
    """Every field optional: a PATCH moves one stage without restating the rest."""

    title: Optional[str] = None
    phone: Optional[str] = None
    stage: Optional[str] = None
    value: Any = None
    notes: Optional[str] = None


@router.get("/pipelines")
async def get_pipelines(current_user: dict = Depends(require_billing_view)):
    """The whole board in one read: grouped deals, per-stage totals, grand total."""
    return await list_deals()


@router.post("/pipelines/deals")
async def create_pipeline_deal(
    spec: DealSpec,
    current_user: dict = Depends(require_admin),
):
    try:
        deal = await create_deal(spec.model_dump(), current_user)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return {"created": True, "deal": deal}


@router.patch("/pipelines/deals/{deal_id}")
async def update_pipeline_deal(
    deal_id: str,
    spec: DealPatch,
    current_user: dict = Depends(require_admin),
):
    patch = spec.model_dump(exclude_unset=True)
    try:
        deal = await update_deal(deal_id, patch)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    if deal is None:
        raise HTTPException(status_code=404, detail="Deal not found.")
    return {"updated": True, "deal": deal}


@router.delete("/pipelines/deals/{deal_id}")
async def delete_pipeline_deal(
    deal_id: str,
    current_user: dict = Depends(require_admin),
):
    deleted = await delete_deal(deal_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Deal not found.")
    return {"deleted": True, "deal_id": deal_id}
