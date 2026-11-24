"""
Security Utilities

Password hashing, JWT token generation and verification, input sanitization.
"""

from datetime import datetime, timezone, timedelta
from typing import Optional, Any, Dict
from passlib.context import CryptContext
import jwt
from jwt import PyJWTError as JWTError  # migrated from python-jose (unfixed advisories) to PyJWT 2026-11-24
from fastapi import HTTPException, Request
import re
import logging
from functools import wraps

from ..config import Config


pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")

# 🚨 CRITICAL FIX #1: Use Redis for token blacklist instead of in-memory set
# This prevents token blacklist bypass in multi-server deployments
# Fallback to in-memory for single-instance development environments
_token_blacklist: set = set()
_blacklist_cleanup_time: datetime = datetime.now(timezone.utc)
_redis_blacklist_prefix = "token_blacklist:"


async def _get_redis_client():
    """Get Redis client from cache_service"""
    try:
        from app.services.cache_service import redis_client
        return redis_client
    except ImportError:
        return None


async def add_token_to_blacklist(token: str, exp_timestamp: Optional[int] = None) -> None:
    """
    Add a token to the blacklist for revocation.

    🚨 CRITICAL FIX: Now uses Redis for multi-server deployments.
    Tokens automatically expire based on JWT expiration time.

    Args:
        token: JWT token to blacklist
        exp_timestamp: Optional expiration timestamp (uses JWT exp claim if not provided)
    """
    redis_client = await _get_redis_client()

    # Calculate TTL from token expiration
    if exp_timestamp:
        ttl_seconds = max(0, exp_timestamp - int(datetime.now(timezone.utc).timestamp()))
    else:
        # Decode token to get expiration
        try:
            payload = jwt.decode(
                token,
                Config.JWT_SECRET_KEY,
                algorithms=[Config.JWT_ALGORITHM],
                options={"verify_exp": False, "verify_aud": False}
            )
            exp = payload.get("exp")
            if exp:
                ttl_seconds = max(0, exp - int(datetime.now(timezone.utc).timestamp()))
            else:
                ttl_seconds = 86400  # Default 1 day if no expiration
        except (JWTError, Exception):
            ttl_seconds = 86400

    if redis_client:
        # Use Redis for distributed blacklist
        key = f"{_redis_blacklist_prefix}{token}"
        await redis_client.setex(key, ttl_seconds, "1")
        logging.info(f"Token blacklisted in Redis (TTL: {ttl_seconds}s)")
    else:
        # WARNING: Redis unavailable — using in-memory blacklist.
        # This is per-process only. With multiple Gunicorn workers, a logout
        # on one worker will NOT revoke the token on other workers.
        # Tokens will still expire normally via JWT expiry, but immediate
        # revocation is not guaranteed. Ensure Redis is running for full security.
        logging.warning(
            "SECURITY: Token blacklisted in-memory only (Redis unavailable). "
            "With multiple workers, this token may still be accepted by other processes "
            "until JWT expiry. Fix: ensure REDIS_URL is configured and Redis is running."
        )
        global _token_blacklist, _blacklist_cleanup_time
        _token_blacklist.add(token)
        now = datetime.now(timezone.utc)
        if (now - _blacklist_cleanup_time).total_seconds() > 3600:
            await _cleanup_expired_tokens()
            _blacklist_cleanup_time = now


async def is_token_blacklisted(token: str) -> bool:
    """
    Check if a token has been revoked/blacklisted.

    🚨 CRITICAL FIX: Checks Redis first, then falls back to in-memory.
    """
    redis_client = await _get_redis_client()

    if redis_client:
        # Check Redis blacklist
        key = f"{_redis_blacklist_prefix}{token}"
        result = await redis_client.get(key)
        if result:
            return True

    # Fallback to in-memory check (per-process only — may miss logouts from other workers)
    logging.debug(
        "Redis unavailable — checking in-memory token blacklist (per-process only)"
    )
    return token in _token_blacklist


