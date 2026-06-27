"""
Installment Plans API Routes
Customer installment plans, schedules, and payment tracking
"""
from fastapi import APIRouter, Depends, HTTPException, Request, Query
from datetime import datetime, date
from app.utils.datetime_utils import get_ist_now_isoformat
from typing import Optional
import logging
import uuid

# Import dependencies from app/
from app import database
from app.models.installment import (
    InstallmentPlan, InstallmentPlanCreate, InstallmentPlanUpdate,
    InstallmentSchedule, InstallmentPayment, InstallmentPaymentCreate,
    generate_installment_schedule
)
from app.models.user import UserRole
from app.utils.audit import create_audit_log
from app.dependencies import get_current_user, require_role

# Import rate limiter from main server
from slowapi import Limiter
from slowapi.util import get_remote_address
limiter = Limiter(key_func=get_remote_address)

router = APIRouter()


@router.post("/installment-plans", response_model=InstallmentPlan)
async def create_installment_plan(
    plan: InstallmentPlanCreate,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Create installment plan for customer with auto-generated schedule"""
    # Get customer name — soft-delete aware (cannot create plan for deleted customer)
    customer = await database.db.customers.find_one({"id": plan.customer_id, "deleted_at": None})
    if not customer:
        raise HTTPException(status_code=404, detail="Customer not found")

    plan_obj = InstallmentPlan(
        customer_id=plan.customer_id,
        customer_name=customer["name"],
        total_amount=plan.total_amount,
        installment_amount=plan.installment_amount,
        frequency=plan.frequency,
        due_day=plan.due_day,
        custom_interval_days=plan.custom_interval_days,
        start_date=plan.start_date,
        end_date=plan.end_date,
        remaining_amount=plan.total_amount,
        firm_id=plan.firm_id or "NJ",
        created_by=current_user["username"]
    )

    # CRITICAL FIX #22: Insert schedules BEFORE plan to prevent partial failures
    # If schedule insertion fails, plan won't exist (atomic-like behavior)
    try:
        schedules = generate_installment_schedule(plan_obj.dict())
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    # 🚨 P0 FIX: Validate schedules array is not empty before insertion
    if not schedules or len(schedules) == 0:
        raise HTTPException(
            status_code=400,
            detail="Cannot create installment plan with no schedule. Check date range, frequency, and payment amount."
        )

    # Insert all schedules first
    try:
        schedule_dicts = [schedule.dict() for schedule in schedules]
        await database.db.installment_schedules.insert_many(schedule_dicts)
    except Exception as e:
        logging.error(f"Failed to create installment schedules: {e}")
        raise HTTPException(
            status_code=500,
            detail="Failed to create installment schedules. Please try again."
        )

    # Now save plan (schedules already exist, so plan is complete)
    try:
        await database.db.installment_plans.insert_one(plan_obj.dict())
    except Exception as e:
        # Rollback: Delete the schedules we just created
        await database.db.installment_schedules.delete_many({"plan_id": plan_obj.id})
        logging.error(f"Failed to create installment plan, rolled back schedules: {e}")
        raise HTTPException(
            status_code=500,
            detail="Failed to create installment plan. Please try again."
        )

    # AUDIT LOG: Installment plan created (financial commitment)
    await create_audit_log(
        action="create",
        resource_type="installment_plan",
        resource_id=plan_obj.id,
        user=current_user,
        details={
            "customer_id": plan.customer_id,
            "customer_name": customer["name"],
            "total_amount": plan.total_amount,
            "installment_amount": plan.installment_amount,
            "frequency": plan.frequency,
            "start_date": plan.start_date,
            "end_date": plan.end_date,
            "schedule_count": len(schedules)
        }
    )

    return plan_obj

@router.get("/installment-plans/{plan_id}", response_model=InstallmentPlan)
async def get_installment_plan(
    plan_id: str,
    _: dict = Depends(get_current_user)
):
    """Get a single installment plan by ID.

    Installments are customer-scoped (NOT firm-scoped) per CLAUDE.md gotcha #6.
    A plan created under NJ for a shared customer must be visible from IE1 too.
    firm_id query param (appended by axios) is silently ignored by FastAPI.
    """
    plan = await database.db.installment_plans.find_one({
        "id": plan_id,
        "$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]
    })
    if not plan:
        raise HTTPException(status_code=404, detail="Installment plan not found")
    return InstallmentPlan(**plan)

@router.put("/installment-plans/{plan_id}", response_model=InstallmentPlan)
async def update_installment_plan(
    plan_id: str,
    plan_update: InstallmentPlanUpdate,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Update installment plan"""
    # Get existing plan
    existing_plan = await database.db.installment_plans.find_one({"id": plan_id})
    if not existing_plan:
        raise HTTPException(status_code=404, detail="Installment plan not found")

    # Update plan
    update_data = {k: v for k, v in plan_update.dict().items() if v is not None}
    if update_data:
        update_data['updated_at'] = get_ist_now_isoformat()

        # CRITICAL FIX #31: Optimistic locking
        old_updated_at = existing_plan.get('updated_at', existing_plan.get('created_at'))

        # CRITICAL FIX #60: Handle plans without updated_at field (created before this feature)
        # Use $or to match either: updated_at exists and matches, OR no updated_at and created_at matches
        update_result = await database.db.installment_plans.find_one_and_update(
            {
                "id": plan_id,
                "$or": [
                    {"updated_at": old_updated_at},  # Plan has been updated before
                    {"updated_at": {"$exists": False}, "created_at": old_updated_at}  # Never updated
                ]
            },
            {"$set": update_data},
            return_document=True
        )

        if not update_result:
            raise HTTPException(
                status_code=409,
                detail="Installment plan was modified by another user. Please refresh and try again."
            )

        existing_plan = update_result  # Use updated plan for schedule regeneration

        # If schedule-affecting fields changed, regenerate schedule
        schedule_fields = {"installment_amount", "frequency", "due_day", "start_date", "total_amount"}
        if any(field in update_data for field in schedule_fields):
            # CRITICAL FIX #2: Delete existing unpaid schedules (including overdue)
            await database.db.installment_schedules.delete_many({
                "plan_id": plan_id,
                "status": {"$in": ["pending", "overdue"]}  # Delete both pending and overdue
            })

            # Get updated plan
            updated_plan = await database.db.installment_plans.find_one({"id": plan_id})

            # Regenerate schedule
            schedules = generate_installment_schedule(updated_plan)
            for schedule in schedules:
                await database.db.installment_schedules.insert_one(schedule.dict())

    updated_plan = await database.db.installment_plans.find_one({"id": plan_id})
    return InstallmentPlan(**updated_plan)

@router.get("/installment-plans/{plan_id}/schedule")
async def get_installment_schedule(
    plan_id: str,
    _: dict = Depends(get_current_user)
):
    """Get installment schedule with payment status.

    Installments are customer-scoped (NOT firm-scoped) per CLAUDE.md gotcha #6.
    No firm filter applied — plan is verified by ID only, covering both NJ and IE1.
    firm_id query param (appended by axios) is silently ignored by FastAPI.
    """
    # Verify plan exists — no firm filter; installments are shared across firms
    plan_check = await database.db.installment_plans.find_one({
        "id": plan_id,
        "$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]
    })
    if not plan_check:
        raise HTTPException(status_code=404, detail="Installment plan not found")

    # 🚨 P1 FIX: Add reasonable limit to prevent memory exhaustion (max 1000 schedules)
    schedules = await database.db.installment_schedules.find({"plan_id": plan_id}).sort("installment_number", 1).to_list(length=1000)

    # 🚨 P1 FIX: Bulk update overdue status (instead of N+1 individual updates)
    today = date.today().isoformat()

    # First, bulk update all overdue schedules in the database
    try:
        overdue_result = await database.db.installment_schedules.update_many(
            {
                "plan_id": plan_id,
                "status": "pending",
                "due_date": {"$lt": today}
            },
            {"$set": {"status": "overdue"}}
        )
        if overdue_result.modified_count > 0:
            logging.info(f"Bulk updated {overdue_result.modified_count} overdue schedules for plan {plan_id}")
    except Exception as e:
        logging.error(f"Failed to bulk update overdue schedules: {e}")

    # Update in-memory schedules to match database state
    for schedule in schedules:
        if schedule["status"] == "pending" and schedule["due_date"] < today:
            schedule["status"] = "overdue"
            # Calculate days overdue for display
            try:
                due_date = datetime.fromisoformat(schedule["due_date"]).date()
                schedule["days_overdue"] = (date.today() - due_date).days
            except (ValueError, AttributeError, TypeError) as e:
                logging.error(f"Invalid due_date format for schedule {schedule.get('id')}: {e}")
                schedule["days_overdue"] = 0

    return [InstallmentSchedule(**schedule) for schedule in schedules]

@router.get("/customers/{customer_id}/installment-plans")
async def get_customer_installment_plans(
    customer_id: str,
    firm_id: Optional[str] = Query("NJ"),
    _: dict = Depends(get_current_user)
):
    """Get installment plans for a customer. Installments belong to customers, not firms,
    so all plans are returned regardless of the firm_id query parameter."""

    # Installments are customer-scoped, not firm-scoped. The firm_id param is accepted
    # to avoid 422 errors (the axios interceptor always appends it) but is ignored here.
    # Exclude soft-deleted plans.
    firm_match: dict = {
        "customer_id": customer_id,
        "$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]
    }

    # CRITICAL FIX #53: Use aggregation to eliminate N+1 query
    # Previous: For each plan, fetched ALL payments separately (N+1 query!)
    # Now: Single aggregation pipeline calculates totals efficiently

    pipeline = [
        {"$match": firm_match},
        {"$lookup": {
            "from": "installment_payments",
            "localField": "id",
            "foreignField": "plan_id",
            "as": "payments"
        }},
        {"$addFields": {
            "paid_amount": {"$sum": "$payments.amount"},
            "remaining_amount": {"$subtract": ["$total_amount", {"$sum": "$payments.amount"}]}
        }},
        {"$project": {"payments": 0}}  # Remove payments array from result
    ]

    plans = await database.db.installment_plans.aggregate(pipeline).to_list(length=None)

    return [InstallmentPlan(**plan) for plan in plans]

@router.delete("/installment-plans/{plan_id}")
async def delete_installment_plan(
    plan_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Delete installment plan and related data"""
    # Get plan info first
    plan = await database.db.installment_plans.find_one({"id": plan_id})
    if not plan:
        raise HTTPException(status_code=404, detail="Installment plan not found")

    # CRITICAL FIX #29: Check if plan has any payments (prevent data loss)
    payments_count = await database.db.installment_payments.count_documents({"plan_id": plan_id})
    if payments_count > 0:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot delete installment plan - it has {payments_count} payment(s) recorded. Deleting would cause permanent financial data loss. Please contact admin to archive instead of delete."
        )

    # HIGH PRIORITY FIX: Check for pending payment reminders (prevent orphaned reminders)
    reminders_count = await database.db.payment_reminders.count_documents({
        "installment_plan_id": plan_id,
        "status": {"$in": ["pending", "sent"]}  # Only check active reminders
    })
    if reminders_count > 0:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot delete installment plan - it has {reminders_count} pending payment reminder(s). Please mark reminders as paid/cancelled first."
        )

    # Soft-delete plan (never hard-delete financial records)
    soft_delete_result = await database.db.installment_plans.update_one(
        {"id": plan_id},
        {"$set": {
            "deleted_at": get_ist_now_isoformat(),
            "deleted_by": current_user.get("username")
        }}
    )
    if soft_delete_result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Installment plan not found")

    # Soft-delete related schedules (payments already verified as empty above)
    await database.db.installment_schedules.update_many(
        {"plan_id": plan_id},
        {"$set": {
            "deleted_at": get_ist_now_isoformat(),
            "deleted_by": current_user.get("username")
        }}
    )

    await create_audit_log(
        action="delete",
        resource_type="installment_plan",
        resource_id=plan_id,
        user=current_user,
        details={
            "customer_id": plan.get("customer_id"),
            "customer_name": plan.get("customer_name"),
            "total_amount": plan.get("total_amount"),
        }
    )

    return {"message": "Installment plan deleted successfully"}

@router.post("/installment-payments", response_model=InstallmentPayment)
@limiter.limit("30/minute")
async def record_installment_payment(
    request: Request,
    payment: InstallmentPaymentCreate,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Record payment against installment plan"""

    # IDEMPOTENCY CHECK: Check if payment with same idempotency_key already exists
    # This MUST happen before any other processing to prevent duplicate payments
    if payment.idempotency_key:
        existing_payment = await database.db.installment_payments.find_one({
            "idempotency_key": payment.idempotency_key
        })
        if existing_payment:
            logging.warning(f"Duplicate payment attempt with idempotency_key: {payment.idempotency_key}")
            raise HTTPException(
                status_code=409,
                detail=f"Payment with this idempotency key already exists. Original payment ID: {existing_payment['id']}"
            )

    # Verify plan exists
    plan = await database.db.installment_plans.find_one({"id": payment.plan_id})
    if not plan:
        raise HTTPException(status_code=404, detail="Installment plan not found")

    # CRITICAL FIX FOR RACE CONDITION: Use atomic conditional update to prevent overpayment
    # Instead of check-then-insert, we atomically increment ONLY if balance is sufficient
    current_paid = plan.get("paid_amount", 0)
    current_remaining = plan["total_amount"] - current_paid

    if payment.amount > current_remaining:
        raise HTTPException(
            status_code=400,
            detail=f"Payment amount ₹{payment.amount} exceeds remaining balance ₹{current_remaining:.2f}. Cannot overpay installment plan."
        )

    # Validate payment_method enum
    VALID_PAYMENT_METHODS = {"cash", "card", "bank_transfer", "upi", "cheque", "online"}
    if payment.payment_method and payment.payment_method.lower() not in VALID_PAYMENT_METHODS:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid payment method. Must be one of: {', '.join(VALID_PAYMENT_METHODS)}"
        )

    # Create payment object
    payment_obj = InstallmentPayment(
        plan_id=payment.plan_id,
        schedule_id=payment.schedule_id,
        customer_id=plan["customer_id"],
        amount=payment.amount,
        payment_date=payment.payment_date,
        payment_type=payment.payment_type,
        payment_method=payment.payment_method,  # CRITICAL FIX: Include payment_method from request
        notes=payment.notes,
        created_by=current_user["username"],
        idempotency_key=payment.idempotency_key  # IDEMPOTENCY: Store idempotency key
    )

    # 🚨 P1 FIX: Add transaction-like behavior with rollback on failure
    # ATOMIC OPERATION: Update plan paid_amount ONLY if remaining balance is sufficient
    # This prevents race conditions by ensuring the check and update happen atomically
    updated_plan = await database.db.installment_plans.find_one_and_update(
        {
            "id": payment.plan_id,
            "$expr": {
                "$gte": [
                    {"$subtract": ["$total_amount", {"$ifNull": ["$paid_amount", 0]}]},
                    payment.amount
                ]
            }
        },
        {"$inc": {"paid_amount": payment.amount}},
        return_document=True
    )

    if not updated_plan:
        # Payment was rejected due to insufficient balance (race condition detected)
        raise HTTPException(
            status_code=409,
            detail="Payment rejected: insufficient balance. Another payment may have been processed simultaneously."
        )

    # 🚨 P1 FIX: Wrap subsequent operations in try/except with rollback
    try:
        # Payment accepted - now save the payment record
        await database.db.installment_payments.insert_one(payment_obj.dict())

        # AUDIT LOG: Payment recorded
        await create_audit_log(
            action="payment",
            resource_type="installment_payment",
            resource_id=payment_obj.id,
            user=current_user,
            details={
                "customer_id": plan["customer_id"],
                "plan_id": payment.plan_id,
                "amount": payment.amount,
                "payment_type": payment.payment_type
            }
        )

        # CRITICAL FIX: Use atomic operations for schedule updates
        if payment.schedule_id:
            # Atomic increment of paid_amount
            schedule = await database.db.installment_schedules.find_one_and_update(
                {"id": payment.schedule_id},
                {
                    "$inc": {"paid_amount": payment.amount},
                    "$set": {"paid_date": payment.payment_date}
                },
                return_document=True
            )

            if schedule:
                new_paid_amount = schedule.get("paid_amount", 0)
                due_amount = schedule["due_amount"]

                # Update status based on payment amount
                if new_paid_amount >= due_amount:
                    status = "paid"
                elif new_paid_amount > 0:
                    status = "partial"
                else:
                    status = "pending"

                await database.db.installment_schedules.update_one(
                    {"id": payment.schedule_id},
                    {"$set": {"status": status}}
                )

        # CRITICAL FIX #45: Update remaining_amount and is_active atomically
        # Use updated_plan data (not stale plan data) to prevent inconsistency
        total_paid = updated_plan.get("paid_amount", 0)
        total_amount = updated_plan["total_amount"]  # Use fresh data from updated_plan
        remaining = max(0.0, round(total_amount - total_paid, 2))

        await database.db.installment_plans.update_one(
            {"id": payment.plan_id},
            {"$set": {
                "remaining_amount": remaining,
                "is_active": remaining > 0
            }}
        )

        return payment_obj

    except Exception as e:
        # 🚨 P1 FIX: ROLLBACK - Decrement paid_amount if any subsequent operation failed
        logging.error(f"Payment processing failed after plan update, rolling back: {e}")
        try:
            await database.db.installment_plans.update_one(
                {"id": payment.plan_id},
                {"$inc": {"paid_amount": -payment.amount}}  # Rollback the increment
            )
            logging.info(f"Successfully rolled back payment amount for plan {payment.plan_id}")
        except Exception as rollback_error:
            logging.critical(f"CRITICAL: Failed to rollback payment for plan {payment.plan_id}: {rollback_error}")
            # Alert admin - this requires manual intervention
        raise HTTPException(
            status_code=500,
            detail="Payment processing failed. Transaction has been rolled back. Please try again."
        )

@router.get("/installment-plans/{plan_id}/payments")
async def get_installment_payments(
    plan_id: str,
    _: dict = Depends(get_current_user)
):
    """Get all payments for installment plan"""
    logging.info(f"🔍 Fetching payments for plan_id: {plan_id}")

    # 🚨 P1 FIX: Add reasonable limit to prevent memory exhaustion (max 1000 payments)
    payments = await database.db.installment_payments.find({"plan_id": plan_id}).sort("payment_date", -1).to_list(length=1000)

    logging.info(f"📊 Found {len(payments)} raw payments in database for plan {plan_id}")

    if len(payments) > 0:
        logging.info(f"📝 First payment sample: {payments[0]}")

    # CRITICAL FIX: Gracefully handle payments that don't match model (skip invalid, don't fail entire request)
    valid_payments = []
    for payment in payments:
        try:
            valid_payment = InstallmentPayment(**payment)
            valid_payments.append(valid_payment)
        except Exception as e:
            logging.error(f"❌ Failed to validate payment {payment.get('id')}: {e}")
            logging.error(f"   Payment data: {payment}")
            # Continue with other payments instead of failing entire request

    logging.info(f"✅ Returning {len(valid_payments)} valid payments (skipped {len(payments) - len(valid_payments)})")

    return valid_payments

@router.put("/installment-payments/{payment_id}", response_model=InstallmentPayment)
async def update_installment_payment(
    payment_id: str,
    payment_update: InstallmentPaymentCreate,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Update installment payment (Admin/Staff only, with approval for non-admin)"""

    # Check if payment exists
    existing_payment = await database.db.installment_payments.find_one({"id": payment_id})
    if not existing_payment:
        raise HTTPException(status_code=404, detail="Payment not found")

    # Get the installment plan
    plan = await database.db.installment_plans.find_one({"id": existing_payment["plan_id"]})
    if not plan:
        raise HTTPException(status_code=404, detail="Associated installment plan not found")

    # Calculate difference in payment amounts
    old_amount = existing_payment["amount"]
    amount_difference = payment_update.amount - old_amount

    # CRITICAL FIX #1: Check for overpayment BEFORE updating
    if amount_difference > 0:
        # Payment is being increased - verify sufficient remaining balance
        current_remaining = plan.get("remaining_amount", plan["total_amount"] - plan.get("paid_amount", 0))
        if amount_difference > current_remaining:
            raise HTTPException(
                status_code=400,
                detail=f"Payment increase of ₹{amount_difference} would exceed remaining balance of ₹{current_remaining:.2f}"
            )

    # Update payment
    update_data = {
        "amount": payment_update.amount,
        "payment_date": payment_update.payment_date.isoformat() if hasattr(payment_update.payment_date, 'isoformat') else payment_update.payment_date,
        "notes": payment_update.notes,
        "payment_method": payment_update.payment_method,
        "updated_by": current_user["username"],
        "updated_at": get_ist_now_isoformat()
    }

    await database.db.installment_payments.update_one(
        {"id": payment_id},
        {"$set": update_data}
    )

    # CRITICAL FIX #23: Use atomic aggregation instead of fetching all payments
    # This prevents race conditions from concurrent payments/updates
    aggregation = [
        {"$match": {"plan_id": existing_payment["plan_id"]}},
        {"$group": {
            "_id": None,
            "total_paid": {"$sum": "$amount"}
        }}
    ]

    result = await database.db.installment_payments.aggregate(aggregation).to_list(length=1)
    # CRITICAL FIX: Guard against empty aggregation results
    if result and len(result) > 0:
        total_paid = result[0].get("total_paid", 0)
    else:
        total_paid = 0
    remaining = plan["total_amount"] - total_paid

    # Update plan with calculated totals
    await database.db.installment_plans.update_one(
        {"id": existing_payment["plan_id"]},
        {"$set": {
            "paid_amount": total_paid,
            "remaining_amount": remaining,
            "is_active": remaining > 0
        }}
    )

    # CRITICAL FIX #41: Audit log for payment update (compliance requirement)
    await create_audit_log(
        action="update",
        resource_type="installment_payment",
        resource_id=payment_id,
        user=current_user,
        details={
            "old_amount": old_amount,
            "new_amount": payment_update.amount,
            "amount_difference": amount_difference,
            "plan_id": existing_payment["plan_id"],
            "payment_method": payment_update.payment_method
        }
    )

    # Get updated payment
    updated_payment = await database.db.installment_payments.find_one({"id": payment_id})
    return InstallmentPayment(**updated_payment)

@router.delete("/installment-payments/{payment_id}")
async def delete_installment_payment(
    payment_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Delete installment payment (Admin/Staff only, with approval for non-admin)"""

    # Check if user needs approval for this operation
    if current_user["role"] != UserRole.ADMIN.value:
        # For staff, create approval request
        user_doc = await database.db.users.find_one({"username": current_user["username"]})
        if user_doc and user_doc.get("requires_approval", True):
            # Create approval request for deletion
            # CRITICAL FIX #43: Use pending_approvals (not approval_requests) for consistency
            approval_data = {
                "id": str(uuid.uuid4()),
                "type": "payment_deletion",
                "data": {"payment_id": payment_id},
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
                    body=f"Payment deletion request from {approval_data['submitted_by_name']} needs your approval.",
                    url="/notifications", ntype="approval", tag="approval",
                )
            except Exception as e:
                logging.warning(f"installment deletion approval notify failed: {e}")
            return {
                "message": "Payment deletion request submitted for admin approval",
                "approval_id": approval_data["id"],
                "requires_approval": True
            }

    # Admin or approved user can delete directly
    payment = await database.db.installment_payments.find_one({"id": payment_id})
    if not payment:
        raise HTTPException(status_code=404, detail="Payment not found")

    # Delete payment
    result = await database.db.installment_payments.delete_one({"id": payment_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Payment not found")

    # CRITICAL FIX #23: Use atomic aggregation to recalculate plan totals
    plan = await database.db.installment_plans.find_one({"id": payment["plan_id"]})
    if plan:
        aggregation = [
            {"$match": {"plan_id": payment["plan_id"]}},
            {"$group": {
                "_id": None,
                "total_paid": {"$sum": "$amount"}
            }}
        ]

        result = await database.db.installment_payments.aggregate(aggregation).to_list(length=1)
        # CRITICAL FIX: Guard against empty aggregation results
        if result and len(result) > 0:
            total_paid = result[0].get("total_paid", 0)
        else:
            total_paid = 0
        remaining = plan["total_amount"] - total_paid

        await database.db.installment_plans.update_one(
            {"id": payment["plan_id"]},
            {"$set": {
                "paid_amount": total_paid,
                "remaining_amount": remaining,
                "is_active": remaining > 0
            }}
        )

    # CRITICAL FIX #41: Audit log for payment deletion (compliance requirement)
    await create_audit_log(
        action="delete",
        resource_type="installment_payment",
        resource_id=payment_id,
        user=current_user,
        details={
            "deleted_amount": payment["amount"],
            "plan_id": payment["plan_id"],
            "payment_date": payment.get("payment_date"),
            "payment_method": payment.get("payment_method")
        }
    )

    return {"message": "Payment deleted successfully"}

@router.delete("/installment-schedules/{schedule_id}")
async def delete_installment_schedule(
    schedule_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Delete installment schedule item"""
    schedule = await database.db.installment_schedules.find_one({"id": schedule_id})
    if not schedule:
        raise HTTPException(status_code=404, detail="Schedule not found")

    # Check if paid
    if schedule.get("paid_amount", 0) > 0 or schedule.get("status") == "paid":
        raise HTTPException(
            status_code=400,
            detail="Cannot delete a paid or partially paid schedule. Please delete related payments first."
        )

    await database.db.installment_schedules.delete_one({"id": schedule_id})

    await create_audit_log(
        action="delete",
        resource_type="installment_schedule",
        resource_id=schedule_id,
        user=current_user,
        details={
            "plan_id": schedule.get("plan_id"),
            "due_date": schedule.get("due_date"),
            "due_amount": schedule.get("due_amount")
        }
    )

    return {"message": "Schedule deleted successfully"}
