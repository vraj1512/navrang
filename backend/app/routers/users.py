"""
User Management API Routes
User CRUD operations, permissions, password management
"""
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from bson import ObjectId
from bson.errors import InvalidId
from app.utils.datetime_utils import get_ist_now, get_ist_now_isoformat
import logging
import re
from datetime import datetime, timedelta
from pydantic import BaseModel, Field

# Import dependencies from app/
from app import database
from app.models.user import User, UserCreate, UserRole, UserPermissionsUpdate, PasswordChange, AdminPasswordChange
from app.utils.security import get_password_hash, verify_password
from app.utils.audit import create_audit_log
from app.utils.pagination import paginate_results
from app.dependencies import (
    get_current_user, require_role, session_firm, audit_read_filter, and_query,
)
from app.permissions import (
    ACCESS_PROFILES,
    assigned_permissions_for_user,
    effective_permissions_for_user,
    get_access_catalog,
    invalid_permission_ids,
    normalize_permission_ids,
)



router = APIRouter()


def _profile_exists(profile_id: str | None) -> bool:
    return not profile_id or any(profile["id"] == profile_id for profile in ACCESS_PROFILES)


def _user_model(user: dict) -> User:
    assigned = assigned_permissions_for_user(user)
    return User(
        id=user["id"],
        username=user["username"],
        full_name=user["full_name"],
        role=user.get("role", "staff"),
        allowed_modules=assigned,
        effective_permissions=effective_permissions_for_user({**user, "allowed_modules": assigned}),
        permission_profile=user.get("permission_profile"),
        access_version=user.get("access_version", 1),
        permissions_updated_at=user.get("permissions_updated_at"),
        permissions_updated_by=user.get("permissions_updated_by"),
        requires_approval=user.get("requires_approval", True),
        is_active=user.get("is_active", True),
        allowed_login_start=user.get("allowed_login_start"),
        allowed_login_end=user.get("allowed_login_end"),
        login_geofence_exempt_until=user.get("login_geofence_exempt_until"),
        login_geofence_exempt_reason=user.get("login_geofence_exempt_reason"),
        login_geofence_exempt_by=user.get("login_geofence_exempt_by"),
        login_geofence_exempt_at=user.get("login_geofence_exempt_at"),
        biometric_enabled=user.get("biometric_enabled", False),
        webauthn_credentials=user.get("webauthn_credentials", []),
        created_at=user["created_at"],
        deleted_at=user.get("deleted_at"),
    )


def _redact_audit_value(value):
    """Remove secret-like fields before audit details reach the browser."""
    secret_fragments = ("password", "token", "secret", "credential", "cookie")
    if isinstance(value, dict):
        return {
            key: "[redacted]" if any(fragment in key.lower() for fragment in secret_fragments)
            else _redact_audit_value(item)
            for key, item in value.items()
        }
    if isinstance(value, list):
        return [_redact_audit_value(item) for item in value[:50]]
    return value


def validate_password_complexity(password: str) -> None:
    """
    🚨 P1 FIX: Validate password meets security requirements

    Password must meet ALL of the following criteria:
    - At least 8 characters long
    - At least one uppercase letter (A-Z)
    - At least one lowercase letter (a-z)
    - At least one digit (0-9)
    - At least one special character (!@#$%^&*()_+-=[]{}|;:,.<>?)

    Raises:
        HTTPException: If password doesn't meet requirements
    """
    if len(password) < 8:
        raise HTTPException(
            status_code=400,
            detail="Password must be at least 8 characters long"
        )

    if not re.search(r'[A-Z]', password):
        raise HTTPException(
            status_code=400,
            detail="Password must contain at least one uppercase letter"
        )

    if not re.search(r'[a-z]', password):
        raise HTTPException(
            status_code=400,
            detail="Password must contain at least one lowercase letter"
        )

    if not re.search(r'[0-9]', password):
        raise HTTPException(
            status_code=400,
            detail="Password must contain at least one digit"
        )

    if not re.search(r'[!@#$%^&*()_+\-=\[\]{}|;:,.<>?]', password):
        raise HTTPException(
            status_code=400,
            detail="Password must contain at least one special character (!@#$%^&*()_+-=[]{}|;:,.<>?)"
        )


