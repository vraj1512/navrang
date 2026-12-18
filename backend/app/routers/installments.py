"""
Installment Plans API Routes
Customer installment plans, schedules, and payment tracking
"""
from fastapi import APIRouter, Depends, HTTPException, Request, Query
from datetime import datetime, date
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
from app.models.installment import (
    InstallmentPlan, InstallmentPlanCreate, InstallmentPlanUpdate,
    InstallmentSchedule, InstallmentPayment, InstallmentPaymentCreate,
    generate_installment_schedule
)
from app.models.user import UserRole
from app.utils.audit import create_audit_log
from app.dependencies import (
    require_installment_access, session_firm, firm_scope_filter, and_query,
    verify_firm_access, ie1_only_customer_ids,
)



router = APIRouter()


async def _plan_or_404_in_firm(plan_id: str, firm: str):
    """Fetch a live plan visible to the caller's firm (audit L6).

    NJ = NJ+legacy plans; IE1 = owner-wide. Used by single reads and as the
    pre-guard on mutations so an NJ session cannot edit or delete an IE1 plan
    by id. Cross-firm payment usability rules (gotcha #6) are untouched.
    """
    plan = await database.db.installment_plans.find_one(and_query(
        {
            "id": plan_id,
            "$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}],
        },
        firm_scope_filter(firm),
    ))
    if not plan:
        raise HTTPException(status_code=404, detail="Installment plan not found")
    return plan


PAYMENT_TOLERANCE = 0.005


def _installment_payment_fingerprint(payment: InstallmentPaymentCreate) -> str:
    """Bind an idempotency key to one normalized installment payment request."""
    payment_date = payment.payment_date.isoformat() if hasattr(payment.payment_date, "isoformat") else str(payment.payment_date)
    canonical = {
        "plan_id": payment.plan_id,
        "schedule_id": payment.schedule_id or None,
        "amount": round(float(payment.amount), 2),
        "payment_date": payment_date,
        "payment_type": (payment.payment_type or "regular").strip().lower(),
        "payment_method": (payment.payment_method or "cash").strip().lower(),
        "notes": (payment.notes or "").strip(),
    }
    encoded = json.dumps(canonical, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def _stored_installment_payment_fingerprint(payment: dict) -> str:
    stored = payment.get("idempotency_fingerprint")
    if stored:
        return str(stored)
    return _installment_payment_fingerprint(
        InstallmentPaymentCreate(
            plan_id=payment["plan_id"],
            schedule_id=payment.get("schedule_id"),
            amount=payment["amount"],
            payment_date=payment["payment_date"],
            payment_type=payment.get("payment_type", "regular"),
            payment_method=payment.get("payment_method", "cash"),
            notes=payment.get("notes"),
        )
    )


def _idempotent_installment_payment_replay(
    payment: dict,
    expected_fingerprint: str,
) -> InstallmentPayment:
    if _stored_installment_payment_fingerprint(payment) != expected_fingerprint:
        raise HTTPException(
            status_code=409,
            detail="Idempotency key was already used with different payment details.",
        )
    return InstallmentPayment(**payment)


def _validate_payment_method(payment_method: Optional[str]) -> None:
    valid_payment_methods = {"cash", "card", "bank_transfer", "upi", "cheque", "online"}
    if payment_method and payment_method.lower() not in valid_payment_methods:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid payment method. Must be one of: {', '.join(sorted(valid_payment_methods))}",
        )


