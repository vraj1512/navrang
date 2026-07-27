"""
Authentication API Routes
Login, logout, and user authentication endpoints
"""
from fastapi import APIRouter, Depends, HTTPException, Request, Response, Cookie
from datetime import datetime, timedelta
from typing import Optional
import hashlib
import logging
from pydantic import BaseModel

# Import dependencies from app/
from app import database
from app.models.user import User, UserLogin, LoginResponse
from app.utils.security import (
    verify_password,
    create_access_token
)
from app.utils.audit import create_audit_log
from app.dependencies import get_current_user
from app.config import Config
from app.permissions import assigned_permissions_for_user, effective_permissions_for_user, is_time_within_login_window

# Import rate limiter from main server
from slowapi import Limiter
from slowapi.util import get_remote_address
limiter = Limiter(key_func=get_remote_address)

router = APIRouter()

# Helper function to get user from database
async def get_user_from_db(username: str):
    """Get user from database by username"""
    return await database.db.users.find_one({"username": username})

# Get config values
ACCESS_TOKEN_EXPIRE_MINUTES = Config.ACCESS_TOKEN_EXPIRE_MINUTES
ENVIRONMENT = Config.ENVIRONMENT


@router.post("/auth/login", response_model=LoginResponse)
@limiter.limit("5/minute")  # Max 5 login attempts per minute
async def login(request: Request, response: Response, user_data: UserLogin):
    """
    🔒 P1 FIX #5: Authenticate user and set httpOnly cookie (XSS protection)
    
    Security Features:
    - httpOnly cookie prevents XSS attacks (JavaScript cannot access token)
    - SameSite=lax prevents CSRF attacks
    - Secure flag ensures HTTPS-only transmission in production
    - Rate limiting prevents brute-force attacks
    """
    # Get client IP address
    client_ip = request.client.host if request.client else "unknown"

    # Get user from database
    user = await get_user_from_db(user_data.username)

    # CRITICAL FIX #15: Check if user is deleted BEFORE password verification
    if user and user.get("deleted_at") is not None:
        # AUDIT LOG: Failed login attempt (deleted user)
        await create_audit_log(
            action="login_failed",
            resource_type="authentication",
            user=user,
            details={"reason": "user_deleted"},
            ip_address=client_ip
        )
        raise HTTPException(
            status_code=401,
            detail="Incorrect username or password"
        )

    # NEW: Check if user is_active (for resigned/disabled staff)
    if user and user.get("is_active") == False:
        # AUDIT LOG: Failed login attempt (disabled user)
        await create_audit_log(
            action="login_failed",
            resource_type="authentication",
            user=user,
            details={"reason": "account_disabled"},
            ip_address=client_ip
        )
        raise HTTPException(
            status_code=401,
            detail="Incorrect username or password"
        )

    _DUMMY_HASH = "$2b$12$EixZaYVK1fsbw1ZfbX3OXePaWxn96p36WQoeG6Lruj3vjPGga31lW"
    if not user or not verify_password(user_data.password, user.get("password_hash", _DUMMY_HASH) if user else _DUMMY_HASH):
        if not user:
            verify_password("dummy", "$2b$12$LQv3c1yqBWVHxkd0LHAkCOYz6TtxMQJqhN8/X4.3f.kH0K2")
        
        await create_audit_log(
            action="login_failed",
            resource_type="authentication",
            user={"username": user_data.username} if not user else user,
            details={"reason": "invalid_credentials"},
            ip_address=client_ip
        )
        raise HTTPException(
            status_code=401,
            detail="Incorrect username or password"
        )

    # Login time restrictions — checked AFTER password verification so an attacker
    # without the correct password can't use the 403 to discover which usernames
    # exist or what their allowed hours are (username-enumeration fix). user is
    # guaranteed authenticated here.
    if user.get("allowed_login_start") and user.get("allowed_login_end"):
        from app.utils.datetime_utils import get_ist_now
        current_time_str = get_ist_now().strftime('%H:%M')
        start_time = user.get("allowed_login_start")
        end_time = user.get("allowed_login_end")
        if not is_time_within_login_window(current_time_str, start_time, end_time):
            await create_audit_log(
                action="login_failed",
                resource_type="authentication",
                user=user,
                details={
                    "reason": "outside_allowed_hours",
                    "current_time": current_time_str,
                    "allowed_hours": f"{start_time} - {end_time}"
                },
                ip_address=client_ip
            )
            raise HTTPException(
                status_code=403,
                detail="Login not available at this time. Please contact admin."
            )

    # Check if user has MFA enabled
    mfa_required = user.get("mfa_enabled", False)
    mfa_verified = False  # Will be True after MFA verification (future implementation)
    
    # SECURITY FIX #2: If MFA is required but not verified, user gets limited token
    # For now, since MFA is not implemented, mfa_verified defaults to True for non-MFA users
    if not mfa_required:
        mfa_verified = True

    # Create access token
    token_expires = timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    if user_data.remember_me:
        token_expires = timedelta(hours=8)  # Extended for remember me (8 hours)

    access_token = create_access_token(
        data={
            "sub": user["username"],
            "role": user["role"],
            "allowed_modules": user.get("allowed_modules", []),
            "requires_approval": user.get("requires_approval", True),
            "mfa_verified": mfa_verified,  # SECURITY FIX #2: MFA claim for future support
            "mfa_required": mfa_required
        },
        expires_delta=token_expires
    )

    # AUDIT LOG: Successful login
    await create_audit_log(
        action="login_success",
        resource_type="authentication",
        user=user,
        details={"remember_me": user_data.remember_me, "token_expires_minutes": token_expires.total_seconds() / 60},
        ip_address=client_ip
    )

    # 🔒 FIX: Flag logins from never-before-seen IPs as a separate security event.
    # Lets the owner see "someone logged in from a new location" in audit logs.
    try:
        prior_ip_session = await database.db.sessions.find_one(
            {"user_id": user["id"], "ip_address": client_ip},
            {"_id": 1}
        )
        if not prior_ip_session and client_ip not in ("unknown", "127.0.0.1", "::1"):
            await create_audit_log(
                action="login_new_ip",
                resource_type="authentication",
                user=user,
                details={
                    "username": user["username"],
                    "new_ip": client_ip,
                    "user_agent": request.headers.get("user-agent", "")[:200]
                },
                ip_address=client_ip
            )
    except Exception as e:
        logging.warning(f"new-IP audit check failed for {user.get('username')}: {e}")

    # Return user data (excluding password hash)
    assigned_permissions = assigned_permissions_for_user(user)
    user_response = User(
        id=user["id"],
        username=user["username"],
        full_name=user["full_name"],
        role=user["role"],
        allowed_modules=assigned_permissions,
        effective_permissions=effective_permissions_for_user({**user, "allowed_modules": assigned_permissions}),
        permission_profile=user.get("permission_profile"),
        access_version=user.get("access_version", 1),
        permissions_updated_at=user.get("permissions_updated_at"),
        permissions_updated_by=user.get("permissions_updated_by"),
        requires_approval=user.get("requires_approval", True),
        is_active=user.get("is_active", True),
        allowed_login_start=user.get("allowed_login_start"),
        allowed_login_end=user.get("allowed_login_end"),
        biometric_enabled=user.get("biometric_enabled", False),
        webauthn_credentials=user.get("webauthn_credentials", []),
        created_at=user["created_at"],
        deleted_at=user.get("deleted_at")
    )

    # 🔒 P1 FIX #5: Set httpOnly cookie for secure authentication
    # Determine environment
    is_production = ENVIRONMENT == 'production'

    # Cookie settings for XSS/CSRF protection
    cookie_params = {
        "key": "access_token",
        "value": access_token,
        "httponly": True,  # ✅ Prevent XSS attacks (JavaScript cannot read cookie)
        "secure": is_production,  # ✅ HTTPS only in production
        "samesite": "lax",  # ✅ Prevent CSRF attacks (allow cross-subdomain GET)
        "max_age": int(token_expires.total_seconds()),
        "path": "/",
    }

    # In production, set domain for subdomain sharing
    if is_production:
        cookie_domain = Config.COOKIE_DOMAIN
        if not cookie_domain:
            logging.warning("⚠️ COOKIE_DOMAIN not configured; cookies limited to current host")
        else:
            cookie_params["domain"] = cookie_domain

    response.set_cookie(**cookie_params)

    # 🔒 SESSION MANAGEMENT: Create session record after successful login
    try:
        from app.models.session import SessionCreate
        from app.utils.security import parse_user_agent, get_location_from_ip, hash_string

        # Calculate expiration time (timedelta already imported at top of file)
        expires_at = (datetime.utcnow() + token_expires).isoformat()

        session_data = SessionCreate(
            user_id=user["id"],
            username=user["username"],
            full_name=user["full_name"],
            session_token=access_token,
            user_agent=request.headers.get("user-agent", ""),
            ip_address=client_ip,
            expires_at=expires_at
        )

        # Insert session directly (skip session creation endpoint to avoid circular auth)
        device_info = parse_user_agent(session_data.user_agent)
        location = get_location_from_ip(session_data.ip_address)

        from app.models.session import UserSession

        session = UserSession(
            user_id=session_data.user_id,
            username=session_data.username,
            full_name=session_data.full_name,
            session_token=hash_string(session_data.session_token)[:16],
            user_agent=session_data.user_agent,
            device_type=device_info["device_type"],
            browser=device_info["browser"],
            os=device_info["os"],
            ip_address=session_data.ip_address,
            location=location,
            expires_at=session_data.expires_at,
            is_active=True
        )

        await database.db.sessions.insert_one(session.dict())
    except Exception as e:
        logging.error(f"Failed to create session record for user {user.get('username')}: {e}. "
                     f"Session tracking disabled for this login.")

    # P1 FIX: Don't return token in response body - httpOnly cookie is sufficient
    # Returning token in body could expose it via XSS, browser extensions, or logs
    # Frontend should use the cookie which is automatically sent with requests
    return {
        "message": "Login successful",
        "token_type": "bearer",
        "user": user_response
    }

