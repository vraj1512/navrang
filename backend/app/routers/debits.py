"""
Customer Debits API Routes
Customer debt tracking and payment management
"""
from fastapi import APIRouter, Depends, HTTPException, Request
from datetime import datetime, timezone, date
from typing import Optional
import logging
import uuid

# Import dependencies from app/
from app import database
from app.models.debit import CustomerDebit, CustomerDebitCreate, CustomerDebitUpdate, CustomerDebitPayment, CustomerDebitPaymentCreate
from app.models.user import UserRole
from app.utils.audit import create_audit_log
from app.utils.pagination import paginate_results
from app.dependencies import get_current_user, require_role

# Import rate limiter from main server
from slowapi import Limiter
from slowapi.util import get_remote_address
limiter = Limiter(key_func=get_remote_address)

router = APIRouter()


@router.post("/customer-debits", response_model=CustomerDebit)
@limiter.limit("60/minute")  # P0-5: Rate limit financial transactions
async def create_customer_debit(
    request: Request,
    debit: CustomerDebitCreate,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Create customer debit entry (when customer owes money)"""

    # Get customer info
    customer = await database.db.customers.find_one({"id": debit.customer_id})
    if not customer:
        raise HTTPException(status_code=404, detail="Customer not found")

    debit_data = debit.dict()
    debit_data.update({
        "id": str(uuid.uuid4()),
        "customer_name": customer["name"],
        "remaining_amount": debit.debit_amount,
        "created_by": current_user["username"],
        "created_at": datetime.now(timezone.utc).isoformat(),
        "due_date": debit.due_date.isoformat() if debit.due_date and hasattr(debit.due_date, 'isoformat') else debit.due_date
    })

    await database.db.customer_debits.insert_one(debit_data)
    return CustomerDebit(**debit_data)

@router.get("/customer-debits")
async def get_customer_debits(
    page: int = 1,
    page_size: int = 50,
    customer_id: Optional[str] = None,
    status: Optional[str] = None,
    _: dict = Depends(get_current_user)
):
    """Get customer debits with pagination and optional filters"""

    query = {}
    if customer_id:
        query["customer_id"] = customer_id
    if status:
        query["status"] = status

    result = await paginate_results(
        collection=database.db.customer_debits,
        query=query,
        page=page,
        page_size=page_size,
        sort_by="created_at",
        sort_order=-1
    )

    debits = result["items"]

    # BUG FIX #10: Update overdue status with proper date comparison
    today = date.today()
    for debit in debits:
        try:
            # Safely check and update overdue status
            if debit.get("status") == "pending" and debit.get("due_date"):
                # Parse due_date to date object for proper comparison
                try:
                    # Handle both string and date object formats
                    due_date_value = debit["due_date"]
                    if isinstance(due_date_value, str):
                        due_date_obj = datetime.fromisoformat(due_date_value).date()
                    elif isinstance(due_date_value, date):
                        due_date_obj = due_date_value
                    elif isinstance(due_date_value, datetime):
                        due_date_obj = due_date_value.date()
                    else:
                        logging.warning(f"Unsupported due_date type for debit {debit.get('id')}: {type(due_date_value)}")
                        continue

                    # Proper date comparison (not string comparison)
                    if due_date_obj < today:
                        days_overdue = (today - due_date_obj).days

                        await database.db.customer_debits.update_one(
                            {"id": debit["id"]},
                            {"$set": {"status": "overdue", "days_overdue": days_overdue}}
                        )
                        debit["status"] = "overdue"
                        debit["days_overdue"] = days_overdue
                except (ValueError, AttributeError, TypeError) as e:
                    # Log parsing error but continue processing
                    logging.warning(f"Failed to parse due_date for debit {debit.get('id')}: {e}")
                    continue
        except Exception as e:
            # Log error but continue with other debits
            logging.error(f"Error processing debit {debit.get('id')}: {e}")
            continue

    # Transform to CustomerDebit models with error handling
    valid_debits = []
    for debit in debits:
        try:
            valid_debits.append(CustomerDebit(**debit).dict())
        except Exception as e:
            # Log model validation error but continue
            logging.error(f"Failed to validate debit {debit.get('id')}: {e}")
            # Include raw debit data as fallback
            valid_debits.append(debit)

    result["items"] = valid_debits
    return result

@router.post("/customer-debits/{debit_id}/payments", response_model=CustomerDebitPayment)
async def record_debit_payment(
    debit_id: str,
    payment: CustomerDebitPaymentCreate,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Record payment against customer debit"""

    # Get debit
    debit = await database.db.customer_debits.find_one({"id": debit_id})
    if not debit:
        raise HTTPException(status_code=404, detail="Customer debit not found")

    if payment.payment_amount <= 0:
        raise HTTPException(status_code=400, detail="Payment amount must be greater than 0")

    # CRITICAL FIX #17: Pre-check for overpayment (informative error)
    # Note: This is still a race condition check, but the atomic operation below is the real protection
    current_remaining = debit["remaining_amount"]
    if payment.payment_amount > current_remaining:
        raise HTTPException(
            status_code=400,
            detail=f"Payment amount ₹{payment.payment_amount} exceeds remaining debit amount ₹{current_remaining:.2f}"
        )

    # Create payment record object (but don't insert yet)
    payment_data = payment.dict()
    payment_data.update({
        "id": str(uuid.uuid4()),
        "debit_id": debit_id,
        "customer_id": debit["customer_id"],
        "created_by": current_user["username"],
        "created_at": datetime.now(timezone.utc).isoformat(),
        "payment_date": payment.payment_date.isoformat() if hasattr(payment.payment_date, 'isoformat') else payment.payment_date
    })

    # CRITICAL FIX #17: Use atomic conditional update to prevent overpayment race conditions
    # Update paid_amount ONLY if remaining_amount is sufficient (prevents concurrent overpayment)
    result = await database.db.customer_debits.find_one_and_update(
        {
            "id": debit_id,
            "remaining_amount": {"$gte": payment.payment_amount}  # Atomic check: remaining >= payment
        },
        {
            "$inc": {"paid_amount": payment.payment_amount},
            "$set": {"updated_at": datetime.now(timezone.utc).isoformat()}
        },
        return_document=True  # Return updated document
    )

    if not result:
        # Payment was rejected due to insufficient balance (race condition detected)
        raise HTTPException(
            status_code=409,
            detail=f"Payment rejected: insufficient balance. Another payment may have been processed simultaneously. Current remaining: ₹{debit['remaining_amount']:.2f}"
        )

    # Payment accepted - now save the payment record
    await database.db.customer_debit_payments.insert_one(payment_data)

    # AUDIT LOG: Debit payment recorded
    await create_audit_log(
        action="payment",
        resource_type="customer_debit_payment",
        resource_id=payment_data["id"],
        user=current_user,
        details={
            "customer_id": debit["customer_id"],
            "debit_id": debit_id,
            "amount": payment.payment_amount,
            "payment_method": payment.payment_method
        }
    )

    # Recalculate status and remaining based on atomic result
    new_paid_amount = result.get("paid_amount", 0.0)
    new_remaining = result["debit_amount"] - new_paid_amount
    status = "paid" if new_remaining <= 0 else ("partial" if new_paid_amount > 0 else "pending")

    # Update status and remaining amount
    await database.db.customer_debits.update_one(
        {"id": debit_id},
        {"$set": {
            "remaining_amount": max(0, new_remaining),  # Never negative
            "status": status
        }}
    )

    return CustomerDebitPayment(**payment_data)

@router.get("/customer-debits/{debit_id}/payments")
async def get_debit_payments(
    debit_id: str,
    _: dict = Depends(get_current_user)
):
    """Get all payments for a customer debit"""
    payments = await database.db.customer_debit_payments.find({"debit_id": debit_id}).sort("payment_date", -1).to_list(length=None)
    return [CustomerDebitPayment(**payment) for payment in payments]

@router.put("/customer-debits/{debit_id}", response_model=CustomerDebit)
async def update_customer_debit(
    debit_id: str,
    debit_update: CustomerDebitUpdate,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Update customer debit entry (supports partial updates)"""

    existing_debit = await database.db.customer_debits.find_one({"id": debit_id})
    if not existing_debit:
        raise HTTPException(status_code=404, detail="Customer debit not found")

    # Build update dict with only provided fields
    update_dict = {"updated_at": datetime.now(timezone.utc).isoformat()}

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
    updated_debit = await database.db.customer_debits.find_one_and_update(
        {
            "id": debit_id,
            "paid_amount": existing_debit.get("paid_amount", 0)  # Ensure paid_amount hasn't changed
        },
        {"$set": update_dict},
        return_document=True
    )

    # If update failed, a concurrent payment was recorded
    if not updated_debit:
        # Check if debit still exists
        still_exists = await database.db.customer_debits.find_one({"id": debit_id})
        if not still_exists:
            raise HTTPException(status_code=404, detail="Customer debit not found")
        # Debit exists but paid_amount changed - concurrent payment detected
        raise HTTPException(
            status_code=409,
            detail="Debit was updated with a payment while you were editing. Please refresh and try again."
        )

    return CustomerDebit(**updated_debit)

@router.delete("/customer-debits/{debit_id}")
async def delete_customer_debit(
    debit_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Delete customer debit entry (Admin/Staff only, with approval for non-admin)"""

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
                "submitted_at": datetime.now(timezone.utc).isoformat(),
                "status": "pending"
            }

            await database.db.pending_approvals.insert_one(approval_data)
            return {
                "message": "Debit deletion request submitted for admin approval",
                "approval_id": approval_data["id"],
                "requires_approval": True
            }

    # Admin or approved user can delete directly
    debit = await database.db.customer_debits.find_one({"id": debit_id})
    if not debit:
        raise HTTPException(status_code=404, detail="Customer debit not found")

    # CRITICAL FIX #58: Admin can delete debits with payments (cascade delete)
    # Previous: Blocked deletion if payments exist (too restrictive!)
    # Now: Admins can delete - also cascade delete associated payments

    is_admin = current_user["role"] == UserRole.ADMIN.value
    payments_count = await database.db.customer_debit_payments.count_documents({"debit_id": debit_id})

    if payments_count > 0:
        if is_admin:
            # CRITICAL FIX #3: Audit log each payment before cascade delete
            payments = await database.db.customer_debit_payments.find({"debit_id": debit_id}).to_list(None)
            for payment in payments:
                await create_audit_log(
                    action="cascade_delete",
                    resource_type="customer_debit_payment",
                    resource_id=payment["id"],
                    user=current_user,
                    details={
                        "deleted_amount": payment["payment_amount"],
                        "payment_date": payment.get("payment_date"),
                        "parent_debit_id": debit_id,
                        "customer_id": payment.get("customer_id")
                    }
                )

            # Admin can force delete - cascade delete payments first
            await database.db.customer_debit_payments.delete_many({"debit_id": debit_id})
            logging.warning(f"Admin {current_user['username']} cascade deleted {payments_count} payments for debit {debit_id}")
        else:
            # Staff cannot delete debits with payments
            raise HTTPException(
                status_code=400,
                detail=f"Cannot delete customer debit - it has {payments_count} payment(s) recorded. Only admin can delete debits with payments."
            )

    # Delete debit
    result = await database.db.customer_debits.delete_one({"id": debit_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Customer debit not found")

    return {"message": "Customer debit deleted successfully", "payments_deleted": payments_count if is_admin else 0}
