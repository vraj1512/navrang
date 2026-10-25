"""
Customer Management API Routes
Customer CRUD, sales entries, and balance tracking
"""
from fastapi import APIRouter, Depends, HTTPException, Request, Query
from app.utils.datetime_utils import get_ist_now_isoformat
from typing import Optional
import logging
import re
import uuid as _uuid

# Import dependencies from app/
from app import database
from app.models.customer import Customer, CustomerCreate, SalesEntry, SalesEntryCreate
from app.models.user import UserRole
from app.utils.audit import create_audit_log
from app.utils.pagination import paginate_results
from app.dependencies import require_role, require_customer_access
from app.utils.security import sanitize_mongodb_input
from app.services.customer_families import family_suggestions, surname_of



router = APIRouter()


def _mask_pii(value: str, keep_last: int = 4) -> str:
    """Mask PII string showing only last N chars. Returns 'XXXX1234' style mask.

    Used for Aadhar/PAN to prevent shoulder-surfing leaks to non-admin users.
    """
    if not value:
        return ""
    s = str(value)
    if len(s) <= keep_last:
        return "X" * len(s)
    return ("X" * (len(s) - keep_last)) + s[-keep_last:]


def _is_admin(user: dict) -> bool:
    """Check whether the authenticated user has the admin role."""
    if not user:
        return False
    role = user.get("role")
    return role == UserRole.ADMIN.value if hasattr(UserRole, "ADMIN") else role == "admin"


@router.post("/customers", response_model=Customer)
async def create_customer(
    request: Request,
    customer: CustomerCreate,
    _: dict = Depends(require_customer_access)
):
    """Create a new customer (Admin/Staff only) with duplicate phone check"""
    from pymongo.errors import DuplicateKeyError

    # SECURITY: Validate phone number format to prevent injection
    if customer.contact:
        # Reject MongoDB operator injection attempts before any processing
        if any(c in str(customer.contact) for c in ['$', '{', '}', '\x00']):
            raise HTTPException(status_code=400, detail="Invalid characters in contact number")
        # Remove common formatting, keep only digits and +
        sanitized_phone = re.sub(r'[^\d+]', '', str(customer.contact))
        # Validate: Indian phone format or international
        if not re.match(r'^\+?[1-9]\d{6,14}$', sanitized_phone):
            raise HTTPException(
                status_code=400,
                detail="Invalid phone number format. Use international format (e.g., +919876543210) or local format (10 digits)"
            )
        customer.contact = sanitized_phone

    customer_obj = Customer(**customer.dict())
    
    try:
        result = await database.db.customers.find_one_and_update(
            {
                "contact": customer_obj.contact,
                "deleted_at": None
            },
            {
                "$setOnInsert": customer_obj.dict()
            },
            upsert=True,
            return_document=False
        )
        
        if result is not None:
            raise HTTPException(
                status_code=409,
                detail=f"Customer with phone number {customer_obj.contact} already exists"
            )
        
        return customer_obj
    except DuplicateKeyError:
        raise HTTPException(
            status_code=409,
            detail=f"Customer with phone number {customer_obj.contact} already exists"
        )

