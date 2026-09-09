"""
Session Management API Routes
Track and manage user sessions for security monitoring
"""
from fastapi import APIRouter, Depends, HTTPException, Request, Cookie
from typing import List, Optional
from datetime import datetime, timedelta

from app import database
from app.utils.datetime_utils import get_ist_now_isoformat
from app.models.session import UserSession, SessionCreate, SessionInfo
from app.dependencies import get_current_user
from app.utils.audit import create_audit_log
from app.utils.security import hash_string, parse_user_agent, get_location_from_ip
# SECURITY FIX: per-router rate limiter to prevent brute-force / scraping
from slowapi import Limiter
from slowapi.util import get_remote_address
def _safe_remote_address(request=None):
    """Return client IP when a Request is available, otherwise a safe fallback."""
    try:
        return get_remote_address(request)
    except Exception:
        return "no-request"

limiter = Limiter(key_func=_safe_remote_address)


router = APIRouter()


def _is_session_active(session: dict) -> bool:
    if session.get("is_active") is not True or session.get("revoked") is True:
        return False
    expires_at = session.get("expires_at")
    return not expires_at or str(expires_at) > datetime.utcnow().isoformat()


def _current_session_token_hash(request: Request, cookie_token: Optional[str]) -> Optional[str]:
    """
    🔒 SECURITY FIX: App stores tokens ONLY in httpOnly cookies — Authorization header
    is never used by this app. Compute the same 16-char hash that auth.login persists
    so `is_current_session` actually matches the active session.

    Falls back to Authorization Bearer header for legacy callers (admin tooling, tests),
    but the cookie path is the source of truth.
    """
    token: Optional[str] = cookie_token
    if not token:
        auth_header = request.headers.get("authorization", "")
        if auth_header.startswith("Bearer "):
            token = auth_header[7:]
    if not token:
        return None
    # Login records sessions with the FIRST 16 chars of the SHA-256 hex digest.
    # Match that exactly — full-length comparison was always a miss.
    return hash_string(token)[:16]


@limiter.limit("60/minute")


@router.post("/sessions", response_model=UserSession)
async def create_session(request: Request, session_data: SessionCreate, current_user: dict = Depends(get_current_user)):
    """
    Create a new session record (called after successful login)
    Only admin or the user themselves can create their session
    """
    # Authorization check: admin or own user
    if current_user.get("role") != "admin" and current_user.get("id") != session_data.user_id:
        raise HTTPException(status_code=403, detail="Not authorized to create session")

    # Parse device info
    device_info = parse_user_agent(session_data.user_agent)
    location = get_location_from_ip(session_data.ip_address)

    # Create session object
    # 🔒 FIX: Match the [:16] truncation used by auth.login so current-session
    # detection works consistently. Was using full 64-char hash here, 16 chars
    # at login — every session created via this endpoint was orphaned.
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

    # Insert into database
    await database.db.sessions.insert_one(session.dict())

    # Audit log
    await create_audit_log(
        action="session_created",
        resource_type="session",
        user=current_user,
        details={
            "session_id": session.id,
            "device_type": session.device_type,
            "browser": session.browser,
            "ip": session.ip_address
        }
    )

    return session


@limiter.limit("60/minute")


@router.get("/sessions", response_model=List[SessionInfo])
async def get_all_sessions(
    request: Request,
    user_id: Optional[str] = None,
    active_only: bool = True,
    access_token: Optional[str] = Cookie(default=None),
    current_user: dict = Depends(get_current_user)
):
    """
    Get all sessions. Admin can see all, regular users see only their own.
    Pass user_id param to filter by specific user.
    """
    is_admin = current_user.get("role") == "admin"

    # Build query (always exclude raw _id to avoid ObjectId serialization leaks)
    query = {}
    if not is_admin:
        # Non-admin only sees their own sessions
        query["user_id"] = current_user.get("id")
    elif user_id:
        # Admin filtering by specific user
        query["user_id"] = user_id

    if active_only:
        query["is_active"] = True
        query["expires_at"] = {"$gt": datetime.utcnow().isoformat()}

    # Get sessions
    cursor = database.db.sessions.find(query, {"_id": 0}).sort("login_time", -1)
    sessions = await cursor.to_list(length=100)

    # 🔒 FIX: cookie-based current-session detection. Bearer header is never set
    # by this app, so the old comparison was always False.
    current_token_hash = _current_session_token_hash(request, access_token)

    # Convert to SessionInfo and mark current session
    result = []
    for s in sessions:
        session_info = SessionInfo(
            id=s["id"],
            user_id=s["user_id"],
            username=s["username"],
            full_name=s["full_name"],
            device_type=s.get("device_type", "unknown"),
            browser=s.get("browser", "unknown"),
            os=s.get("os", "unknown"),
            ip_address=s.get("ip_address", ""),
            location=s.get("location", ""),
            login_time=s["login_time"],
            last_activity=s["last_activity"],
            is_active=_is_session_active(s),
            is_current_session=(s.get("session_token") == current_token_hash)
        )
        result.append(session_info)

    return result