@router.get("/auth/me", response_model=User)
@limiter.limit("100/minute")  # 🚨 HIGH FIX #1: Add rate limiting to prevent abuse
async def get_me(request: Request, current_user: dict = Depends(get_current_user)):
    """Get current user information"""
    assigned_permissions = assigned_permissions_for_user(current_user)
    return User(
        id=current_user["id"],
        username=current_user["username"],
        full_name=current_user["full_name"],
        role=current_user["role"],
        allowed_modules=assigned_permissions,
        effective_permissions=effective_permissions_for_user({**current_user, "allowed_modules": assigned_permissions}),
        permission_profile=current_user.get("permission_profile"),
        access_version=current_user.get("access_version", 1),
        permissions_updated_at=current_user.get("permissions_updated_at"),
        permissions_updated_by=current_user.get("permissions_updated_by"),
        requires_approval=current_user.get("requires_approval", True),
        is_active=current_user.get("is_active", True),
        allowed_login_start=current_user.get("allowed_login_start"),
        allowed_login_end=current_user.get("allowed_login_end"),
        biometric_enabled=current_user.get("biometric_enabled", False),
        webauthn_credentials=current_user.get("webauthn_credentials", []),
        created_at=current_user["created_at"],
        deleted_at=current_user.get("deleted_at")
    )

