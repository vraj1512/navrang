"""
Security Utilities

Password hashing, JWT token generation and verification.
"""

from datetime import datetime, timezone, timedelta
from typing import Optional
from passlib.context import CryptContext
from jose import JWTError, jwt
from fastapi import HTTPException

from ..config import Config


# Password hashing - using bcrypt (secure for passwords)
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """
    Verify a plaintext password against its bcrypt hash

    Args:
        plain_password: The plaintext password to verify
        hashed_password: The bcrypt hash to verify against

    Returns:
        bool: True if password matches, False otherwise
    """
    return pwd_context.verify(plain_password, hashed_password)


def get_password_hash(password: str) -> str:
    """
    Hash a plaintext password using bcrypt

    Args:
        password: The plaintext password to hash

    Returns:
        str: The bcrypt hash of the password
    """
    return pwd_context.hash(password)


def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    """
    Create a JWT access token

    Args:
        data: Dictionary of claims to encode in the token
        expires_delta: Optional expiration time delta

    Returns:
        str: The encoded JWT token
    """
    to_encode = data.copy()

    if expires_delta:
        expire = datetime.now(timezone.utc) + expires_delta
    else:
        expire = datetime.now(timezone.utc) + timedelta(minutes=15)

    to_encode.update({"exp": expire, "iat": datetime.now(timezone.utc)})

    encoded_jwt = jwt.encode(
        to_encode,
        Config.JWT_SECRET_KEY,
        algorithm=Config.JWT_ALGORITHM
    )

    return encoded_jwt


def decode_token(token: str) -> dict:
    """
    Decode and verify a JWT token

    Args:
        token: The JWT token to decode

    Returns:
        dict: The decoded token payload

    Raises:
        HTTPException: If token is invalid
    """
    try:
        payload = jwt.decode(
            token,
            Config.JWT_SECRET_KEY,
            algorithms=[Config.JWT_ALGORITHM]
        )
        return payload
    except JWTError:
        raise HTTPException(status_code=401, detail="Invalid token")


def validate_image_file(file, file_content: bytes = None) -> bool:
    """
    Validate that uploaded file is a valid image using magic bytes

    Args:
        file: The uploaded file object
        file_content: Optional file content bytes for magic byte validation

    Returns:
        bool: True if valid image, False otherwise
    """
    import os
    import logging

    allowed_types = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp']

    if file.content_type not in allowed_types:
        return False

    # Check file extension
    allowed_extensions = ['.jpg', '.jpeg', '.png', '.webp']
    file_ext = os.path.splitext(file.filename)[1].lower()

    if file_ext not in allowed_extensions:
        return False

    # Magic byte validation (if file content provided)
    if file_content:
        # Check magic bytes (file signatures)
        magic_bytes = {
            b'\xFF\xD8\xFF': 'jpeg',  # JPEG
            b'\x89PNG\r\n\x1a\n': 'png',  # PNG
            b'RIFF': 'webp',  # WebP (starts with RIFF)
        }

        is_valid = False
        for magic, file_type in magic_bytes.items():
            if file_content.startswith(magic):
                is_valid = True
                break

        if not is_valid:
            logging.warning(f"File validation failed: Magic bytes don't match image format")
            return False

    return True


def generate_unique_filename(original_filename: str) -> str:
    """
    Generate unique filename for R2 storage

    Args:
        original_filename: Original filename with extension

    Returns:
        str: Unique filename with timestamp and UUID
    """
    import os
    import uuid

    file_ext = os.path.splitext(original_filename)[1].lower()
    unique_id = str(uuid.uuid4())
    timestamp = datetime.now(timezone.utc).strftime('%Y%m%d_%H%M%S')
    return f"{timestamp}_{unique_id}{file_ext}"
