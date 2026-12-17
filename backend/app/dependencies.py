"""
Authentication Dependencies

FastAPI dependencies for authentication and authorization.
"""

import logging
from typing import List, Optional
from fastapi import Depends, HTTPException, Request, Cookie
from jwt import PyJWTError as JWTError  # PyJWT migration 2026-11-24 (was python-jose)

from .utils.security import decode_token, hash_string, is_token_blacklisted
from .database import get_database
from .models.user import UserRole
from .permissions import role_is_allowed, user_has_permission


def _role_is_allowed(user_role: str, allowed_roles: List[UserRole]) -> bool:
    """Managers inherit staff route eligibility, then capabilities narrow access."""
    return role_is_allowed(user_role, (role.value for role in allowed_roles))


async def _audit_access_denied(
    request: Optional[Request],
    current_user: dict,
    permission_id: Optional[str] = None,
    allowed_roles: Optional[List[UserRole]] = None,
) -> None:
    """Best-effort security event for denied server requests."""
    try:
        from .utils.audit import create_audit_log

        await create_audit_log(
            action="access_denied",
            resource_type="authorization",
            user=current_user,
            details={
                "permission_id": permission_id,
                "allowed_roles": [role.value for role in allowed_roles or []],
                "request_method": request.method if request else "internal",
                "request_path": request.url.path if request else None,
            },
            ip_address=request.client.host if request and request.client else "unknown",
        )
    except Exception:
        # Authorization must never fail open or turn into a 500 because tracking failed.
        pass


async def get_user_from_db(username: str, include_deleted: bool = False) -> Optional[dict]:
    """
    Get user from database by username
    
    SECURITY FIX #1: Defense-in-depth - filter deleted/inactive at DB level

    Args:
        username: Username to look up
        include_deleted: If True, include deleted users (for admin operations only)

    Returns:
        User dictionary if found, None otherwise
    """
    db = get_database()
    
    # Defense-in-depth: By default, exclude deleted and inactive users at DB query level
    if include_deleted:
        query = {"username": username}
    else:
        query = {
            "username": username,
            "deleted_at": None,
            "$or": [
                {"is_active": True},
                {"is_active": {"$exists": False}}  # Legacy users without is_active field
            ]
        }
    
    user = await db.users.find_one(query)
    return user


async def validate_authenticated_token(access_token: str) -> dict:
    """Resolve a cookie token to an active user with an active server session.

    This is deliberately shared by middleware and FastAPI dependencies. A valid
    JWT alone is insufficient: disabled users and remotely revoked sessions must
    be denied on every protected route, including handlers that only rely on the
    global middleware.
    """
    if not access_token:
        raise HTTPException(status_code=401, detail="Not authenticated. Please log in.")

    if await is_token_blacklisted(access_token):
        raise HTTPException(status_code=401, detail="Session has been revoked. Please log in again.")

    try:
        payload = decode_token(access_token)
    except JWTError:
        raise HTTPException(status_code=401, detail="Invalid token")

    username = payload.get("sub")
    token_iat = payload.get("iat")
    if not username:
        raise HTTPException(status_code=401, detail="Invalid token")

    user = await get_user_from_db(username, include_deleted=True)
    if user is None:
        raise HTTPException(status_code=401, detail="User not found")
    if user.get("deleted_at") is not None or user.get("is_active") is False:
        raise HTTPException(
            status_code=401,
            detail="User account has been deactivated. Please contact admin.",
        )

    session_token_hash = hash_string(access_token)  # full SHA-256 hash
    db = get_database()
    session_record = await db.sessions.find_one(
        {"user_id": user.get("id"), "session_token": session_token_hash},
        {"_id": 0, "is_active": 1, "revoked": 1, "expires_at": 1},
    )
    # All current login paths create a session record. Refusing legacy tokens
    # closes the revocation bypass rather than leaving a permanent exception.
    if not session_record:
        raise HTTPException(status_code=401, detail="Session is no longer valid. Please log in again.")
    if session_record.get("is_active") is False or session_record.get("revoked") is True:
        raise HTTPException(status_code=401, detail="Session has been revoked. Please log in again.")

    expires_at = session_record.get("expires_at")
    if expires_at:
        from datetime import datetime, timezone

        try:
            parsed_expiry = datetime.fromisoformat(str(expires_at).replace("Z", "+00:00"))
            if parsed_expiry.tzinfo is None:
                parsed_expiry = parsed_expiry.replace(tzinfo=timezone.utc)
        except ValueError:
            parsed_expiry = datetime.now(timezone.utc)
        if parsed_expiry <= datetime.now(timezone.utc):
            await db.sessions.update_one(
                {"user_id": user.get("id"), "session_token": session_token_hash},
                {"$set": {"is_active": False, "revoked": True, "revoke_reason": "expired"}},
            )
            raise HTTPException(status_code=401, detail="Session has expired. Please log in again.")

    if token_iat and user.get("credentials_invalidated_at"):
        from datetime import datetime

        invalidated_at = user["credentials_invalidated_at"]
        if isinstance(invalidated_at, str):
            try:
                invalidated_at = datetime.fromisoformat(invalidated_at.replace("Z", "+00:00"))
            except ValueError:
                # Corrupt security metadata must fail closed, not become a 500.
                raise HTTPException(status_code=401, detail="Session metadata is invalid. Please log in again.")
        if isinstance(invalidated_at, datetime) and token_iat < invalidated_at.timestamp():
            raise HTTPException(
                status_code=401,
                detail="Your session has expired due to security changes. Please log in again.",
            )

    return user


