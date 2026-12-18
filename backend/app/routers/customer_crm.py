"""Native customer relationship management APIs.

Customer, invoice, order, payment, and stock records remain the ERP source of
truth. This router only records staff interactions and reviewable AI proposals.
"""

from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from slowapi import Limiter
from slowapi.util import get_remote_address

from app import database
from app.dependencies import (
    require_customer_access,
    verify_firm_access,
    ie1_only_customer_ids,
    ie1_only_customer_guard,
    and_query,
)
from app.services.whatsapp_inbox_service import thread_key
from app.models.customer_crm import (
    CustomerAIProposal,
    CustomerAIProposalCreate,
    CustomerAIProposalReview,
    CustomerInteraction,
    CustomerInteractionComplete,
    CustomerInteractionCreate,
)
from app.services.ai_safety_service import (
    ACTION_PROPOSAL_CREATE,
    ACTION_PROPOSAL_REVIEW,
    evaluate_assisted_action,
    record_assisted_action,
)
from app.utils.audit import create_audit_log
from app.utils.datetime_utils import get_ist_now, get_ist_now_isoformat


router = APIRouter(prefix="/customer-crm", tags=["Customer CRM"])
def _safe_remote_address(request=None):
    """Return client IP when a Request is available, otherwise a safe fallback."""
    try:
        return get_remote_address(request)
    except Exception:
        return "no-request"



SEGMENT_DEFINITIONS = {
    "vip": {
        "label": "High Value",
        "description": "Customers with finalized purchases of Rs 2,00,000 or more.",
    },
    "pending_payment": {
        "label": "Payment Due",
        "description": "Customers with an unpaid finalized invoice or active debit.",
    },
    "dormant": {
        "label": "Dormant",
        "description": "Customers whose last finalized purchase was more than 180 days ago.",
    },
    "follow_up_due": {
        "label": "Follow-up Due",
        "description": "Customers with an open staff follow-up due today or earlier.",
    },
    "custom_order": {
        "label": "Custom Order",
        "description": "Customers with an active custom order requiring service or delivery.",
    },
}