async def _cleanup_expired_tokens() -> None:
    """Remove expired tokens from in-memory blacklist (fallback only)"""
    global _token_blacklist
    valid_tokens = set()
    now = datetime.now(timezone.utc)

    for token in _token_blacklist:
        try:
            payload = jwt.decode(
                token,
                Config.JWT_SECRET_KEY,
                algorithms=[Config.JWT_ALGORITHM],
                options={"verify_exp": False, "verify_aud": False}
            )
            exp = payload.get("exp")
            if exp and datetime.fromtimestamp(exp, tz=timezone.utc) > now:
                valid_tokens.add(token)
        except (JWTError, Exception):
            pass

    removed = len(_token_blacklist) - len(valid_tokens)
    if removed > 0:
        logging.info(f"Cleaned up {removed} expired tokens from in-memory blacklist")
    _token_blacklist = valid_tokens


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """
    🚨 HIGH FIX #2: Verify password with timing-attack protection.

    Args:
        plain_password: The plaintext password to verify
        hashed_password: The bcrypt hash to verify against

    Returns:
        bool: True if password matches, False otherwise

    SECURITY FIX:
    - Using pwd_context.verify() which internally uses constant-time comparison
    - Bcrypt's verify() already implements timing-safe comparison
    - This prevents attackers from guessing passwords character-by-character
    """
    if not plain_password or not hashed_password:
        return False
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
        expire = datetime.now(timezone.utc) + timedelta(minutes=Config.ACCESS_TOKEN_EXPIRE_MINUTES)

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
    payload = jwt.decode(
        token,
        Config.JWT_SECRET_KEY,
        algorithms=[Config.JWT_ALGORITHM],
        options={"verify_aud": False}
    )
    return payload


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


# ============================================================================
# SECURITY FIX #6: CORS ORIGIN VALIDATION
# ============================================================================

def validate_cors_origin(origin: str, allowed_origins: list) -> bool:
    """
    Validate CORS origin against allowed list.
    
    SECURITY FIX #6: Use this for additional origin validation and logging.
    
    Args:
        origin: Origin header from request
        allowed_origins: List of allowed origins
        
    Returns:
        True if origin is allowed, False otherwise
    """
    if not origin:
        return False
    
    # Normalize origin (remove trailing slash)
    origin = origin.rstrip('/')
    
    for allowed in allowed_origins:
        allowed = allowed.rstrip('/')
        
        # Exact match
        if origin == allowed:
            return True
        
        # Wildcard subdomain match (e.g., "*.example.com")
        if allowed.startswith('*.'):
            domain = allowed[2:]
            if origin.endswith(domain) or origin.endswith('.' + domain):
                return True
    
    logging.warning(f"CORS origin rejected: {origin}")
    return False


def log_cors_request(request_origin: str, allowed: bool, path: str) -> None:
    """
    Log CORS request for security monitoring.
    
    Args:
        request_origin: Origin header from request
        allowed: Whether the request was allowed
        path: Request path
    """
    if not allowed:
        logging.warning(f"CORS BLOCKED: origin={request_origin}, path={path}")
    else:
        logging.debug(f"CORS allowed: origin={request_origin}, path={path}")


# ============================================================================
# SECURITY FIX #8: URL VALIDATION FOR REDIRECTS
# ============================================================================

def validate_redirect_url(url: str, allowed_domains: list = None) -> bool:
    """
    Validate redirect URL to prevent open redirect attacks.
    
    SECURITY FIX #8: Always validate redirect URLs before redirecting users.
    Open redirects can be used for phishing attacks.
    
    Args:
        url: URL to validate
        allowed_domains: List of allowed domains (default: same origin only)
        
    Returns:
        True if URL is safe for redirect, False otherwise
        
    Example:
        if not validate_redirect_url(request.query_params.get("next")):
            raise HTTPException(400, "Invalid redirect URL")
    """
    if not url:
        return False
    
    # Allow relative URLs (same origin)
    if url.startswith('/') and not url.startswith('//'):
        return True
    
    # Parse URL
    from urllib.parse import urlparse
    
    try:
        parsed = urlparse(url)
    except Exception:
        return False
    
    # Reject URLs without scheme or with dangerous schemes
    if parsed.scheme not in ('http', 'https', ''):
        logging.warning(f"Redirect blocked: dangerous scheme in {url}")
        return False
    
    # Reject protocol-relative URLs (//evil.com)
    if url.startswith('//'):
        logging.warning(f"Redirect blocked: protocol-relative URL {url}")
        return False
    
    # If no allowed domains specified, only allow relative URLs
    if not allowed_domains:
        if parsed.netloc:
            logging.warning(f"Redirect blocked: external URL {url}")
            return False
        return True
    
    # Check against allowed domains
    if parsed.netloc:
        for domain in allowed_domains:
            if parsed.netloc == domain or parsed.netloc.endswith('.' + domain):
                return True
        
        logging.warning(f"Redirect blocked: domain not allowed {url}")
        return False
    
    return True