async def _set_installment_plan_payment_total(
    plan: dict,
    total_paid: float,
    *,
    session,
) -> dict:
    """Set derived plan totals with a compare-and-set guard inside a transaction."""
    total_amount = round(float(plan["total_amount"]), 2)
    total_paid = round(float(total_paid), 2)
    if total_paid < -PAYMENT_TOLERANCE:
        raise HTTPException(status_code=409, detail="Installment plan payment total is inconsistent. Please contact an administrator.")
    if total_paid > total_amount + PAYMENT_TOLERANCE:
        raise HTTPException(status_code=400, detail="Payment amount exceeds remaining installment balance.")

    total_paid = min(max(total_paid, 0.0), total_amount)
    previous_paid = plan.get("paid_amount", 0)
    match = {"id": plan["id"]}
    if "paid_amount" in plan:
        match["paid_amount"] = previous_paid
    else:
        match["paid_amount"] = {"$exists": False}

    remaining_amount = max(round(total_amount - total_paid, 2), 0.0)
    updated_plan = await database.db.installment_plans.find_one_and_update(
        match,
        {"$set": {
            "paid_amount": total_paid,
            "remaining_amount": remaining_amount,
            "is_active": remaining_amount > PAYMENT_TOLERANCE,
            "updated_at": get_ist_now_isoformat(),
        }},
        return_document=ReturnDocument.AFTER,
        session=session,
    )
    if not updated_plan:
        raise HTTPException(
            status_code=409,
            detail="Installment plan changed while recording the payment. Please refresh and try again.",
        )
    return updated_plan


async def _adjust_installment_schedule_payment(
    schedule_id: str,
    plan_id: str,
    amount_delta: float,
    payment_date: str,
    *,
    session,
) -> None:
    """Keep a schedule's displayed paid amount/status aligned with its payment ledger."""
    schedule = await database.db.installment_schedules.find_one(
        {"id": schedule_id, "plan_id": plan_id},
        session=session,
    )
    if not schedule:
        raise HTTPException(status_code=400, detail="Payment schedule does not belong to the installment plan.")

    paid_amount = round(float(schedule.get("paid_amount", 0) or 0) + amount_delta, 2)
    if paid_amount < -PAYMENT_TOLERANCE:
        raise HTTPException(status_code=409, detail="Installment schedule payment total is inconsistent. Please contact an administrator.")
    paid_amount = max(paid_amount, 0.0)
    due_amount = round(float(schedule["due_amount"]), 2)
    if amount_delta > 0 and paid_amount > due_amount + PAYMENT_TOLERANCE:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Payment exceeds this schedule installment by "
                f"₹{paid_amount - due_amount:.2f}. Allocate the excess to another installment."
            ),
        )
    if paid_amount >= due_amount - PAYMENT_TOLERANCE:
        status = "paid"
    elif paid_amount > PAYMENT_TOLERANCE:
        status = "partial"
    elif str(schedule.get("due_date", "")) < date.today().isoformat():
        status = "overdue"
    else:
        status = "pending"

    await database.db.installment_schedules.update_one(
        {"id": schedule_id, "plan_id": plan_id},
        {"$set": {
            "paid_amount": paid_amount,
            "status": status,
            "paid_date": payment_date if paid_amount > PAYMENT_TOLERANCE else None,
        }},
        session=session,
    )