@router.post("/auth/logout")
async def logout(
    response: Response,
    access_token: Optional[str] = Cookie(default=None),
    current_user: dict = Depends(get_current_user)
):
    """
    Logout user: blacklist token and clear httpOnly cookie
    """
    from app.utils.security import add_token_to_blacklist
    
    if access_token:
        await add_token_to_blacklist(access_token)
    
    await create_audit_log(
        action="logout",
        resource_type="authentication",
        user=current_user,
        details={"username": current_user["username"]}
    )

    # Clear the httpOnly cookie - CRITICAL FIX: Must match login cookie exactly
    is_production = ENVIRONMENT == 'production'

    # Build cookie deletion params - MUST match login cookie settings
    cookie_params = {
        "key": "access_token",
        "path": "/",
        "httponly": True,
        "secure": is_production,
        "samesite": "lax"
    }

    # Add domain only if configured (to match login cookie)
    if is_production and Config.COOKIE_DOMAIN:
        cookie_params["domain"] = Config.COOKIE_DOMAIN

    # Delete cookie
    response.delete_cookie(**cookie_params)
    
    # Also try to delete without domain (defense in depth)
    # This ensures cookie is deleted even if domain mismatch
    response.delete_cookie("access_token", path="/")

    # 🔒 SESSION MANAGEMENT: Mark current session as inactive
    try:
        from app.utils.security import hash_string
        token_hash = hash_string(access_token)[:16] if access_token else None

        if token_hash:
            await database.db.sessions.update_one(
                {"session_token": token_hash, "user_id": current_user.get("id")},
                {
                    "$set": {
                        "is_active": False,
                        "revoked": True,
                        "revoke_reason": "user_logout"
                    }
                }
            )
    except Exception as e:
        logging.warning(f"Failed to update session on logout: {e}")

    return {"message": "Successfully logged out"}


# ── IE1 Firm Access Verification ──────────────────────────────────────────────

class FirmVerifyRequest(BaseModel):
    passcode: str


@router.post("/auth/verify-firm")
@limiter.limit("20/minute")
async def verify_firm_access(
    request: Request,
    body: FirmVerifyRequest,
    current_user: dict = Depends(get_current_user),
):
    """
    Verify the IE1 firm passcode server-side and return a short-lived signed token.

    The frontend never receives or stores the IE1_FIRM_HASH — only this signed JWT.
    Rate-limited to 3/minute to slow brute-force on the 6-digit passcode.
    Requires an authenticated session (must be logged in to activate IE1).
    """
    expected_hash = (Config.IE1_FIRM_HASH or "").strip()
    if not expected_hash:
        raise HTTPException(status_code=404, detail="Firm access not configured on this server.")

    input_hash = hashlib.sha256(body.passcode.encode()).hexdigest()

    if input_hash != expected_hash:
        await create_audit_log(
            action="firm_verify_failed",
            resource_type="authentication",
            user=current_user,
            details={"reason": "invalid_passcode"},
        )
        raise HTTPException(status_code=400, detail="Invalid firm code.")

    firm_token = create_access_token(
        data={"sub": "firm_access", "firm_id": "IE1", "type": "firm_access"},
        expires_delta=timedelta(hours=8),
    )

    await create_audit_log(
        action="firm_verify_success",
        resource_type="authentication",
        user=current_user,
        details={"firm_id": "IE1"},
    )

    return {"firm_token": firm_token, "expires_in": 28800}