def get_safe_redirect_url(url: str, default: str = "/", allowed_domains: list = None) -> str:
    """
    Get safe redirect URL, falling back to default if invalid.
    
    Args:
        url: Requested redirect URL
        default: Default URL if validation fails
        allowed_domains: List of allowed domains
        
    Returns:
        Safe URL for redirect
    """
    if validate_redirect_url(url, allowed_domains):
        return url
    return default


# ============================================================================
# SECURITY FIX #14: COOKIE SECURITY HELPERS
# ============================================================================

def get_secure_cookie_params(is_production: bool, cookie_domain: str = None) -> dict:
    """
    Get secure cookie parameters based on environment.
    
    SECURITY FIX #14: Ensures cookies are always set with proper security flags.
    
    Args:
        is_production: Whether running in production environment
        cookie_domain: Optional domain for cross-subdomain cookies
        
    Returns:
        Dictionary of cookie parameters
    """
    params = {
        "httponly": True,      # Prevent XSS attacks
        "samesite": "lax",     # Prevent CSRF attacks
        "path": "/",
    }
    
    # CRITICAL: Always use secure in production
    if is_production:
        params["secure"] = True
        if cookie_domain:
            params["domain"] = cookie_domain
    else:
        # Development: Allow insecure cookies for localhost
        params["secure"] = False
        logging.debug("Cookie secure=False (development mode)")
    
    return params


def validate_cookie_security(is_production: bool, secure_flag: bool) -> None:
    """
    Validate that cookie security settings are appropriate.

    Raises ValueError if insecure configuration detected in production.
    """
    if is_production and not secure_flag:
        raise ValueError(
            "CRITICAL: Cookie secure flag must be True in production. "
            "Insecure cookies can be intercepted over HTTP connections."
        )


# ============================================================================
# SECURITY FIX: OPTIMISTIC LOCKING VERSION CONFLICT CHECK
# ============================================================================

def check_version_conflict(update_data: dict, stored_version: Optional[int]) -> tuple[bool, str]:
    """
    Check for optimistic locking version conflict.

    SECURITY FIX: Prevents race conditions where two users update same resource simultaneously.
    One update will succeed, the other will fail with 409 Conflict.

    Args:
        update_data: The data being sent for update
        stored_version: The current version in database

    Returns:
        tuple[bool, str]: (has_conflict, error_message)
    """
    provided_version = update_data.get("version")

    # If no version provided, assume new resource (no conflict check)
    if provided_version is None:
        return False, ""

    if stored_version is None:
        # Existing record without version - allow update, set to 1
        return False, ""

    if provided_version != stored_version:
        return True, f"Resource was modified by another user. Current version: {stored_version}, your version: {provided_version}. Please refresh and try again."

    return False, ""


# ============================================================================
# SECURITY FIX: UUID PARAMETER VALIDATION DECORATORS
# ============================================================================

from functools import wraps
from fastapi import Request, HTTPException


