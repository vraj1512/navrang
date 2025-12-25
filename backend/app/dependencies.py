"""
Authentication Dependencies

FastAPI dependencies for authentication and authorization.
"""

from typing import List, Optional
from fastapi import Depends, HTTPException, Request, Cookie
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from jose import JWTError

from .utils.security import decode_token
from .database import get_database
from .models.user import UserRole


# CRITICAL FIX: auto_error=False allows cookie-based auth to work
# Without this, HTTPBearer raises 403 when <img> tags load images (no Authorization header)
security = HTTPBearer(auto_error=False)


async def get_user_from_db(username: str) -> Optional[dict]:
    """
    Get user from database by username

    Args:
        username: Username to look up

    Returns:
        User dictionary if found, None otherwise
    """
    db = get_database()
    user = await db.users.find_one({"username": username})
    return user


async def get_current_user(
    request: Request,
    access_token: Optional[str] = Cookie(default=None),
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security)
) -> dict:
    """
    Get the current authenticated user

    Supports both httpOnly cookies (primary) and Authorization header (fallback)

    Priority:
    1. Read from httpOnly cookie (secure against XSS)
    2. Fallback to Authorization header (for backward compatibility)

    Args:
        request: FastAPI request object
        access_token: JWT token from httpOnly cookie
        credentials: JWT token from Authorization header

    Returns:
        User dictionary

    Raises:
        HTTPException: If not authenticated or user not found
    """
    token = None

    # Priority 1: Try to get token from httpOnly cookie
    if access_token:
        token = access_token
    # Priority 2: Fallback to Authorization header
    elif credentials:
        token = credentials.credentials

    if not token:
        raise HTTPException(
            status_code=401,
            detail="Not authenticated. Please log in."
        )

    try:
        payload = decode_token(token)
        username: str = payload.get("sub")
        if username is None:
            raise HTTPException(status_code=401, detail="Invalid token")

        user = await get_user_from_db(username)
        if user is None:
            raise HTTPException(status_code=401, detail="User not found")

        # Check if user has been soft-deleted
        if user.get("deleted_at") is not None:
            raise HTTPException(
                status_code=401,
                detail="User account has been deactivated. Please contact admin."
            )

        # CRITICAL FIX: Check if user account is active (for disabled/resigned staff)
        if user.get("is_active") == False:
            raise HTTPException(
                status_code=401,
                detail="Your account has been disabled. Please contact admin."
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

# Module-based access dependencies
require_ledger_access = require_module_access('module4', [UserRole.ADMIN])
require_jewellery_entry_access = require_module_access('module2', [UserRole.ADMIN, UserRole.STAFF])
require_settlement_access = require_module_access('module3', [UserRole.ADMIN, UserRole.STAFF])