async def _record_installment_payment_atomic(
    payment: InstallmentPaymentCreate,
    current_user: dict,
) -> tuple[InstallmentPayment, dict, bool]:
    """Commit a payment row, plan total, and optional schedule together."""
    client = database.get_mongo_client()
    if client is None:
        raise HTTPException(
            status_code=503,
            detail="Installment payment safety transaction is unavailable. No payment was recorded.",
        )

    caller_key = (payment.idempotency_key or "").strip() or None
    request_fingerprint = _installment_payment_fingerprint(payment)

    async def payment_transaction(session):
        if caller_key:
            existing_payment = await database.db.installment_payments.find_one(
                {"idempotency_key": caller_key},
                session=session,
            )
            if existing_payment:
                return _idempotent_installment_payment_replay(existing_payment, request_fingerprint), None, True

        plan = await database.db.installment_plans.find_one(
            {"id": payment.plan_id, "$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]},
            session=session,
        )
        if not plan:
            raise HTTPException(status_code=404, detail="Installment plan not found")

        current_paid = float(plan.get("paid_amount", 0) or 0)
        updated_plan = await _set_installment_plan_payment_total(
            plan,
            current_paid + float(payment.amount),
            session=session,
        )

        payment_obj = InstallmentPayment(
            plan_id=payment.plan_id,
            schedule_id=payment.schedule_id,
            customer_id=plan["customer_id"],
            amount=payment.amount,
            payment_date=payment.payment_date,
            payment_type=payment.payment_type,
            payment_method=payment.payment_method,
            notes=payment.notes,
            created_by=current_user["username"],
            idempotency_key=caller_key,
        )
        payment_document = payment_obj.model_dump()
        if caller_key:
            payment_document["idempotency_fingerprint"] = request_fingerprint

        await database.db.installment_payments.insert_one(payment_document, session=session)
        if payment.schedule_id:
            await _adjust_installment_schedule_payment(
                payment.schedule_id,
                payment.plan_id,
                float(payment.amount),
                str(payment.payment_date),
                session=session,
            )
        return payment_obj, updated_plan, False

    try:
        async with await client.start_session() as session:
            return await session.with_transaction(payment_transaction)
    except DuplicateKeyError:
        if caller_key:
            existing_payment = await database.db.installment_payments.find_one(
                {"idempotency_key": caller_key}
            )
            if existing_payment:
                return _idempotent_installment_payment_replay(existing_payment, request_fingerprint), None, True
        raise


@router.post("/installment-plans", response_model=InstallmentPlan)
async def create_installment_plan(
    plan: InstallmentPlanCreate,
    request: Request,
    firm_id: Optional[str] = Query(None),
    current_user: dict = Depends(require_installment_access)
):
    """Create installment plan for customer with auto-generated schedule"""
    # L6: creating an IE1 plan needs the IE1 firm token; NJ sessions cannot
    # attach plans to IE1-only customers either. The axios interceptor sends
    # firm_id as a query param; body firm_id is the fallback (same order as
    # advances._resolve_advance_firm).
    create_firm = verify_firm_access(firm_id or plan.firm_id or "NJ", request)
    if create_firm != "IE1" and plan.customer_id in set(await ie1_only_customer_ids()):
        raise HTTPException(status_code=404, detail="Customer not found")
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
        firm_id=create_firm,
        created_by=current_user["username"]
    )

    try:
        schedules = generate_installment_schedule(plan_obj.model_dump())
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    # 🚨 P0 FIX: Validate schedules array is not empty before insertion
    if not schedules or len(schedules) == 0:
        raise HTTPException(
            status_code=400,
            detail="Cannot create installment plan with no schedule. Check date range, frequency, and payment amount."
        )

    client = database.get_mongo_client()
    if client is None:
        raise HTTPException(
            status_code=503,
            detail="Installment plan safety transaction is unavailable. No plan was created.",
        )

    schedule_dicts = [schedule.model_dump() for schedule in schedules]
    try:
        async with await client.start_session() as session:
            async def create_plan_transaction(active_session):
                await database.db.installment_plans.insert_one(plan_obj.model_dump(), session=active_session)
                await database.db.installment_schedules.insert_many(schedule_dicts, session=active_session)
                return plan_obj

            await session.with_transaction(create_plan_transaction)
    except Exception as e:
        logging.error(f"Failed to create installment plan transaction: {e}")
        if isinstance(e, HTTPException):
            raise
        raise HTTPException(
            status_code=500,
            detail="Failed to create installment plan. Please try again."
        )

    # The financial records have committed. An audit outage must not make the
    # client retry and accidentally create a second plan.
    try:
        await create_audit_log(
            action="create",
            resource_type="installment_plan",
            resource_id=plan_obj.id,
            user=current_user,
            firm_id=create_firm,
            details={
                "customer_id": plan.customer_id,
                "customer_name": customer["name"],
                "total_amount": plan.total_amount,
                "installment_amount": plan.installment_amount,
                "frequency": plan.frequency,
                "start_date": plan.start_date,
                "end_date": plan.end_date,
                "schedule_count": len(schedules),
            },
        )
    except Exception as exc:
        logging.warning("Installment plan creation audit failed for %s: %s", plan_obj.id, exc)

    return plan_obj