async def get_current_user(
    request: Request,
    access_token: Optional[str] = Cookie(default=None)
) -> dict:
    """
    Get the current authenticated user (httpOnly cookie ONLY)
    
    Security: ONLY accepts JWT from httpOnly cookie (prevents XSS attacks)
    No Authorization header fallback (removed for security)

    Args:
        request: FastAPI request object
        access_token: JWT token from httpOnly cookie

    Returns:
        User dictionary

    Raises:
        HTTPException: If not authenticated or user not found
    """
    cached_user = getattr(request.state, "current_user", None)
    if cached_user:
        return cached_user

    user = await validate_authenticated_token(access_token)
    request.state.current_user = user
    return user


def require_role(allowed_roles: List[UserRole]):
    """
    Dependency factory to check if user has required role

    Args:
        allowed_roles: List of allowed roles for this endpoint

    Returns:
        Dependency function

    Example:
        @router.get("/admin-only", dependencies=[Depends(require_role([UserRole.ADMIN]))])
        async def admin_endpoint():
            return {"message": "Admin only"}
    """
    async def role_dependency(
        current_user: dict = Depends(get_current_user),
        request: Request = None,
    ):
        user_role = current_user.get("role")
        if not _role_is_allowed(user_role, allowed_roles):
            await _audit_access_denied(
                request=request,
                current_user=current_user,
                allowed_roles=allowed_roles,
            )
            raise HTTPException(
                status_code=403,
                detail="Access denied."
            )
        return current_user

    return role_dependency


def require_module_access(module_id: str, fallback_roles: Optional[List[UserRole]] = None,
                          extra_permissions: Optional[List[str]] = None):
    """
    Dependency factory to check if user has access to a specific module

    Checks both:
    1. Module-based permissions (allowed_modules list)
    2. Fallback role-based permissions (for backwards compatibility)

    Args:
        module_id: Module ID to check (e.g., 'module4' for Ledger View)
        fallback_roles: Optional list of roles that are always allowed (e.g., [UserRole.ADMIN])

    Returns:
        Dependency function

    Example:
        @router.get("/ledger", dependencies=[Depends(require_module_access('module4', [UserRole.ADMIN]))])
        async def ledger_endpoint():
            return {"message": "Accessible by admin or users with module4 access"}
    """
    async def module_dependency(
        current_user: dict = Depends(get_current_user),
        request: Request = None,
    ):
        user_role = current_user.get("role")

        # Check 1: If user has required module access
        if user_has_permission(current_user, module_id):
            return current_user

        # Check 1b: Alternative capabilities (e.g. stock staff viewing BIS
        # images without the HUID module).
        if extra_permissions and any(
            user_has_permission(current_user, perm) for perm in extra_permissions
        ):
            return current_user

        # Check 2: If user has fallback role (e.g., admin always has access)
        if fallback_roles and _role_is_allowed(user_role, fallback_roles):
            return current_user

        # Access denied
        await _audit_access_denied(
            request=request,
            current_user=current_user,
            permission_id=module_id,
            allowed_roles=fallback_roles,
        )
        raise HTTPException(
            status_code=403,
            detail="Access denied."
        )

    return module_dependency


