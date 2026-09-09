"""Shared creation of revocable server-side authentication sessions."""

from datetime import datetime, timedelta

from fastapi import Request

from app import database
from app.models.session import UserSession
from app.utils.security import get_location_from_ip, hash_string, parse_user_agent


async def create_authenticated_session(
    *,
    access_token: str,
    user: dict,
    request: Request,
    expires_in: timedelta,
) -> UserSession:
    """Persist the session that makes a freshly issued cookie revocable."""
    user_agent = request.headers.get("user-agent", "")
    client_ip = request.client.host if request.client else "unknown"
    device_info = parse_user_agent(user_agent)

    session = UserSession(
        user_id=user["id"],
        username=user["username"],
        full_name=user["full_name"],
        session_token=hash_string(access_token),  # full SHA-256 hash
        user_agent=user_agent,
        device_type=device_info["device_type"],
        browser=device_info["browser"],
        os=device_info["os"],
        ip_address=client_ip,
        location=get_location_from_ip(client_ip),
        expires_at=(datetime.utcnow() + expires_in).isoformat(),
        is_active=True,
    )
    await database.db.sessions.insert_one(session.model_dump())
    return session