@router.get("/installment-plans/{plan_id}", response_model=InstallmentPlan)
async def get_installment_plan(
    plan_id: str,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    _: dict = Depends(require_installment_access)
):
    """Get a single installment plan by ID.

    Visibility is firm-scoped (audit L6, same ruling as advances L1): NJ sees
    NJ+legacy plans, IE1 is owner-wide and still sees every plan of a shared
    customer. Cross-firm payment usability is unchanged (gotcha #6 covers
    usage, not NJ visibility of IE1 money).
    """
    firm = session_firm(firm_id, request)
    plan = await _plan_or_404_in_firm(plan_id, firm)
    return InstallmentPlan(**plan)

@router.put("/installment-plans/{plan_id}", response_model=InstallmentPlan)
async def update_installment_plan(
    plan_id: str,
    plan_update: InstallmentPlanUpdate,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_installment_access)
):
    """Update installment plan"""
    # L6: NJ sessions cannot mutate an IE1 plan by id.
    await _plan_or_404_in_firm(plan_id, session_firm(firm_id, request))
    # Get existing plan
    existing_plan = await database.db.installment_plans.find_one({"id": plan_id})
    if not existing_plan:
        raise HTTPException(status_code=404, detail="Installment plan not found")

    update_data = {k: v for k, v in plan_update.model_dump().items() if v is not None}
    if update_data:
        update_data['updated_at'] = get_ist_now_isoformat()
        old_updated_at = existing_plan.get('updated_at', existing_plan.get('created_at'))
        schedule_fields = {"installment_amount", "frequency", "due_day", "start_date", "total_amount"}
        schedule_changes = any(field in update_data for field in schedule_fields)
        proposed_plan = {**existing_plan, **update_data}
        paid_amount = float(existing_plan.get("paid_amount", 0) or 0)
        if float(proposed_plan.get("total_amount", existing_plan["total_amount"])) < paid_amount - PAYMENT_TOLERANCE:
            raise HTTPException(status_code=400, detail="Total amount cannot be reduced below payments already recorded.")

        schedule_dicts = []
        if schedule_changes:
            try:
                schedules = generate_installment_schedule(proposed_plan)
            except ValueError as e:
                raise HTTPException(status_code=400, detail=str(e))
            if not schedules:
                raise HTTPException(status_code=400, detail="Cannot create an installment plan with no schedule.")
            schedule_dicts = [schedule.model_dump() for schedule in schedules]

        client = database.get_mongo_client()
        if client is None:
            raise HTTPException(
                status_code=503,
                detail="Installment plan safety transaction is unavailable. No changes were saved.",
            )

        async def update_plan_transaction(session):
            update_result = await database.db.installment_plans.find_one_and_update(
                {
                    "id": plan_id,
                    "$or": [
                        {"updated_at": old_updated_at},
                        {"updated_at": {"$exists": False}, "created_at": old_updated_at},
                    ],
                },
                {"$set": update_data},
                return_document=ReturnDocument.AFTER,
                session=session,
            )
            if not update_result:
                raise HTTPException(
                    status_code=409,
                    detail="Installment plan was modified by another user. Please refresh and try again.",
                )
            if schedule_changes:
                await database.db.installment_schedules.delete_many(
                    {"plan_id": plan_id, "status": {"$in": ["pending", "overdue"]}},
                    session=session,
                )
                await database.db.installment_schedules.insert_many(schedule_dicts, session=session)
            return update_result

        async with await client.start_session() as session:
            existing_plan = await session.with_transaction(update_plan_transaction)

    return InstallmentPlan(**existing_plan)