def _firm_filter(firm_id: str) -> dict:
    """Keep legacy records with no firm_id visible under NJ."""
    if firm_id == "IE1":
        return {"$or": [{"firm_id": "IE1"}, {"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
    return {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}


async def _get_customer(customer_id: str, firm_id: str = "NJ") -> dict:
    customer = await database.db.customers.find_one({"id": customer_id, "deleted_at": None})
    if not customer:
        raise HTTPException(status_code=404, detail="Customer not found")
    if firm_id != "IE1" and customer_id in set(await ie1_only_customer_ids()):
        # IE1-only customer: existence must not be confirmable from NJ (audit L4).
        raise HTTPException(status_code=404, detail="Customer not found")
    return customer


async def _enforce_assisted_workflow_policy(
    *,
    action: str,
    original_intent: str,
    content: Optional[str],
    request: Request,
    current_user: dict,
    firm_id: str,
    customer_id: Optional[str] = None,
    proposal_id: Optional[str] = None,
):
    """Evaluate and record a deterministic assisted-workflow policy decision."""
    decision = evaluate_assisted_action(
        action=action,
        original_intent=original_intent,
        content=content,
        requested_firm_id=firm_id,
        target_firm_id=firm_id,
    )
    if not decision.allowed:
        await record_assisted_action(
            action=action,
            decision=decision,
            user=current_user,
            firm_id=firm_id,
            customer_id=customer_id,
            proposal_id=proposal_id,
            content=content,
            request_id=getattr(getattr(request, "state", None), "request_id", None),
        )
        raise HTTPException(
            status_code=403,
            detail="This request is not permitted by the assisted-workflow safety policy.",
        )
    return decision


def _interaction_public(doc: dict) -> dict:
    return {
        "id": doc.get("id"),
        "customer_id": doc.get("customer_id"),
        "interaction_type": doc.get("interaction_type"),
        "summary": doc.get("summary"),
        "outcome": doc.get("outcome"),
        "follow_up_at": doc.get("follow_up_at"),
        "follow_up_note": doc.get("follow_up_note"),
        "order_id": doc.get("order_id"),
        "invoice_id": doc.get("invoice_id"),
        "status": doc.get("status", "open"),
        "completed_at": doc.get("completed_at"),
        "completion_note": doc.get("completion_note"),
        "created_at": doc.get("created_at"),
        "created_by_name": doc.get("created_by_name"),
        "updated_at": doc.get("updated_at"),
        "updated_by_name": doc.get("updated_by_name"),
    }


def _proposal_public(doc: dict) -> dict:
    return {
        "id": doc.get("id"),
        "customer_id": doc.get("customer_id"),
        "kind": doc.get("kind"),
        "proposed_text": doc.get("proposed_text"),
        "source_interaction_id": doc.get("source_interaction_id"),
        "status": doc.get("status"),
        "created_at": doc.get("created_at"),
        "created_by_name": doc.get("created_by_name"),
        "reviewed_at": doc.get("reviewed_at"),
        "reviewed_by_name": doc.get("reviewed_by_name"),
        "review_note": doc.get("review_note"),
    }


async def get_customer_segment_keys(customer_id: str, firm_id: str) -> list[str]:
    """Calculate segments from live ERP facts; never persist stale membership."""
    firm_filter = _firm_filter(firm_id)
    invoice_match = {"$and": [{"customer_id": customer_id}, firm_filter, {"status": "Finalized"}]}
    invoices = await database.db.invoices.find(
        invoice_match,
        {"grand_total": 1, "balance_due": 1, "created_at": 1},
    ).sort("created_at", -1).limit(500).to_list(length=500)
    active_debit = await database.db.customer_debits.find_one({
        "$and": [
            {"customer_id": customer_id},
            firm_filter,
            {"status": {"$in": ["active", "Active"]}},
            {"remaining_amount": {"$gt": 0}},
        ]
    })
    due_follow_up = await database.db.customer_interactions.find_one({
        "$and": [
            {"customer_id": customer_id}, firm_filter,
            {"status": "open"},
            {"follow_up_at": {"$lte": get_ist_now().date().isoformat()}},
        ]
    })
    active_order = await database.db.orders.find_one({
        "$and": [
            {"customer_id": customer_id}, firm_filter,
            {"deleted_at": None},
            {"status": {"$nin": ["delivered", "cancelled", "cancelled_by_customer"]}},
        ]
    })

    total_purchases = sum(float(invoice.get("grand_total") or 0) for invoice in invoices)
    outstanding = sum(max(0, float(invoice.get("balance_due") or 0)) for invoice in invoices)
    last_purchase = invoices[0].get("created_at") if invoices else None
    dormant_before = (get_ist_now() - timedelta(days=180)).isoformat()

    keys = []
    if total_purchases >= 200000:
        keys.append("vip")
    if outstanding > 0 or active_debit:
        keys.append("pending_payment")
    if last_purchase and last_purchase < dormant_before:
        keys.append("dormant")
    if due_follow_up:
        keys.append("follow_up_due")
    if active_order:
        keys.append("custom_order")
    return keys


@router.get("/segments")
async def list_customer_segments(
    request: Request,
    segment: Optional[str] = Query(None),
    firm_id: str = Query("NJ"),
    current_user: dict = Depends(require_customer_access),
):
    """Return live, calculated customer segments with at most 500 customers."""
    firm_id = verify_firm_access(firm_id or "NJ", request)
    if segment and segment not in SEGMENT_DEFINITIONS:
        raise HTTPException(status_code=400, detail="Unknown customer segment")

    ie1_guard = ie1_only_customer_guard(
        [] if firm_id == "IE1" else await ie1_only_customer_ids()
    )
    customers = await database.db.customers.find(
        and_query({"deleted_at": None}, ie1_guard),
        {"id": 1, "name": 1, "contact": 1, "city": 1},
    ).sort("name", 1).limit(500).to_list(length=500)

    customer_ids = [customer.get("id") for customer in customers if customer.get("id")]
    if not customer_ids:
        return {
            "definitions": [{"key": key, **value, "count": 0} for key, value in SEGMENT_DEFINITIONS.items()],
            "customers": [],
            "total_customers": 0,
            "truncated": False,
            "firm_id": firm_id,
        }

    firm_filter = _firm_filter(firm_id)
    invoice_rows = await database.db.invoices.aggregate([
        {"$match": {"$and": [
            {"customer_id": {"$in": customer_ids}}, firm_filter, {"status": "Finalized"},
        ]}},
        {"$group": {
            "_id": "$customer_id",
            "total_purchases": {"$sum": "$grand_total"},
            "outstanding": {"$sum": "$balance_due"},
            "last_purchase": {"$max": "$created_at"},
        }},
    ]).to_list(length=500)
    invoice_metrics = {row["_id"]: row for row in invoice_rows if row.get("_id")}
    debit_ids = set(await database.db.customer_debits.distinct("customer_id", {
        "$and": [
            {"customer_id": {"$in": customer_ids}}, firm_filter,
            {"status": {"$in": ["active", "Active"]}},
            {"remaining_amount": {"$gt": 0}},
        ]
    }))
    due_ids = set(await database.db.customer_interactions.distinct("customer_id", {
        "$and": [
            {"customer_id": {"$in": customer_ids}}, firm_filter,
            {"status": "open"},
            {"follow_up_at": {"$lte": get_ist_now().date().isoformat()}},
        ]
    }))
    active_order_ids = set(await database.db.orders.distinct("customer_id", {
        "$and": [
            {"customer_id": {"$in": customer_ids}}, firm_filter,
            {"deleted_at": None},
            {"status": {"$nin": ["delivered", "Delivered", "cancelled", "Cancelled", "cancelled_by_customer"]}},
        ]
    }))
    dormant_before = (get_ist_now() - timedelta(days=180)).isoformat()

    result = []
    counts = {key: 0 for key in SEGMENT_DEFINITIONS}
    for customer in customers:
        customer_id = customer.get("id")
        if not customer_id:
            continue
        metrics = invoice_metrics.get(customer_id, {})
        keys = []
        if float(metrics.get("total_purchases") or 0) >= 200000:
            keys.append("vip")
        if max(0, float(metrics.get("outstanding") or 0)) > 0 or customer_id in debit_ids:
            keys.append("pending_payment")
        if metrics.get("last_purchase") and metrics["last_purchase"] < dormant_before:
            keys.append("dormant")
        if customer_id in due_ids:
            keys.append("follow_up_due")
        if customer_id in active_order_ids:
            keys.append("custom_order")
        for key in keys:
            counts[key] += 1
        if not segment or segment in keys:
            result.append({
                "id": customer_id,
                "name": customer.get("name", ""),
                "contact": customer.get("contact", ""),
                "city": customer.get("city", ""),
                "segments": keys,
            })

    return {
        "definitions": [{"key": key, **value, "count": counts[key]} for key, value in SEGMENT_DEFINITIONS.items()],
        "customers": result,
        "total_customers": len(customer_ids),
        "truncated": len(customers) == 500,
        "firm_id": firm_id,
    }


@router.get("/customers/{customer_id}/interactions")
async def list_customer_interactions(
    request: Request,
    customer_id: str,
    firm_id: str = Query("NJ"),
    _: dict = Depends(require_customer_access),
):
    firm_id = verify_firm_access(firm_id or "NJ", request)
    await _get_customer(customer_id, firm_id)
    docs = await database.db.customer_interactions.find({
        "$and": [{"customer_id": customer_id}, _firm_filter(firm_id)]
    }).sort("created_at", -1).limit(100).to_list(length=100)
    return {"interactions": [_interaction_public(doc) for doc in docs]}


@router.get("/customers/{customer_id}/profile")
async def get_customer_crm_profile(
    request: Request,
    customer_id: str,
    firm_id: str = Query("NJ"),
    _: dict = Depends(require_customer_access),
):
    """Customer CRM data without financial records or direct-message actions."""
    firm_id = verify_firm_access(firm_id or "NJ", request)
    await _get_customer(customer_id, firm_id)
    interactions = await database.db.customer_interactions.find({
        "$and": [{"customer_id": customer_id}, _firm_filter(firm_id)]
    }).sort("created_at", -1).limit(100).to_list(length=100)
    proposals = await database.db.customer_ai_proposals.find({
        "$and": [{"customer_id": customer_id}, _firm_filter(firm_id)]
    }).sort("created_at", -1).limit(50).to_list(length=50)
    segment_keys = await get_customer_segment_keys(customer_id, firm_id)
    return {
        "segments": [{"key": key, **SEGMENT_DEFINITIONS[key]} for key in segment_keys],
        "interactions": [_interaction_public(doc) for doc in interactions],
        "proposals": [_proposal_public(doc) for doc in proposals],
    }


@router.get("/customers/{customer_id}/timeline")
async def get_customer_timeline(
    customer_id: str,
    request: Request,
    firm_id: str = Query("NJ"),
    limit: int = Query(100, ge=1, le=200),
    _: dict = Depends(require_customer_access),
):
    """Read-only history from ERP and CRM records, never AI drafts or inferred sends.

    Phone-only inbox records qualify only when the contact uniquely identifies
    this customer. Shared family numbers are never silently attributed.
    """
    customer = await _get_customer(customer_id, firm_id)
    if firm_id not in ("NJ", "IE1"):
        raise HTTPException(status_code=400, detail="Unsupported firm")
    verify_firm_access(firm_id, request)
    match = {"$and": [{"customer_id": customer_id}, _firm_filter(firm_id), {"deleted_at": None}]}
    phone = thread_key(customer.get("contact"))
    unique_phone = False
    if len(phone) == 10:
        # Match the canonical Indian contact formats, including punctuation.
        pattern = r"^\D*(?:(?:9\D*1|0)\D*)?" + r"\D*".join(phone) + r"\D*$"
        owners = await database.db.customers.find({"contact": {"$regex": pattern}, "deleted_at": None}, {"id": 1}).limit(2).to_list(length=2)
        unique_phone = len(owners) == 1 and owners[0].get("id") == customer_id
    events = []
    truncated = False

    def add(doc, source, kind, at, summary, **details):
        # Undated records remain visible, but are never assigned an invented date.
        identity = doc.get("id") or doc.get("message_id") or doc.get("_id")
        if identity is None:
            return
        events.append({
            "id": f"{source}:{identity}", "source": source,
            "source_id": str(identity), "type": kind, "at": at,
            "summary": summary or "", "status": doc.get("status"), **details,
        })

    for source, sort_field in (
        ("invoices", "created_at"), ("customer_interactions", "created_at"),
        ("payment_reminders", "created_at"), ("whatsapp_messages", "created_at"),
        ("whatsapp_events", "received_at"), ("whatsapp_notes", "created_at"),
    ):
        query = {"$and": [match, {"status": "Finalized"}]} if source == "invoices" else match
        if source.startswith("whatsapp_") and unique_phone:
            phone_match = {"$or": [{"phone": {"$in": [phone, f"+91{phone}", f"91{phone}", f"0{phone}"]}}, {"phone_key": phone}]}
            query = {"$and": [_firm_filter(firm_id), {"deleted_at": None}, {"$or": [
                {"customer_id": customer_id}, {"$and": [{"customer_id": None}, phone_match]},
            ]}]}
        if source == "whatsapp_events":
            query = {"$and": [query, {"kind": "inbound"}]}
        docs = await getattr(database.db, source).find(query).sort(sort_field, -1).limit(limit + 1).to_list(length=limit + 1)
        truncated = truncated or len(docs) > limit
        for doc in docs:
            at = doc.get(sort_field)
            if source == "invoices":
                add(doc, source, "purchase", at, doc.get("invoice_number") or "Finalized purchase", amount=doc.get("grand_total"))
            elif source == "customer_interactions":
                add(doc, source, "note" if doc.get("interaction_type") == "note" else "interaction", at,
                    doc.get("summary"), staff=doc.get("created_by_name"),
                    interaction_type=doc.get("interaction_type"), follow_up_at=doc.get("follow_up_at"),
                    follow_up_note=doc.get("follow_up_note"), completion_note=doc.get("completion_note"))
            elif source == "payment_reminders":
                add(doc, source, "reminder", at, "Payment reminder", due_at=doc.get("due_date"),
                    amount=doc.get("amount"), reminder_type=doc.get("reminder_type"))
            else:
                is_note = source == "whatsapp_notes" or doc.get("direction") == "note" or doc.get("kind") == "note"
                add(doc, source, "note" if is_note else "message", doc.get("sent_at") or at,
                    doc.get("body") or doc.get("text"), staff=doc.get("staff") or doc.get("author"),
                    direction=doc.get("direction") or ("in" if source == "whatsapp_events" else None))

    def sort_key(event):
        try:
            parsed = datetime.fromisoformat(str(event["at"]).replace("Z", "+00:00"))
            # Legacy naive ERP dates are IST.
            return (parsed.replace(tzinfo=timezone(timedelta(hours=5, minutes=30))) if parsed.tzinfo is None else parsed).timestamp(), event["id"]
        except (ValueError, TypeError):
            return float("-inf"), event["id"]

    events.sort(key=sort_key, reverse=True)
    return {"events": events[:limit], "truncated": truncated or len(events) > limit,
            "message_scope": "unique_contact" if unique_phone else "explicit_customer_links", "firm_id": firm_id}


@router.post("/customers/{customer_id}/interactions", response_model=CustomerInteraction)
async def create_customer_interaction(
    request: Request,
    customer_id: str,
    payload: CustomerInteractionCreate,
    firm_id: str = Query("NJ"),
    current_user: dict = Depends(require_customer_access),
):
    firm_id = verify_firm_access(firm_id or "NJ", request)
    customer = await _get_customer(customer_id, firm_id)
    interaction = CustomerInteraction(
        **payload.model_dump(),
        customer_id=customer_id,
        customer_name=customer.get("name", ""),
        firm_id=firm_id,
        status="completed" if payload.outcome.value == "completed" else "open",
        completed_at=get_ist_now_isoformat() if payload.outcome.value == "completed" else None,
        created_by_id=current_user.get("id"),
        created_by_name=current_user.get("full_name") or current_user.get("username"),
    )
    await database.db.customer_interactions.insert_one(interaction.model_dump())
    await create_audit_log(
        action="customer_interaction_created",
        resource_type="customer_interaction",
        resource_id=interaction.id,
        user=current_user,
        details={"customer_id": customer_id, "type": interaction.interaction_type.value, "outcome": interaction.outcome.value},
        ip_address=request.client.host if request.client else None,
        firm_id=firm_id,
    )
    return interaction


@router.post("/interactions/{interaction_id}/complete")
async def complete_customer_interaction(
    interaction_id: str,
    payload: CustomerInteractionComplete,
    request: Request,
    firm_id: str = Query("NJ"),
    current_user: dict = Depends(require_customer_access),
):
    firm_id = verify_firm_access(firm_id or "NJ", request)
    interaction = await database.db.customer_interactions.find_one({
        "$and": [{"id": interaction_id}, _firm_filter(firm_id)]
    })
    if not interaction:
        raise HTTPException(status_code=404, detail="Interaction not found")
    if interaction.get("status") == "completed":
        raise HTTPException(status_code=409, detail="Interaction is already completed")
    update = {
        "status": "completed",
        "completed_at": get_ist_now_isoformat(),
        "completion_note": payload.completion_note.strip() if payload.completion_note else None,
        "updated_at": get_ist_now_isoformat(),
        "updated_by_id": current_user.get("id"),
        "updated_by_name": current_user.get("full_name") or current_user.get("username"),
    }
    await database.db.customer_interactions.update_one({"id": interaction_id}, {"$set": update})
    await create_audit_log(
        action="customer_interaction_completed",
        resource_type="customer_interaction",
        resource_id=interaction_id,
        user=current_user,
        details={"customer_id": interaction.get("customer_id")},
        ip_address=request.client.host if request.client else None,
        firm_id=firm_id,
    )
    return {"interaction": _interaction_public({**interaction, **update})}


@router.get("/customers/{customer_id}/ai-proposals")
async def list_customer_ai_proposals(
    request: Request,
    customer_id: str,
    firm_id: str = Query("NJ"),
    _: dict = Depends(require_customer_access),
):
    firm_id = verify_firm_access(firm_id or "NJ", request)
    await _get_customer(customer_id, firm_id)
    docs = await database.db.customer_ai_proposals.find({
        "$and": [{"customer_id": customer_id}, _firm_filter(firm_id)]
    }).sort("created_at", -1).limit(50).to_list(length=50)
    return {"proposals": [_proposal_public(doc) for doc in docs]}


@router.post("/customers/{customer_id}/ai-proposals", response_model=CustomerAIProposal)
async def create_customer_ai_proposal(
    request: Request,
    customer_id: str,
    payload: CustomerAIProposalCreate,
    firm_id: str = Query("NJ"),
    current_user: dict = Depends(require_customer_access),
):
    """Store a proposal only. This endpoint cannot send messages or mutate ERP records."""
    firm_id = verify_firm_access(firm_id or "NJ", request)
    customer = await _get_customer(customer_id, firm_id)
    decision = await _enforce_assisted_workflow_policy(
        action=ACTION_PROPOSAL_CREATE,
        original_intent=f"Create a review-only {payload.kind.value} for one customer.",
        content=payload.proposed_text,
        request=request,
        current_user=current_user,
        firm_id=firm_id,
        customer_id=customer_id,
    )
    proposal = CustomerAIProposal(
        **payload.model_dump(),
        customer_id=customer_id,
        customer_name=customer.get("name", ""),
        firm_id=firm_id,
        created_by_id=current_user.get("id"),
        created_by_name=current_user.get("full_name") or current_user.get("username"),
    )
    await database.db.customer_ai_proposals.insert_one(proposal.model_dump())
    await record_assisted_action(
        action=ACTION_PROPOSAL_CREATE,
        decision=decision,
        user=current_user,
        firm_id=firm_id,
        customer_id=customer_id,
        proposal_id=proposal.id,
        content=payload.proposed_text,
        request_id=getattr(getattr(request, "state", None), "request_id", None),
    )
    await create_audit_log(
        action="customer_ai_proposal_created",
        resource_type="customer_ai_proposal",
        resource_id=proposal.id,
        user=current_user,
        details={"customer_id": customer_id, "kind": proposal.kind.value, "status": "pending_review"},
        ip_address=request.client.host if request.client else None,
        firm_id=firm_id,
    )
    return proposal


@router.post("/ai-proposals/{proposal_id}/review")
async def review_customer_ai_proposal(
    proposal_id: str,
    payload: CustomerAIProposalReview,
    request: Request,
    firm_id: str = Query("NJ"),
    current_user: dict = Depends(require_customer_access),
):
    """Review only. Approval means staff may use the draft manually; it never sends it."""
    proposal = await database.db.customer_ai_proposals.find_one({
        "$and": [{"id": proposal_id}, _firm_filter(firm_id)]
    })
    if not proposal:
        raise HTTPException(status_code=404, detail="AI proposal not found")
    if proposal.get("status") != "pending_review":
        raise HTTPException(status_code=409, detail="AI proposal has already been reviewed")
    decision = await _enforce_assisted_workflow_policy(
        action=ACTION_PROPOSAL_REVIEW,
        original_intent="Review a saved draft for staff use only; do not deliver it or alter ERP records.",
        # Review is safe because it can only approve/dismiss metadata. Do not
        # re-interpret legacy raw text here; that lets admins dismiss a record
        # safely even if it predates the input guard.
        content=None,
        request=request,
        current_user=current_user,
        firm_id=firm_id,
        customer_id=proposal.get("customer_id"),
        proposal_id=proposal_id,
    )
    update = {
        "status": payload.decision,
        "reviewed_at": get_ist_now_isoformat(),
        "reviewed_by_id": current_user.get("id"),
        "reviewed_by_name": current_user.get("full_name") or current_user.get("username"),
        "review_note": payload.review_note.strip() if payload.review_note else None,
    }
    await database.db.customer_ai_proposals.update_one({"id": proposal_id}, {"$set": update})
    await record_assisted_action(
        action=ACTION_PROPOSAL_REVIEW,
        decision=decision,
        user=current_user,
        firm_id=firm_id,
        customer_id=proposal.get("customer_id"),
        proposal_id=proposal_id,
        content=None,
        request_id=getattr(getattr(request, "state", None), "request_id", None),
    )
    await create_audit_log(
        action="customer_ai_proposal_reviewed",
        resource_type="customer_ai_proposal",
        resource_id=proposal_id,
        user=current_user,
        details={"customer_id": proposal.get("customer_id"), "decision": payload.decision, "no_automatic_action": True},
        ip_address=request.client.host if request.client else None,
        firm_id=firm_id,
    )
    return {"proposal": _proposal_public({**proposal, **update})}