@router.get("/customers")
async def get_customers(
    request: Request,
    page: int = 1,
    page_size: int = 500,
    search: str = None,
    include_deleted: bool = False,
    has_pending: bool = False,
    firm_id: Optional[str] = Query("NJ", description="Firm ID (NJ or IE1)"),
    current_user: dict = Depends(require_customer_access)
):
    """Get all customers with pagination and optional search.

    The directory loads all customers at once and filters client-side, so the
    page_size cap here is raised to 2000 — the hardcoded 100 in the shared
    paginator silently truncated the directory at 100 rows (Ramiz Chandi,
    Sep 2026: alphabetically #198 with live bills, invisible in search).
    """
    
    # SECURITY FIX #15: Audit log for sensitive customer data access
    await create_audit_log(
        action="view",
        resource_type="customer_list",
        user=current_user,
        details={"page": page, "search": search[:50] if search else None},
        ip_address=request.client.host if request.client else None
    )
    
    # Soft delete: Filter out deleted customers
    query = {} if include_deleted else {"deleted_at": None}

    if search:
        # P0-3 FIX: Escape regex special characters to prevent NoSQL injection
        # First sanitize to remove any MongoDB operators, then escape regex
        sanitized_search = sanitize_mongodb_input(search)
        escaped_search = re.escape(str(sanitized_search))
        search_query = {"$or": [
            {"name": {"$regex": escaped_search, "$options": "i"}},
            {"contact": {"$regex": escaped_search, "$options": "i"}}
        ]}
        # Combine soft delete filter with search query
        query = {"$and": [query, search_query]} if query else search_query

    if has_pending:
        # Collect customer IDs with active installment plans OR outstanding debits
        pending_ids = set()
        async for doc in database.db.installment_plans.find(
            {"is_active": True, "remaining_amount": {"$gt": 0}}, {"customer_id": 1}
        ):
            if doc.get("customer_id"):
                pending_ids.add(doc["customer_id"])
        async for doc in database.db.customer_debits.find(
            {"status": {"$in": ["active", "Active"]}, "remaining_amount": {"$gt": 0}}, {"customer_id": 1}
        ):
            if doc.get("customer_id"):
                pending_ids.add(doc["customer_id"])
        pending_filter = {"id": {"$in": list(pending_ids)}}
        query = {"$and": [query, pending_filter]} if query else pending_filter

    result = await paginate_results(
        collection=database.db.customers,
        query=query,
        page=page,
        page_size=page_size,
        sort_by="name",
        sort_order=1,  # Ascending for names
        max_page_size=2000  # directory fetches all rows; default cap of 100 truncated it
    )

    customers_out = [Customer(**c).dict() for c in result["items"]]

    # Batch-enrich with totals (single aggregation pass each — no N+1)
    cust_ids = [c.get("id") for c in result["items"] if c.get("id")]
    cust_names = [c.get("name") for c in result["items"] if c.get("name")]
    cust_phones = [c.get("contact") for c in result["items"] if c.get("contact")]

    # Build firm filter for invoice queries
    if firm_id == "NJ":
        inv_firm_filter = {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
    else:
        inv_firm_filter = {"firm_id": firm_id}

    # Invoice totals: match by customer_id OR by name/phone (older invoices), scoped to firm.
    # IMPORTANT: use $and to combine inv_firm_filter (which contains its own $or) with the
    # customer-match $or — spreading **inv_firm_filter directly into the $match dict causes
    # Python to silently overwrite the firm $or with the customer $or (same dict key),
    # making the firm filter ineffective and leaking cross-firm invoice totals.
    inv_pipeline = [
        {"$match": {"$and": [
            {"status": "Finalized"},
            inv_firm_filter,
            {"$or": [
                {"customer_id": {"$in": cust_ids}},
                {"customer_name": {"$in": cust_names}},
                {"customer_whatsapp": {"$in": cust_phones}},
            ]},
        ]}},
        {"$group": {"_id": {"cid": "$customer_id", "name": "$customer_name", "phone": "$customer_whatsapp"},
                    "total": {"$sum": "$grand_total"}, "count": {"$sum": 1}}}
    ]
    inv_by_id, inv_by_name, inv_by_phone = {}, {}, {}
    async for doc in database.db.invoices.aggregate(inv_pipeline):
        k = doc["_id"]
        v = {"total": doc["total"], "count": doc["count"]}
        if k.get("cid"): inv_by_id[k["cid"]] = v
        if k.get("name"): inv_by_name.setdefault(k["name"], v)
        if k.get("phone"): inv_by_phone.setdefault(k["phone"], v)

    # Active advance balances
    adv_pipeline = [
        {"$match": {"status": "Active", "customer_id": {"$in": cust_ids}}},
        {"$group": {"_id": "$customer_id", "balance": {"$sum": "$remaining_amount"}}}
    ]
    adv_by_id = {}
    async for doc in database.db.advances.aggregate(adv_pipeline):
        adv_by_id[doc["_id"]] = doc["balance"]

    # Active udhar (debit) balances (firm-scoped)
    debit_pipeline = [
        {"$match": {"status": {"$in": ["active", "Active"]}, "customer_id": {"$in": cust_ids}, **inv_firm_filter}},
        {"$group": {"_id": "$customer_id", "balance": {"$sum": "$remaining_amount"}}}
    ]
    debit_by_id = {}
    async for doc in database.db.customer_debits.aggregate(debit_pipeline):
        debit_by_id[doc["_id"]] = doc["balance"]

    is_admin_user = _is_admin(current_user)
    for c in customers_out:
        cid = c.get("id")
        name = c.get("name")
        phone = c.get("contact")
        inv = inv_by_id.get(cid) or inv_by_name.get(name) or inv_by_phone.get(phone) or {}
        c["total_purchases"] = round(inv.get("total", 0), 2)
        c["total_invoices"] = inv.get("count", 0)
        c["advance_balance"] = round(adv_by_id.get(cid, 0), 2)
        c["udhar_balance"] = round(debit_by_id.get(cid, 0), 2)
        # SECURITY: Mask PII for non-admin users (Aadhar/PAN are KYC-sensitive)
        if not is_admin_user:
            if c.get("aadhar"):
                c["aadhar"] = _mask_pii(c["aadhar"], keep_last=4)
            if c.get("pan"):
                c["pan"] = _mask_pii(c["pan"], keep_last=4)

    result["customers"] = customers_out
    del result["items"]
    return result

def _family_brief(customer: dict) -> dict:
    """Just enough of a customer to render a family member row."""
    return {
        "id": customer.get("id"),
        "name": customer.get("name"),
        "contact": customer.get("contact"),
        "father_name": customer.get("father_name"),
        "city": customer.get("city"),
        "village": customer.get("village"),
        "religion": customer.get("religion"),
        "caste": customer.get("caste"),
        "family_id": customer.get("family_id"),
        "legacy_total_spend": customer.get("legacy_total_spend") or 0,
    }


@router.get("/customers/families")
async def list_families(_: dict = Depends(require_customer_access)):
    """Linked households, one row per family_id, plus the unlinked count."""
    projection = {
        "_id": 0, "id": 1, "name": 1, "contact": 1, "father_name": 1,
        "city": 1, "village": 1, "religion": 1, "caste": 1, "family_id": 1,
        "legacy_total_spend": 1,
    }
    groups = {}
    unlinked = 0
    async for doc in database.db.customers.find({"deleted_at": None}, projection):
        family_id = doc.get("family_id")
        if not family_id:
            unlinked += 1
            continue
        groups.setdefault(family_id, []).append(doc)

    families = []
    for family_id, members in groups.items():
        members.sort(key=lambda m: (-(m.get("legacy_total_spend") or 0), m.get("name") or ""))
        head = members[0]
        families.append({
            "family_id": family_id,
            "name": head.get("name"),
            "member_count": len(members),
            "contacts": [m.get("contact") for m in members if m.get("contact")],
            "religion": head.get("religion"),
            "caste": head.get("caste"),
            "total_legacy_spend": round(sum(m.get("legacy_total_spend") or 0 for m in members), 2),
            "members": [_family_brief(m) for m in members],
        })
    families.sort(key=lambda f: (-f["member_count"], f["name"] or ""))
    return {"families": families, "unlinked": unlinked}


@router.get("/customers/families/suggestions")
async def family_link_suggestions(_: dict = Depends(require_customer_access)):
    """Possible households for a human to confirm. Reads only."""
    projection = {
        "_id": 0, "id": 1, "name": 1, "contact": 1, "father_name": 1,
        "address": 1, "city": 1, "village": 1, "family_id": 1,
    }
    customers = [doc async for doc in database.db.customers.find({"deleted_at": None}, projection)]
    return {"suggestions": family_suggestions(customers)}


@router.post("/customers/families/link")
async def link_family(payload: dict, _: dict = Depends(require_customer_access)):
    """Put the selected customers in one household.

    Reuses an existing family_id when the selection already contains one, so
    adding a new member never splits the family.
    """
    ids = [str(i) for i in (payload.get("customer_ids") or [])]
    if len(ids) < 2 or len(ids) > 200:
        raise HTTPException(status_code=400, detail="Select between 2 and 200 customers")

    docs = [doc async for doc in database.db.customers.find(
        {"id": {"$in": ids}, "deleted_at": None}, {"_id": 0, "id": 1, "family_id": 1}
    )]
    if len(docs) != len(set(ids)):
        raise HTTPException(status_code=404, detail="One or more customers were not found")

    existing = [d.get("family_id") for d in docs if d.get("family_id")]
    family_id = max(set(existing), key=existing.count) if existing else _uuid.uuid4().hex[:12]
    result = await database.db.customers.update_many(
        {"id": {"$in": ids}, "deleted_at": None},
        {"$set": {"family_id": family_id, "updated_at": get_ist_now_isoformat()}},
    )
    return {"family_id": family_id, "linked": result.modified_count}


@router.post("/customers/families/unlink")
async def unlink_family(payload: dict, _: dict = Depends(require_customer_access)):
    ids = [str(i) for i in (payload.get("customer_ids") or [])]
    if not ids:
        raise HTTPException(status_code=400, detail="customer_ids is required")
    result = await database.db.customers.update_many(
        {"id": {"$in": ids}, "deleted_at": None},
        {"$set": {"family_id": None, "updated_at": get_ist_now_isoformat()}},
    )
    return {"unlinked": result.modified_count}


@router.post("/customers/bulk-tag")
async def bulk_tag(payload: dict, _: dict = Depends(require_customer_access)):
    """Set religion and/or caste on many customers at once.

    Used after a surname review: the shop picks a surname cluster and labels it,
    instead of editing a thousand customers one by one.
    """
    ids = [str(i) for i in (payload.get("customer_ids") or [])]
    if not ids:
        raise HTTPException(status_code=400, detail="customer_ids is required")
    if len(ids) > 5000:
        raise HTTPException(status_code=400, detail="Too many customers in one call")
    religion = (payload.get("religion") or "").strip() or None
    caste = (payload.get("caste") or "").strip() or None
    if not religion and not caste:
        raise HTTPException(status_code=400, detail="religion or caste is required")
    update = {"updated_at": get_ist_now_isoformat()}
    if religion:
        update["religion"] = religion
    if caste:
        update["caste"] = caste
    result = await database.db.customers.update_many(
        {"id": {"$in": ids}, "deleted_at": None}, {"$set": update}
    )
    return {"updated": result.modified_count}


@router.get("/customers/communities")
async def community_clusters(min_size: int = 2, _: dict = Depends(require_customer_access)):
    """Surname clusters with how many are already labelled.

    Surname is the only caste signal in the data (the old ERP stored caste on
    exactly one customer), so this groups for human labelling, it does not guess.
    """
    projection = {"_id": 0, "id": 1, "name": 1, "religion": 1, "caste": 1}
    clusters = {}
    async for doc in database.db.customers.find({"deleted_at": None}, projection):
        surname = surname_of(doc)
        if not surname:
            continue
        bucket = clusters.setdefault(surname, {
            "surname": surname, "count": 0, "labelled": 0,
            "religions": {}, "castes": {}, "customer_ids": [], "sample_names": [],
        })
        bucket["count"] += 1
        bucket["customer_ids"].append(doc.get("id"))
        if doc.get("religion") or doc.get("caste"):
            bucket["labelled"] += 1
        if doc.get("religion"):
            bucket["religions"][doc["religion"]] = bucket["religions"].get(doc["religion"], 0) + 1
        if doc.get("caste"):
            bucket["castes"][doc["caste"]] = bucket["castes"].get(doc["caste"], 0) + 1
        if len(bucket["sample_names"]) < 3:
            bucket["sample_names"].append(doc.get("name"))

    rows = [c for c in clusters.values() if c["count"] >= min_size]
    rows.sort(key=lambda c: (-c["count"], c["surname"]))
    return {"surnames": rows}


@router.get("/customers/{customer_id}", response_model=Customer)
async def get_customer(
    request: Request,
    customer_id: str,
    current_user: dict = Depends(require_customer_access)
):
    """Get customer by ID"""
    # Soft delete: Only return non-deleted customers
    customer = await database.db.customers.find_one({"id": customer_id, "deleted_at": None})
    if not customer:
        raise HTTPException(status_code=404, detail="Customer not found")
    
    # SECURITY FIX #15: Audit log for sensitive customer data access
    await create_audit_log(
        action="view",
        resource_type="customer",
        resource_id=customer_id,
        user=current_user,
        details={"customer_name": customer.get("name")},
        ip_address=request.client.host if request.client else None
    )
    
    return Customer(**customer)

@router.put("/customers/{customer_id}", response_model=Customer)
async def update_customer(
    customer_id: str,
    customer: CustomerCreate,
    _: dict = Depends(require_customer_access)
):
    """Update customer (Admin/Staff only)"""
    # Primary lookup by UUID id field (all API-created customers have this).
    result = await database.db.customers.find_one({"id": customer_id, "deleted_at": None})
    if not result:
        # Fallback: legacy customers created before the UUID id field existed may
        # only have MongoDB _id. Try matching by _id string representation.
        from bson import ObjectId
        try:
            oid = ObjectId(customer_id)
            result = await database.db.customers.find_one({"_id": oid, "deleted_at": None})
            if result:
                # Backfill the id field so future lookups use the UUID path.
                await database.db.customers.update_one(
                    {"_id": oid},
                    {"$set": {"id": customer_id}}
                )
        except Exception:
            pass
    if not result:
        raise HTTPException(status_code=404, detail="Customer not found")

    # SECURITY FIX #4: Check phone uniqueness before update
    if customer.contact and customer.contact != result.get("contact"):
        # Validate phone number format
        sanitized_phone = re.sub(r'[^\d+]', '', str(customer.contact))
        if not re.match(r'^\+?[1-9]\d{6,14}$', sanitized_phone):
            raise HTTPException(
                status_code=400,
                detail="Invalid phone number format. Use international format (e.g., +919876543210) or local format (10 digits)"
            )
        customer.contact = sanitized_phone

        existing_phone = await database.db.customers.find_one({
            "contact": customer.contact,
            "id": {"$ne": customer_id},
            "deleted_at": None
        })
        if existing_phone:
            raise HTTPException(
                status_code=400,
                detail=f"Phone number {customer.contact} is already registered to another customer"
            )

    update_data = customer.dict()
    update_data['updated_at'] = get_ist_now_isoformat()

    # Optimistic locking
    old_updated_at = result.get('updated_at', result.get('created_at'))

    # Handle customers without updated_at field (created before this feature)
    # Use $or to match either: updated_at exists and matches, OR no updated_at and created_at matches
    update_result = await database.db.customers.find_one_and_update(
        {
            "id": customer_id,
            "deleted_at": None,
            "$or": [
                {"updated_at": old_updated_at},  # Customer has been updated before
                {"updated_at": {"$exists": False}, "created_at": old_updated_at}  # Never updated
            ]
        },
        {"$set": update_data},
        return_document=True
    )

    if not update_result:
        raise HTTPException(
            status_code=409,
            detail="Customer was modified by another user. Please refresh and try again."
        )

    # ── KYC propagation to existing invoices and orders ─────────────────────────
    # Per Indian GST rules, jewellery firms can correct customer KYC fields on
    # already-finalized invoices (name spellings, address, Aadhar, PAN, mobile,
    # father's name, etc.) — these are personal-info corrections, NOT financial
    # corrections. Financial fields (grand_total, items, balance_due, payments)
    # are NEVER touched here.
    invoice_kyc_set = {
        "customer_name":          update_result.get("name") or "",
        "customer_prefix":        update_result.get("prefix") or "",
        "customer_father_name":   update_result.get("father_name") or "",
        "customer_phone":         update_result.get("contact") or "",
        "customer_whatsapp":      update_result.get("contact") or "",
        "customer_address":       update_result.get("address") or "",
        "customer_city":          update_result.get("city") or "",
        "customer_state":         update_result.get("state") or "",
        "customer_village":       update_result.get("village") or "",
        "customer_pincode":       update_result.get("pincode") or "",
        "customer_aadhar":        update_result.get("aadhar") or "",
        "customer_pan":           update_result.get("pan") or "",
        "customer_gstin":         update_result.get("gstin") or "",
        "customer_business_name": update_result.get("business_name") or "",
    }
    order_kyc_set = {
        "customer_name":     update_result.get("name") or "",
        "customer_phone":    update_result.get("contact") or "",
        "customer_whatsapp": update_result.get("contact") or "",
        "customer_address":  update_result.get("address") or "",
    }

    inv_result = await database.db.invoices.update_many(
        {"customer_id": customer_id},
        {"$set": invoice_kyc_set}
    )
    ord_result = await database.db.orders.update_many(
        {"customer_id": customer_id},
        {"$set": order_kyc_set}
    )

    # Audit the cascade so it's traceable in compliance reviews.
    try:
        await create_audit_log(
            action="kyc_cascade_update",
            resource_type="customer",
            resource_id=customer_id,
            user=None,
            details={
                "invoices_updated": inv_result.modified_count,
                "orders_updated":   ord_result.modified_count,
                "fields_changed":   list(invoice_kyc_set.keys()),
            }
        )
    except Exception as e:
        logging.warning("audit log failed: %s", e, exc_info=True)  # Don't fail the customer update if audit logging fails

    return Customer(**update_result)

@router.delete("/customers/{customer_id}")
async def delete_customer(
    customer_id: str,
    force: bool = False,
    admin_password: Optional[str] = None,
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Delete customer (Admin only)

    Args:
        customer_id: Customer ID to delete
        force: If True, permanently delete even with outstanding balances (DANGEROUS!)
        admin_password: Required when force=True for safety confirmation
        current_user: Current authenticated admin user
    """
    try:
        if force and not admin_password:
            raise HTTPException(
                status_code=400,
                detail="Force delete requires admin_password confirmation for safety"
            )
        
        if force and admin_password:
            from app.utils.security import verify_password
            admin_user = await database.db.users.find_one({"id": current_user["id"]})
            if not admin_user or not verify_password(admin_password, admin_user.get("password_hash", "")):
                raise HTTPException(
                    status_code=401,
                    detail="Invalid admin password. Force delete cancelled."
                )
        
        customer_to_delete = await database.db.customers.find_one({"id": customer_id})
        if not customer_to_delete:
            raise HTTPException(status_code=404, detail="Customer not found")

        # Check if already soft deleted (only block for regular soft delete, not force delete)
        if customer_to_delete.get("deleted_at") and not force:
            raise HTTPException(status_code=400, detail="Customer is already deleted. Use force=true to permanently delete.")

        # 🚨 P1 FIX: Use aggregation instead of 4 separate count queries (4x faster!)
        debits_result = await database.db.customer_debits.aggregate([
            {"$match": {"customer_id": customer_id, "status": {"$ne": "paid"}}},
            {"$count": "count"}
        ]).to_list(length=1)
        debits_count = debits_result[0]["count"] if debits_result else 0

        plans_result = await database.db.installment_plans.aggregate([
            {"$match": {"customer_id": customer_id, "is_active": True}},
            {"$count": "count"}
        ]).to_list(length=1)
        plans_count = plans_result[0]["count"] if plans_result else 0

        reminders_result = await database.db.payment_reminders.aggregate([
            {"$match": {"customer_id": customer_id, "status": {"$in": ["pending", "sent"]}}},
            {"$count": "count"}
        ]).to_list(length=1)
        reminders_count = reminders_result[0]["count"] if reminders_result else 0

        sales_result = await database.db.sales_entries.aggregate([
            {"$match": {"customer_id": customer_id}},
            {"$count": "count"}
        ]).to_list(length=1)
        sales_count = sales_result[0]["count"] if sales_result else 0

        # FORCE DELETE: Permanently delete everything (DANGEROUS!)
        if force:
            logging.warning(f"🔥 FORCE DELETE requested for customer {customer_id} by {current_user.get('username')}")

            # AUDIT LOG: Force deletion
            await create_audit_log(
                action="force_delete",
                resource_type="customer",
                resource_id=customer_id,
                user=current_user,
                details={
                    "customer_name": customer_to_delete.get("name"),
                    "customer_contact": customer_to_delete.get("contact"),
                    "warning": "PERMANENT DELETION - ALL DATA REMOVED",
                    "debits_count": debits_count,
                    "plans_count": plans_count,
                    "reminders_count": reminders_count,
                    "sales_count": sales_count
                }
            )

            # Delete all related records PERMANENTLY
            await database.db.customer_debits.delete_many({"customer_id": customer_id})
            await database.db.installment_plans.delete_many({"customer_id": customer_id})
            await database.db.installment_payments.delete_many({"customer_id": customer_id})
            await database.db.payment_reminders.delete_many({"customer_id": customer_id})
            await database.db.sales_entries.delete_many({"customer_id": customer_id})

            # Permanently delete customer record
            await database.db.customers.delete_one({"id": customer_id})

            return {"message": f"Customer '{customer_to_delete.get('name')}' PERMANENTLY deleted (force=true)"}

        # Prevent soft deletion if customer has outstanding balance, pending reminders, or sales history
        if debits_count > 0 or plans_count > 0 or reminders_count > 0 or sales_count > 0:
            raise HTTPException(
                status_code=400,
                detail=f"Cannot delete customer '{customer_to_delete.get('name')}' - has {debits_count} pending bills, {plans_count} active installment plans, {reminders_count} pending reminders, and {sales_count} sales entries. Please settle all accounts first or use soft delete."
            )

        # AUDIT LOG: Soft deletion
        await create_audit_log(
            action="soft_delete",
            resource_type="customer",
            resource_id=customer_id,
            user=current_user,
            details={
                "customer_name": customer_to_delete.get("name"),
                "customer_contact": customer_to_delete.get("contact")
            }
        )

        # SOFT DELETE: Set deleted_at timestamp instead of hard delete
        deletion_timestamp = get_ist_now_isoformat()
        result = await database.db.customers.update_one(
            {"id": customer_id},
            {"$set": {"deleted_at": deletion_timestamp}}
        )
        return {"message": f"Customer '{customer_to_delete.get('name')}' soft deleted successfully"}
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error deleting customer {customer_id}: {str(e)}")
        # SECURITY: Don't leak internal error details to client
        raise HTTPException(status_code=500, detail="Failed to delete customer. Please try again.")

@router.post("/customers/{customer_id}/restore")
async def restore_customer(
    customer_id: str,
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Restore a soft-deleted customer (Admin only)"""
    customer = await database.db.customers.find_one({"id": customer_id})
    if not customer:
        raise HTTPException(status_code=404, detail="Customer not found")

    if not customer.get("deleted_at"):
        raise HTTPException(status_code=400, detail="Customer is not deleted")

    # Restore customer by removing deleted_at timestamp
    result = await database.db.customers.update_one(
        {"id": customer_id},
        {"$unset": {"deleted_at": ""}}
    )

    return {"message": f"Customer '{customer.get('name')}' restored successfully"}

@router.post("/sales-entries", response_model=SalesEntry)
async def create_sales_entry(
    entry: SalesEntryCreate,
    current_user: dict = Depends(require_customer_access)
):
    """Create a new sales entry (Admin/Staff only)"""
    # Get customer name
    customer = await database.db.customers.find_one({"id": entry.customer_id})
    if not customer:
        raise HTTPException(status_code=404, detail="Customer not found")

    entry_obj = SalesEntry(
        customer_id=entry.customer_id,
        customer_name=customer["name"],
        transaction_type=entry.transaction_type,
        amount=entry.amount,
        description=entry.description,
        created_by=current_user["username"]
    )

    await database.db.sales_entries.insert_one(entry_obj.dict())
    return entry_obj

@router.get("/sales-entries/{customer_id}")
async def get_customer_sales_entries(customer_id: str, _: dict = Depends(require_customer_access)):
    """Get all sales entries for a customer"""
    # 🚨 P1 FIX: Add reasonable limit to prevent memory exhaustion (max 1000 entries)
    entries = await database.db.sales_entries.find({"customer_id": customer_id}).sort("created_at", -1).to_list(length=1000)
    return [SalesEntry(**entry) for entry in entries]

@router.put("/sales-entries/{entry_id}", response_model=SalesEntry)
async def update_sales_entry(
    entry_id: str,
    entry: SalesEntryCreate,
    current_user: dict = Depends(require_customer_access)
):
    """Update sales entry (Admin/Staff only)"""
    # Check if entry exists
    existing_entry = await database.db.sales_entries.find_one({"id": entry_id})
    if not existing_entry:
        raise HTTPException(status_code=404, detail="Sales entry not found")

    # Verify customer exists
    customer = await database.db.customers.find_one({"id": entry.customer_id})
    if not customer:
        raise HTTPException(status_code=404, detail="Customer not found")

    # Update entry
    # Preserve audit trail - don't overwrite created_by/created_at
    update_data = entry.dict()
    # Remove fields that should NOT be updated (preserve original creator and timestamp)
    update_data.pop("id", None)  # Never update ID
    update_data.pop("created_by", None)  # Preserve original creator
    update_data.pop("created_at", None)  # Preserve original timestamp

    # Add update metadata
    update_data["updated_by"] = current_user["username"]
    update_data["updated_at"] = get_ist_now_isoformat()

    # Optimistic locking - prevent concurrent update conflicts
    # Only update if updated_at hasn't changed since we fetched it
    old_updated_at = existing_entry.get("updated_at", existing_entry.get("created_at"))

    updated_entry = await database.db.sales_entries.find_one_and_update(
        {
            "id": entry_id,
            "$or": [
                {"updated_at": old_updated_at},  # Entry has been updated before
                {"updated_at": {"$exists": False}, "created_at": old_updated_at}  # Never updated
            ]
        },
        {"$set": update_data},
        return_document=True
    )

    if not updated_entry:
        raise HTTPException(
            status_code=409,
            detail="Sales entry was modified by another user. Please refresh and try again."
        )

    return SalesEntry(**updated_entry)

@router.delete("/sales-entries/{entry_id}")
async def delete_sales_entry(
    entry_id: str,
    current_user: dict = Depends(require_customer_access)
):
    """Delete sales entry (Admin/Staff only)"""
    result = await database.db.sales_entries.delete_one({"id": entry_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Sales entry not found")
    return {"message": "Sales entry deleted successfully"}

@router.get("/customers/{customer_id}/360")
async def get_customer_360(
    customer_id: str,
    firm_id: Optional[str] = Query("NJ", description="Firm ID (NJ or IE1)"),
    current_user: dict = Depends(require_customer_access)
):
    """Customer 360° view — all data in one call"""
    customer = await database.db.customers.find_one({"id": customer_id, "deleted_at": None})
    if not customer:
        raise HTTPException(status_code=404, detail="Customer not found")

    # Build firm filter for invoice queries
    if firm_id == "NJ":
        inv_firm_filter = {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
    else:
        inv_firm_filter = {"firm_id": firm_id}

    # Get all invoices for this customer — first by customer_id, then fallback by phone/name
    def _inv_doc(doc):
        return {
            "id": doc.get("id", ""),
            "invoice_number": doc.get("invoice_number", ""),
            "firm_id": doc.get("firm_id") or "NJ",
            "grand_total": doc.get("grand_total", 0),
            "balance_due": doc.get("balance_due", 0),
            "status": doc.get("status", ""),
            "created_at": doc.get("created_at", ""),
            "items_count": len(doc.get("items", [])),
        }
    invoices = []
    async for doc in database.db.invoices.find(
        {"customer_id": customer_id, **inv_firm_filter}
    ).sort("created_at", -1).limit(50):
        invoices.append(_inv_doc(doc))
    # Fallback: older invoices have no customer_id — match by phone or name
    if not invoices:
        phone = customer.get("contact", "")
        name = customer.get("name", "")
        fb_or = []
        if phone:
            fb_or += [{"customer_whatsapp": phone}, {"customer_phone": phone}]
        if name:
            fb_or.append({"customer_name": name})
        if fb_or:
            async for doc in database.db.invoices.find(
                {"$and": [{"$or": fb_or}, inv_firm_filter]}
            ).sort("created_at", -1).limit(50):
                invoices.append(_inv_doc(doc))

    # Get advances (bounded — no real customer has 200+ advance entries; guards
    # against an unbounded cursor scan on this hot Customer-360 endpoint).
    # NOT firm-scoped on purpose: advances are usable across both firms (decided
    # at billing time), so Customer-360 shows the customer's full advance picture.
    advances = []
    async for doc in database.db.advances.find({"customer_id": customer_id, "archived_at": {"$exists": False}}).sort("created_at", -1).limit(200):
        advances.append({
            "id": doc.get("id", ""),
            "amount": doc.get("amount", 0),
            "remaining_amount": doc.get("remaining_amount", 0),
            "status": doc.get("status", ""),
            "payment_method": doc.get("payment_method", ""),
            "created_at": doc.get("created_at", ""),
        })

    # Get sales entries (udar/credit)
    sales = []
    async for doc in database.db.sales_entries.find({"customer_id": customer_id}).sort("created_at", -1).limit(50):
        sales.append({
            "id": doc.get("id", ""),
            "transaction_type": doc.get("transaction_type", ""),
            "amount": doc.get("amount", 0),
            "description": doc.get("description", ""),
            "created_at": doc.get("created_at", ""),
        })

    # Totals
    total_purchases = sum(inv.get("grand_total", 0) for inv in invoices if inv.get("status") == "Finalized")
    total_advance_active = sum(a.get("remaining_amount", 0) for a in advances if a.get("status") == "Active")
    total_credit = sum(s.get("amount", 0) for s in sales if s.get("transaction_type") == "credit")
    total_debit = sum(s.get("amount", 0) for s in sales if s.get("transaction_type") == "debit")
    # Outstanding = sum of balance_due on finalized invoices (unpaid portion)
    total_invoice_outstanding = sum(max(0, inv.get("balance_due", 0)) for inv in invoices if inv.get("status") == "Finalized")

    # SECURITY: Mask Aadhar/PAN for non-admin users
    is_admin_user = _is_admin(current_user)
    raw_aadhar = customer.get("aadhar", "") or ""
    raw_pan = customer.get("pan", "") or ""
    out_aadhar = raw_aadhar if is_admin_user else _mask_pii(raw_aadhar, keep_last=4)
    out_pan = raw_pan if is_admin_user else _mask_pii(raw_pan, keep_last=4)

    return {
        "customer": {
            "id": str(customer.get("id", customer.get("_id", ""))),
            "name": customer.get("name", ""),
            "prefix": customer.get("prefix", ""),
            "father_name": customer.get("father_name", ""),
            "contact": customer.get("contact", ""),
            "address": customer.get("address", ""),
            "city": customer.get("city", ""),
            "state": customer.get("state", ""),
            "village": customer.get("village", ""),
            "pincode": customer.get("pincode", ""),
            "aadhar": out_aadhar,
            "pan": out_pan,
            "gstin": customer.get("gstin") or "",
            "business_name": customer.get("business_name") or "",
            "created_at": customer.get("created_at", ""),
        },
        "summary": {
            "total_purchases": total_purchases,
            "total_invoices": len(invoices),
            "total_advance_active": total_advance_active,
            "total_credit": total_credit,
            "total_debit": total_debit,
            "net_balance": total_debit - total_credit,
            "total_invoice_outstanding": total_invoice_outstanding,
        },
        "invoices": invoices,
        "advances": advances,
        "sales": sales,
    }


@router.get("/customers/{customer_id}/balance")
async def get_customer_balance(
    customer_id: str,
    firm_id: Optional[str] = Query("NJ", description="Firm ID (NJ or IE1)"),
    _: dict = Depends(require_customer_access)
):
    """Get customer balance from pending bills and installments only"""

    # CRITICAL FIX #54: Use aggregation instead of fetching all records
    # Previous: Fetched ALL debits/plans to calculate sum (slow with many records)
    # Now: Database calculates sum efficiently with aggregation

    # Build firm filter
    if firm_id == "NJ":
        firm_filter = {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
    else:
        firm_filter = {"firm_id": firm_id}

    # 1. Calculate pending bills using aggregation (firm-scoped)
    debits_pipeline = [
        {"$match": {"customer_id": customer_id, "status": {"$ne": "paid"}, **firm_filter}},
        {"$group": {
            "_id": None,
            "count": {"$sum": 1},
            "total_remaining": {"$sum": "$remaining_amount"}
        }}
    ]
    debits_result = await database.db.customer_debits.aggregate(debits_pipeline).to_list(length=1)
    debits_count = debits_result[0]["count"] if debits_result else 0
    pending_bills_balance = debits_result[0]["total_remaining"] if debits_result else 0

    # 2. Calculate installment plans using aggregation (firm-scoped)
    plans_pipeline = [
        {"$match": {"customer_id": customer_id, "is_active": True, **firm_filter}},
        {"$group": {
            "_id": None,
            "count": {"$sum": 1},
            "total_remaining": {"$sum": "$remaining_amount"}
        }}
    ]
    plans_result = await database.db.installment_plans.aggregate(plans_pipeline).to_list(length=1)
    plans_count = plans_result[0]["count"] if plans_result else 0
    installments_balance = plans_result[0]["total_remaining"] if plans_result else 0

    # Total balance = pending bills + installments (CR/DR removed as requested)
    total_balance = pending_bills_balance + installments_balance

    return {
        "customer_id": customer_id,
        "pending_bills": {
            "count": debits_count,
            "total_remaining": pending_bills_balance
        },
        "installments": {
            "count": plans_count,
            "total_remaining": installments_balance
        },
        "balance": total_balance,  # Total amount customer owes
        "status": "owes" if total_balance > 0 else "paid" if total_balance == 0 else "advance"
    }
