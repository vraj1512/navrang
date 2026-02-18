"""
Session Management Model
Track active user sessions with device info for security monitoring
"""
from pydantic import BaseModel, Field
from typing import Optional
from datetime import datetime


class UserSession(BaseModel):
    """Active user session tracking model"""
    id: str = Field(default_factory=lambda: f"sess_{datetime.now().strftime('%Y%m%d%H%M%S%f')}")
    user_id: str
    username: str
    full_name: str

    # Session identification
    session_token: str  # JWT token hash (first 16 chars for identification)

    # Device & Browser Info
    user_agent: str = ""
    device_type: str = "unknown"  # mobile, tablet, desktop
    browser: str = "unknown"
    os: str = "unknown"

    # Network Info
    ip_address: str = ""
    location: str = ""  # City, Country (from IP)

    # Timing
    login_time: str = Field(default_factory=lambda: datetime.utcnow().isoformat())
    last_activity: str = Field(default_factory=lambda: datetime.utcnow().isoformat())
    expires_at: str

    # Session Status
    is_active: bool = True
    revoked: bool = False
    revoke_reason: Optional[str] = None

    # Additional Security Info
    login_successful: bool = True
    failed_attempts: int = 0


class SessionCreate(BaseModel):
    """Data needed to create a new session"""
    user_id: str
    username: str
    full_name: str
    session_token: str
    user_agent: str = ""
    ip_address: str = ""
    expires_at: str


class SessionInfo(BaseModel):
    """Session info for UI display"""
    id: str
    user_id: str
    username: str
    full_name: str
    device_type: str
    browser: str
    os: str
    ip_address: str
    location: str
    login_time: str
    last_activity: str
    is_active: bool
    is_current_session: bool = False  # True if this is the viewer's session