def validate_password_complexity(password: str) -> None:
    """
    Validate password meets security requirements.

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


def validate_uuid_param(param_name: str = "id"):
    """
    Decorator factory to validate UUID path parameters.

    Usage:
        @router.get("/items/{item_id}")
        @validate_uuid_param("item_id")
        async def get_item(item_id: str):
            # item_id is guaranteed to be valid UUID here
            ...
    """
    def decorator(func):
        @wraps(func)
        async def wrapper(*args, **kwargs):
            # The UUID parameter value is in kwargs
            for key, value in kwargs.items():
                if key == param_name and value is not None:
                    is_valid, error_msg = validate_uuid(str(value), param_name)
                    if not is_valid:
                        raise HTTPException(status_code=400, detail=error_msg)
                    break
            return await func(*args, **kwargs)
        return wrapper
    return decorator


# ============================================================================
# SESSION MANAGEMENT UTILITIES
# ============================================================================

import hashlib


# ============================================================================
# SESSION MANAGEMENT UTILITIES
# ============================================================================


def parse_user_agent(user_agent: str) -> dict:
    """
    Extract device type, browser, OS from user agent string.

    Args:
        user_agent: User-Agent header string

    Returns:
        dict with device_type, browser, os keys
    """
    ua_lower = user_agent.lower()

    # Detect device type
    device_type = "desktop"
    if any(mobile in ua_lower for mobile in ["mobile", "android", "iphone", "ipod"]):
        device_type = "mobile"
    elif any(tablet in ua_lower for tablet in ["ipad", "tablet"]):
        device_type = "tablet"

    # Detect browser
    browser = "unknown"
    if "edg/" in ua_lower or "edge/" in ua_lower:
        browser = "Edge"
    elif "chrome/" in ua_lower and "edg/" not in ua_lower:
        browser = "Chrome"
    elif "safari/" in ua_lower and "chrome/" not in ua_lower:
        browser = "Safari"
    elif "firefox/" in ua_lower:
        browser = "Firefox"
    elif "opr/" in ua_lower or "opera/" in ua_lower:
        browser = "Opera"

    # Detect OS
    os = "unknown"
    if "windows" in ua_lower:
        os = "Windows"
    elif "mac os x" in ua_lower or "macos" in ua_lower:
        os = "macOS"
    elif "linux" in ua_lower:
        os = "Linux"
    elif "android" in ua_lower:
        os = "Android"
    elif "iphone" in ua_lower or "ipad" in ua_lower:
        os = "iOS"

    return {
        "device_type": device_type,
        "browser": browser,
        "os": os
    }


def get_location_from_ip(ip_address: str) -> str:
    """
    Get basic location info from IP address.

    Args:
        ip_address: IP address string

    Returns:
        str: Location description
    """
    if ip_address == "127.0.0.1" or ip_address == "::1" or ip_address.startswith("192.168."):
        return "Local Network"
    # For production, integrate with geo IP service like ipinfo.io, maxmind, etc.
    return "Unknown Location"


def hash_string(input_string: str) -> str:
    """
    Hash a string using SHA256 for session identification.

    Args:
        input_string: String to hash (e.g., JWT token)

    Returns:
        str: Hexadecimal hash of the input
    """
    return hashlib.sha256(input_string.encode()).hexdigest()


def sanitize_for_logging(value: str, max_length: int = 200) -> str:
    """
    🔒 SECURITY FIX CVE-NJ-003: Sanitize user input before logging.

    Prevents log injection attacks by:
    - Removing CRLF sequences (\\r, \\n) that could inject fake log entries
    - Removing other control characters
    - Limiting length to prevent log flooding

    Args:
        value: User input string to sanitize
        max_length: Maximum allowed length (default 200)

    Returns:
        Sanitized string safe for logging

    Example:
        >>> sanitize_for_logging("John\\n[ERROR] Fake alert")
        'John[ERROR] Fake alert'
    """
    if not value:
        return ""
    # Remove CRLF and control characters (except space)
    sanitized = re.sub(r'[\r\n\t\x00-\x1f\x7f-\x9f]', '', str(value))
    # Limit length
    return sanitized[:max_length]


def validate_uuid(uuid_str: str, param_name: str = "id") -> tuple[bool, str]:
    """
    Validate UUID format.

    Args:
        uuid_str: UUID string to validate
        param_name: Parameter name for error message

    Returns:
        tuple[bool, str]: (is_valid, error_message)
    """
    import re
    uuid_pattern = r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'

    if not re.match(uuid_pattern, uuid_str.lower()):
        return False, f"Invalid {param_name} format. Expected UUID."

    return True, ""
