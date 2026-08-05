"""Read-only safety ledger for assisted ERP workflows.

There is no autonomous AI agent in Navrang ERP. This router exposes the
deterministic policy state and redacted decision history for authorised staff.
"""

from typing import Optional

from fastapi import APIRouter, Depends, Query

from app.database import get_database
from app.dependencies import require_audit_logs_view
from app.services.ai_safety_service import policy_catalog, public_safety_event


router = APIRouter(prefix="/ai-safety", tags=["AI Safety"])


@router.get("/status")
async def get_ai_safety_status(_: dict = Depends(require_audit_logs_view)):
    return policy_catalog()


@router.get("/events")
async def list_ai_safety_events(
    decision: Optional[str] = Query(None, pattern="^(allowed|blocked)$"),
    firm_id: str = Query("NJ"),
    limit: int = Query(100, ge=1, le=200),
    _: dict = Depends(require_audit_logs_view),
):
    query = {"firm_id": firm_id}
    if decision:
        query["decision"] = decision
    events = await get_database().ai_safety_events.find(query).sort("timestamp", -1).limit(limit).to_list(length=limit)
    counts = await get_database().ai_safety_events.aggregate([
        {"$match": {"firm_id": firm_id}},
        {"$group": {"_id": "$decision", "count": {"$sum": 1}}},
    ]).to_list(length=10)
    summary = {row.get("_id"): row.get("count", 0) for row in counts}
    return {
        "agent_enabled": False,
        "events": [public_safety_event(event) for event in events],
        "summary": {
            "total": sum(summary.values()),
            "allowed": summary.get("allowed", 0),
            "blocked": summary.get("blocked", 0),
        },
    }
