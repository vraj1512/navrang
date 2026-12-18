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
from app.dependencies import (
    require_role,
    require_customer_access,
    verify_firm_access,
    firm_scope_filter,
    session_firm,
    ie1_only_customer_ids,
    ie1_only_customer_guard,
    and_query,
)
from app.utils.security import sanitize_mongodb_input
from app.services.customer_families import family_suggestions, normalize_phone, surname_of
from app.services import merge_undo
from app.services.customer_directory import (
    IMPORT_DAY,
    REFERENCE_COLLECTIONS,
    duplicate_groups,
    merge_check,
    merge_update,
    normalize_tag,
    normalize_tags,
    phone_valid,
    source_tags,
)
from app.services.customer_directory_filters import (
    build_directory_query,
    has_street,
    has_street_query,
    is_blank,
    new_erp_query,
    not_blank_query,
    no_phone_query,
)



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

    customer_obj = Customer(**customer.model_dump())

    # Never write optional fields as explicit nulls. The customers collection
    # has unique indexes on fields that are absent for most rows (notably
    # munim_user_id, the old-ERP id). A unique index treats an explicit null as
    # a value, so dumping the full model — which includes every Optional field
    # as None — made the second such customer impossible to insert. The
    # resulting DuplicateKeyError was reported as "phone number already
    # exists", pointing at a phone that did not exist (or at "None").
    insert_doc = customer_obj.model_dump(exclude_none=True)

    try:
        if customer_obj.contact:
            # Only a real phone can identify an existing customer. A null/empty
            # contact must never match someone else: Mongo treats a query for
            # null as a match for every document with no phone.
            result = await database.db.customers.find_one_and_update(
                {
                    "contact": customer_obj.contact,
                    "deleted_at": None
                },
                {
                    "$setOnInsert": insert_doc
                },
                upsert=True,
                return_document=False
            )
            if result is not None:
                raise HTTPException(
                    status_code=409,
                    detail=f"Customer with phone number {customer_obj.contact} already exists"
                )
        else:
            await database.db.customers.insert_one(insert_doc)

        return customer_obj
    except DuplicateKeyError as exc:
        # A DuplicateKeyError does not prove the phone is taken: several
        # unique indexes exist on this collection (id, contact, munim_user_id).
        # Name the real conflict instead of blaming the phone.
        key_pattern = (getattr(exc, "details", None) or {}).get("keyPattern") or {}
        if "contact" in key_pattern:
            raise HTTPException(
                status_code=409,
                detail=f"Customer with phone number {customer_obj.contact} already exists"
            ) from exc
        logging.exception(
            "Customer create hit unique index %s (contact=%s)",
            key_pattern, customer_obj.contact,
        )
        raise HTTPException(
            status_code=409,
            detail="Could not create the customer because a duplicate record exists. Please retry.",
        ) from exc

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
    firm_id = session_firm(firm_id, request)
    # IE1-only customers (transacted only with IE1) must not appear in the NJ
    # directory or its search — their identity is IE1 data even though the
    # customers collection itself is shared.
    ie1_only_ids = await ie1_only_customer_ids() if firm_id != "IE1" else []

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
    if ie1_only_ids:
        query = and_query(query, ie1_only_customer_guard(ie1_only_ids))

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
        # Collect customer IDs with active installment plans OR outstanding debits.
        # L6: firm-scope both collections — an IE1 plan/debit must not make a
        # shared customer appear under NJ's "has pending" filter.
        pending_ids = set()
        async for doc in database.db.installment_plans.find(
            and_query(
                {"is_active": True, "remaining_amount": {"$gt": 0}},
                firm_scope_filter(firm_id),
            ),
            {"customer_id": 1}
        ):
            if doc.get("customer_id"):
                pending_ids.add(doc["customer_id"])
        async for doc in database.db.customer_debits.find(
            and_query(
                {"status": {"$in": ["active", "Active"]}, "remaining_amount": {"$gt": 0}},
                firm_scope_filter(firm_id),
            ),
            {"customer_id": 1}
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

    customers_out = [Customer(**c).model_dump() for c in result["items"]]

    # Batch-enrich with totals (single aggregation pass each — no N+1)
    cust_ids = [c.get("id") for c in result["items"] if c.get("id")]
    cust_names = [c.get("name") for c in result["items"] if c.get("name")]
    cust_phones = [c.get("contact") for c in result["items"] if c.get("contact")]

    # Build firm filter for invoice queries (canonical helper; IE1 = owner-wide)
    inv_firm_filter = firm_scope_filter(firm_id)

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
        "address": customer.get("address"),
        "city": customer.get("city"),
        "village": customer.get("village"),
        "religion": customer.get("religion"),
        "caste": customer.get("caste"),
        "family_id": customer.get("family_id"),
        "legacy_total_spend": customer.get("legacy_total_spend") or 0,
    }


