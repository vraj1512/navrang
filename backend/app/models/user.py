"""User Models"""

import uuid
from datetime import datetime, timezone
from enum import Enum
from typing import List, Optional
from pydantic import BaseModel, Field, validator
from app.utils.datetime_utils import get_ist_now_isoformat


class UserRole(str, Enum):
    """User role enumeration"""
    ADMIN = "admin"
    STAFF = "staff"
    KARIGAR = "karigar"


class User(BaseModel):
    """User model"""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    username: str = Field(..., min_length=3, max_length=50)
    full_name: str = Field(..., min_length=1, max_length=100)
    role: UserRole
    allowed_modules: List[str] = Field(default_factory=list)
    requires_approval: bool = True
    is_active: bool = True  # NEW: Enable/disable login (resigned staff can be disabled but entries remain)
    created_at: str = Field(default_factory=lambda: get_ist_now_isoformat())
    deleted_at: Optional[str] = None

    class Config:
        extra = "ignore"


class UserCreate(BaseModel):
    """User creation model"""
    username: str = Field(..., min_length=3, max_length=50)
    password: str = Field(..., min_length=8, max_length=100)
    full_name: str = Field(..., min_length=1, max_length=100)
    role: UserRole
    allowed_modules: List[str] = Field(default_factory=list)
    requires_approval: bool = True
    is_active: bool = True  # NEW: Default to active when creating user

    @validator('password')
    def validate_password(cls, v):
        if len(v) < 8:
            raise ValueError('Password must be at least 8 characters long')
        return v


class UserLogin(BaseModel):
    """User login model"""
    username: str
    password: str
    remember_me: bool = False

    class Config:
        extra = "ignore"


class UserPermissionsUpdate(BaseModel):
    """User permissions update model"""
    allowed_modules: List[str]
    requires_approval: bool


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


class TokenData(BaseModel):
    """JWT token data"""
    username: Optional[str] = None
    role: Optional[str] = None

    class Config:
        extra = "ignore"
