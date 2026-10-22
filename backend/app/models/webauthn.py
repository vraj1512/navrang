"""WebAuthn Models"""

import uuid
from datetime import datetime
from typing import List, Optional
from pydantic import BaseModel, Field
from app.utils.datetime_utils import get_ist_now_isoformat


class UserCredential(BaseModel):
    """
    WebAuthn User Credential Model
    Stores public key credentials for biometric authentication
    """
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    user_id: str = Field(..., description="User ID this credential belongs to")
    credential_id: str = Field(..., description="Base64-encoded credential ID")
    public_key: str = Field(..., description="Base64-encoded public key")
    sign_count: int = Field(default=0, description="Signature counter for replay attack prevention")
    transports: List[str] = Field(default_factory=list, description="Authenticator transports (usb, nfc, ble, internal)")
    aaguid: Optional[str] = Field(default=None, description="Authenticator Attestation GUID")
    credential_type: str = Field(default="public-key", description="Credential type")
    device_name: Optional[str] = Field(default=None, description="User-friendly device name")
    created_at: str = Field(default_factory=lambda: get_ist_now_isoformat())
    last_used_at: Optional[str] = Field(default=None, description="Last authentication timestamp")

    class Config:
        extra = "ignore"


class UserCredentialCreate(BaseModel):
    """
    Model for creating a new WebAuthn credential
    """
    credential_id: str = Field(..., description="Base64-encoded credential ID")
    public_key: str = Field(..., description="Base64-encoded public key")
    sign_count: int = Field(default=0)
    transports: List[str] = Field(default_factory=list)
    aaguid: Optional[str] = None
    device_name: Optional[str] = Field(default=None, description="User-friendly device name (e.g., 'iPhone 13', 'YubiKey')")

    class Config:
        extra = "ignore"


class UserCredentialResponse(BaseModel):
    """
    Public-facing credential response (excludes sensitive data)
    """
    id: str
    user_id: str
    credential_id: str
    device_name: Optional[str]
    transports: List[str]
    created_at: str
    last_used_at: Optional[str]

    class Config:
        extra = "ignore"


class Challenge(BaseModel):
    """
    WebAuthn Challenge Model
    Stores temporary authentication challenges with TTL
    """
    challenge: str = Field(..., description="Base64-encoded random challenge")
    user_id: str = Field(..., description="User ID this challenge is for")
    challenge_type: str = Field(..., description="Type: 'registration' or 'authentication'")
    created_at: datetime = Field(default_factory=datetime.utcnow, description="Challenge creation time (for TTL)")

    class Config:
        extra = "ignore"


class RegistrationOptions(BaseModel):
    """
    Registration options returned to the client
    """
    challenge: str = Field(..., description="Base64-encoded challenge")
    rp: dict = Field(..., description="Relying Party information")
    user: dict = Field(..., description="User information")
    pubKeyCredParams: List[dict] = Field(..., description="Supported public key algorithms")
    timeout: int = Field(default=60000, description="Timeout in milliseconds")
    attestation: str = Field(default="none", description="Attestation conveyance preference")
    authenticatorSelection: Optional[dict] = Field(default=None, description="Authenticator selection criteria")

    class Config:
        extra = "ignore"


class AuthenticationOptions(BaseModel):
    """
    Authentication options returned to the client
    """
    challenge: str = Field(..., description="Base64-encoded challenge")
    timeout: int = Field(default=60000, description="Timeout in milliseconds")
    rpId: str = Field(..., description="Relying Party ID")
    allowCredentials: List[dict] = Field(default_factory=list, description="List of allowed credentials")
    userVerification: str = Field(default="preferred", description="User verification requirement")

    class Config:
        extra = "ignore"


class RegistrationVerification(BaseModel):
    """
    Registration verification request from client
    """
    credential: dict = Field(..., description="Credential from navigator.credentials.create()")
    challenge: str = Field(..., description="Original challenge")
    device_name: Optional[str] = Field(default=None, description="User-friendly device name")

    class Config:
        extra = "ignore"


class AuthenticationVerification(BaseModel):
    """
    Authentication verification request from client
    """
    credential: dict = Field(..., description="Credential from navigator.credentials.get()")
    challenge: str = Field(..., description="Original challenge")
    # Location, so biometric sign-in obeys the same login geofence as the
    # password form. Same fields and meaning as UserLogin.
    latitude: Optional[float] = Field(None, description="Client latitude")
    longitude: Optional[float] = Field(None, description="Client longitude")
    accuracy: Optional[float] = Field(None, description="Accuracy in metres")

    class Config:
        extra = "ignore"