# Helper function to get user from database
async def get_user_from_db(username: str):
    """Get user from database by username"""
    return await database.db.users.find_one({"username": username})


@router.post("/users", response_model=User)
async def create_user(
    request: Request,
    user_data: UserCreate,
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    🚨 HIGH FIX #3: Create a new user (Admin only) with mass assignment protection.
    """
    logging.info(f"Creating user: {user_data.username}")

    # 🚨 P1 FIX: Validate password complexity early to fail fast
    validate_password_complexity(user_data.password)

    unknown_permissions = invalid_permission_ids(user_data.allowed_modules)
    if unknown_permissions:
        raise HTTPException(
            status_code=400,
            detail=f"Unknown permission IDs: {', '.join(unknown_permissions)}",
        )
    if not _profile_exists(user_data.permission_profile):
        raise HTTPException(status_code=400, detail="Unknown access profile")
    assigned_permissions = normalize_permission_ids(user_data.allowed_modules)

    # Hash password
    password_hash = get_password_hash(user_data.password)

    # 🚨 HIGH FIX #3: Mass assignment protection - use whitelist of allowed fields
    # Only explicitly copy safe fields from user_data, preventing privilege escalation
    user_dict = {
        "id": str(ObjectId()),
        "username": user_data.username,
        "full_name": user_data.full_name,
        "role": user_data.role.value if hasattr(user_data.role, 'value') else user_data.role,
        "allowed_modules": assigned_permissions,
        "permission_profile": user_data.permission_profile,
        "access_version": 2,
        "permissions_updated_at": get_ist_now_isoformat(),
        "permissions_updated_by": current_user.get("username"),
        "requires_approval": user_data.requires_approval if user_data.requires_approval is not None else True,
        "is_active": user_data.is_active if user_data.is_active is not None else True,
        "allowed_login_start": user_data.allowed_login_start or None,
        "allowed_login_end": user_data.allowed_login_end or None,
        "password_hash": password_hash,
        "created_at": get_ist_now_isoformat(),
        # SECURITY: Never copy these from request (use defaults):
        # - biometric_enabled: default False
        # - webauthn_credentials: default []
        # - deleted_at: default None
        # - credentials_invalidated_at: default None
        "biometric_enabled": False,
        "webauthn_credentials": [],
        "deleted_at": None
    }

    logging.info(f"Inserting user to database: {user_dict['id']}")
    # 🚨 P1 FIX: Let unique index handle race conditions (removed pre-check)
    try:
        result = await database.db.users.insert_one(user_dict)
        logging.info(f"User inserted with MongoDB ID: {result.inserted_id}")

        # Verify insertion
        inserted_user = await database.db.users.find_one({"id": user_dict["id"]})
        if inserted_user:
            logging.info(f"User verified in database: {inserted_user['username']}")
        else:
            logging.error(f"User NOT found in database after insertion: {user_dict['id']}")

    except Exception as e:
        logging.error(f"Error inserting user: {str(e)}")
        # 🚨 P1 FIX: Handle duplicate key error from race condition
        if "duplicate" in str(e).lower() or "E11000" in str(e):
            raise HTTPException(
                status_code=409,
                detail=f"Username '{user_data.username}' already exists"
            )
        # SECURITY: Don't leak internal error details to client
        raise HTTPException(status_code=500, detail="Failed to create user. Please check the input and try again.")

    # AUDIT LOG: User creation (security event)
    await create_audit_log(
        action="user_created",
        resource_type="user",
        resource_id=user_dict["id"],
        user=current_user,
        details={
            "created_username": user_data.username,
            "created_role": user_dict["role"],
            "created_by": current_user.get("username")
        }
    )

    # Return User model (not user_obj which doesn't exist anymore)
    return _user_model(user_dict)


@router.get("/users/access/catalog")
async def get_user_access_catalog(
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Return the server-owned permission catalog and reusable staff profiles."""
    return get_access_catalog()

@router.get("/users")
async def get_users(
    page: int = 1,
    page_size: int = 50,
    include_deleted: bool = False,
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Get all users with pagination (Admin only)"""
    # Soft delete: Filter out deleted users unless explicitly requested
    query = {} if include_deleted else {"deleted_at": None}

    result = await paginate_results(
        collection=database.db.users,
        query=query,
        page=page,
        page_size=page_size,
        sort_by="created_at",
        sort_order=-1
    )

    # Transform users to User model
    result["items"] = [_user_model(user).model_dump() for user in result["items"]]

    return result

@router.delete("/users/{user_id}")
async def delete_user(
    request: Request,
    user_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Delete a user (Admin only)"""
    # Prevent self-deletion
    if user_id == current_user["id"]:
        raise HTTPException(
            status_code=400,
            detail="Cannot delete your own account"
        )

    # Get user info before deletion for audit log (including deleted users for proper error handling)
    user_to_delete = await database.db.users.find_one({"id": user_id})
    if not user_to_delete:
        raise HTTPException(
            status_code=404,
            detail="User not found"
        )

    # Check if already soft deleted
    if user_to_delete.get("deleted_at"):
        raise HTTPException(
            status_code=400,
            detail="User is already deleted"
        )

    # CRITICAL: Check for records created by this user
    username = user_to_delete.get("username")

    # 🚨 P1 FIX: Use aggregation instead of 3 separate count queries (3x faster!)
    entries_result = await database.db.jewellery_entries.aggregate([
        {"$match": {"created_by": username}},
        {"$count": "count"}
    ]).to_list(length=1)
    entries_count = entries_result[0]["count"] if entries_result else 0

    approvals_result = await database.db.pending_approvals.aggregate([
        {"$match": {"submitted_by": username}},
        {"$count": "count"}
    ]).to_list(length=1)
    approvals_count = approvals_result[0]["count"] if approvals_result else 0

    settlements_result = await database.db.settlements.aggregate([
        {"$match": {"created_by": username}},
        {"$count": "count"}
    ]).to_list(length=1)
    settlements_count = settlements_result[0]["count"] if settlements_result else 0

    # Prevent deletion if user has created records (preserve audit trail)
    if entries_count > 0 or approvals_count > 0 or settlements_count > 0:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot delete user '{username}' - has {entries_count} jewellery entries, {approvals_count} pending approvals, and {settlements_count} settlements. User records must be preserved for audit trail."
        )

    # AUDIT LOG: User deletion
    await create_audit_log(
        action="delete",
        resource_type="user",
        resource_id=user_id,
        user=current_user,
        details={
            "deleted_user": user_to_delete.get("username"),
            "deleted_user_role": user_to_delete.get("role")
        }
    )

    # SOFT DELETE: Set deleted_at timestamp instead of hard delete
    deletion_timestamp = get_ist_now_isoformat()
    result = await database.db.users.update_one(
        {"id": user_id},
        {"$set": {"deleted_at": deletion_timestamp}}
    )

    return {"message": f"User '{username}' deleted successfully"}

@router.post("/users/{user_id}/restore")
async def restore_user(
    user_id: str,
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Restore a soft-deleted user (Admin only)"""
    user = await database.db.users.find_one({"id": user_id})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    if not user.get("deleted_at"):
        raise HTTPException(status_code=400, detail="User is not deleted")

    # Restore user by removing deleted_at timestamp
    result = await database.db.users.update_one(
        {"id": user_id},
        {"$unset": {"deleted_at": ""}}
    )

    return {"message": f"User '{user.get('username')}' restored successfully"}

@router.put("/users/{user_id}/permissions")
async def update_user_permissions(
    request: Request,
    user_id: str,
    permissions: UserPermissionsUpdate,
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Update user's module permissions and approval settings (Admin only)"""
    # Get current user state for audit log
    existing_user = await database.db.users.find_one({"id": user_id})
    if not existing_user:
        raise HTTPException(status_code=404, detail="User not found")

    old_modules = existing_user.get("allowed_modules", [])
    old_approval = existing_user.get("requires_approval", True)
    old_role = existing_user.get("role", "staff")
    old_profile = existing_user.get("permission_profile")

    unknown_permissions = invalid_permission_ids(permissions.allowed_modules)
    if unknown_permissions:
        raise HTTPException(
            status_code=400,
            detail=f"Unknown permission IDs: {', '.join(unknown_permissions)}",
        )
    if not _profile_exists(permissions.permission_profile):
        raise HTTPException(status_code=400, detail="Unknown access profile")
    assigned_permissions = normalize_permission_ids(permissions.allowed_modules)

    # Prevent admin from demoting themselves (could lock out the system)
    if permissions.role and permissions.role != old_role and user_id == current_user.get("id"):
        raise HTTPException(status_code=400, detail="Cannot change your own role")

    # Validate role value
    valid_roles = {"admin", "manager", "staff", "karigar"}
    if permissions.role and permissions.role not in valid_roles:
        raise HTTPException(status_code=400, detail=f"Invalid role. Must be one of: {', '.join(sorted(valid_roles))}")

    update_data = {
        "allowed_modules": assigned_permissions,
        "requires_approval": permissions.requires_approval,
        "permission_profile": permissions.permission_profile,
        "access_version": 2,
        "permissions_updated_at": get_ist_now_isoformat(),
        "permissions_updated_by": current_user.get("username"),
    }
    if permissions.role and permissions.role != old_role:
        update_data["role"] = permissions.role

    # Add login time restrictions if provided
    if permissions.allowed_login_start is not None:
        update_data["allowed_login_start"] = permissions.allowed_login_start if permissions.allowed_login_start else None
    if permissions.allowed_login_end is not None:
        update_data["allowed_login_end"] = permissions.allowed_login_end if permissions.allowed_login_end else None

    result = await database.db.users.update_one(
        {"id": user_id},
        {"$set": update_data}
    )

    if result.matched_count == 0:
        try:
            object_id = ObjectId(user_id)
        except InvalidId:
            raise HTTPException(status_code=400, detail="Invalid user ID")

        result = await database.db.users.update_one(
            {"_id": object_id},
            {"$set": update_data}
        )

        if result.matched_count == 0:
            raise HTTPException(status_code=404, detail="User not found")

    # 🚨 MEDIUM FIX #6: Audit log for permission changes (security event)
    await create_audit_log(
        action="permissions_updated",
        resource_type="user",
        resource_id=user_id,
        user=current_user,
        details={
            "target_username": existing_user.get("username"),
            "old_modules": old_modules,
            "old_effective_permissions": effective_permissions_for_user(existing_user),
            "new_modules": assigned_permissions,
            "new_effective_permissions": effective_permissions_for_user({
                "role": update_data.get("role", old_role),
                "access_version": 2,
                "allowed_modules": assigned_permissions,
            }),
            "old_requires_approval": old_approval,
            "new_requires_approval": permissions.requires_approval,
            "old_role": old_role,
            "new_role": update_data.get("role", old_role),
            "old_profile": old_profile,
            "new_profile": permissions.permission_profile,
            "change_reason": permissions.change_reason,
            "updated_by": current_user.get("username")
        }
    )

    return {"message": "User permissions updated successfully"}

@router.get("/users/{user_id}/permissions")
async def get_user_permissions(
    user_id: str,
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Get user's current permissions (Admin only)"""
    user = await database.db.users.find_one({"id": user_id})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    return {
        "user_id": user_id,
        "username": user["username"],
        "full_name": user["full_name"],
        "role": user.get("role", "staff"),
        "allowed_modules": assigned_permissions_for_user(user),
        "effective_permissions": effective_permissions_for_user(user),
        "permission_profile": user.get("permission_profile"),
        "access_version": user.get("access_version", 1),
        "permissions_updated_at": user.get("permissions_updated_at"),
        "permissions_updated_by": user.get("permissions_updated_by"),
        "requires_approval": user.get("requires_approval", True),
        "allowed_login_start": user.get("allowed_login_start"),
        "allowed_login_end": user.get("allowed_login_end"),
        "login_geofence_exempt_until": user.get("login_geofence_exempt_until"),
        "login_geofence_exempt_reason": user.get("login_geofence_exempt_reason"),
        "login_geofence_exempt_by": user.get("login_geofence_exempt_by"),
    }


@router.get("/users/{user_id}/activity")
async def get_user_activity(
    user_id: str,
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    action: str | None = Query(None, max_length=80),
    firm_id: str = Query("NJ"),
    _: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Return a redacted per-user security and ERP activity timeline.

    Firm-scoped (audit L3): NJ viewers must not see IE1 events, including the
    historical rows mis-tagged firm_id=NJ whose details carry IE1/ numbers.
    audit_read_filter adds the IE1-reference guard on top of the firm scope.
    """
    user = await database.db.users.find_one({"id": user_id}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    identity_filter = {
        "$or": [
            {"user_id": user_id},
            {"username": user.get("username")},
        ]
    }
    firm_guard = audit_read_filter(session_firm(firm_id, request))
    base_query = and_query(identity_filter, firm_guard)
    query = base_query if not action else and_query(base_query, {"action": action})

    total = await database.db.audit_logs.count_documents(query)
    cursor = (
        database.db.audit_logs.find(query, {"_id": 0})
        .sort("timestamp", -1)
        .skip((page - 1) * page_size)
        .limit(page_size)
    )
    raw_items = await cursor.to_list(length=page_size)
    items = [
        {
            "id": item.get("id"),
            "timestamp": item.get("timestamp"),
            "action": item.get("action"),
            "resource_type": item.get("resource_type"),
            "resource_id": item.get("resource_id"),
            "firm_id": item.get("firm_id", "NJ"),
            "ip_address": item.get("ip_address"),
            "details": _redact_audit_value(item.get("details", {})),
        }
        for item in raw_items
    ]

    action_counts = await database.db.audit_logs.aggregate([
        {"$match": base_query},
        {"$group": {"_id": "$action", "count": {"$sum": 1}}},
        {"$sort": {"count": -1}},
        {"$limit": 12},
    ]).to_list(length=12)
    last_login = await database.db.audit_logs.find_one(
        and_query(base_query, {"action": {"$in": ["login_success", "webauthn_login_success"]}}),
        {"_id": 0, "timestamp": 1, "ip_address": 1},
        sort=[("timestamp", -1)],
    )
    active_sessions = await database.db.sessions.count_documents({
        "user_id": user_id,
        "is_active": True,
        "expires_at": {"$gt": datetime.utcnow().isoformat()},
    })
    denied_count = await database.db.audit_logs.count_documents(
        and_query(base_query, {"action": "access_denied"}),
    )

    return {
        "user": {
            "id": user_id,
            "username": user.get("username"),
            "full_name": user.get("full_name"),
            "role": user.get("role"),
        },
        "summary": {
            "total_events": await database.db.audit_logs.count_documents(base_query),
            "active_sessions": active_sessions,
            "access_denied_count": denied_count,
            "last_login": last_login,
            "top_actions": [
                {"action": item.get("_id") or "unknown", "count": item.get("count", 0)}
                for item in action_counts
            ],
        },
        "items": items,
        "page": page,
        "page_size": page_size,
        "total": total,
        "total_pages": max(1, (total + page_size - 1) // page_size),
    }

async def _revoke_login_credentials(user_id: str, reason: str) -> None:
    """A password change means proving yourself again, biometrics included."""
    await database.db.sessions.update_many(
        {"user_id": user_id, "is_active": True},
        {"$set": {
            "is_active": False,
            "revoked": True,
            "revoke_reason": reason
        }}
    )
    # WebAuthn login never checked credentials_invalidated_at, so an
    # authenticator enrolled before a reset stayed a way in.
    await database.db.webauthn_credentials.delete_many({"user_id": user_id})
    await database.db.users.update_one(
        {"id": user_id},
        {"$set": {"webauthn_credentials": [], "biometric_enabled": False}}
    )


@router.post("/users/change-password")
async def change_own_password(
    request: Request,
    password_data: PasswordChange,
    current_user: dict = Depends(get_current_user)
):
    """Change own password (All authenticated users)"""
    # Get user from database
    user = await database.db.users.find_one({"id": current_user["id"]})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    # Verify current password
    if not verify_password(password_data.current_password, user["password_hash"]):
        raise HTTPException(
            status_code=400,
            detail="Current password is incorrect"
        )

    # 🚨 P1 FIX: Validate password complexity before hashing
    validate_password_complexity(password_data.new_password)

    # Hash new password
    new_password_hash = get_password_hash(password_data.new_password)

    # 🔒 FIX: Invalidate existing JWTs by stamping credentials_invalidated_at.
    # get_current_user checks token iat against this — old tokens auto-fail.
    invalidated_at = get_ist_now_isoformat()

    # Update password in database
    result = await database.db.users.update_one(
        {"id": current_user["id"]},
        {"$set": {
            "password_hash": new_password_hash,
            "credentials_invalidated_at": invalidated_at
        }}
    )

    if result.modified_count == 0:
        raise HTTPException(status_code=500, detail="Failed to update password")

    # 🔒 FIX: Mark all active sessions revoked too (defense-in-depth).
    await _revoke_login_credentials(current_user["id"], "password_changed")

    # 🚨 MEDIUM FIX #4: Audit log for password change (security event)
    await create_audit_log(
        action="password_changed",
        resource_type="user",
        resource_id=current_user["id"],
        user=current_user,
        details={"username": current_user.get("username"), "changed_by": "self"},
        ip_address=request.client.host if request.client else "unknown"
    )

    logging.info(f"User {current_user['username']} changed their password")
    return {"message": "Password changed successfully. Please log in again on other devices."}

@router.post("/users/{user_id}/reset-password")
async def admin_reset_user_password(
    request: Request,
    user_id: str,
    password_data: AdminPasswordChange,
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Reset any user's password (Admin only)"""
    # Find user
    user = await database.db.users.find_one({"id": user_id})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    # 🚨 P1 FIX: Validate password complexity before hashing
    validate_password_complexity(password_data.new_password)

    # Hash new password
    new_password_hash = get_password_hash(password_data.new_password)

    # 🔒 FIX: Stamp credentials_invalidated_at so any in-flight tokens for the
    # target user fail validation immediately. Account-takeover defense.
    invalidated_at = get_ist_now_isoformat()

    # Update password in database
    result = await database.db.users.update_one(
        {"id": user_id},
        {"$set": {
            "password_hash": new_password_hash,
            "credentials_invalidated_at": invalidated_at
        }}
    )

    if result.modified_count == 0:
        raise HTTPException(status_code=500, detail="Failed to reset password")

    # 🔒 FIX: Force-revoke active sessions for the target user.
    await _revoke_login_credentials(user_id, "admin_password_reset")

    # 🚨 MEDIUM FIX #5: Audit log for admin password reset (security event)
    await create_audit_log(
        action="password_reset",
        resource_type="user",
        resource_id=user_id,
        user=current_user,
        details={
            "target_username": user.get("username"),
            "reset_by": current_user.get("username")
        },
        ip_address=request.client.host if request.client else "unknown"
    )

    logging.info(f"Admin {current_user['username']} reset password for user {user['username']}")
    return {
        "message": f"Password reset successfully for user {user['username']}",
        "user_id": user_id,
        "username": user["username"]
    }

@router.post("/users/{user_id}/toggle-active")
async def toggle_user_active_status(
    request: Request,
    user_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    Toggle user active/inactive status (Admin only)

    Use this to disable login for resigned staff while keeping their entries visible.
    Disabled users cannot log in, but all their historical entries remain intact.
    """
    # Find user
    user = await database.db.users.find_one({"id": user_id})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    # Prevent admin from disabling themselves
    if user["id"] == current_user["id"]:
        raise HTTPException(
            status_code=400,
            detail="Cannot disable your own account. Use another admin account to disable this user."
        )

    # 🔒 FIX: Match get_user_from_db semantics — legacy users without the field
    # are treated as ACTIVE (login already accepts them). Defaulting to False
    # here meant the first toggle on a legacy user FLIPPED them to active when
    # the admin's intent was to disable. Now the toggle does the obvious thing.
    current_status = user.get("is_active", True)
    new_status = not current_status

    # Update user
    # SECURITY FIX #13: Set credentials_invalidated_at when disabling to invalidate existing tokens
    update_data = {"is_active": new_status}
    if not new_status:  # User being disabled
        update_data["credentials_invalidated_at"] = get_ist_now_isoformat()
    
    await database.db.users.update_one(
        {"id": user_id},
        {"$set": update_data}
    )

    # 🔒 FIX: When disabling, kill active sessions immediately (not just block
    # future logins). credentials_invalidated_at handles JWT iat check;
    # this also marks session records as revoked for the UI.
    if not new_status:
        await database.db.sessions.update_many(
            {"user_id": user_id, "is_active": True},
            {"$set": {
                "is_active": False,
                "revoked": True,
                "revoke_reason": "account_disabled"
            }}
        )

    # AUDIT LOG: User status changed
    await create_audit_log(
        action="user_status_changed",
        resource_type="user",
        resource_id=user_id,
        user=current_user,
        details={
            "target_user": user["username"],
            "previous_status": "active" if current_status else "disabled",
            "new_status": "active" if new_status else "disabled"
        },
        ip_address=request.client.host if request.client else "unknown"
    )

    logging.info(f"Admin {current_user['username']} {'enabled' if new_status else 'disabled'} user {user['username']}")

    return {
        "message": f"User {user['username']} has been {'enabled' if new_status else 'disabled'}",
        "user_id": user_id,
        "username": user["username"],
        "is_active": new_status
    }


# ── Login-location pass (admin grants temporary "sign in from anywhere") ──────

class LoginExemptionRequest(BaseModel):
    """Grant a staff member a time-boxed pass around the login geofence."""

    hours: float = Field(..., gt=0, le=720, description="How long the pass lasts, in hours")
    reason: str | None = Field(None, max_length=200, description="e.g. customer house, hallmark centre")


@router.post("/users/{user_id}/login-exemption")
async def grant_login_exemption(
    request: Request,
    user_id: str,
    body: LoginExemptionRequest,
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Allow this user to sign in from anywhere until the pass expires (Admin only).

    For staff working away from the shop — a customer's house, a hallmarking
    centre. The pass expires on its own; the geofence then applies again.
    """
    user = await database.db.users.find_one({"id": user_id, "deleted_at": None})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    until = (get_ist_now() + timedelta(hours=float(body.hours))).isoformat()
    now = get_ist_now_isoformat()
    reason = (body.reason or "").strip() or "Temporary location pass"

    await database.db.users.update_one(
        {"id": user_id},
        {"$set": {
            "login_geofence_exempt_until": until,
            "login_geofence_exempt_reason": reason,
            "login_geofence_exempt_by": current_user.get("username"),
            "login_geofence_exempt_at": now,
        }},
    )

    await create_audit_log(
        action="login_exemption_granted",
        resource_type="user",
        resource_id=user_id,
        user=current_user,
        details={
            "username": user.get("username"),
            "hours": float(body.hours),
            "exempt_until": until,
            "reason": reason,
        },
        ip_address=request.client.host if request.client else "unknown",
    )

    logging.info(
        "Admin %s allowed %s to sign in from anywhere until %s",
        current_user.get("username"), user.get("username"), until,
    )
    updated = await database.db.users.find_one({"id": user_id})
    return {
        "message": f"{user.get('username')} can sign in from anywhere until {until}",
        "login_geofence_exempt_until": until,
        "user": _user_model(updated or user),
    }


@router.delete("/users/{user_id}/login-exemption")
async def revoke_login_exemption(
    request: Request,
    user_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Cancel an active location pass immediately (Admin only)."""
    user = await database.db.users.find_one({"id": user_id, "deleted_at": None})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    await database.db.users.update_one(
        {"id": user_id},
        {"$set": {
            "login_geofence_exempt_until": None,
            "login_geofence_exempt_reason": None,
            "login_geofence_exempt_by": None,
            "login_geofence_exempt_at": None,
        }},
    )

    await create_audit_log(
        action="login_exemption_revoked",
        resource_type="user",
        resource_id=user_id,
        user=current_user,
        details={"username": user.get("username")},
        ip_address=request.client.host if request.client else "unknown",
    )

    updated = await database.db.users.find_one({"id": user_id})
    return {
        "message": f"Location pass removed for {user.get('username')}",
        "login_geofence_exempt_until": None,
        "user": _user_model(updated or user),
    }