def require_permission(permission_id: str, fallback_roles: Optional[List[UserRole]] = None):
    """Require a server-enforced action capability.

    Unlike a frontend visibility check, this dependency protects the API action
    itself. Admin remains an optional fallback; managers and staff must receive
    the capability directly or through a compatible coarse module.
    """
    return require_module_access(permission_id, fallback_roles)


# Convenient role dependencies
require_admin = require_role([UserRole.ADMIN])
require_admin_or_staff = require_role([UserRole.ADMIN, UserRole.STAFF])


# ============================================================================
# IE1 SECOND FIRM ACCESS GUARD
# ============================================================================

def verify_firm_access(firm_id: str, request: Request) -> str:
    """
    Validates IE1 firm access by verifying the signed JWT in X-Firm-Token.
    NJ requests (firm_id == 'NJ') pass through without any validation.

    BOTH (NJ + IE1 combined view, used by AI Search) requires the SAME IE1
    token: it reads IE1 data, so it must clear the same gate (audit L12).

    The token is a short-lived JWT issued by POST /auth/verify-firm with
    type='firm_access' and firm_id='IE1'. The server never accepts the IE1
    passcode hash itself as a bearer credential.
    """
    if firm_id not in ("IE1", "BOTH"):
        return firm_id
    # Accept token from header (API calls) or query param (browser window.open — can't set headers)
    token = request.headers.get("X-Firm-Token", "") or request.query_params.get("firm_token", "")
    if not token:
        raise HTTPException(status_code=403, detail="IE1 firm access denied")
    try:
        payload = decode_token(token)
        access_payload = decode_token(request.cookies.get("access_token", ""))
        if (
            payload.get("type") != "firm_access"
            or payload.get("firm_id") != "IE1"
            or payload.get("firm_username") != access_payload.get("sub")
        ):
            raise HTTPException(status_code=403, detail="IE1 firm access denied")
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=403, detail="IE1 firm access denied")
    return firm_id


