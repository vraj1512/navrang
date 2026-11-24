"""
Cash Flow Module API Routes

Manages money flow between internal users/accounts.
Features:
- CRUD for cash flow users (accounts)
- Entry recording (in/out) with approval workflow
- Balance tracking
- Module access control
"""

from fastapi import APIRouter, HTTPException, Request, Depends, Query
from typing import Optional
import logging
import uuid
import re
from pymongo.errors import DuplicateKeyError

from slowapi import Limiter
from slowapi.util import get_remote_address

def _safe_remote_address(request=None):
    """Return client IP when a Request is available, otherwise a safe fallback."""
    try:
        return get_remote_address(request)
    except Exception:
        return "no-request"


from app import database
from app.utils.security import sanitize_mongodb_input
from app.models.cash_flow import (
    CashFlowUserCreate,
    CashFlowUserUpdate,
    CashFlowEntryCreate,
    CashFlowEntryUpdate,
)
from app.dependencies import get_current_user, verify_firm_access, firm_document_guard

_entry_guard = firm_document_guard("cash_flow_entries", "entry_id")
from app.utils.audit import create_audit_log
from app.utils.datetime_utils import get_ist_now_isoformat

router = APIRouter()


from app.utils.doc_utils import sanitize_doc


# ==================== HELPER FUNCTIONS ====================

def generate_id() -> str:
    """Generate unique ID"""
    return str(uuid.uuid4())


async def check_module_access(user: dict) -> bool:
    """Check if user has access to cash_flow module"""
    allowed_modules = user.get("allowed_modules", [])
    # Admin always has access
    if user.get("role") == "admin":
        return True
    # Check if cash_flow is in allowed modules
    return "cash_flow" in allowed_modules


async def recalculate_user_balance(user_id: str):
    """Recalculate balance for a user based on approved entries"""
    # Get all approved entries for this user
    entries = await database.db.cash_flow_entries.find({
        "user_id": user_id,
        "status": "approved",
        "deleted_at": None
    }).to_list(length=None)

    total_in = sum(e.get("amount", 0) for e in entries if e.get("entry_type") == "in")
    total_out = sum(e.get("amount", 0) for e in entries if e.get("entry_type") == "out")
    balance = total_in - total_out

    # Update user record
    await database.db.cash_flow_users.update_one(
        {"id": user_id},
        {
            "$set": {
                "current_balance": balance,
                "total_in": total_in,
                "total_out": total_out,
                "updated_at": get_ist_now_isoformat()
            }
        }
    )

    return balance, total_in, total_out


# ==================== CASH FLOW USERS CRUD ====================

@router.post("/cash-flow/users")
async def create_cash_flow_user(
    request: Request,
    user_data: CashFlowUserCreate,
    current_user: dict = Depends(get_current_user)
):
    """Create a new cash flow user/account"""
    if not await check_module_access(current_user):
        raise HTTPException(status_code=403, detail="Access denied to cash flow module")

    # Check if name already exists
    # 🔒 SECURITY FIX: Sanitize, strip whitespace, and escape to prevent NoSQL/regex injection
    sanitized_name = sanitize_mongodb_input(user_data.name)
    escaped_name = re.escape(str(sanitized_name).strip())
    existing = await database.db.cash_flow_users.find_one({
        "name": {"$regex": f"^{escaped_name}$", "$options": "i"},
        "deleted_at": None
    })
    if existing:
        raise HTTPException(status_code=400, detail="User with this name already exists")

    user_id = generate_id()
    now = get_ist_now_isoformat()

    user_dict = {
        "id": user_id,
        "name": user_data.name,
        "description": user_data.description,
        "is_active": user_data.is_active,
        "current_balance": 0.0,
        "total_in": 0.0,
        "total_out": 0.0,
        "created_at": now,
        "updated_at": now,
        "created_by": current_user.get("id"),
        "created_by_name": current_user.get("full_name") or current_user.get("username")
    }

    await database.db.cash_flow_users.insert_one(user_dict)

    # Audit log
    await create_audit_log(
        action="cash_flow_user_created",
        resource_type="cash_flow",
        user=current_user,
        details={"user_id": user_id, "name": user_data.name}
    )

    return {"success": True, "message": "User created successfully", "id": user_id}


@router.get("/cash-flow/users")
async def list_cash_flow_users(
    include_inactive: bool = False,
    current_user: dict = Depends(get_current_user)
):
    """List all cash flow users with balances"""
    if not await check_module_access(current_user):
        raise HTTPException(status_code=403, detail="Access denied to cash flow module")

    query = {"deleted_at": None}
    if not include_inactive:
        query["is_active"] = True

    users = await database.db.cash_flow_users.find(query).sort("name", 1).to_list(length=None)

    return sanitize_doc(users)