def _household_group(members: list) -> tuple:
    """The group a household agrees on, and whether its members disagree.

    A household label is only shown when every labelled member carries the same
    value. Two spellings that differ only by case are one value. A household
    where one member says Jain and another says Hindu is reported as mixed
    rather than silently inheriting the head's label.
    """
    def consensus(field):
        values = {}
        for member in members:
            value = str(member.get(field) or "").strip()
            if value:
                values.setdefault(value.casefold(), value)
        if len(values) == 1:
            return next(iter(values.values())), False
        return None, len(values) > 1

    religion, religion_mixed = consensus("religion")
    caste, caste_mixed = consensus("caste")
    return religion, caste, religion_mixed or caste_mixed


def _family_has_address(members) -> bool:
    """A household is mailable only when a member has a street line.

    A village or city alone cannot be posted to, so counting it here would
    make the Families page disagree with the directory's no_address view and
    the address queue.
    """
    return any(has_street(member) for member in members)


@router.get("/customers/families")
async def list_families(
    request: Request,
    family_id: Optional[str] = Query(None, max_length=64),
    _: dict = Depends(require_customer_access),
):
    """Linked households, one row per family_id, plus the unlinked count."""
    # IE1-only customers are invisible to NJ sessions (audit L4).
    ie1_guard = ie1_only_customer_guard(
        [] if session_firm(None, request) == "IE1" else await ie1_only_customer_ids()
    )
    projection = {
        "_id": 0, "id": 1, "name": 1, "contact": 1, "father_name": 1,
        "address": 1, "city": 1, "village": 1, "religion": 1, "caste": 1,
        "family_id": 1, "legacy_total_spend": 1,
    }
    groups = {}
    unlinked = 0
    async for doc in database.db.customers.find(and_query({"deleted_at": None}, ie1_guard), projection):
        customer_family_id = doc.get("family_id")
        if not customer_family_id:
            unlinked += 1
            continue
        if family_id and customer_family_id != family_id:
            continue
        groups.setdefault(customer_family_id, []).append(doc)

    families = []
    for group_id, members in groups.items():
        members.sort(key=lambda m: (-(m.get("legacy_total_spend") or 0), m.get("name") or ""))
        head = members[0]
        religion, caste, group_mixed = _household_group(members)
        has_address = _family_has_address(members)
        families.append({
            "family_id": group_id,
            "has_address": has_address,
            "name": head.get("name"),
            "member_count": len(members),
            "contacts": [m.get("contact") for m in members if m.get("contact")],
            "religion": religion,
            "caste": caste,
            "group_mixed": group_mixed,
            "total_legacy_spend": round(sum(m.get("legacy_total_spend") or 0 for m in members), 2),
            "members": [_family_brief(m) for m in members],
        })
    families.sort(key=lambda f: (-f["member_count"], f["name"] or ""))
    return {"families": families, "unlinked": unlinked}