def firm_scope_filter(firm_id: str) -> dict:
    """Return the canonical query predicate for firm-scoped collections."""
    if firm_id == "IE1":
        # IE1 is the owner-wide view: include both firms and legacy unlabeled NJ data.
        return {"$or": [{"firm_id": "IE1"}, {"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
    return {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}


async def firm_for_supplier_write(requested_firm: str, supplier_ids) -> str:
    """Firm that a supplier-side write (settlement, jewellery entry) belongs to.

    IE1 is the owner-wide *view* (see firm_scope_filter): while an IE1 session is
    active the operator sees and settles NJ suppliers too. Stamping such a write
    firm_id="IE1" hid it from the NJ ledger - production lost 10 NJ settlements
    that way (e.g. Astmangal NJ/151226/004, 15 g rate cut).

    A supplier with no IE1 activity at all (no IE1 jewellery entry, no IE1
    settlement) keeps an NJ-only book, so a write made from the owner-wide view
    belongs to NJ. Suppliers that really trade in IE1 keep the requested firm.

    The unknown case (a supplier with no history in either firm) also resolves to
    NJ on purpose: NJ rows are visible from both views, so a wrong NJ stamp shows
    up and can be corrected, while a wrong IE1 stamp hides the row from the NJ
    ledger - which is the incident this function exists to prevent.
    """
    if requested_firm != "IE1":
        return requested_firm
    ids = [s for s in (supplier_ids or []) if s]
    if not ids:
        return requested_firm
    db = get_database()
    ie1_entry = await db.jewellery_entries.find_one(
        {"firm_id": "IE1", "items.supplier_id": {"$in": ids}}, {"_id": 1}
    )
    if ie1_entry:
        return requested_firm
    ie1_settlement = await db.settlements.find_one(
        {"firm_id": "IE1", "supplier_id": {"$in": ids}}, {"_id": 1}
    )
    if ie1_settlement:
        return requested_firm
    return "NJ"


# ---------------------------------------------------------------------------
# IE1 READ GUARDS (isolation audit 2026-11-23)
# NJ sessions must not see OR infer anything about IE1 — including rows that
# were mis-tagged firm_id=NJ by old write paths but carry IE1/… references.
# ---------------------------------------------------------------------------

IE1_REFERENCE_GUARD: dict = {
    "$nor": [
        {"details.invoice_number": {"$regex": "^IE1/"}},
        {"details.invoice": {"$regex": "^IE1/"}},
        {"details.old_invoice_number": {"$regex": "^IE1/"}},
        {"details.new_invoice_number": {"$regex": "^IE1/"}},
        {"details.num_a": {"$regex": "^IE1/"}},
        {"details.num_b": {"$regex": "^IE1/"}},
        {"details.huid_note": {"$regex": "IE1"}},
    ]
}


def audit_read_filter(firm_id: str) -> dict:
    """Firm predicate for audit_logs reads.

    firm_scope_filter alone is not enough: hundreds of historical IE1 invoice
    events were stored with the default firm_id="NJ" (create_audit_log's
    default). For NJ reads, also drop any row whose details carry an IE1/
    invoice number, so the mis-tagged history cannot surface either.
    """
    scope = firm_scope_filter(firm_id)
    if firm_id == "IE1":
        return scope
    return {"$and": [scope, IE1_REFERENCE_GUARD]}


def ie1_only_customer_guard(ids: list) -> dict:
    """Exclude customers who transacted ONLY with IE1 from an NJ read.

    The customers collection is shared and mostly untagged, so firm_id on the
    customer row cannot answer this — invoices can. Pass the ids from
    ie1_only_customer_ids(). An empty list is a no-op.
    """
    if not ids:
        return {}
    return {"id": {"$nin": list(ids)}}


def and_query(*clauses: dict) -> dict:
    """Compose Mongo predicates without clobbering duplicate top-level keys
    (e.g. two $and clauses). Empty dicts drop out; one clause passes through."""
    kept = [c for c in clauses if c]
    if not kept:
        return {}
    if len(kept) == 1:
        return kept[0]
    return {"$and": kept}


async def ie1_invoice_refs() -> set:
    """Invoice ids AND numbers of IE1 bills (stock links use both dialects).

    Empty when IE1 has no invoices. Used to recognise IE1 sale references in
    NJ-visible artifacts (stock sale linkage, HUID auto-notes).
    """
    from app.database import get_database

    db = get_database()
    if db is None or getattr(db, "invoices", None) is None:
        return set()
    refs: set = set()
    async for doc in db.invoices.find({"firm_id": "IE1"}, {"id": 1, "invoice_number": 1}):
        if doc.get("id"):
            refs.add(str(doc["id"]))
        if doc.get("invoice_number"):
            refs.add(str(doc["invoice_number"]))
    return refs


HUID_AUTO_NOTE_PREFIX = "Auto-added from"


def redact_huid_notes_for_nj(entries: list, ie1_refs: set) -> list:
    """Blank auto-provenance notes that name an IE1 sale/melt, for NJ reads.

    IE1 finalize/melt moves HUIDs into the shared HUID Manager with notes like
    "Auto-added from sale IE1/0205" or "Auto-added from IE1 melt · tag …".
    The HUID codes are shared-pool artifacts (owner ruling) and stay visible;
    the IE1 invoice number must not be. Notes with a UUID ref are matched
    against ie1_invoice_refs(). Mutates and returns the same dicts.
    """
    for entry in entries:
        if not isinstance(entry, dict):
            continue
        note = str(entry.get("notes") or "")
        if not note.startswith(HUID_AUTO_NOTE_PREFIX):
            continue
        rest = note[len(HUID_AUTO_NOTE_PREFIX):].strip()
        if "IE1" in rest or any(ref and ref in rest for ref in ie1_refs):
            entry["notes"] = None
    return entries


async def ie1_only_customer_ids() -> list:
    """Customer ids with IE1 invoices and no NJ/legacy invoice.

    Derived from invoices exactly like services.whatsapp_campaigns.audience_filter:
    NJ owns NJ-tagged and legacy untagged invoices; a customer with only IE1
    invoices is IE1's, and their identity must not appear in NJ directory,
    search, mailing or segment reads. Two indexed distinct scans, no schema
    change. Customers with no invoices at all stay visible (shared directory
    by owner design — only IE1 *transaction* membership is private).
    """
    from app.database import get_database

    db = get_database()
    if db is None:
        return []
    nj_ids = set(await db.invoices.distinct("customer_id", firm_scope_filter("NJ")))
    ie1_ids = set(await db.invoices.distinct("customer_id", {"firm_id": "IE1"}))
    return sorted(str(cid) for cid in (ie1_ids - nj_ids) if cid)


def request_firm(request: Request) -> str:
    """Firm a request writes as: IE1 only with a valid firm token, else NJ.

    Mutations carry no ?firm_id, so the firm token is the only signal.
    """
    try:
        token = request.headers.get("X-Firm-Token") or request.query_params.get("firm_token")
    except Exception:
        token = ""
    if not token:
        return "NJ"
    try:
        return verify_firm_access("IE1", request)
    except Exception:
        return "NJ"


def session_firm(firm_id: Optional[str], request: Request) -> str:
    """Which firm's data this request may see.

    The session decides, not the query string. ?firm_id defaulted to "NJ", so an
    IE1 session that omitted it was shown NJ's data. The firm token always wins,
    so a stale ?firm_id=NJ cannot widen the view either. Asking for IE1 without
    a firm token still raises 403.
    """
    firm_id = verify_firm_access(firm_id or "NJ", request)
    return "IE1" if request_firm(request) == "IE1" else firm_id


def require_document_firm(
    document: dict,
    request: Request,
    detail: str = "Not found",
    allow_cross_firm: bool = False,
) -> Optional[dict]:
    """Writes never cross firms by default; legacy rows without firm_id belong to NJ.

    With ``allow_cross_firm`` the mismatch is not raised. The caller has already
    decided this principal may correct the other firm's book, and is given back
    the facts so the write can be recorded as such.
    """
    document_firm = document.get("firm_id") or "NJ"
    request_scope = request_firm(request)
    if document_firm == request_scope:
        return None
    if allow_cross_firm:
        return {"document_firm": document_firm, "request_firm": request_scope}
    raise HTTPException(status_code=404, detail=detail)


def firm_document_guard(
    collection: str,
    id_param: str,
    allow_admin_cross_firm: bool = False,
):
    """FastAPI dependency: 404 when a write targets the other firm's document.

    ``allow_admin_cross_firm`` is opt-in per collection. It exists for the
    supplier books (settlements, jewellery entries, supplier returns), where the
    owner works in the IE1 owner-wide view and must be able to fix a row that
    belongs to NJ without switching firm. When it fires, the fact is recorded on
    ``request.state.cross_firm_write`` so the endpoint's audit entry can say so.

    Invoices and advances deliberately do NOT opt in: CLAUDE.md keeps those
    strict both ways.
    """

    async def guard(
        request: Request,
        current_user: dict = Depends(get_current_user),
    ) -> None:
        # Called through FastAPI this is always a dict. Called directly (tests,
        # scripts) it can still be the Depends sentinel, and an unidentified
        # caller is never an admin.
        if not isinstance(current_user, dict):
            current_user = {}

        document = await getattr(get_database(), collection).find_one(
            {"id": request.path_params.get(id_param)}
        )
        if not document:
            return

        is_admin = bool(current_user.get("role")) and _role_is_allowed(
            current_user.get("role"), [UserRole.ADMIN]
        )
        cross_firm = require_document_firm(
            document,
            request,
            allow_cross_firm=bool(allow_admin_cross_firm and is_admin),
        )
        if cross_firm:
            request.state.cross_firm_write = {
                **cross_firm,
                "collection": collection,
                "document_id": request.path_params.get(id_param),
                "actor": current_user.get("username"),
            }
            # A write that crosses firms is never routine. Log it even if the
            # endpoint's own audit entry forgets to mention it.
            logging.warning(
                "CROSS-FIRM WRITE %s %s: %s row %s touched by %s acting in %s",
                request.method,
                request.url.path,
                cross_firm["document_firm"],
                request.path_params.get(id_param),
                current_user.get("username"),
                cross_firm["request_firm"],
            )

    return guard


def cross_firm_write_note(request: Optional[Request]) -> dict:
    """Extra audit fields when this write crossed firms, else an empty dict.

    Endpoints merge this into their create_audit_log details so the trail says
    which book was actually changed, not just which firm the operator was
    browsing.
    """
    info = getattr(getattr(request, "state", None), "cross_firm_write", None) if request else None
    return {"cross_firm_write": info} if info else {}


# ============================================================================
# MODULE ACCESS SYSTEM - Readable Module IDs
# ============================================================================
# Module ID constants (single source of truth) — use these instead of raw strings
# so renaming/typo bugs surface at import-time, not at runtime.
#
# Backwards compatibility map (legacy module1/module2 format -> readable id):
#   module1 -> suppliers      | module5 -> purge
#   module2 -> jewellery      | module6 -> customers
#   module3 -> settlements    | module7 -> installments
#   module4 -> ledger
# ============================================================================

# --- Core/legacy modules ---
MODULE_SUPPLIERS = "suppliers"
MODULE_JEWELLERY = "jewellery"
MODULE_SETTLEMENTS = "settlements"
MODULE_LEDGER = "ledger"
MODULE_PURGE = "purge"
MODULE_CUSTOMERS = "customers"
MODULE_INSTALLMENTS = "installments"

# --- Newer modules (2026 series) ---
MODULE_ORDERS = "orders"
MODULE_REPORTS = "reports"             # back-compat: full reports access
MODULE_REPORTS_FULL = "reports_full"   # all-org reports
MODULE_REPORTS_MY_ONLY = "reports_my_only"  # only own data in reports

# Stock / inventory split into read/write so karigars can scan-to-bill
# without being able to add/edit stock.
MODULE_INVENTORY = "inventory"          # back-compat: read+write inventory
MODULE_INVENTORY_READ = "inventory_read"
MODULE_INVENTORY_WRITE = "inventory_write"

# POS / billing
MODULE_POS = "pos"
MODULE_BILLING = "billing"
MODULE_HUID = "huid"

# Finance modules
MODULE_CASH_FLOW = "cash_flow"
MODULE_CASH_FLOW_READ = "cash_flow_read"
MODULE_CUSTOMER_FINANCE = "customer_finance"  # debits + installments combined view

# Audit & today summary
MODULE_AUDIT_LOGS_VIEW = "audit_logs_view"
MODULE_TODAY_SUMMARY = "today_summary"

# Stock module (physical item tracking — barcode-level)
MODULE_STOCK_READ   = "stock_read"
MODULE_STOCK_WRITE  = "stock_write"
MODULE_STOCK_AUDIT  = "stock_audit"
MODULE_STOCK_IMPORT = "stock_import"
MODULE_STOCK_PRINT  = "stock_print"
MODULE_STOCK_DELETE = "stock_delete"

# Hub dashboards (frontend-gated)
MODULE_ADMIN_HUB        = "admin_hub"
MODULE_FINANCE_HUB      = "finance_hub"
MODULE_ORDER_HUB        = "order_hub"
MODULE_ORDER_HUB_MANAGER = "order_hub_manager"
MODULE_OPERATIONS_HUB   = "operations_hub"
MODULE_ANALYTICS_HUB    = "analytics_hub"
MODULE_SYSTEM_HUB       = "system_hub"

# Utility / communication modules (frontend-gated)
MODULE_NOTIFICATION_CENTER = "notification_center"
MODULE_PAYMENT_REMINDERS   = "payment_reminders"
MODULE_DATA_MANAGEMENT     = "data_management"
MODULE_IMAGE_MANAGER       = "image_manager"
MODULE_BIOMETRIC_AUTH      = "biometric_auth"
MODULE_AI_SERVICES         = "ai_services"
MODULE_WHATSAPP            = "whatsapp_integration"
MODULE_CUSTOMER_PORTAL     = "customer_portal"
MODULE_EXPORT_CENTER       = "export_center"
MODULE_VOUCHER_GENERATOR   = "voucher_generator"
MODULE_APPROVALS_MANAGE    = "approvals_manage"  # view + approve pending entries (non-admin trusted user)

# Access System v2 action capabilities used by critical server mutations.
PERMISSION_BILLING_VIEW = "billing.view"
PERMISSION_BILLING_CREATE = "billing.create"
PERMISSION_BILLING_FINALIZE = "billing.finalize"
PERMISSION_BILLING_MANAGE_ESTIMATES = "billing.manage_estimates"
PERMISSION_BILLING_EDIT_FINALIZED = "billing.edit_finalized"
PERMISSION_BILLING_DELETE_FINALIZED = "billing.delete_finalized"
PERMISSION_STOCK_VIEW = "stock.view"
PERMISSION_STOCK_CREATE = "stock.create"
PERMISSION_STOCK_EDIT = "stock.edit"
PERMISSION_STOCK_STATUS = "stock.status"
PERMISSION_STOCK_RFID = "stock.rfid"
PERMISSION_STOCK_PRINT = "stock.print"
PERMISSION_STOCK_DELETE = "stock.delete"
PERMISSION_STOCK_MELT = "stock.melt"

# Comprehensive list — keep in sync with frontend UserManagement.js MODULE_GROUPS.
ALL_MODULE_IDS = frozenset([
    MODULE_SUPPLIERS, MODULE_JEWELLERY, MODULE_SETTLEMENTS, MODULE_LEDGER,
    MODULE_PURGE, MODULE_CUSTOMERS, MODULE_INSTALLMENTS,
    MODULE_ORDERS, MODULE_REPORTS, MODULE_REPORTS_FULL, MODULE_REPORTS_MY_ONLY,
    MODULE_INVENTORY, MODULE_INVENTORY_READ, MODULE_INVENTORY_WRITE,
    MODULE_POS, MODULE_BILLING, MODULE_HUID,
    MODULE_CASH_FLOW, MODULE_CASH_FLOW_READ, MODULE_CUSTOMER_FINANCE,
    MODULE_AUDIT_LOGS_VIEW, MODULE_TODAY_SUMMARY,
    MODULE_STOCK_READ, MODULE_STOCK_WRITE, MODULE_STOCK_AUDIT,
    MODULE_STOCK_IMPORT, MODULE_STOCK_PRINT, MODULE_STOCK_DELETE,
    MODULE_ADMIN_HUB, MODULE_FINANCE_HUB, MODULE_ORDER_HUB,
    MODULE_ORDER_HUB_MANAGER, MODULE_OPERATIONS_HUB,
    MODULE_ANALYTICS_HUB, MODULE_SYSTEM_HUB,
    MODULE_NOTIFICATION_CENTER, MODULE_PAYMENT_REMINDERS,
    MODULE_DATA_MANAGEMENT, MODULE_IMAGE_MANAGER,
    MODULE_BIOMETRIC_AUTH, MODULE_AI_SERVICES,
    MODULE_WHATSAPP, MODULE_CUSTOMER_PORTAL,
    MODULE_EXPORT_CENTER, MODULE_VOUCHER_GENERATOR,
    MODULE_APPROVALS_MANAGE,
])

# Module-based access dependencies with readable names.
# `require_module_access` checks module membership first, then falls back to role —
# so [UserRole.ADMIN] as fallback_roles means admins bypass the module check while
# non-admins must have it explicitly granted.
require_supplier_access = require_module_access(MODULE_SUPPLIERS, [UserRole.ADMIN])
require_jewellery_access = require_module_access(MODULE_JEWELLERY, [UserRole.ADMIN])
require_settlement_access = require_module_access(MODULE_SETTLEMENTS, [UserRole.ADMIN])
require_ledger_access = require_module_access(MODULE_LEDGER, [UserRole.ADMIN])
require_purge_access = require_module_access(MODULE_PURGE, [UserRole.ADMIN])
require_customer_access = require_module_access(MODULE_CUSTOMERS, [UserRole.ADMIN])
require_installment_access = require_module_access(MODULE_INSTALLMENTS, [UserRole.ADMIN])
require_order_access = require_module_access(MODULE_ORDERS, [UserRole.ADMIN])
require_inventory_access = require_module_access(MODULE_INVENTORY, [UserRole.ADMIN])
require_report_access = require_module_access(MODULE_REPORTS, [UserRole.ADMIN])

# Newer dependencies — admins bypass module check via fallback_roles.
require_pos_access = require_module_access(MODULE_POS, [UserRole.ADMIN])
require_billing_access = require_module_access(MODULE_BILLING, [UserRole.ADMIN])
require_cash_flow_access = require_module_access(MODULE_CASH_FLOW, [UserRole.ADMIN])
require_audit_logs_view = require_module_access(MODULE_AUDIT_LOGS_VIEW, [UserRole.ADMIN])
require_inventory_read = require_module_access(MODULE_INVENTORY_READ, [UserRole.ADMIN])
require_inventory_write = require_module_access(MODULE_INVENTORY_WRITE, [UserRole.ADMIN])
require_stock_import = require_module_access(MODULE_STOCK_IMPORT, [UserRole.ADMIN])
require_customer_finance_access = require_module_access(MODULE_CUSTOMER_FINANCE, [UserRole.ADMIN])
require_huid_access = require_module_access(MODULE_HUID, [UserRole.ADMIN])
# BIS article images are shown from stock entry too, where staff carry
# stock.create but not the HUID module. Either capability may view them.
require_huid_or_stock_create = require_module_access(
    MODULE_HUID, [UserRole.ADMIN], extra_permissions=[PERMISSION_STOCK_CREATE]
)
require_approvals_access = require_module_access(MODULE_APPROVALS_MANAGE, [UserRole.ADMIN])

# Critical action dependencies. These are intentionally separate from page/module
# visibility so an admin can delegate one operation without granting every power
# in the workspace.
require_billing_view = require_permission(PERMISSION_BILLING_VIEW, [UserRole.ADMIN])
require_billing_create = require_permission(PERMISSION_BILLING_CREATE, [UserRole.ADMIN])
require_billing_finalize = require_permission(PERMISSION_BILLING_FINALIZE, [UserRole.ADMIN])
require_billing_manage_estimates = require_permission(PERMISSION_BILLING_MANAGE_ESTIMATES, [UserRole.ADMIN])
require_stock_view = require_permission(PERMISSION_STOCK_VIEW, [UserRole.ADMIN])
require_stock_create = require_permission(PERMISSION_STOCK_CREATE, [UserRole.ADMIN])
require_stock_edit = require_permission(PERMISSION_STOCK_EDIT, [UserRole.ADMIN])
require_stock_status = require_permission(PERMISSION_STOCK_STATUS, [UserRole.ADMIN])
require_stock_rfid = require_permission(PERMISSION_STOCK_RFID, [UserRole.ADMIN])
require_stock_print = require_permission(PERMISSION_STOCK_PRINT, [UserRole.ADMIN])
require_stock_delete = require_permission(PERMISSION_STOCK_DELETE, [UserRole.ADMIN])


# ============================================================================
# SECURITY FIX #2: MFA VERIFICATION DEPENDENCY
# ============================================================================

def require_mfa_verified():
    """
    Dependency to ensure MFA is verified for sensitive operations.
    
    Use this for high-security endpoints like:
    - Financial operations
    - User management
    - Data exports
    
    Example:
        @router.post("/sensitive", dependencies=[Depends(require_mfa_verified())])
        async def sensitive_endpoint():
            return {"message": "MFA verified"}
    """
    async def mfa_dependency(
        request: Request,
        current_user: dict = Depends(get_current_user)
    ):
        # Get token payload from request state (set by auth middleware)
        token_payload = getattr(request.state, 'token_payload', {})
        
        mfa_required = token_payload.get("mfa_required", False)
        mfa_verified = token_payload.get("mfa_verified", False)
        
        if mfa_required and not mfa_verified:
            raise HTTPException(
                status_code=403,
                detail="MFA verification required. Please complete two-factor authentication."
            )
        
        return current_user
    
    return mfa_dependency


# ============================================================================
# SECURITY FIX #3: FIELD WHITELIST FOR USER UPDATES
# ============================================================================

# Fields that regular users can update about themselves
USER_SELF_UPDATE_WHITELIST = frozenset([
    "full_name",
    "biometric_enabled",
])

# Fields that only admins can update
ADMIN_ONLY_FIELDS = frozenset([
    "role",
    "is_active",
    "allowed_modules",
    "requires_approval",
    "allowed_login_start",
    "allowed_login_end",
    "is_superuser",
    "permissions",
    "deleted_at",
])


def filter_update_fields(data: dict, is_admin: bool = False) -> dict:
    """
    Filter update data to only allowed fields (prevents mass assignment attacks).
    
    SECURITY FIX #3: Prevents users from escalating privileges by including
    fields like 'role' or 'is_superuser' in update requests.
    
    Args:
        data: Dictionary of fields to update
        is_admin: Whether the requester is an admin
        
    Returns:
        Filtered dictionary with only allowed fields
    """
    if is_admin:
        # Admins can update any field except protected ones
        protected_fields = frozenset(["id", "_id", "password_hash", "created_at"])
        return {k: v for k, v in data.items() if k not in protected_fields}
    else:
        # Regular users can only update whitelisted fields
        return {k: v for k, v in data.items() if k in USER_SELF_UPDATE_WHITELIST}
