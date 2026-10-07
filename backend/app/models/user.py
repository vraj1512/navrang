"""User Models"""

import uuid
from enum import Enum
from typing import List, Optional
from pydantic import BaseModel, Field, validator
from app.utils.datetime_utils import get_ist_now_isoformat


class UserRole(str, Enum):
    """User role enumeration"""
    ADMIN = "admin"
    MANAGER = "manager"
    STAFF = "staff"
    KARIGAR = "karigar"


class User(BaseModel):
    """User model"""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    username: str = Field(..., min_length=3, max_length=50)
    full_name: str = Field(..., min_length=1, max_length=100)
    role: UserRole
    allowed_modules: List[str] = Field(default_factory=list)
    effective_permissions: List[str] = Field(default_factory=list)
    permission_profile: Optional[str] = None
    access_version: int = 1
    permissions_updated_at: Optional[str] = None
    permissions_updated_by: Optional[str] = None
    requires_approval: bool = True
    is_active: bool = True  # NEW: Enable/disable login (resigned staff can be disabled but entries remain)
    allowed_login_start: Optional[str] = None  # Login time restriction start (HH:MM format in IST)
    allowed_login_end: Optional[str] = None    # Login time restriction end (HH:MM format in IST)
    # Time-boxed "sign in from anywhere" pass granted by an admin, e.g. a staff
    # member working at a customer's house or a hallmarking centre.
    login_geofence_exempt_until: Optional[str] = None   # IST ISO timestamp; empty = no pass
    login_geofence_exempt_reason: Optional[str] = None
    login_geofence_exempt_by: Optional[str] = None
    login_geofence_exempt_at: Optional[str] = None
    biometric_enabled: bool = False  # WebAuthn: Biometric authentication enabled
    webauthn_credentials: List[str] = Field(default_factory=list)  # WebAuthn: List of registered credential IDs
    created_at: str = Field(default_factory=lambda: get_ist_now_isoformat())
    deleted_at: Optional[str] = None

    @validator('allowed_modules')
    def validate_allowed_modules_size(cls, v):
        if len(v) > 100:
            raise ValueError('allowed_modules cannot exceed 100 items')
        return v

    class Config:
        extra = "ignore"


class UserCreate(BaseModel):
    """User creation model"""
    username: str = Field(..., min_length=3, max_length=50)
    password: str = Field(..., min_length=8, max_length=100)
    full_name: str = Field(..., min_length=1, max_length=100)
    role: UserRole
    allowed_modules: List[str] = Field(default_factory=list)
    permission_profile: Optional[str] = Field(None, max_length=50)
    requires_approval: bool = True
    is_active: bool = True  # NEW: Default to active when creating user
    allowed_login_start: Optional[str] = None  # Login time restriction start (HH:MM format in IST)
    allowed_login_end: Optional[str] = None    # Login time restriction end (HH:MM format in IST)

    @validator('password')
    def validate_password(cls, v):
        if len(v) < 8:
            raise ValueError('Password must be at least 8 characters long')
        return v

    @validator('allowed_modules')
    def validate_allowed_modules_size(cls, v):
        if len(v) > 100:
            raise ValueError('allowed_modules cannot exceed 100 items')
        return v

    @validator('allowed_login_start', 'allowed_login_end')
    def validate_time_format(cls, v):
        if v is not None and v != '':
            # Validate HH:MM format
            try:
                from datetime import datetime
                datetime.strptime(v, '%H:%M')
            except ValueError:
                raise ValueError('Time must be in HH:MM format (e.g., 09:00, 21:00)')
        return v


class UserLogin(BaseModel):
    """User login model"""
    username: str
    password: str
    remember_me: bool = False
    # Claimed device position, used only by the optional login geofence.
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    accuracy: Optional[float] = None

    class Config:
        extra = "ignore"


class UserPermissionsUpdate(BaseModel):
    """User permissions update model"""
    allowed_modules: List[str]
    requires_approval: bool
    role: Optional[str] = None  # admin / staff / karigar — optional so old clients still work
    permission_profile: Optional[str] = Field(None, max_length=50)
    change_reason: Optional[str] = Field(None, max_length=300)
    allowed_login_start: Optional[str] = None
    allowed_login_end: Optional[str] = None

    @validator('allowed_modules')
    def validate_allowed_modules_size(cls, v):
        if len(v) > 100:
            raise ValueError('allowed_modules cannot exceed 100 items')
        return v

    @validator('allowed_login_start', 'allowed_login_end')
    def validate_time_format(cls, v):
        if v is not None and v != '':
            # Validate HH:MM format
            try:
                from datetime import datetime
                datetime.strptime(v, '%H:%M')
            except ValueError:
                raise ValueError('Time must be in HH:MM format (e.g., 09:00, 21:00)')
        return v


class PasswordChange(BaseModel):
    """Password change model"""
    current_password: str
    new_password: str = Field(..., min_length=8, max_length=100)

    class Config:
        extra = "ignore"

    @validator('new_password')
    def validate_new_password(cls, v):
        if len(v) < 8:
            raise ValueError('New password must be at least 8 characters long')
        return v


class AdminPasswordChange(BaseModel):
    """Admin password change model"""
    new_password: str = Field(..., min_length=8, max_length=100)

    class Config:
        extra = "ignore"

    @validator('new_password')
    def validate_new_password(cls, v):
        if len(v) < 8:
            raise ValueError('New password must be at least 8 characters long')
        return v


class Token(BaseModel):
    """JWT token response"""
    access_token: str
    token_type: str
    user: User

    class Config:
        extra = "ignore"


class LoginResponse(BaseModel):
    """P1 FIX: Login response WITHOUT access token in body (uses httpOnly cookie)"""
    message: str
    token_type: str
    user: User

    class Config:
        extra = "ignore"


class TokenData(BaseModel):
    """JWT token data"""
    username: Optional[str] = None
    role: Optional[str] = None

    class Config:
        extra = "ignore"