@router.get("/customers/families/suggestions")
async def family_link_suggestions(request: Request, _: dict = Depends(require_customer_access)):
    """Possible households for a human to confirm. Reads only."""
    ie1_guard = ie1_only_customer_guard(
        [] if session_firm(None, request) == "IE1" else await ie1_only_customer_ids()
    )
    projection = {
        "_id": 0, "id": 1, "name": 1, "contact": 1, "father_name": 1,
        "address": 1, "city": 1, "village": 1, "family_id": 1,
    }
    customers = [doc async for doc in database.db.customers.find(and_query({"deleted_at": None}, ie1_guard), projection)]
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


@router.post("/customers/families/group")
async def set_family_group(payload: dict, current_user: dict = Depends(require_customer_access)):
    """Set the religion and caste of every member of one household.

    The payload replaces the whole group: sending only a religion clears the
    caste. The family editor always sends both fields, so a blank field means
    "clear it" rather than "leave it alone".
    """
    family_id = str(payload.get("family_id") or "").strip()
    if not family_id:
        raise HTTPException(status_code=400, detail="family_id is required")
    religion = (payload.get("religion") or "").strip() or None
    caste = (payload.get("caste") or "").strip() or None
    if religion and len(religion) > 100:
        raise HTTPException(status_code=400, detail="Religion is too long")
    if caste and len(caste) > 100:
        raise HTTPException(status_code=400, detail="Caste is too long")

    result = await database.db.customers.update_many(
        {"family_id": family_id, "deleted_at": None},
        {"$set": {
            "religion": religion,
            "caste": caste,
            "updated_at": get_ist_now_isoformat(),
        }},
    )
    if not result.matched_count:
        raise HTTPException(status_code=404, detail="Household not found")

    await create_audit_log(
        action="family_group",
        resource_type="customer",
        resource_id=family_id,
        user=current_user,
        details={"religion": religion, "caste": caste, "updated": result.modified_count},
    )
    return {
        "family_id": family_id,
        "updated": result.modified_count,
        "religion": religion,
        "caste": caste,
    }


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


DIRECTORY_SORTS = {
    "name": "name",
    "created": "created_at",
    "spend": "legacy_total_spend",
    "last_bill": "legacy_last_invoice_date",
    "bills": "legacy_invoice_count",
}


async def _families_without_address() -> list:
    """Family ids where no active member has a street line."""
    base = {"deleted_at": None, "family_id": {"$nin": [None, ""]}}
    all_ids = await database.db.customers.distinct("family_id", base)
    with_address = await database.db.customers.distinct(
        "family_id",
        {**base, **has_street_query("address")},
    )
    known = set(with_address)
    return [family_id for family_id in all_ids if family_id not in known]