@router.get("/installment-plans/{plan_id}/schedule")
async def get_installment_schedule(
    plan_id: str,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    _: dict = Depends(require_installment_access)
):
    """Get installment schedule with payment status.

    Firm-scoped like the plan read (audit L6): NJ cannot enumerate an IE1
    plan's schedule; IE1 owner view sees all plans.
    """
    firm = session_firm(firm_id, request)
    # Verify plan exists in the caller's firm view before touching schedules.
    plan_check = await _plan_or_404_in_firm(plan_id, firm)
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
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    _: dict = Depends(require_installment_access)
):
    """Get installment plans for a customer, firm-scoped (audit L6).

    NJ sees NJ+legacy plans (matching the firm-scoped balance aggregation in
    customers.py); IE1 owner view keeps every plan of the shared customer.
    """
    firm = session_firm(firm_id, request)
    firm_match: dict = and_query(
        {
            "customer_id": customer_id,
            "$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]
        },
        firm_scope_filter(firm),
    )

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
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_installment_access)
):
    """Delete installment plan and related data"""
    # L6: NJ sessions cannot delete an IE1 plan by id.
    plan = await _plan_or_404_in_firm(plan_id, session_firm(firm_id, request))

    # CRITICAL FIX #29: Check if plan has any payments (prevent data loss)
    payments_count = await database.db.installment_payments.count_documents({"plan_id": plan_id})
    if payments_count > 0:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot delete installment plan - it has {payments_count} payment(s) recorded. Deleting would cause permanent financial data loss. Please contact admin to archive instead of delete."
        )

    # Payment reminders: auto-cancel pending ones for this plan instead of
    # blocking the delete. Reminders are notifications, not financial records —
    # leaving them pending would keep re-spawning via the scheduler, and the
    # old "resolve them first" behavior dead-ended the owner (reminders can
    # only be marked paid, which corrupts nothing but is semantically wrong
    # for a deleted plan).
    reminders_result = await database.db.payment_reminders.update_many(
        {"installment_plan_id": plan_id, "status": {"$in": ["pending", "sent", "failed"]}},
        {"$set": {
            "status": "cancelled",
            "cancelled_at": get_ist_now_isoformat(),
            "cancelled_reason": "installment_plan_deleted",
        }}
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
        firm_id=plan.get("firm_id") or "NJ",
        details={
            "customer_id": plan.get("customer_id"),
            "customer_name": plan.get("customer_name"),
            "total_amount": plan.get("total_amount"),
        }
    )

    return {"message": "Installment plan deleted successfully"}

@router.post("/installment-payments", response_model=InstallmentPayment)
async def record_installment_payment(
    request: Request,
    payment: InstallmentPaymentCreate,
    current_user: dict = Depends(require_installment_access)
):
    """Record a payment without separating its ledger and balance state."""
    _validate_payment_method(payment.payment_method)
    # L6: NJ sessions cannot pay into an IE1 plan by id.
    _guard_plan = await _plan_or_404_in_firm(payment.plan_id, session_firm(None, request))
    payment_record, _plan, replayed = await _record_installment_payment_atomic(payment, current_user)

    if not replayed:
        try:
            await create_audit_log(
                action="payment",
                resource_type="installment_payment",
                resource_id=payment_record.id,
                user=current_user,
                firm_id=_guard_plan.get("firm_id") or "NJ",
                details={
                    "customer_id": payment_record.customer_id,
                    "plan_id": payment_record.plan_id,
                    "amount": payment_record.amount,
                    "payment_type": payment_record.payment_type,
                },
                ip_address=request.client.host if request.client else None,
            )
        except Exception as exc:
            logging.warning("Installment payment audit failed for %s: %s", payment_record.id, exc)

    return payment_record

@router.get("/installment-plans/{plan_id}/payments")
async def get_installment_payments(
    plan_id: str,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    _: dict = Depends(require_installment_access)
):
    """Get all payments for installment plan (firm-scoped via the plan, L6)."""
    logging.info(f"🔍 Fetching payments for plan_id: {plan_id}")

    firm = session_firm(firm_id, request)
    plan = await _plan_or_404_in_firm(plan_id, firm)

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


