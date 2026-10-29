"""Customer merge history: list recorded merges and undo one.

Mounted at ``/customer-merges`` rather than under ``/customers/{id}`` so the
paths cannot collide with the customer detail/update routes or be mistaken for
a customer id. Admin only: a merge moves another person's whole history and an
undo moves it back.
"""

import logging

from fastapi import APIRouter, Depends, HTTPException, Query

from app.dependencies import require_admin
from app.services import merge_undo

logger = logging.getLogger(__name__)

router = APIRouter(tags=["Customer merge history"])


@router.get("/customer-merges")
async def list_customer_merges(
    limit: int = Query(50, ge=1, le=200),
    _: dict = Depends(require_admin),
):
    """Recent customer merges, newest first."""
    items = await merge_undo.list_merges(limit)
    return {"items": items, "count": len(items)}


@router.post("/customer-merges/{merge_id}/undo")
async def undo_customer_merge(
    merge_id: str,
    current_user: dict = Depends(require_admin),
):
    """Restore a merge's duplicates and move its recorded references back."""
    try:
        summary = await merge_undo.undo_merge(merge_id, current_user)
    except merge_undo.MergeNotFound:
        raise HTTPException(status_code=404, detail="Merge record not found")
    except merge_undo.MergeAlreadyUndone:
        raise HTTPException(status_code=409, detail="This merge was already undone")
    except merge_undo.MergeUndoConflict:
        raise HTTPException(
            status_code=409,
            detail="A merged-away record no longer exists. Nothing was undone.",
        )
    return summary