@router.get("/cash-flow/users/{user_id}")
async def get_cash_flow_user(
    user_id: str,
    current_user: dict = Depends(get_current_user)
):
    """Get a specific cash flow user"""
    if not await check_module_access(current_user):
        raise HTTPException(status_code=403, detail="Access denied to cash flow module")

    user = await database.db.cash_flow_users.find_one({
        "id": user_id,
        "deleted_at": None
    })

    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    return sanitize_doc(user)


@router.put("/cash-flow/users/{user_id}")
async def update_cash_flow_user(
    request: Request,
    user_id: str,
    user_data: CashFlowUserUpdate,
    current_user: dict = Depends(get_current_user)
):
    """Update a cash flow user"""
    if not await check_module_access(current_user):
        raise HTTPException(status_code=403, detail="Access denied to cash flow module")

    existing = await database.db.cash_flow_users.find_one({
        "id": user_id,
        "deleted_at": None
    })

    if not existing:
        raise HTTPException(status_code=404, detail="User not found")

    update_data = {"updated_at": get_ist_now_isoformat()}

    if user_data.name is not None:
        # Check for duplicate name
        # 🔒 SECURITY FIX: Sanitize, strip whitespace, and escape to prevent NoSQL/regex injection
        sanitized_name = sanitize_mongodb_input(user_data.name)
        escaped_name = re.escape(str(sanitized_name).strip())
        dup = await database.db.cash_flow_users.find_one({
            "name": {"$regex": f"^{escaped_name}$", "$options": "i"},
            "id": {"$ne": user_id},
            "deleted_at": None
        })
        if dup:
            raise HTTPException(status_code=400, detail="User with this name already exists")
        update_data["name"] = user_data.name

    if user_data.description is not None:
        update_data["description"] = user_data.description

    if user_data.is_active is not None:
        update_data["is_active"] = user_data.is_active

    await database.db.cash_flow_users.update_one(
        {"id": user_id},
        {"$set": update_data}
    )

    return {"success": True, "message": "User updated successfully"}


@router.delete("/cash-flow/users/{user_id}")
async def delete_cash_flow_user(
    request: Request,
    user_id: str,
    current_user: dict = Depends(get_current_user)
):
    """Delete (soft) a cash flow user - only if no entries exist"""
    if not await check_module_access(current_user):
        raise HTTPException(status_code=403, detail="Access denied to cash flow module")

    # Check if user has entries
    entry_count = await database.db.cash_flow_entries.count_documents({
        "user_id": user_id,
        "deleted_at": None
    })

    if entry_count > 0:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot delete user with {entry_count} entries. Deactivate instead."
        )

    await database.db.cash_flow_users.update_one(
        {"id": user_id},
        {"$set": {"deleted_at": get_ist_now_isoformat()}}
    )

    return {"success": True, "message": "User deleted successfully"}


# ==================== CASH FLOW ENTRIES ====================