@limiter.limit("60/minute")


@router.get("/sessions/user/{user_id}", response_model=List[SessionInfo])
async def get_user_sessions(
    user_id: str,
    request: Request,
    active_only: bool = True,
    access_token: Optional[str] = Cookie(default=None),
    current_user: dict = Depends(get_current_user)
):
    """
    Get sessions for a specific user. Admin can see any user's sessions.
    """
    is_admin = current_user.get("role") == "admin"

    # Authorization: admin or own user
    if not is_admin and current_user.get("id") != user_id:
        raise HTTPException(status_code=404, detail="Sessions not found")

    query = {"user_id": user_id}
    if active_only:
        query["is_active"] = True
        query["expires_at"] = {"$gt": datetime.utcnow().isoformat()}

    cursor = database.db.sessions.find(query, {"_id": 0}).sort("login_time", -1)
    sessions = await cursor.to_list(length=50)

    # 🔒 FIX: cookie-based current-session detection
    current_token_hash = _current_session_token_hash(request, access_token)

    result = []
    for s in sessions:
        session_info = SessionInfo(
            id=s["id"],
            user_id=s["user_id"],
            username=s["username"],
            full_name=s["full_name"],
            device_type=s.get("device_type", "unknown"),
            browser=s.get("browser", "unknown"),
            os=s.get("os", "unknown"),
            ip_address=s.get("ip_address", ""),
            location=s.get("location", ""),
            login_time=s["login_time"],
            last_activity=s["last_activity"],
            is_active=_is_session_active(s),
            is_current_session=(s.get("session_token") == current_token_hash)
        )
        result.append(session_info)

    return result


@limiter.limit("60/minute")


@router.post("/sessions/{session_id}/revoke")
async def revoke_session(
    session_id: str,
    request: Request,
    current_user: dict = Depends(get_current_user)
):
    """
    Revoke a specific session (remote logout)
    Admin can revoke any session, users can revoke their own
    """
    # Get the session
    session = await database.db.sessions.find_one({"id": session_id})
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    # Authorization: admin or session owner
    is_admin = current_user.get("role") == "admin"
    if not is_admin and session["user_id"] != current_user.get("id"):
        raise HTTPException(status_code=403, detail="Not authorized to revoke this session")

    # Mark session as revoked
    await database.db.sessions.update_one(
        {"id": session_id},
        {
            "$set": {
                "is_active": False,
                "revoked": True,
                "revoke_reason": "revoked_by_admin" if is_admin else "revoked_by_user"
            }
        }
    )

    # Add token to blacklist (if we have the full token)
    # For sessions created with token hash, we can't directly blacklist
    # But the is_active flag will prevent its use

    # Audit log
    await create_audit_log(
        action="session_revoked",
        resource_type="session",
        user=current_user,
        details={
            "session_id": session_id,
            "target_user": session["username"],
            "revoked_by": current_user["username"]
        }
    )

    return {"message": "Session revoked successfully", "session_id": session_id}


@limiter.limit("60/minute")


