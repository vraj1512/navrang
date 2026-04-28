"""
Authentication Dependencies

FastAPI dependencies for authentication and authorization.
"""

from typing import List, Optional
from fastapi import Depends, HTTPException, Request, Cookie
from jose import JWTError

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
# MODULE ACCESS SYSTEM - Readable Module IDs
# ============================================================================
# Module ID Mapping (for backwards compatibility with old 'module1', 'module2' format):
#   suppliers      -> module1 (Supplier Management)
#   jewellery      -> module2 (Jewellery Entry)
#   settlements    -> module3 (Settlement Form)
#   ledger         -> module4 (Ledger View)
#   purge          -> module5 (Purge Module)
#   customers      -> module6 (Customer Management)
#   installments   -> module7 (Customer Installments)
#   orders         -> NEW (Order Management)
#   inventory      -> NEW (Gold Inventory)
#   reports        -> NEW (Reports & Analytics)
# ============================================================================

# Module-based access dependencies with readable names
require_supplier_access = require_module_access('suppliers', [UserRole.ADMIN])
require_jewellery_access = require_module_access('jewellery', [UserRole.ADMIN])
require_settlement_access = require_module_access('settlements', [UserRole.ADMIN])
require_ledger_access = require_module_access('ledger', [UserRole.ADMIN])
require_purge_access = require_module_access('purge', [UserRole.ADMIN])
require_customer_access = require_module_access('customers', [UserRole.ADMIN])
require_installment_access = require_module_access('installments', [UserRole.ADMIN])
require_order_access = require_module_access('orders', [UserRole.ADMIN])
# Admin always has inventory access; staff/karigar need 'inventory' in their allowed_modules.
# require_module_access checks module membership first, then falls back to role — so [UserRole.ADMIN]
# as fallback_roles means admins bypass the module check while non-admins must have it explicitly granted.
require_inventory_access = require_module_access('inventory', [UserRole.ADMIN])
require_report_access = require_module_access('reports', [UserRole.ADMIN])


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