@router.post("/cash-flow/entries")
async def create_cash_flow_entry(
    request: Request,
    entry_data: CashFlowEntryCreate,
    firm_id: str = Query("NJ", description="Verified firm context"),
    current_user: dict = Depends(get_current_user)
):
    """Create a new cash flow entry (staff creates, needs approval)

    Supports idempotency via the `Idempotency-Key` header. If the same key is
    replayed within a short window, the original entry is returned instead of
    a duplicate being created (protects against double-tap / network retries).
    """
    if not await check_module_access(current_user):
        raise HTTPException(status_code=403, detail="Access denied to cash flow module")

    verified_firm_id = verify_firm_access(firm_id, request)

    # Idempotency keys are scoped to creator and verified firm.
    idempotency_key = request.headers.get("Idempotency-Key") or request.headers.get("idempotency-key")
    idempotency_fingerprint = (
        verified_firm_id, entry_data.user_id, entry_data.entry_type,
        round(entry_data.amount, 2), entry_data.payment_method,
        entry_data.reference or "", entry_data.description or "",
        entry_data.entry_date or "",
    )
    if idempotency_key:
        existing_entry = await database.db.cash_flow_entries.find_one({
            "idempotency_key": idempotency_key,
            "created_by": current_user.get("id"),
            "firm_id": verified_firm_id,
            "deleted_at": None
        })
        if existing_entry:
            existing_fingerprint = (
                existing_entry.get("firm_id", "NJ"), existing_entry.get("user_id"),
                existing_entry.get("entry_type"), round(existing_entry.get("amount", 0), 2),
                existing_entry.get("payment_method"), existing_entry.get("reference") or "",
                existing_entry.get("description") or "", existing_entry.get("entry_date") or "",
            )
            if existing_fingerprint != idempotency_fingerprint:
                raise HTTPException(status_code=409, detail="Idempotency-Key was already used for different cash flow details.")
            return {
                "success": True,
                "message": "Entry already created (idempotent replay)",
                "id": existing_entry["id"],
                "status": existing_entry["status"]
            }

    # Verify user exists
    cf_user = await database.db.cash_flow_users.find_one({
        "id": entry_data.user_id,
        "deleted_at": None
    })

    if not cf_user:
        raise HTTPException(status_code=404, detail="Cash flow user not found")

    if not cf_user.get("is_active"):
        raise HTTPException(status_code=400, detail="User is not active")

    # Validate entry_type
    if entry_data.entry_type not in ["in", "out"]:
        raise HTTPException(status_code=400, detail="entry_type must be 'in' or 'out'")

    # Validate payment_method
    valid_methods = ["cash", "bank", "upi", "card"]
    if entry_data.payment_method not in valid_methods:
        raise HTTPException(
            status_code=400,
            detail=f"payment_method must be one of: {', '.join(valid_methods)}"
        )

    entry_id = generate_id()
    now = get_ist_now_isoformat()
    is_admin = current_user.get("role") == "admin"

    entry_dict = {
        "id": entry_id,
        "user_id": entry_data.user_id,
        "entry_type": entry_data.entry_type,
        "amount": entry_data.amount,
        "payment_method": entry_data.payment_method,
        "reference": entry_data.reference,
        "description": entry_data.description,
        "entry_date": entry_data.entry_date or now,
        "firm_id": verified_firm_id,
        "status": "approved" if is_admin else "pending",  # Admin entries auto-approved
        "idempotency_key": idempotency_key,
        "created_at": now,
        "created_by": current_user.get("id"),
        "created_by_name": current_user.get("full_name") or current_user.get("username"),
        "deleted_at": None
    }

    # If admin, auto-approve
    if is_admin:
        entry_dict["approved_at"] = now
        entry_dict["approved_by"] = current_user.get("id")
        entry_dict["approved_by_name"] = current_user.get("full_name") or current_user.get("username")

    try:
        await database.db.cash_flow_entries.insert_one(entry_dict)
    except DuplicateKeyError:
        # A concurrent retry won the unique index race; replay only an identical entry.
        existing_entry = await database.db.cash_flow_entries.find_one({
            "idempotency_key": idempotency_key,
            "created_by": current_user.get("id"),
            "firm_id": verified_firm_id,
            "deleted_at": None,
        })
        if not existing_entry:
            raise HTTPException(status_code=503, detail="Could not safely confirm cash flow entry.")
        existing_fingerprint = (
            existing_entry.get("firm_id", "NJ"), existing_entry.get("user_id"),
            existing_entry.get("entry_type"), round(existing_entry.get("amount", 0), 2),
            existing_entry.get("payment_method"), existing_entry.get("reference") or "",
            existing_entry.get("description") or "", existing_entry.get("entry_date") or "",
        )
        if existing_fingerprint != idempotency_fingerprint:
            raise HTTPException(status_code=409, detail="Idempotency-Key was already used for different cash flow details.")
        return {"success": True, "message": "Entry already created (idempotent replay)", "id": existing_entry["id"], "status": existing_entry["status"]}

    # Notify admins when a staff entry needs approval (in-app + push). Best-effort.
    if entry_dict.get("status") == "pending":
        try:
            from app.utils.notify import notify_admins
            await notify_admins(
                title="Cash flow entry pending",
                body=f"₹{entry_dict.get('amount', 0):,.0f} entry needs your approval.",
                url="/cash-flow", ntype="cash_flow", tag="cash_flow",
            )
        except Exception as e:
            logging.warning(f"cash flow notify failed: {e}")

    # If approved, recalculate balance
    if entry_dict["status"] == "approved":
        await recalculate_user_balance(entry_data.user_id)

    # Audit log
    await create_audit_log(
        action="cash_flow_entry_created",
        resource_type="cash_flow",
        user=current_user,
        details={
            "entry_id": entry_id,
            "user_id": entry_data.user_id,
            "user_name": cf_user.get("name"),
            "entry_type": entry_data.entry_type,
            "amount": entry_data.amount,
            "auto_approved": is_admin
        }
    )

    return {
        "success": True,
        "message": "Entry created" + (" and approved" if is_admin else ", pending approval"),
        "id": entry_id,
        "status": entry_dict["status"]
    }


