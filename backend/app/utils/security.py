"""
Security Utilities

Password hashing, JWT token generation and verification, input sanitization.
"""

from datetime import datetime, timezone, timedelta
from typing import Optional, Any, Dict
from passlib.context import CryptContext
from jose import JWTError, jwt
from fastapi import HTTPException
import re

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


def sanitize_mongodb_input(value: Any) -> Any:
    """
    🚨 P1 FIX: Sanitize user input to prevent NoSQL injection attacks

    Removes MongoDB operators ($-prefixed keys) and dangerous patterns from user input.
    This prevents injection attacks like: {"username": {"$ne": null}} bypassing authentication.

    Args:
        value: User input value (can be str, dict, list, or primitive)

    Returns:
        Sanitized value with MongoDB operators removed

    Examples:
        >>> sanitize_mongodb_input({"$ne": "admin"})
        {}
        >>> sanitize_mongodb_input({"name": "John", "$where": "this.age > 18"})
        {"name": "John"}
        >>> sanitize_mongodb_input(["normal", {"$gt": 5}])
        ["normal", {}]
    """
    if isinstance(value, dict):
        # Remove all keys starting with $ (MongoDB operators)
        return {
            k: sanitize_mongodb_input(v)
            for k, v in value.items()
            if not k.startswith("$")
        }
    elif isinstance(value, list):
        # Recursively sanitize list items
        return [sanitize_mongodb_input(item) for item in value]
    elif isinstance(value, str):
        # Escape special regex characters if used in $regex queries
        # (already handled by re.escape() in search endpoints)
        return value
    else:
        # Primitives (int, float, bool, None) are safe
        return value


def validate_field_name(field_name: str, allowed_fields: list) -> bool:
    """
    🚨 P1 FIX: Validate that field name is in allowed list

    Prevents user-controlled field names in sort/filter operations.
    Example attack: ?sort_by=password_hash (exposing sensitive fields)

    Args:
        field_name: Field name from user input
        allowed_fields: List of allowed field names

    Returns:
        bool: True if field name is allowed

    Raises:
        HTTPException: If field name is not allowed
    """
    if field_name not in allowed_fields:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid field name '{field_name}'. Allowed fields: {', '.join(allowed_fields)}"
        )
    return True