@router.get("/customers/directory")
async def customer_directory(
    request: Request,
    q: str = None,
    view: str = "all",
    city: str = None,
    tag: str = None,
    sort: str = "name",
    direction: str = "asc",
    page: int = 1,
    page_size: int = 50,
    firm_id: Optional[str] = Query("NJ", description="Firm ID (NJ or IE1)"),
    current_user: dict = Depends(require_customer_access),
):
    """Paged customer ledger with saved views, tags and derived source marks.

    Kept separate from /customers so the old directory and the classic page keep
    their exact response shape while this one carries the extra fields.
    """
    firm_id = session_firm(firm_id, request)
    # IE1-only customers are invisible to NJ sessions, in rows AND facet counts
    # (audit L4) — a facet total that includes them still discloses IE1 volume.
    ie1_guard = ie1_only_customer_guard(
        [] if firm_id == "IE1" else await ie1_only_customer_ids()
    )
    family_no_address_ids = None
    if view == "family_no_address":
        family_no_address_ids = await _families_without_address()
        query = build_directory_query(q=q, view="all", city=city, tag=tag)
        query["family_id"] = {"$in": family_no_address_ids}
    else:
        query = build_directory_query(q=q, view=view, city=city, tag=tag)
    query = and_query(query, ie1_guard)

    sort_field = DIRECTORY_SORTS.get(sort, "name")
    sort_order = -1 if str(direction).lower() == "desc" else 1
    result = await paginate_results(
        collection=database.db.customers,
        query=query,
        page=page,
        page_size=page_size,
        sort_by=sort_field,
        sort_order=sort_order,
        allowed_sort_fields=list(DIRECTORY_SORTS.values()),
        max_page_size=200,
    )

    raw_items = result["items"]

    family_ids = [doc.get("family_id") for doc in raw_items if doc.get("family_id")]
    family_sizes = {}
    if family_ids:
        async for row in database.db.customers.aggregate([
            {"$match": and_query({"family_id": {"$in": family_ids}, "deleted_at": None}, ie1_guard)},
            {"$group": {"_id": "$family_id", "count": {"$sum": 1}}},
        ]):
            family_sizes[row["_id"]] = row["count"]

    cust_ids = [doc.get("id") for doc in raw_items if doc.get("id")]
    cust_names = [doc.get("name") for doc in raw_items if doc.get("name")]
    cust_phones = [doc.get("contact") for doc in raw_items if doc.get("contact")]

    # A keeper does not store merged_count when it came from the one-time
    # importer's merge script. Count the soft-deleted records that point here so
    # the "Merged" source chip is truthful without rewriting live data.
    merged_counts = {}
    if cust_ids:
        async for row in database.db.customers.aggregate([
            {"$match": {"merged_into": {"$in": cust_ids}}},
            {"$group": {"_id": "$merged_into", "count": {"$sum": 1}}},
        ]):
            merged_counts[row["_id"]] = row["count"]
    for doc in raw_items:
        doc["merged_count"] = max(
            int(doc.get("merged_count") or 0),
            int(merged_counts.get(doc.get("id"), 0)),
        )

    items = [Customer(**doc).model_dump() for doc in raw_items]
    firm_filter = firm_scope_filter(firm_id)
    inv_by_id, inv_by_name, inv_by_phone = {}, {}, {}
    async for row in database.db.invoices.aggregate([
        {"$match": {"$and": [
            {"status": "Finalized"},
            firm_filter,
            {"$or": [
                {"customer_id": {"$in": cust_ids}},
                {"customer_name": {"$in": cust_names}},
                {"customer_whatsapp": {"$in": cust_phones}},
            ]},
        ]}},
        {"$group": {
            "_id": {"cid": "$customer_id", "name": "$customer_name", "phone": "$customer_whatsapp"},
            "total": {"$sum": "$grand_total"},
            "count": {"$sum": 1},
            "last": {"$max": "$created_at"},
        }},
    ]):
        key = row["_id"]
        value = {"total": row["total"], "count": row["count"], "last": row.get("last")}
        if key.get("cid"):
            inv_by_id[key["cid"]] = value
        if key.get("name"):
            inv_by_name.setdefault(key["name"], value)
        if key.get("phone"):
            inv_by_phone.setdefault(key["phone"], value)

    is_admin_user = _is_admin(current_user)
    for item, doc in zip(items, raw_items):
        item["auto_tags"] = source_tags(doc)
        item["tags"] = doc.get("tags") or []
        item["phone_valid"] = phone_valid(doc)
        item["family_size"] = family_sizes.get(doc.get("family_id"), 1 if doc.get("family_id") else 0)
        item["last_purchase_at"] = doc.get("legacy_last_invoice_date")
        stats = (
            inv_by_id.get(item.get("id"))
            or inv_by_name.get(item.get("name"))
            or inv_by_phone.get(item.get("contact"))
            or {}
        )
        item["total_purchases"] = round(stats.get("total", 0), 2)
        item["total_invoices"] = stats.get("count", 0)
        if stats.get("last"):
            item["last_purchase_at"] = stats["last"]
        if not is_admin_user:
            if item.get("aadhar"):
                item["aadhar"] = _mask_pii(item["aadhar"], keep_last=4)
            if item.get("pan"):
                item["pan"] = _mask_pii(item["pan"], keep_last=4)

    # Facets describe only the customers this session may see (audit L4).
    base = and_query({"deleted_at": None}, ie1_guard)
    facets = {
        "all": await database.db.customers.count_documents(base),
        "old": await database.db.customers.count_documents(and_query(base, {"munim_user_id": {"$ne": None}})),
        "new": await database.db.customers.count_documents(and_query(base, new_erp_query())),
        "both": await database.db.customers.count_documents(and_query(base, {
            "munim_user_id": {"$ne": None},
            "created_at": {"$lt": IMPORT_DAY},
        })),
        "family": await database.db.customers.count_documents(and_query(base, {"family_id": {"$nin": [None, ""]}})),
        "no_phone": await database.db.customers.count_documents(and_query(base, no_phone_query())),
        "no_address": await database.db.customers.count_documents(and_query(build_directory_query(view="no_address"), ie1_guard)),
        "no_pincode": await database.db.customers.count_documents(and_query(build_directory_query(view="no_pincode"), ie1_guard)),
        "no_religion": await database.db.customers.count_documents(and_query(build_directory_query(view="no_religion"), ie1_guard)),
        "no_caste": await database.db.customers.count_documents(and_query(build_directory_query(view="no_caste"), ie1_guard)),
        "no_group": await database.db.customers.count_documents(and_query(build_directory_query(view="no_group"), ie1_guard)),
        "tagged": await database.db.customers.count_documents(and_query(base, {"tags": {"$exists": True, "$ne": []}})),
    }
    if family_no_address_ids is None:
        family_no_address_ids = await _families_without_address()
    facets["family_no_address"] = await database.db.customers.count_documents(and_query(base, {
        "family_id": {"$in": family_no_address_ids},
    }))
    family_ids = await database.db.customers.distinct("family_id", and_query(base, {
        "family_id": {"$nin": [None, ""]},
    }))
    facets["families"] = len([value for value in family_ids if value])
    merged_ids = await database.db.customers.distinct("merged_into", and_query({"merged_into": {"$nin": [None, ""]}}, ie1_guard))
    facets["merged"] = len([value for value in merged_ids if value])

    tag_rows = await database.db.customers.aggregate([
        {"$match": and_query(base, {"tags": {"$exists": True, "$ne": []}})},
        {"$unwind": "$tags"},
        {"$group": {"_id": "$tags", "count": {"$sum": 1}}},
        {"$sort": {"count": -1, "_id": 1}},
        # The rail can search every tag, so send more than a screenful. Tags are
        # tiny distinct values; 100 keeps the payload small and the list complete
        # for a normal shop.
        {"$limit": 100},
    ]).to_list(length=100)
    city_rows = await database.db.customers.aggregate([
        {"$match": and_query(base, not_blank_query("city"))},
        {"$group": {"_id": "$city", "count": {"$sum": 1}}},
        {"$sort": {"count": -1, "_id": 1}},
        {"$limit": 30},
    ]).to_list(length=30)

    await create_audit_log(
        action="view",
        resource_type="customer_directory",
        user=current_user,
        details={"view": view, "sort": sort, "tag": tag, "search": q[:50] if q else None},
        ip_address=request.client.host if request.client else None,
    )
    return {
        **result,
        "items": items,
        "facets": facets,
        "tag_facets": [{"tag": row["_id"], "count": row["count"]} for row in tag_rows],
        "city_facets": [{"city": row["_id"], "count": row["count"]} for row in city_rows],
    }