@router.get("/cash-flow/entries")
async def list_cash_flow_entries(
    request: Request,
    user_id: Optional[str] = None,
    status: Optional[str] = None,
    entry_type: Optional[str] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    firm_id: Optional[str] = "NJ",
    page: int = 1,
    page_size: int = Query(50, ge=1, le=200),
    current_user: dict = Depends(get_current_user)
):
    """List cash flow entries with filters"""
    if not await check_module_access(current_user):
        raise HTTPException(status_code=403, detail="Access denied to cash flow module")

    firm_id = verify_firm_access(firm_id or "NJ", request)
    query: dict = {"deleted_at": None}

    if user_id:
        query["user_id"] = user_id

    if status and status in ["pending", "approved", "rejected"]:
        query["status"] = status

    if entry_type and entry_type in ["in", "out"]:
        query["entry_type"] = entry_type

    if start_date:
        query["entry_date"] = query.get("entry_date", {})
        query["entry_date"]["$gte"] = start_date

    if end_date:
        query["entry_date"] = query.get("entry_date", {})
        query["entry_date"]["$lte"] = end_date

    # Firm filter — NJ includes legacy records with no firm_id
    if firm_id and firm_id != "NJ":
        query["firm_id"] = firm_id
    else:
        query["$or"] = [
            {"firm_id": "NJ"},
            {"firm_id": None},
            {"firm_id": {"$exists": False}},
        ]

    # Get total count
    total = await database.db.cash_flow_entries.count_documents(query)

    # Get entries with pagination
    skip = (page - 1) * page_size
    entries = await database.db.cash_flow_entries.find(query).sort("entry_date", -1).skip(skip).limit(page_size).to_list(length=None)

    # Enrich with user names
    user_ids = list(set(e["user_id"] for e in entries))
    users = await database.db.cash_flow_users.find({"id": {"$in": user_ids}}).to_list(length=None)
    user_map = {u["id"]: u["name"] for u in users}

    for entry in entries:
        entry["user_name"] = user_map.get(entry["user_id"], "Unknown")

    return {
        "entries": sanitize_doc(entries),
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": (total + page_size - 1) // page_size
    }


@router.post("/cash-flow/entries/{entry_id}/approve")
async def approve_cash_flow_entry(
    request: Request,
    entry_id: str,
    current_user: dict = Depends(get_current_user),
    _: None = Depends(_entry_guard)
):
    """Approve a pending cash flow entry (admin only)"""
    if current_user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Only admin can approve entries")

    entry = await database.db.cash_flow_entries.find_one({
        "id": entry_id,
        "deleted_at": None
    })

    if not entry:
        raise HTTPException(status_code=404, detail="Entry not found")

    if entry["status"] != "pending":
        raise HTTPException(status_code=400, detail=f"Entry is already {entry['status']}")

    now = get_ist_now_isoformat()

    # ATOMIC GUARD: only approve if STILL pending. Prevents a double-approve race
    # (two admins / a retry) from re-running the balance recalc on an entry that
    # was already approved or rejected in the gap after the read above.
    approve_result = await database.db.cash_flow_entries.update_one(
        {"id": entry_id, "status": "pending"},
        {
            "$set": {
                "status": "approved",
                "approved_at": now,
                "approved_by": current_user.get("id"),
                "approved_by_name": current_user.get("full_name") or current_user.get("username")
            }
        }
    )
    if approve_result.matched_count == 0:
        raise HTTPException(status_code=409, detail="Entry was just approved or rejected by someone else. Please refresh.")

    # Recalculate user balance
    await recalculate_user_balance(entry["user_id"])

    # Audit log
    await create_audit_log(
        action="cash_flow_entry_approved",
        resource_type="cash_flow",
        user=current_user,
        details={"entry_id": entry_id, "amount": entry["amount"]}
    )

    return {"success": True, "message": "Entry approved successfully"}