@router.post("/sessions/user/{user_id}/revoke-all")
async def revoke_all_user_sessions(
    user_id: str,
    request: Request,
    current_user: dict = Depends(get_current_user)
):
    """
    Revoke ALL active sessions for a user (emergency logout)
    Admin can revoke any user's sessions, users can revoke their own

    🔒 FIX: Uniform 404 for unauthorized (no user enumeration). Also bumps
    `credentials_invalidated_at` so existing JWTs (issued before this moment)
    fail validation in `get_current_user` via the iat check.
    """
    is_admin = current_user.get("role") == "admin"

    # Authorization: admin or own user — return 404 (not 403) to prevent enumeration
    if not is_admin and current_user.get("id") != user_id:
        raise HTTPException(status_code=404, detail="User not found")

    # Get user info
    user = await database.db.users.find_one({"id": user_id})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    # Revoke all active sessions
    result = await database.db.sessions.update_many(
        {"user_id": user_id, "is_active": True},
        {
            "$set": {
                "is_active": False,
                "revoked": True,
                "revoke_reason": "emergency_revocation"
            }
        }
    )

    # 🔒 FIX: Invalidate ALL existing JWTs for this user — defense-in-depth.
    # The session table is the source of truth, but `credentials_invalidated_at`
    # is checked in get_current_user against token iat for tokens that bypass
    # session lookup (legacy tokens, etc.).
    await database.db.users.update_one(
        {"id": user_id},
        {"$set": {"credentials_invalidated_at": get_ist_now_isoformat()}}
    )

    # Audit log
    await create_audit_log(
        action="all_sessions_revoked",
        resource_type="session",
        resource_id=user_id,
        user=current_user,
        details={
            "target_user": user["username"],
            "revoked_count": result.modified_count,
            "revoked_by": current_user["username"]
        },
        ip_address=request.client.host if request.client else "unknown"
    )

    return {
        "message": f"Revoked {result.modified_count} session(s)",
        "revoked_count": result.modified_count
    }


@limiter.limit("60/minute")


@router.post("/sessions/update-activity")
async def update_session_activity(
    request: Request,
    access_token: Optional[str] = Cookie(default=None),
    current_user: dict = Depends(get_current_user)
):
    """
    Update last activity time for current session
    Called periodically from frontend to keep session alive

    🔒 FIX: Uses httpOnly cookie token (was Authorization header — never set by frontend,
    so this endpoint silently never updated activity).
    """
    token_hash = _current_session_token_hash(request, access_token)
    if not token_hash:
        return {"message": "No token found"}

    # Update last activity
    await database.db.sessions.update_one(
        {
            "session_token": token_hash,
            "user_id": current_user.get("id"),
            "is_active": True
        },
        {"$set": {"last_activity": get_ist_now_isoformat()}}
    )

    return {"message": "Activity updated"}


@limiter.limit("60/minute")


@router.delete("/sessions/cleanup-expired")
async def cleanup_expired_sessions(current_user: dict = Depends(get_current_user)):
    """
    Clean up expired sessions (mark as inactive)
    Can be called periodically via cron
    """
    is_admin = current_user.get("role") == "admin"
    if not is_admin:
        raise HTTPException(status_code=403, detail="Admin access required")

    now = datetime.utcnow()

    # Mark expired sessions as inactive
    result = await database.db.sessions.update_many(
        {
            "is_active": True,
            "expires_at": {"$lt": now.isoformat()}
        },
        {"$set": {"is_active": False, "revoked": True, "revoke_reason": "expired"}}
    )

    # Also clean up very old inactive sessions (older than 30 days)
    thirty_days_ago = (now - timedelta(days=30)).isoformat()
    delete_result = await database.db.sessions.delete_many({
        "is_active": False,
        "login_time": {"$lt": thirty_days_ago}
    })

    # Audit log
    await create_audit_log(
        action="sessions_cleanup",
        resource_type="session",
        user=current_user,
        details={
            "expired_marked": result.modified_count,
            "old_deleted": delete_result.deleted_count
        }
    )

    return {
        "message": "Cleanup completed",
        "expired_marked": result.modified_count,
        "old_deleted": delete_result.deleted_count
    }


@limiter.limit("60/minute")


@router.get("/sessions/stats/summary")
async def get_session_stats(current_user: dict = Depends(get_current_user)):
    """
    Get session statistics summary
    Admin only
    """
    if current_user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")

    # Count active sessions by user
    pipeline = [
        {"$match": {"is_active": True}},
        {"$group": {
            "_id": "$user_id",
            "username": {"$first": "$username"},
            "full_name": {"$first": "$full_name"},
            "session_count": {"$sum": 1},
            "devices": {"$push": "$device_type"}
        }},
        {"$sort": {"session_count": -1}}
    ]

    cursor = database.db.sessions.aggregate(pipeline)
    active_by_user = await cursor.to_list(length=50)

    # Total counts
    total_active = await database.db.sessions.count_documents({"is_active": True})
    total_revoked = await database.db.sessions.count_documents({"revoked": True})

    # Get unique users with active sessions
    unique_active_users = len(active_by_user)

    return {
        "total_active": total_active,
        "total_revoked": total_revoked,
        "unique_active_users": unique_active_users,
        "active_by_user": [
            {
                "user_id": u["_id"],
                "username": u["username"],
                "full_name": u["full_name"],
                "session_count": u["session_count"],
                "devices": u["devices"]
            }
            for u in active_by_user
        ]
    }