@router.get("/customers/duplicates")
async def customer_duplicates(request: Request, _: dict = Depends(require_customer_access)):
    """Candidate duplicate people with the evidence behind each suggestion."""
    ie1_guard = ie1_only_customer_guard(
        [] if session_firm(None, request) == "IE1" else await ie1_only_customer_ids()
    )
    projection = {
        "_id": 0, "id": 1, "name": 1, "father_name": 1, "contact": 1,
        "address": 1, "city": 1, "village": 1, "family_id": 1,
        "munim_user_id": 1, "legacy_invoice_count": 1, "legacy_total_spend": 1,
        "legacy_last_invoice_date": 1, "created_at": 1, "tags": 1,
        "source_note": 1, "deleted_at": 1,
    }
    docs = [doc async for doc in database.db.customers.find(and_query({"deleted_at": None}, ie1_guard), projection)]
    groups = duplicate_groups(docs)
    people = {m["id"] for group in groups for m in group["members"]}
    return {"groups": groups, "count": len(groups), "people": len(people)}


@router.post("/customers/merge")
async def merge_customers(
    request: Request,
    payload: dict,
    current_user: dict = Depends(require_customer_access),
):
    """Merge reviewed duplicates into one keeper. Refuses anything doubtful."""
    from pymongo.errors import OperationFailure

    keeper_id = str(payload.get("keeper_id") or "")
    duplicate_ids = [str(v) for v in (payload.get("duplicate_ids") or [])][:10]
    allow_different_phones = bool(payload.get("allow_different_phones"))
    allow_weak_match = bool(payload.get("allow_weak_match"))
    if allow_weak_match and not _is_admin(current_user):
        raise HTTPException(
            status_code=403,
            detail="Only an admin can merge records without matching evidence",
        )
    if not keeper_id or not duplicate_ids:
        raise HTTPException(status_code=400, detail="Choose a keeper and at least one duplicate")

    docs = {
        doc["id"]: doc
        async for doc in database.db.customers.find(
            {"id": {"$in": [keeper_id] + duplicate_ids}}, {"_id": 0}
        )
    }
    keeper = docs.get(keeper_id)
    if not keeper:
        raise HTTPException(status_code=404, detail="Keeper not found")
    duplicates = [docs[i] for i in duplicate_ids if i in docs]
    if len(duplicates) != len(duplicate_ids):
        raise HTTPException(status_code=404, detail="One or more duplicates were not found")

    for duplicate in duplicates:
        allowed, reason = merge_check(
            keeper, duplicate, allow_different_phones, allow_weak_match
        )
        if not allowed:
            raise HTTPException(status_code=400, detail=reason)

    merged = dict(keeper)
    plans = []
    for duplicate in duplicates:
        update = merge_update(merged, duplicate)
        merged.update(update)
        plans.append((duplicate, update))

    now = get_ist_now_isoformat()
    moved = {}
    # Exact ids repointed per duplicate, so a later undo can send each row back
    # to the record it came from. Collected before the writes in `apply`.
    moved_ids = {}
    moved_phones = {}

    async def apply(session=None):
        for duplicate, update in plans:
            duplicate_rows = {}
            phone_rows = {}
            for collection in REFERENCE_COLLECTIONS:
                projection = {"id": 1}
                if collection == "invoices":
                    projection.update({"customer_phone": 1, "customer_whatsapp": 1})
                docs = [
                    doc async for doc in database.db[collection].find(
                        {"customer_id": duplicate["id"]}, projection
                    )
                ]
                duplicate_rows[collection] = [doc["id"] for doc in docs]
                if collection == "invoices":
                    phone_rows = {
                        doc["id"]: {
                            "customer_phone": doc.get("customer_phone"),
                            "customer_whatsapp": doc.get("customer_whatsapp"),
                        }
                        for doc in docs
                    }
            moved_ids[duplicate["id"]] = {
                name: ids for name, ids in duplicate_rows.items() if ids
            }
            moved_phones[duplicate["id"]] = phone_rows
            if update.get("munim_user_id"):
                await database.db.customers.update_one(
                    {"id": duplicate["id"]}, {"$unset": {"munim_user_id": ""}}, session=session
                )
            for collection in REFERENCE_COLLECTIONS:
                patch = {"customer_id": keeper_id}
                if collection == "invoices" and normalize_phone(merged.get("contact")):
                    patch["customer_phone"] = merged["contact"]
                    patch["customer_whatsapp"] = merged["contact"]
                result = await database.db[collection].update_many(
                    {"customer_id": duplicate["id"]}, {"$set": patch}, session=session
                )
                if result.modified_count:
                    moved[collection] = moved.get(collection, 0) + result.modified_count
            await database.db.customers.update_one(
                {"id": duplicate["id"]},
                {"$set": {
                    "deleted_at": now,
                    "merged_into": keeper_id,
                    "source_note": "Merged into %s (%s)" % (keeper.get("name"), keeper_id),
                    "updated_at": now,
                }},
                session=session,
            )
            await database.db.customers.update_one(
                {"id": keeper_id}, {"$set": update}, session=session
            )

    mongo_client = database.get_mongo_client()
    if mongo_client is None:
        await apply(None)
    else:
        try:
            async with await mongo_client.start_session() as session:
                async with session.start_transaction():
                    await apply(session)
        except OperationFailure as exc:
            if "transaction" in str(exc).lower() or "replica set" in str(exc).lower():
                await apply(None)
            else:
                raise

    # New merges only: older merges have no record and cannot be undone. The
    # merge itself is already committed, so a recording failure must not turn a
    # successful merge into an error the user would retry (the duplicates are
    # gone by then). Log it and carry on.
    try:
        await merge_undo.record_merge(
            keeper, duplicates, moved_ids, current_user, moved_phones, keeper_after=merged
        )
    except Exception:
        logging.exception("Merge committed but undo record failed for keeper %s", keeper_id)

    await create_audit_log(
        action="merge",
        resource_type="customer",
        resource_id=keeper_id,
        user=current_user,
        details={
            "keeper": keeper.get("name"),
            "merged": [{"id": d["id"], "name": d.get("name")} for d in duplicates],
            "moved": moved,
            "weak_match_override": bool(allow_weak_match),
        },
        ip_address=request.client.host if request.client else None,
    )
    updated = await database.db.customers.find_one({"id": keeper_id}, {"_id": 0})
    keeper_item = Customer(**updated).model_dump()
    keeper_item["auto_tags"] = source_tags(updated)
    keeper_item["phone_valid"] = phone_valid(updated)
    return {"keeper": keeper_item, "merged": len(duplicates), "moved": moved}


