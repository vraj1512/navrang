"""
Authentication Dependencies

FastAPI dependencies for authentication and authorization.
"""

import os
from typing import List, Optional
from fastapi import Depends, HTTPException, Request, Cookie
from jose import JWTError

# IE1 Second Firm — server-side token hash.
# Set IE1_FIRM_HASH in the environment to a SHA-256 hex digest of the shared
# secret token. The frontend sends the raw token via X-Firm-Token; this module
# compares it directly against the stored hash (the hash IS the secret).
# Leave unset in dev to bypass the check (allow-all mode).
_IE1_FIRM_HASH = os.getenv("IE1_FIRM_HASH", "")

from .utils.security import decode_token, is_token_blacklisted
from .database import get_database
from .models.user import UserRole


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
    if not access_token:
        raise HTTPException(
            status_code=401,
            detail="Not authenticated. Please log in."
        )

    if await is_token_blacklisted(access_token):
        raise HTTPException(
            status_code=401,
            detail="Session has been revoked. Please log in again."
        )

    try:
        payload = decode_token(access_token)
        username: str = payload.get("sub")
        token_iat = payload.get("iat")  # Token issued at time
        if username is None:
            raise HTTPException(status_code=401, detail="Invalid token")

        user = await get_user_from_db(username, include_deleted=True)
        if user is None:
            raise HTTPException(status_code=401, detail="User not found")

        # Check if user has been soft-deleted
        if user.get("deleted_at") is not None:
            raise HTTPException(
                status_code=401,
                detail="User account has been deactivated. Please contact admin."
            )

        # Check if user account is active (for disabled/resigned staff)
        if user.get("is_active") == False:
            raise HTTPException(
                status_code=401,
                detail="Your account has been disabled. Please contact admin."
            )

        # SECURITY FIX #13: Check if token was issued before user was disabled/modified
        if token_iat and user.get("credentials_invalidated_at"):
            from datetime import datetime
            invalidated_at = user["credentials_invalidated_at"]
            if isinstance(invalidated_at, str):
                invalidated_at = datetime.fromisoformat(invalidated_at.replace("Z", "+00:00"))
            if isinstance(invalidated_at, datetime):
                invalidated_timestamp = invalidated_at.timestamp()
                if token_iat < invalidated_timestamp:
                    raise HTTPException(
                        status_code=401,
                        detail="Your session has expired due to security changes. Please log in again."
                    )

        return user

    except JWTError:
        raise HTTPException(status_code=401, detail="Invalid token")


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
    async def role_dependency(current_user: dict = Depends(get_current_user)):
        user_role = current_user.get("role")
        if user_role not in [role.value for role in allowed_roles]:
            raise HTTPException(
                status_code=403,
                detail=f"Insufficient permissions. Required roles: {[r.value for r in allowed_roles]}"
            )
        return current_user

    return role_dependency


def require_module_access(module_id: str, fallback_roles: Optional[List[UserRole]] = None):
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
    async def module_dependency(current_user: dict = Depends(get_current_user)):
        user_role = current_user.get("role")
        allowed_modules = current_user.get("allowed_modules", [])

        # Check 1: If user has required module access
        if module_id in allowed_modules:
            return current_user

        # Check 2: If user has fallback role (e.g., admin always has access)
        if fallback_roles and user_role in [role.value for role in fallback_roles]:
            return current_user

        # Access denied
        raise HTTPException(
            status_code=403,
            detail=f"Insufficient permissions. Required: {module_id} module access or roles {[r.value for r in (fallback_roles or [])]}"
        )

    return module_dependency


# Convenient role dependencies
require_admin = require_role([UserRole.ADMIN])
require_admin_or_staff = require_role([UserRole.ADMIN, UserRole.STAFF])


# ============================================================================
# IE1 SECOND FIRM ACCESS GUARD
# ============================================================================

def verify_firm_access(firm_id: str, request: Request) -> str:
    """
    Validates IE1 firm access by verifying the signed JWT in X-Firm-Token.
    NJ requests (firm_id != 'IE1') pass through without any validation.

    The token is a short-lived JWT issued by POST /auth/verify-firm with
    type='firm_access' and firm_id='IE1'. Falls back to raw-hash comparison
    for legacy/dev tokens.

    If IE1_FIRM_HASH is not set (dev / unset env), the check is skipped and
    IE1 access is allowed — so local development needs no extra config.
    """
    if firm_id != "IE1":
        return firm_id
    if not _IE1_FIRM_HASH:
        return firm_id  # IE1_FIRM_HASH not configured — allow (dev mode)
    # Accept token from header (API calls) or query param (browser window.open — can't set headers)
    token = request.headers.get("X-Firm-Token", "") or request.query_params.get("firm_token", "")
    if not token:
        raise HTTPException(status_code=403, detail="IE1 firm access denied")
    # Accept signed JWT (new flow from /auth/verify-firm) or raw hash (legacy/dev)
    try:
        payload = decode_token(token)
        if payload.get("type") != "firm_access" or payload.get("firm_id") != "IE1":
            raise HTTPException(status_code=403, detail="IE1 firm access denied")
    except HTTPException:
        raise
    except Exception:
        # Fall back to raw hash comparison (legacy deployments)
        if token != _IE1_FIRM_HASH:
            raise HTTPException(status_code=403, detail="IE1 firm access denied")
    return firm_id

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
require_customer_finance_access = require_module_access(MODULE_CUSTOMER_FINANCE, [UserRole.ADMIN])
require_approvals_access = require_module_access(MODULE_APPROVALS_MANAGE, [UserRole.ADMIN])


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