@router.post("/cash-flow/entries/{entry_id}/reject")
async def reject_cash_flow_entry(
    request: Request,
    entry_id: str,
    reason: Optional[str] = None,
    current_user: dict = Depends(get_current_user),
    _: None = Depends(_entry_guard)
):
    """Reject a pending cash flow entry (admin only)"""
    if current_user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Only admin can reject entries")

    entry = await database.db.cash_flow_entries.find_one({
        "id": entry_id,
        "deleted_at": None
    })

    if not entry:
        raise HTTPException(status_code=404, detail="Entry not found")

    if entry["status"] != "pending":
        raise HTTPException(status_code=400, detail=f"Entry is already {entry['status']}")

    now = get_ist_now_isoformat()

    # ATOMIC GUARD: only reject if STILL pending (mirror of approve guard).
    reject_result = await database.db.cash_flow_entries.update_one(
        {"id": entry_id, "status": "pending"},
        {
            "$set": {
                "status": "rejected",
                "rejected_at": now,
                "rejected_by": current_user.get("id"),
                "rejected_by_name": current_user.get("full_name") or current_user.get("username"),
                "rejected_reason": reason
            }
        }
    )
    if reject_result.matched_count == 0:
        raise HTTPException(status_code=409, detail="Entry was just approved or rejected by someone else. Please refresh.")

    # Audit log
    await create_audit_log(
        action="cash_flow_entry_rejected",
        resource_type="cash_flow",
        user=current_user,
        details={"entry_id": entry_id, "reason": reason}
    )

    return {"success": True, "message": "Entry rejected"}


@router.delete("/cash-flow/entries/{entry_id}")
async def delete_cash_flow_entry(
    request: Request,
    entry_id: str,
    current_user: dict = Depends(get_current_user),
    _: None = Depends(_entry_guard)
):
    """Delete a cash flow entry (only pending entries, or admin)"""
    entry = await database.db.cash_flow_entries.find_one({
        "id": entry_id,
        "deleted_at": None
    })

    if not entry:
        raise HTTPException(status_code=404, detail="Entry not found")

    # Only creator can delete pending entries, admin can delete any
    is_admin = current_user.get("role") == "admin"
    is_creator = entry.get("created_by") == current_user.get("id")

    if entry["status"] != "pending" and not is_admin:
        raise HTTPException(status_code=403, detail="Can only delete pending entries")

    if not is_admin and not is_creator:
        raise HTTPException(status_code=403, detail="Not authorized to delete this entry")

    # If approved entry, need to recalculate balance
    was_approved = entry["status"] == "approved"
    user_id = entry["user_id"]

    await database.db.cash_flow_entries.update_one(
        {"id": entry_id},
        {"$set": {"deleted_at": get_ist_now_isoformat()}}
    )

    # Recalculate balance if needed
    if was_approved:
        await recalculate_user_balance(user_id)

    return {"success": True, "message": "Entry deleted successfully"}


# ==================== SUMMARY ====================

@router.get("/cash-flow/summary")
async def get_cash_flow_summary(
    request: Request,
    firm_id: Optional[str] = "NJ",
    current_user: dict = Depends(get_current_user)
):
    """Get cash flow summary statistics

    Admin-only — exposes aggregate totals (balance, in/out, pending approvals).
    Staff with module access can still create/list their own entries via the
    other endpoints; only the firm-wide totals are restricted.
    """
    if current_user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Cash flow totals are admin-only")

    firm_id = verify_firm_access(firm_id or "NJ", request)

    # Build firm filter for entries — NJ includes legacy records with no firm_id
    if firm_id and firm_id != "NJ":
        entry_firm_filter: dict = {"firm_id": firm_id}
    else:
        entry_firm_filter = {
            "$or": [
                {"firm_id": "NJ"},
                {"firm_id": None},
                {"firm_id": {"$exists": False}},
            ]
        }

    # Count users (users are firm-agnostic; entries are firm-scoped)
    total_users = await database.db.cash_flow_users.count_documents({"deleted_at": None})
    active_users = await database.db.cash_flow_users.count_documents({"deleted_at": None, "is_active": True})

    # Derive totals directly from firm-scoped approved entries
    entries = await database.db.cash_flow_entries.find({
        "status": "approved",
        "deleted_at": None,
        **entry_firm_filter,
    }).to_list(length=None)
    total_in = sum(e.get("amount", 0) for e in entries if e.get("entry_type") == "in")
    total_out = sum(e.get("amount", 0) for e in entries if e.get("entry_type") == "out")
    total_balance = total_in - total_out

    # Count pending approvals for this firm
    pending_approvals = await database.db.cash_flow_entries.count_documents({
        "status": "pending",
        "deleted_at": None,
        **entry_firm_filter,
    })

    return {
        "total_users": total_users,
        "active_users": active_users,
        "total_balance": total_balance,
        "total_in": total_in,
        "total_out": total_out,
        "pending_approvals": pending_approvals,
        "firm_id": firm_id or "NJ",
    }