@router.post("/customers/tags")
async def bulk_tags(
    payload: dict,
    _: dict = Depends(require_customer_access),
):
    """Add or remove manual tags on many customers at once."""
    ids = [str(v) for v in (payload.get("customer_ids") or [])]
    if not ids:
        raise HTTPException(status_code=400, detail="customer_ids is required")
    if len(ids) > 5000:
        raise HTTPException(status_code=400, detail="Too many customers in one call")
    add = normalize_tags(payload.get("add"))
    remove = normalize_tags(payload.get("remove"))
    if payload.get("add") and not add:
        raise HTTPException(status_code=400, detail="No valid tags to add")
    if payload.get("remove") and not remove:
        raise HTTPException(status_code=400, detail="No valid tags to remove")
    if not add and not remove:
        raise HTTPException(status_code=400, detail="add or remove is required")

    now = get_ist_now_isoformat()
    updated = 0
    async for doc in database.db.customers.find(
        {"id": {"$in": ids}, "deleted_at": None}, {"_id": 0, "id": 1, "tags": 1}
    ):
        tags = [t for t in (doc.get("tags") or []) if t not in remove]
        for tag in add:
            if tag not in tags and len(tags) < 12:
                tags.append(tag)
        if tags != (doc.get("tags") or []):
            await database.db.customers.update_one(
                {"id": doc["id"]}, {"$set": {"tags": tags, "updated_at": now}}
            )
            updated += 1
    return {"updated": updated}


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

    # A PUT carries only the fields the editor actually changed. Using the
    # parsed defaults here would null out household links, tags, default
    # wastage, and other fields the form never touched. Keep omitted fields.
    update_data = customer.model_dump(exclude_unset=True)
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

    # Occasions belong to the customer profile, not historical invoices.
    if set(update_data) <= {"name", "birthday", "anniversary", "updated_at"} and update_data.get("name", result.get("name")) == result.get("name"):
        return Customer(**update_result)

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

