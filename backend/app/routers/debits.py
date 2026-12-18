"""
Customer Debits API Routes
Customer debt tracking and payment management
"""
from fastapi import APIRouter, Depends, HTTPException, Request
from datetime import date
from app.utils.datetime_utils import get_ist_now_isoformat
from typing import Optional
import hashlib
import json
import logging
import uuid
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

# Import dependencies from app/
from app import database
from app.models.debit import CustomerDebit, CustomerDebitCreate, CustomerDebitUpdate, CustomerDebitPayment, CustomerDebitPaymentCreate
from app.models.user import UserRole
from app.utils.audit import create_audit_log
from app.utils.pagination import paginate_results
from app.dependencies import require_customer_finance_access, require_role, verify_firm_access
from app.routers.customer_household import _udhar_total



router = APIRouter()


def _firm_scope(firm_id: str) -> dict:
    if firm_id == "IE1":
        return {"$or": [{"firm_id": "IE1"}, {"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
    return {
        "$or": [
            {"firm_id": "NJ"},
            {"firm_id": None},
            {"firm_id": {"$exists": False}},
        ]
    }


def _active_debit_query(debit_id: str, firm_id: str) -> dict:
    return {
        "id": debit_id,
        "$and": [
            _firm_scope(firm_id),
            {"$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]},
        ],
    }


async def _get_active_debit_for_firm(debit_id: str, firm_id: str) -> dict:
    debit = await database.db.customer_debits.find_one(_active_debit_query(debit_id, firm_id))
    if not debit:
        raise HTTPException(status_code=404, detail="Customer debit not found")
    return debit


def _debit_payment_fingerprint(
    debit_id: str,
    payment: CustomerDebitPaymentCreate,
) -> str:
    """Bind an idempotency key to one debit payment request."""
    payment_date = payment.payment_date.isoformat() if hasattr(payment.payment_date, "isoformat") else str(payment.payment_date)
    canonical = {
        "debit_id": debit_id,
        "payment_amount": round(float(payment.payment_amount), 2),
        "payment_date": payment_date,
        "payment_method": (payment.payment_method or "").strip().lower(),
        "notes": (payment.notes or "").strip(),
    }
    encoded = json.dumps(canonical, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def _stored_debit_payment_fingerprint(payment: dict) -> str:
    stored = payment.get("idempotency_fingerprint")
    if stored:
        return str(stored)
    return _debit_payment_fingerprint(
        payment.get("debit_id", ""),
        CustomerDebitPaymentCreate(
            payment_amount=payment["payment_amount"],
            payment_date=payment.get("payment_date"),
            payment_method=payment.get("payment_method", "cash"),
            notes=payment.get("notes"),
        ),
    )


def _idempotent_debit_payment_replay(payment: dict, expected_fingerprint: str) -> CustomerDebitPayment:
    if _stored_debit_payment_fingerprint(payment) != expected_fingerprint:
        raise HTTPException(
            status_code=409,
            detail="Idempotency key was already used with different payment details.",
        )
    return CustomerDebitPayment(**payment)


async def _record_debit_payment_atomic(
    debit_id: str,
    payment: CustomerDebitPaymentCreate,
    current_user: dict,
) -> tuple[CustomerDebitPayment, dict, bool]:
    """Commit the debit balance, payment row, and debit status as one transaction."""
    client = database.get_mongo_client()
    if client is None:
        raise HTTPException(
            status_code=503,
            detail="Debit payment safety transaction is unavailable. No payment was recorded.",
        )

    caller_key = (payment.idempotency_key or "").strip() or None
    request_fingerprint = _debit_payment_fingerprint(debit_id, payment)

    async def payment_transaction(session):
        if caller_key:
            existing_payment = await database.db.customer_debit_payments.find_one(
                {"idempotency_key": caller_key},
                session=session,
            )
            if existing_payment:
                return _idempotent_debit_payment_replay(existing_payment, request_fingerprint), None, True

        debit = await database.db.customer_debits.find_one(
            {
                "id": debit_id,
                "$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}],
            },
            session=session,
        )
        if not debit:
            raise HTTPException(status_code=404, detail="Customer debit not found")

        current_remaining = float(debit.get("remaining_amount", 0) or 0)
        if payment.payment_amount > current_remaining:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Payment amount ₹{payment.payment_amount} exceeds remaining debit amount "
                    f"₹{current_remaining:.2f}"
                ),
            )

        payment_data = payment.model_dump()
        payment_data.update({
            "id": str(uuid.uuid4()),
            "debit_id": debit_id,
            "customer_id": debit["customer_id"],
            "created_by": current_user["username"],
            "created_at": get_ist_now_isoformat(),
            "payment_date": payment.payment_date.isoformat() if hasattr(payment.payment_date, "isoformat") else payment.payment_date,
            "idempotency_key": caller_key,
        })
        if caller_key:
            payment_data["idempotency_fingerprint"] = request_fingerprint

        updated_debit = await database.db.customer_debits.find_one_and_update(
            {
                "id": debit_id,
                "remaining_amount": {"$gte": payment.payment_amount},
                "$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}],
            },
            {
                "$inc": {
                    "paid_amount": payment.payment_amount,
                    "remaining_amount": -payment.payment_amount,
                },
                "$set": {"updated_at": get_ist_now_isoformat()},
            },
            return_document=ReturnDocument.AFTER,
            session=session,
        )
        if not updated_debit:
            raise HTTPException(
                status_code=409,
                detail="Payment could not be recorded because the debit balance changed. Please refresh and try again.",
            )

        paid_amount = float(updated_debit.get("paid_amount", 0) or 0)
        remaining_amount = max(0.0, round(float(updated_debit.get("remaining_amount", 0) or 0), 2))
        status = "paid" if remaining_amount <= 0 else ("partial" if paid_amount > 0 else "pending")

        await database.db.customer_debit_payments.insert_one(payment_data, session=session)
        await database.db.customer_debits.update_one(
            {"id": debit_id},
            {"$set": {"remaining_amount": remaining_amount, "status": status}},
            session=session,
        )
        return CustomerDebitPayment(**payment_data), updated_debit, False

    try:
        async with await client.start_session() as session:
            return await session.with_transaction(payment_transaction)
    except DuplicateKeyError:
        if caller_key:
            existing_payment = await database.db.customer_debit_payments.find_one(
                {"idempotency_key": caller_key}
            )
            if existing_payment:
                return _idempotent_debit_payment_replay(existing_payment, request_fingerprint), None, True
        raise


@router.post("/customer-debits", response_model=CustomerDebit)
async def create_customer_debit(
    request: Request,
    debit: CustomerDebitCreate,
    firm_id: str = "NJ",
    current_user: dict = Depends(require_customer_finance_access)
):
    """Create customer debit entry (when customer owes money)"""

    verified_firm_id = verify_firm_access(firm_id, request)

    # Get customer info — soft-delete aware (cannot create new debit for deleted customer)
    customer = await database.db.customers.find_one({"id": debit.customer_id, "deleted_at": None})
    if not customer:
        raise HTTPException(status_code=404, detail="Customer not found")

    debit_data = debit.model_dump()
    debit_data.update({
        "id": str(uuid.uuid4()),
        "customer_name": customer["name"],
        "remaining_amount": debit.debit_amount,
        "firm_id": verified_firm_id,
        "created_by": current_user["username"],
        "created_at": get_ist_now_isoformat(),
        "due_date": debit.due_date.isoformat() if debit.due_date and hasattr(debit.due_date, 'isoformat') else debit.due_date
    })

    await database.db.customer_debits.insert_one(debit_data)

    # AUDIT LOG: Debit created (financial mutation)
    await create_audit_log(
        action="create",
        resource_type="customer_debit",
        resource_id=debit_data["id"],
        user=current_user,
        details={
            "customer_id": debit.customer_id,
            "customer_name": customer["name"],
            "debit_amount": debit.debit_amount,
            "description": (debit.description or "")[:200],
            "due_date": debit_data["due_date"],
            "payment_method": debit.payment_method
        },
        ip_address=request.client.host if request.client else None
    )

    return CustomerDebit(**debit_data)

async def _update_overdue_debits(query: dict):
    """Helper: bulk-mark debits as overdue. Called from the dedicated admin endpoint only."""
    today = date.today().isoformat()
    overdue_query = {
        **query,
        "status": {"$in": ["pending", "partial"]},
        "due_date": {"$ne": None, "$lt": today},
        # SOFT DELETE: Only process non-deleted debits
        "$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]
    }
    result = await database.db.customer_debits.update_many(
        overdue_query,
        {"$set": {"status": "overdue"}}
    )
    return result.modified_count


@router.post("/customer-debits/update-overdue")
async def update_overdue_debits(
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Manually trigger overdue status update. Run from admin panel or scheduler."""
    updated = await _update_overdue_debits({})
    logging.info(f"Admin {current_user['username']} triggered overdue update: {updated} debits marked overdue")
    return {"updated": updated}


@router.get("/customer-debits")
async def get_customer_debits(
    request: Request,
    page: int = 1,
    page_size: int = 50,
    customer_id: Optional[str] = None,
    status: Optional[str] = None,
    firm_id: Optional[str] = "NJ",
    include_deleted_customers: bool = False,
    current_user: dict = Depends(require_customer_finance_access)
):
    """Get customer debits with pagination and optional filters.

    By default, hides debits whose owning customer has been soft-deleted (admin can override
    with include_deleted_customers=true to reconcile orphaned balances).
    """
    firm_id = verify_firm_access(firm_id or "NJ", request)

    query: dict = {}
    if customer_id:
        query["customer_id"] = customer_id
    if status:
        query["status"] = status
    # Firm filter — NJ includes legacy records with no firm_id
    if firm_id and firm_id != "NJ":
        query["firm_id"] = firm_id
    else:
        query["$or"] = [
            {"firm_id": "NJ"},
            {"firm_id": None},
            {"firm_id": {"$exists": False}},
        ]

    # SOFT DELETE: Exclude soft-deleted debit records
    query["$and"] = [
        {"$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]}
    ]

    # SOFT DELETE: Exclude debits whose customer was soft-deleted (unless explicitly requested by admin)
    if not include_deleted_customers:
        deleted_ids = []
        async for c in database.db.customers.find(
            {"deleted_at": {"$ne": None}},
            {"id": 1}
        ):
            cid = c.get("id")
            if cid:
                deleted_ids.append(cid)
        if deleted_ids:
            query["customer_id"] = query.get("customer_id") or {"$nin": deleted_ids}
            # If both customer_id filter and deleted-list need to combine, ensure $nin honored
            if isinstance(query["customer_id"], str):
                # caller asked for a specific customer — only return if not soft-deleted
                if query["customer_id"] in deleted_ids:
                    return {"items": [], "total": 0, "page": page, "page_size": page_size, "total_pages": 0}

    # Fetch paginated results
    result = await paginate_results(
        collection=database.db.customer_debits,
        query=query,
        page=page,
        page_size=page_size,
        sort_by="created_at",
        sort_order=-1
    )

    debits = result["items"]

    # Transform to CustomerDebit models with error handling
    valid_debits = []
    for debit in debits:
        try:
            valid_debits.append(CustomerDebit(**debit).model_dump())
        except Exception as e:
            # Log model validation error but continue
            logging.error(f"Failed to validate debit {debit.get('id')}: {e}")
            # 🔒 FIX: Exclude MongoDB _id field before returning raw data
            debit_copy = {k: v for k, v in debit.items() if k != '_id'}
            valid_debits.append(debit_copy)

    result["items"] = valid_debits
    return result

@router.post("/customer-debits/{debit_id}/payments", response_model=CustomerDebitPayment)
async def record_debit_payment(
    request: Request,
    debit_id: str,
    payment: CustomerDebitPaymentCreate,
    firm_id: str = "NJ",
    current_user: dict = Depends(require_customer_finance_access)
):
    """Record a payment without separating the debit balance from its ledger row."""
    verified_firm_id = verify_firm_access(firm_id, request)
    await _get_active_debit_for_firm(debit_id, verified_firm_id)
    payment_record, debit, replayed = await _record_debit_payment_atomic(
        debit_id,
        payment,
        current_user,
    )

    if not replayed:
        try:
            await create_audit_log(
                action="payment",
                resource_type="customer_debit_payment",
                resource_id=payment_record.id,
                user=current_user,
                details={
                    "customer_id": payment_record.customer_id,
                    "debit_id": debit_id,
                    "amount": payment.payment_amount,
                    "payment_method": payment.payment_method,
                },
                ip_address=request.client.host if request.client else None,
            )
        except Exception as exc:
            # Audit availability must not make a committed payment appear to fail.
            logging.warning("Debit payment audit failed for %s: %s", payment_record.id, exc)

    return payment_record

@router.get("/customer-debits/{debit_id}/payments")
async def get_debit_payments(
    request: Request,
    debit_id: str,
    firm_id: str = "NJ",
    _: dict = Depends(require_customer_finance_access)
):
    """Get all payments for a customer debit"""
    verified_firm_id = verify_firm_access(firm_id, request)
    await _get_active_debit_for_firm(debit_id, verified_firm_id)
    # 🚨 P1 FIX: Add reasonable limit to prevent memory exhaustion (max 1000 payments per debit)
    payments = await database.db.customer_debit_payments.find({"debit_id": debit_id}).sort("payment_date", -1).to_list(length=1000)
    return [CustomerDebitPayment(**payment) for payment in payments]

@router.put("/customer-debits/{debit_id}", response_model=CustomerDebit)
async def update_customer_debit(
    request: Request,
    debit_id: str,
    debit_update: CustomerDebitUpdate,
    firm_id: str = "NJ",
    current_user: dict = Depends(require_customer_finance_access)
):
    """Update customer debit entry (supports partial updates)"""

    verified_firm_id = verify_firm_access(firm_id, request)
    existing_debit = await _get_active_debit_for_firm(debit_id, verified_firm_id)

    # Build update dict with only provided fields
    update_dict = {"updated_at": get_ist_now_isoformat()}

    # Handle customer change (fetch new customer name)
    if debit_update.customer_id is not None:
        customer = await database.db.customers.find_one({"id": debit_update.customer_id})
        if not customer:
            raise HTTPException(status_code=404, detail="Customer not found")
        update_dict["customer_id"] = debit_update.customer_id
        update_dict["customer_name"] = customer["name"]

    # Add other fields if provided
    if debit_update.debit_amount is not None:
        update_dict["debit_amount"] = debit_update.debit_amount
    if debit_update.description is not None:
        update_dict["description"] = debit_update.description
    if debit_update.due_date is not None:
        update_dict["due_date"] = debit_update.due_date.isoformat() if hasattr(debit_update.due_date, 'isoformat') else debit_update.due_date
    if debit_update.follow_up_date is not None:
        update_dict["follow_up_date"] = debit_update.follow_up_date.isoformat() if hasattr(debit_update.follow_up_date, 'isoformat') else debit_update.follow_up_date
    if debit_update.payment_method is not None:
        update_dict["payment_method"] = debit_update.payment_method

    # Recalculate remaining_amount and status only if debit_amount changed
    if debit_update.debit_amount is not None:
        paid_amount = existing_debit.get("paid_amount", 0)
        remaining = debit_update.debit_amount - paid_amount
        update_dict["remaining_amount"] = remaining
        # Update status based on payment
        if remaining <= 0:
            update_dict["status"] = "paid"
        elif paid_amount > 0:
            update_dict["status"] = "partial"
        else:
            update_dict["status"] = "pending"

    # CRITICAL FIX #4: Perform update with optimistic locking to prevent race conditions
    # Only update if paid_amount hasn't changed since we fetched it
    update_query = _active_debit_query(debit_id, verified_firm_id)
    update_query["paid_amount"] = existing_debit.get("paid_amount", 0)
    updated_debit = await database.db.customer_debits.find_one_and_update(
        update_query,
        {"$set": update_dict},
        return_document=True
    )

    # If update failed, a concurrent payment was recorded
    if not updated_debit:
        # Check if debit still exists
        still_exists = await database.db.customer_debits.find_one(_active_debit_query(debit_id, verified_firm_id))
        if not still_exists:
            raise HTTPException(status_code=404, detail="Customer debit not found")
        # Debit exists but paid_amount changed - concurrent payment detected
        raise HTTPException(
            status_code=409,
            detail="Debit was updated with a payment while you were editing. Please refresh and try again."
        )

    # AUDIT LOG: Debit updated (financial mutation)
    await create_audit_log(
        action="update",
        resource_type="customer_debit",
        resource_id=debit_id,
        user=current_user,
        details={
            "customer_id": updated_debit.get("customer_id"),
            "old_debit_amount": existing_debit.get("debit_amount"),
            "new_debit_amount": updated_debit.get("debit_amount"),
            "old_status": existing_debit.get("status"),
            "new_status": updated_debit.get("status"),
            "fields_changed": [k for k in update_dict.keys() if k != "updated_at"]
        }
    )

    return CustomerDebit(**updated_debit)

@router.delete("/customer-debits/{debit_id}")
async def delete_customer_debit(
    request: Request,
    debit_id: str,
    firm_id: str = "NJ",
    current_user: dict = Depends(require_customer_finance_access)
):
    """Soft-delete a debit while retaining its immutable payment history."""

    verified_firm_id = verify_firm_access(firm_id, request)
    debit = await _get_active_debit_for_firm(debit_id, verified_firm_id)

    # Check if user needs approval for this operation
    if current_user["role"] != UserRole.ADMIN.value:
        # For staff, create approval request
        user_doc = await database.db.users.find_one({"username": current_user["username"]})
        if user_doc and user_doc.get("requires_approval", True):
            # Create approval request for deletion
            # CRITICAL FIX #43: Use pending_approvals (not approval_requests) for consistency
            approval_data = {
                "id": str(uuid.uuid4()),
                "type": "debit_deletion",
                "data": {"debit_id": debit_id},
                "submitted_by": current_user.get("user_id", current_user["username"]),
                "submitted_by_name": current_user.get("full_name", current_user["username"]),
                "submitted_at": get_ist_now_isoformat(),
                "status": "pending"
            }

            await database.db.pending_approvals.insert_one(approval_data)
            # Notify admins (in-app feed + push). Best-effort — never block submit.
            try:
                from app.utils.notify import notify_admins
                await notify_admins(
                    title="New approval pending",
                    body=f"Debit deletion request from {approval_data['submitted_by_name']} needs your approval.",
                    url="/notifications", ntype="approval", tag="approval",
                )
            except Exception as e:
                logging.warning(f"debit deletion approval notify failed: {e}")
            return {
                "message": "Debit deletion request submitted for admin approval",
                "approval_id": approval_data["id"],
                "requires_approval": True
            }

    is_admin = current_user["role"] == UserRole.ADMIN.value
    payments_count = await database.db.customer_debit_payments.count_documents({"debit_id": debit_id})

    if payments_count > 0 and not is_admin:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot delete customer debit - it has {payments_count} payment(s) recorded. Only admin can archive debits with payments."
        )
    # Payment rows are immutable financial evidence. They remain linked to the
    # soft-deleted parent so Trash restore and later reconciliation are complete.

    # SOFT DELETE: Never hard-delete financial records — mark with deleted_at timestamp
    soft_delete_result = await database.db.customer_debits.update_one(
        _active_debit_query(debit_id, verified_firm_id),
        {"$set": {
            "deleted_at": get_ist_now_isoformat(),
            "deleted_by": current_user.get("username")
        }}
    )
    if soft_delete_result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Customer debit not found")

    # AUDIT LOG: Debit soft-deleted (financial mutation)
    await create_audit_log(
        action="delete",
        resource_type="customer_debit",
        resource_id=debit_id,
        user=current_user,
        details={
            "customer_id": debit.get("customer_id"),
            "customer_name": debit.get("customer_name"),
            "debit_amount": debit.get("debit_amount"),
            "remaining_amount": debit.get("remaining_amount"),
            "payments_deleted": 0,
            "payments_retained": payments_count,
            "soft_delete": True
        }
    )

    return {
        "message": "Customer debit archived successfully",
        "payments_deleted": 0,
        "payments_retained": payments_count,
    }


@router.get("/customers/{customer_id}/udhar")
async def get_customer_udhar_balance(
    customer_id: str,
    request: Request,
    firm_id: str = "NJ",
    _: dict = Depends(require_customer_finance_access)
):
    """Return the outstanding udhar (debit) balance for a single customer."""
    firm_id = verify_firm_access(firm_id, request)

    # Verify customer exists and is not soft-deleted
    customer = await database.db.customers.find_one({"id": customer_id, "deleted_at": None})
    if not customer:
        raise HTTPException(status_code=404, detail="Customer not found")

    balance = await _udhar_total([customer_id], firm_id)
    return {
        "customer_id": customer_id,
        "customer_name": customer.get("name", ""),
        "udhar_balance": round(float(balance or 0), 2),
        "firm_id": firm_id,
    }