async def _update_installment_payment_atomic(
    payment_id: str,
    payment_update: InstallmentPaymentCreate,
    current_user: dict,
) -> InstallmentPayment:
    """Apply a payment edit and all derived balance/schedule updates together."""
    client = database.get_mongo_client()
    if client is None:
        raise HTTPException(
            status_code=503,
            detail="Installment payment safety transaction is unavailable. No payment was updated.",
        )

    async def payment_transaction(session):
        existing_payment = await database.db.installment_payments.find_one(
            {"id": payment_id},
            session=session,
        )
        if not existing_payment:
            raise HTTPException(status_code=404, detail="Payment not found")
        if payment_update.plan_id != existing_payment["plan_id"]:
            raise HTTPException(status_code=400, detail="A payment cannot be moved to a different installment plan.")
        if payment_update.schedule_id != existing_payment.get("schedule_id"):
            raise HTTPException(status_code=400, detail="A payment cannot be moved to a different installment schedule.")

        plan = await database.db.installment_plans.find_one(
            {"id": existing_payment["plan_id"], "$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]},
            session=session,
        )
        if not plan:
            raise HTTPException(status_code=404, detail="Associated installment plan not found")

        old_amount = float(existing_payment["amount"])
        new_amount = float(payment_update.amount)
        amount_difference = round(new_amount - old_amount, 2)
        current_paid = float(plan.get("paid_amount", 0) or 0)
        await _set_installment_plan_payment_total(
            plan,
            current_paid + amount_difference,
            session=session,
        )

        update_data = {
            "amount": new_amount,
            "payment_date": payment_update.payment_date.isoformat() if hasattr(payment_update.payment_date, "isoformat") else payment_update.payment_date,
            "notes": payment_update.notes,
            "payment_method": payment_update.payment_method,
            "payment_type": payment_update.payment_type,
            "updated_by": current_user["username"],
            "updated_at": get_ist_now_isoformat(),
        }
        result = await database.db.installment_payments.update_one(
            {"id": payment_id},
            {"$set": update_data},
            session=session,
        )
        if result.matched_count != 1:
            raise HTTPException(status_code=409, detail="Payment changed while updating. Please refresh and try again.")

        if existing_payment.get("schedule_id"):
            await _adjust_installment_schedule_payment(
                existing_payment["schedule_id"],
                existing_payment["plan_id"],
                amount_difference,
                str(update_data["payment_date"]),
                session=session,
            )
        return InstallmentPayment(**{**existing_payment, **update_data})

    async with await client.start_session() as session:
        return await session.with_transaction(payment_transaction)


async def _delete_installment_payment_atomic(payment_id: str) -> InstallmentPayment:
    """Delete a payment and adjust its plan and optional schedule in one transaction."""
    client = database.get_mongo_client()
    if client is None:
        raise HTTPException(
            status_code=503,
            detail="Installment payment safety transaction is unavailable. No payment was deleted.",
        )

    async def payment_transaction(session):
        payment = await database.db.installment_payments.find_one({"id": payment_id}, session=session)
        if not payment:
            raise HTTPException(status_code=404, detail="Payment not found")
        plan = await database.db.installment_plans.find_one(
            {"id": payment["plan_id"], "$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]},
            session=session,
        )
        if not plan:
            raise HTTPException(status_code=404, detail="Associated installment plan not found")

        current_paid = float(plan.get("paid_amount", 0) or 0)
        await _set_installment_plan_payment_total(
            plan,
            current_paid - float(payment["amount"]),
            session=session,
        )
        result = await database.db.installment_payments.delete_one({"id": payment_id}, session=session)
        if result.deleted_count != 1:
            raise HTTPException(status_code=409, detail="Payment changed while deleting. Please refresh and try again.")
        if payment.get("schedule_id"):
            await _adjust_installment_schedule_payment(
                payment["schedule_id"],
                payment["plan_id"],
                -float(payment["amount"]),
                str(payment.get("payment_date") or ""),
                session=session,
            )
        return InstallmentPayment(**payment)

    async with await client.start_session() as session:
        return await session.with_transaction(payment_transaction)

@router.put("/installment-payments/{payment_id}", response_model=InstallmentPayment)
async def update_installment_payment(
    payment_id: str,
    payment_update: InstallmentPaymentCreate,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_installment_access)
):
    """Update a payment while keeping the plan and schedule in sync."""
    _validate_payment_method(payment_update.payment_method)
    existing_payment = await database.db.installment_payments.find_one({"id": payment_id})
    if not existing_payment:
        raise HTTPException(status_code=404, detail="Payment not found")
    # L6: NJ sessions cannot edit a payment on an IE1 plan.
    _plan = await _plan_or_404_in_firm(existing_payment["plan_id"], session_firm(firm_id, request))

    old_amount = float(existing_payment["amount"])
    updated_payment = await _update_installment_payment_atomic(
        payment_id,
        payment_update,
        current_user,
    )

    try:
        await create_audit_log(
            action="update",
            resource_type="installment_payment",
            resource_id=payment_id,
            user=current_user,
            firm_id=_plan.get("firm_id") or "NJ",
            details={
                "old_amount": old_amount,
                "new_amount": payment_update.amount,
                "amount_difference": round(float(payment_update.amount) - old_amount, 2),
                "plan_id": updated_payment.plan_id,
                "payment_method": payment_update.payment_method,
            },
        )
    except Exception as exc:
        logging.warning("Installment payment update audit failed for %s: %s", payment_id, exc)

    return updated_payment

@router.delete("/installment-payments/{payment_id}")
async def delete_installment_payment(
    payment_id: str,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_installment_access)
):
    """Delete installment payment (Admin/Staff only, with approval for non-admin)"""
    # L6: NJ sessions cannot delete a payment on an IE1 plan (or queue its
    # deletion for approval, which would surface the payment to NJ admins).
    _payment = await database.db.installment_payments.find_one({"id": payment_id})
    if not _payment:
        raise HTTPException(status_code=404, detail="Payment not found")
    await _plan_or_404_in_firm(_payment["plan_id"], session_firm(firm_id, request))
    _plan_for_audit = await database.db.installment_plans.find_one({"id": _payment["plan_id"]}) or {}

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

    # Admin or approved user can delete directly. The ledger, plan total, and
    # optional schedule are changed in the same transaction.
    payment = await _delete_installment_payment_atomic(payment_id)

    try:
        await create_audit_log(
            action="delete",
            resource_type="installment_payment",
            resource_id=payment_id,
            user=current_user,
            firm_id=_plan_for_audit.get("firm_id") or "NJ",
            details={
                "deleted_amount": payment.amount,
                "plan_id": payment.plan_id,
                "payment_date": payment.payment_date,
                "payment_method": payment.payment_method,
            },
        )
    except Exception as exc:
        logging.warning("Installment payment deletion audit failed for %s: %s", payment_id, exc)

    return {"message": "Payment deleted successfully"}

@router.delete("/installment-schedules/{schedule_id}")
async def delete_installment_schedule(
    schedule_id: str,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_installment_access)
):
    """Delete installment schedule item"""
    schedule = await database.db.installment_schedules.find_one({"id": schedule_id})
    if not schedule:
        raise HTTPException(status_code=404, detail="Schedule not found")
    # L6: NJ sessions cannot delete a schedule row of an IE1 plan.
    _plan_for_audit = {}
    if schedule.get("plan_id"):
        _plan_for_audit = await _plan_or_404_in_firm(schedule["plan_id"], session_firm(firm_id, request))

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
        firm_id=_plan_for_audit.get("firm_id") or "NJ",
        details={
            "plan_id": schedule.get("plan_id"),
            "due_date": schedule.get("due_date"),
            "due_amount": schedule.get("due_amount")
        }
    )

    return {"message": "Schedule deleted successfully"}