# A force delete erases the profile and the records that only describe what the
# customer owes or bought in Navrang. Accounting documents stay: they carry
# their own name and amount, so a deleted profile never blanks a bill.
PROFILE_ERASED_COLLECTIONS = [
    "customer_debits",
    "installment_plans",
    "installment_payments",
    "payment_reminders",
    "sales_entries",
]
PROFILE_KEPT_COLLECTIONS = [
    "invoices",
    "orders",
    "advances",
    "customer_interactions",
    "settlements",
]


@router.get("/customers/{customer_id}/delete-impact")
async def customer_delete_impact(
    customer_id: str,
    _: dict = Depends(require_role([UserRole.ADMIN])),
):
    """What a permanent delete would erase or leave behind. Admin only."""
    customer = await database.db.customers.find_one(
        {"id": customer_id},
        {"_id": 0, "id": 1, "name": 1, "contact": 1, "deleted_at": 1},
    )
    if not customer:
        raise HTTPException(status_code=404, detail="Customer not found")

    erased = {}
    for collection in PROFILE_ERASED_COLLECTIONS:
        erased[collection] = await database.db[collection].count_documents({"customer_id": customer_id})
    kept = {}
    for collection in PROFILE_KEPT_COLLECTIONS:
        kept[collection] = await database.db[collection].count_documents({"customer_id": customer_id})

    return {
        "customer": customer,
        "erased": erased,
        "kept": kept,
        "erased_total": sum(erased.values()),
        "kept_total": sum(kept.values()),
    }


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

            # Delete the profile's own records PERMANENTLY. Accounting documents
            # (invoices, orders, advances, settlements) are kept on purpose.
            for collection in PROFILE_ERASED_COLLECTIONS:
                await database.db[collection].delete_many({"customer_id": customer_id})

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

    await database.db.sales_entries.insert_one(entry_obj.model_dump())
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
    update_data = entry.model_dump()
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
    request: Request,
    firm_id: Optional[str] = Query("NJ", description="Firm ID (NJ or IE1)"),
    current_user: dict = Depends(require_customer_access)
):
    """Customer 360° view — all data in one call, scoped to the session firm."""
    firm_id = session_firm(firm_id, request)
    customer = await database.db.customers.find_one({"id": customer_id, "deleted_at": None})
    if not customer:
        raise HTTPException(status_code=404, detail="Customer not found")
    if firm_id != "IE1" and customer_id in set(await ie1_only_customer_ids()):
        # IE1-only customer: their existence must not be confirmable from NJ.
        raise HTTPException(status_code=404, detail="Customer not found")

    # Build firm filter for invoice queries (canonical helper; IE1 = owner-wide)
    inv_firm_filter = firm_scope_filter(firm_id)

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
    # Firm-scoped like the rest of the 360: cross-firm advance *usage* stays
    # allowed at billing time, but NJ must not read IE1 advance money here.
    advances = []
    async for doc in database.db.advances.find(
        {"$and": [{"customer_id": customer_id, "archived_at": {"$exists": False}}, firm_scope_filter(firm_id)]}
    ).sort("created_at", -1).limit(200):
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
    request: Request,
    firm_id: Optional[str] = Query("NJ", description="Firm ID (NJ or IE1)"),
    _: dict = Depends(require_customer_access)
):
    """Get customer balance from pending bills and installments only"""
    firm_id = session_firm(firm_id, request)
    if firm_id != "IE1" and customer_id in set(await ie1_only_customer_ids()):
        raise HTTPException(status_code=404, detail="Customer not found")

    # CRITICAL FIX #54: Use aggregation instead of fetching all records
    # Previous: Fetched ALL debits/plans to calculate sum (slow with many records)
    # Now: Database calculates sum efficiently with aggregation

    # Build firm filter (canonical helper; IE1 = owner-wide)
    firm_filter = firm_scope_filter(firm_id)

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
