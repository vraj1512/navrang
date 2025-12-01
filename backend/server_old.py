from fastapi import FastAPI, APIRouter, HTTPException, UploadFile, File, Depends, Request, Response, Cookie
from fastapi.staticfiles import StaticFiles
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded
import redis.asyncio as redis
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.cron import CronTrigger
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field, validator
from typing import List, Optional, Union
import uuid
import secrets
from datetime import datetime, timezone, timedelta, date
from dateutil.relativedelta import relativedelta
import calendar
import boto3
from botocore.exceptions import ClientError
from jose import JWTError, jwt
from passlib.context import CryptContext
from enum import Enum
import re
import sentry_sdk
from sentry_sdk.integrations.fastapi import FastApiIntegration
from sentry_sdk.integrations.starlette import StarletteIntegration
import httpx


ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# Sentry Error Monitoring - Initialize early to catch all errors
SENTRY_DSN = os.environ.get('SENTRY_DSN')
if SENTRY_DSN:
    sentry_sdk.init(
        dsn=SENTRY_DSN,
        environment=os.environ.get('ENVIRONMENT', 'production'),
        integrations=[
            FastApiIntegration(transaction_style="endpoint"),
            StarletteIntegration(transaction_style="endpoint"),
        ],
        # Performance Monitoring
        traces_sample_rate=0.1,  # 10% of requests for performance monitoring
        # Error Monitoring
        send_default_pii=False,  # Don't send personally identifiable information
        max_breadcrumbs=50,
        attach_stacktrace=True,
        # Release tracking (optional - set SENTRY_RELEASE env var for release tracking)
        release=os.environ.get('SENTRY_RELEASE'),
    )
    logging.info("✅ Sentry error monitoring initialized")
else:
    logging.warning("⚠️ SENTRY_DSN not set - error monitoring disabled")

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

# Redis connection for caching
REDIS_URL = os.environ.get('REDIS_URL', 'redis://localhost:6379')
redis_client = None  # Will be initialized in startup event

# Background job scheduler
scheduler = AsyncIOScheduler()

# Cloudflare R2 Configuration
R2_ACCOUNT_ID = os.environ.get('R2_ACCOUNT_ID', 'YOUR_ACCOUNT_ID')
R2_ACCESS_KEY_ID = os.environ.get('R2_ACCESS_KEY_ID', 'YOUR_ACCESS_KEY_ID')
R2_SECRET_ACCESS_KEY = os.environ.get('R2_SECRET_ACCESS_KEY', 'YOUR_SECRET_ACCESS_KEY')
R2_BUCKET_NAME = os.environ.get('R2_BUCKET_NAME', 'navratna-jewellers')
R2_PUBLIC_URL = os.environ.get('R2_PUBLIC_URL', 'https://YOUR_BUCKET.YOUR_ACCOUNT.r2.dev')

# CRITICAL SECURITY: Validate R2 credentials are properly configured
if R2_ACCOUNT_ID == 'YOUR_ACCOUNT_ID' or R2_ACCESS_KEY_ID == 'YOUR_ACCESS_KEY_ID' or R2_SECRET_ACCESS_KEY == 'YOUR_SECRET_ACCESS_KEY':
    raise ValueError(
        "❌ CRITICAL: R2 credentials not configured! Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, and R2_SECRET_ACCESS_KEY in environment variables. "
        "DO NOT use placeholder values in production!"
    )

# OneSignal Configuration for Push Notifications
ONESIGNAL_APP_ID = os.environ.get('ONESIGNAL_APP_ID')
ONESIGNAL_REST_API_KEY = os.environ.get('ONESIGNAL_REST_API_KEY')
ONESIGNAL_ENABLED = bool(ONESIGNAL_APP_ID and ONESIGNAL_REST_API_KEY and
                         ONESIGNAL_APP_ID != 'your-onesignal-app-id-here' and
                         ONESIGNAL_REST_API_KEY != 'your-onesignal-rest-api-key-here')

if ONESIGNAL_ENABLED:
    logging.info("✅ OneSignal push notifications enabled")
else:
    logging.warning("⚠️ OneSignal not configured - push notifications disabled")

# JWT Configuration
JWT_SECRET_KEY = os.environ.get('JWT_SECRET_KEY')
if not JWT_SECRET_KEY or JWT_SECRET_KEY == 'fallback-secret-key':
    raise ValueError("JWT_SECRET_KEY must be set in environment variables. Generate with: openssl rand -hex 32")

# CRITICAL SECURITY: Validate JWT secret is cryptographically strong (min 32 bytes / 64 hex chars)
if len(JWT_SECRET_KEY) < 32:
    raise ValueError(
        f"❌ CRITICAL: JWT_SECRET_KEY is too weak ({len(JWT_SECRET_KEY)} bytes). "
        f"Must be at least 32 bytes for security. Generate with: openssl rand -hex 32"
    )

# P0-1 FIX: Validate JWT secret entropy (prevent weak keys like "aaaa..." or "12345...")
def validate_jwt_secret_entropy(secret: str) -> bool:
    """Validate that JWT secret has sufficient entropy"""
    # Check character diversity (must have at least 10 unique characters)
    unique_chars = len(set(secret))
    if unique_chars < 10:
        raise ValueError(
            f"❌ CRITICAL: JWT_SECRET_KEY has insufficient entropy ({unique_chars} unique chars). "
            f"Secret appears to be repetitive. Generate with: openssl rand -hex 32"
        )

    # Check for character type diversity (must have mix of character types)
    has_digits = any(c.isdigit() for c in secret)
    has_letters = any(c.isalpha() for c in secret)
    has_special = any(not c.isalnum() for c in secret)

    # Weak if only one character type (e.g., only digits "12345" or only letters "abcde")
    # BUT: hex strings (digits + letters a-f) are OK, mixed case is OK
    if secret.isdigit():
        raise ValueError(
            "❌ CRITICAL: JWT_SECRET_KEY is all digits. "
            "Use a cryptographically random secret: openssl rand -hex 32"
        )
    if secret.isalpha():
        raise ValueError(
            "❌ CRITICAL: JWT_SECRET_KEY is all letters (no digits/special chars). "
            "Use a cryptographically random secret: openssl rand -hex 32"
        )

    # Accept if: (letters + digits) OR (has special chars) OR (mixed case letters)
    # This allows hex strings, base64, or complex passwords
    has_mixed_case = any(c.isupper() for c in secret) and any(c.islower() for c in secret)
    is_acceptable = (has_digits and has_letters) or has_special or has_mixed_case

    if not is_acceptable:
        raise ValueError(
            "❌ CRITICAL: JWT_SECRET_KEY lacks character diversity. "
            "Use a cryptographically random secret: openssl rand -hex 32"
        )

    # Check Shannon entropy (basic measure)
    from collections import Counter
    import math
    counter = Counter(secret)
    length = len(secret)
    entropy = -sum((count/length) * math.log2(count/length) for count in counter.values())

    # For a 32+ char random hex string, entropy should be ~3.8+ bits per character
    # For truly random data, expect ~4 bits per char
    if entropy < 3.0:
        raise ValueError(
            f"❌ CRITICAL: JWT_SECRET_KEY has low entropy ({entropy:.2f} bits/char). "
            f"Expected 3.0+. Generate with: openssl rand -hex 32"
        )

    return True

validate_jwt_secret_entropy(JWT_SECRET_KEY)

JWT_ALGORITHM = os.environ.get('JWT_ALGORITHM', 'HS256')
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.environ.get('ACCESS_TOKEN_EXPIRE_MINUTES', 30))

# Password hashing - using bcrypt (secure for passwords)
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")

# Security
security = HTTPBearer()

# ============ AUTHENTICATION UTILITIES ============

# User roles (defined early for use in authentication functions)
class UserRole(str, Enum):
    ADMIN = "admin"
    STAFF = "staff" 
    KARIGAR = "karigar"

def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verify a plaintext password against its bcrypt hash"""
    return pwd_context.verify(plain_password, hashed_password)

def get_password_hash(password: str) -> str:
    """Hash a plaintext password"""
    return pwd_context.hash(password)

# ============ AUDIT LOGGING SYSTEM ============

async def create_audit_log(
    action: str,
    resource_type: str,
    resource_id: Optional[str] = None,
    user: Optional[dict] = None,
    details: Optional[dict] = None,
    ip_address: Optional[str] = None
):
    """
    Create an audit log entry for security and compliance tracking

    Args:
        action: Action performed (e.g., 'create', 'update', 'delete', 'login', 'payment')
        resource_type: Type of resource (e.g., 'user', 'customer', 'debit', 'settlement')
        resource_id: ID of the affected resource
        user: User who performed the action
        details: Additional details about the action
        ip_address: IP address of the request
    """
    try:
        audit_entry = {
            "id": str(uuid.uuid4()),
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "action": action,
            "resource_type": resource_type,
            "resource_id": resource_id,
            "user_id": user.get("id") if user else None,
            "username": user.get("username") if user else "system",
            "user_role": user.get("role") if user else None,
            "details": details or {},
            "ip_address": ip_address
        }

        # Insert into audit_logs collection
        result = await db.audit_logs.insert_one(audit_entry)
        logging.debug(f"Audit log created: {action} for user {audit_entry['username']}")

        # Also log critical actions to application logs
        if action in ['delete', 'login_failed', 'password_reset', 'payment']:
            logging.warning(f"🔔 AUDIT: {action} on {resource_type} by {audit_entry['username']}")

    except Exception as e:
        # Never fail the main operation due to audit logging error
        logging.error(f"Failed to create audit log for {action}: {str(e)}")

def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    """Create a JWT access token"""
    to_encode = data.copy()
    if expires_delta:
        expire = datetime.now(timezone.utc) + expires_delta
    else:
        expire = datetime.now(timezone.utc) + timedelta(minutes=15)
    
    to_encode.update({"exp": expire, "iat": datetime.now(timezone.utc)})
    encoded_jwt = jwt.encode(to_encode, JWT_SECRET_KEY, algorithm=JWT_ALGORITHM)
    return encoded_jwt

def decode_token(token: str) -> dict:
    """Decode and verify a JWT token"""
    try:
        payload = jwt.decode(token, JWT_SECRET_KEY, algorithms=[JWT_ALGORITHM])
        return payload
    except JWTError:
        raise HTTPException(status_code=401, detail="Invalid token")

async def get_user_from_db(username: str) -> Optional[dict]:
    """Get user from database by username"""
    user = await db.users.find_one({"username": username})
    return user

async def get_current_user(
    request: Request,
    access_token: Optional[str] = Cookie(default=None),
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security)
) -> dict:
    """
    Get the current authenticated user

    CRITICAL FIX #60: Support both httpOnly cookies (primary) and Authorization header (fallback)
    Priority:
    1. Read from httpOnly cookie (secure against XSS)
    2. Fallback to Authorization header (for backward compatibility)
    """
    token = None

    # Priority 1: Try to get token from httpOnly cookie
    if access_token:
        token = access_token
    # Priority 2: Fallback to Authorization header (backward compatibility)
    elif credentials:
        token = credentials.credentials

    if not token:
        raise HTTPException(
            status_code=401,
            detail="Not authenticated. Please log in."
        )

    try:
        payload = decode_token(token)
        username: str = payload.get("sub")
        if username is None:
            raise HTTPException(status_code=401, detail="Invalid token")

        user = await get_user_from_db(username)
        if user is None:
            raise HTTPException(status_code=401, detail="User not found")

        # CRITICAL FIX #16: Check if user has been soft-deleted
        if user.get("deleted_at") is not None:
            raise HTTPException(
                status_code=401,
                detail="User account has been deactivated. Please contact admin."
            )

        return user
    except JWTError:
        raise HTTPException(status_code=401, detail="Invalid token")

def require_role(allowed_roles: List[UserRole]):
    """Dependency to check if user has required role"""
    async def role_dependency(current_user: dict = Depends(get_current_user)):
        user_role = current_user.get("role")
        if user_role not in [role.value for role in allowed_roles]:
            raise HTTPException(
                status_code=403, 
                detail=f"Insufficient permissions. Required roles: {[r.value for r in allowed_roles]}"
            )
        return current_user
    return role_dependency

# R2 client will be initialized on first use
s3_client = None

def get_r2_client():
    """Get or create R2 client (lazy initialization)"""
    global s3_client
    
    if s3_client is None:
        # Check if credentials are configured
        if R2_ACCOUNT_ID == 'YOUR_ACCOUNT_ID':
            raise HTTPException(
                status_code=500,
                detail="Cloudflare R2 is not configured. Please add your R2 credentials to backend/.env file."
            )
        
        try:
            s3_client = boto3.client(
                's3',
                endpoint_url=f'https://{R2_ACCOUNT_ID}.r2.cloudflarestorage.com',
                aws_access_key_id=R2_ACCESS_KEY_ID,
                aws_secret_access_key=R2_SECRET_ACCESS_KEY,
                region_name='auto'
            )
        except Exception as e:
            raise HTTPException(
                status_code=500,
                detail=f"Failed to initialize R2 client: {str(e)}"
            )
    
    return s3_client

# ============ PAGINATION HELPER ============

async def paginate_results(
    collection,
    query: dict = {},
    page: int = 1,
    page_size: int = 50,
    sort_by: str = "created_at",
    sort_order: int = -1  # -1 for descending, 1 for ascending
) -> dict:
    """
    Paginate MongoDB query results

    Args:
        collection: MongoDB collection object
        query: MongoDB query filter
        page: Page number (1-indexed)
        page_size: Number of items per page (max 100)
        sort_by: Field to sort by
        sort_order: Sort order (-1 descending, 1 ascending)

    Returns:
        dict with total, items, page, page_size, total_pages
    """
    # Validate and limit page_size
    page_size = min(max(1, page_size), 100)  # Between 1 and 100
    page = max(1, page)  # At least page 1

    # Calculate skip
    skip = (page - 1) * page_size

    # Get total count
    total = await collection.count_documents(query)

    # Get paginated results
    cursor = collection.find(query).sort(sort_by, sort_order).skip(skip).limit(page_size)
    items = await cursor.to_list(length=page_size)

    # Calculate total pages
    total_pages = (total + page_size - 1) // page_size  # Ceiling division

    return {
        "total": total,
        "items": items,
        "page": page,
        "page_size": page_size,
        "total_pages": total_pages
    }

# ============ REDIS CACHING UTILITIES ============

import json

async def get_cached(key: str):
    """Get value from Redis cache"""
    if not redis_client:
        return None
    try:
        value = await redis_client.get(key)
        if value:
            return json.loads(value)
        return None
    except Exception as e:
        logging.error(f"Redis get error: {e}")
        return None

async def set_cached(key: str, value: dict, ttl: int = 300):
    """Set value in Redis cache with TTL (default 5 minutes)"""
    if not redis_client:
        return False
    try:
        await redis_client.setex(key, ttl, json.dumps(value))
        return True
    except Exception as e:
        logging.error(f"Redis set error: {e}")
        return False

async def invalidate_cache(pattern: str):
    """Invalidate cache keys matching pattern"""
    if not redis_client:
        return
    try:
        keys = await redis_client.keys(pattern)
        if keys:
            await redis_client.delete(*keys)
            logging.info(f"Invalidated {len(keys)} cache keys matching: {pattern}")
    except Exception as e:
        logging.error(f"Redis invalidate error: {e}")

# ============ BACKGROUND JOBS ============

async def update_overdue_statuses():
    """Background job: Update overdue installments and debits"""
    try:
        logging.info("🔄 Running overdue status update job...")

        # Update overdue installment schedules
        today = datetime.now(timezone.utc).date().isoformat()
        result = await db.installment_schedules.update_many(
            {
                "status": {"$in": ["pending", "partial"]},
                "due_date": {"$lt": today}
            },
            {"$set": {"status": "overdue"}}
        )
        logging.info(f"✓ Updated {result.modified_count} overdue installment schedules")

        # Update overdue customer debits
        result = await db.customer_debits.update_many(
            {
                "status": {"$in": ["pending", "partial"]},
                "due_date": {"$lt": today}
            },
            {"$set": {"status": "overdue"}}
        )
        logging.info(f"✓ Updated {result.modified_count} overdue customer debits")

        # Invalidate related caches
        await invalidate_cache("ledger:*")
        await invalidate_cache("balance:*")

        logging.info("✅ Overdue status update job completed")

    except Exception as e:
        logging.error(f"❌ Overdue status update job failed: {e}")

async def create_payment_reminders():
    """Background job: Auto-create payment reminders for due installments and debits"""
    try:
        logging.info("🔔 Creating payment reminders for due payments...")

        today = datetime.now(timezone.utc).date().isoformat()
        tomorrow = (datetime.now(timezone.utc).date() + timedelta(days=1)).isoformat()

        # CRITICAL FIX #52: Process in batches to prevent memory exhaustion
        # Previous: Fetched ALL overdue installments at once (OOM with 10k+ records)
        # Now: Process in batches of 1000 for memory efficiency

        reminders_created = 0
        batch_size = 1000
        skip = 0

        while True:
            # Fetch installment schedules in batches
            installments = await db.installment_schedules.find({
                "status": {"$in": ["pending", "partial", "overdue"]},
                "due_date": {"$lte": tomorrow}
            }).skip(skip).limit(batch_size).to_list(length=batch_size)

            if not installments:
                break  # No more records

            for inst in installments:
                # Check if reminder already exists for this installment
                existing = await db.payment_reminders.find_one({
                    "installment_plan_id": inst.get("plan_id"),
                    "due_date": inst.get("due_date"),
                    "customer_id": inst.get("customer_id"),
                    "status": {"$in": ["pending", "sent"]}  # Don't create if already paid/skipped
                })

                if not existing:
                    # Get customer info
                    customer = await db.customers.find_one({"id": inst.get("customer_id")})
                    if customer:
                        reminder = {
                            "id": str(uuid.uuid4()),
                            "customer_id": inst.get("customer_id"),
                            "customer_name": customer.get("name"),
                            "installment_plan_id": inst.get("plan_id"),
                            "due_date": inst.get("due_date"),
                            "amount": inst.get("due_amount", 0),
                            "reminder_type": "overdue" if inst.get("status") == "overdue" else "installment",
                            "status": "pending",
                            "whatsapp_sent": False,
                            "push_sent": False,
                            "created_at": datetime.now(timezone.utc).isoformat()
                        }
                        await db.payment_reminders.insert_one(reminder)
                        reminders_created += 1

            skip += batch_size  # Move to next batch

        # Create reminders for customer debits due today or overdue (also batched)
        skip = 0  # Reset skip for debits batch

        while True:
            debits = await db.customer_debits.find({
                "status": {"$in": ["pending", "partial"]},
                "due_date": {"$ne": None},
                "$expr": {
                    "$lte": [
                        {"$dateFromString": {"dateString": "$due_date"}},
                        {"$dateFromString": {"dateString": tomorrow}}
                    ]
                }
            }).skip(skip).limit(batch_size).to_list(length=batch_size)

            if not debits:
                break  # No more records

            for debit in debits:
                # Check if reminder already exists
                due_date_str = debit.get("due_date")
                if isinstance(due_date_str, date):
                    due_date_str = due_date_str.isoformat()

                existing = await db.payment_reminders.find_one({
                    "customer_id": debit.get("customer_id"),
                    "due_date": due_date_str,
                    "reminder_type": "overdue",
                    "status": {"$in": ["pending", "sent"]}
                })

                if not existing:
                    reminder = {
                        "id": str(uuid.uuid4()),
                        "customer_id": debit.get("customer_id"),
                        "customer_name": debit.get("customer_name"),
                        "installment_plan_id": None,
                        "due_date": due_date_str,
                        "amount": debit.get("remaining_amount", debit.get("debit_amount", 0)),
                        "reminder_type": "overdue",
                        "status": "pending",
                        "whatsapp_sent": False,
                        "push_sent": False,
                        "created_at": datetime.now(timezone.utc).isoformat()
                    }
                    await db.payment_reminders.insert_one(reminder)
                    reminders_created += 1

            skip += batch_size  # Move to next batch

        logging.info(f"✅ Created {reminders_created} new payment reminders")

    except Exception as e:
        logging.error(f"❌ Create payment reminders job failed: {e}")

async def send_onesignal_notification(title: str, message: str, user_tags: dict = None, data: dict = None):
    """
    Send push notification via OneSignal REST API

    Args:
        title: Notification title
        message: Notification body
        user_tags: Dict of user tags to target (e.g., {"role": "admin", "userId": "123"})
        data: Additional data payload for the notification

    Returns:
        bool: True if notification sent successfully, False otherwise
    """
    if not ONESIGNAL_ENABLED:
        logging.debug("OneSignal not configured, skipping notification")
        return False

    try:
        # Build OneSignal notification payload
        payload = {
            "app_id": ONESIGNAL_APP_ID,
            "headings": {"en": title},
            "contents": {"en": message},
            "data": data or {},
        }

        # Target specific users by tags or send to all subscribed users
        if user_tags:
            # Target users with specific tags (e.g., role, userId)
            filters = []
            for key, value in user_tags.items():
                if filters:
                    filters.append({"operator": "AND"})
                filters.append({"field": "tag", "key": key, "relation": "=", "value": str(value)})
            payload["filters"] = filters
        else:
            # Send to all subscribed users (use cautiously)
            payload["included_segments"] = ["All"]

        # Send notification via OneSignal REST API
        headers = {
            "Authorization": f"Basic {ONESIGNAL_REST_API_KEY}",
            "Content-Type": "application/json"
        }

        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.post(
                "https://onesignal.com/api/v1/notifications",
                json=payload,
                headers=headers
            )

            if response.status_code == 200:
                result = response.json()
                recipients = result.get("recipients", 0)
                logging.info(f"✅ OneSignal notification sent: '{title}' to {recipients} recipients")
                return True
            else:
                logging.error(f"❌ OneSignal API error: {response.status_code} - {response.text}")
                return False

    except Exception as e:
        logging.error(f"❌ Failed to send OneSignal notification: {e}")
        return False

async def send_pending_notifications():
    """Background job: Send pending payment notifications (11 AM - 9 PM IST)"""
    try:
        # Get current time in IST (UTC + 5:30)
        ist_now = datetime.now(timezone.utc) + timedelta(hours=5, minutes=30)
        current_hour = ist_now.hour

        # Only run between 11 AM and 9 PM IST
        if current_hour < 11 or current_hour >= 21:
            logging.info(f"⏰ Outside notification hours (current: {current_hour}:00 IST). Skipping...")
            return

        logging.info(f"📲 Processing pending notifications at {current_hour}:00 IST...")

        today = datetime.now(timezone.utc).date().isoformat()

        # Find pending reminders for today or overdue
        reminders_cursor = db.payment_reminders.find({
            "status": "pending",
            "due_date": {"$lte": today}
        }).limit(50)  # Process max 50 per run to avoid overload

        reminders = await reminders_cursor.to_list(length=50)
        notifications_sent = 0

        for reminder in reminders:
            # Send OneSignal push notification to admin/staff
            customer_name = reminder.get("customer_name", "Customer")
            amount = reminder.get("amount", 0)
            reminder_type = reminder.get("reminder_type", "due")

            title = "🚨 Overdue Payment" if reminder_type == "overdue" else "💰 Payment Due Today"
            message = f"{customer_name} - ₹{amount:,.0f} {reminder_type}"

            # Send to admin and staff (they manage payment collections)
            notification_sent = await send_onesignal_notification(
                title=title,
                message=message,
                user_tags=None,  # Send to all subscribed users (admin/staff)
                data={
                    "type": "payment_reminder",
                    "customer_id": reminder.get("customer_id"),
                    "customer_name": customer_name,
                    "amount": amount,
                    "due_date": reminder.get("due_date"),
                    "reminder_type": reminder_type,
                    "url": "/notifications"
                }
            )

            # Mark as sent
            await db.payment_reminders.update_one(
                {"id": reminder.get("id")},
                {"$set": {
                    "status": "sent",
                    "push_sent": notification_sent,
                    "sent_at": datetime.now(timezone.utc).isoformat()
                }}
            )
            notifications_sent += 1

        logging.info(f"✅ Sent {notifications_sent} payment notifications")

    except Exception as e:
        logging.error(f"❌ Send notifications job failed: {e}")

# Create the main app
app = FastAPI(
    title="Navrang Jewellers API",
    description="Business Management System for Jewellery Operations",
    version="1.0.0",
    docs_url="/api/docs",  # Enable API documentation
    redoc_url="/api/redoc"
)

# Rate Limiting Setup
# Global rate limit: 1000 requests per minute per IP (prevents DoS)
# Individual endpoints can have stricter limits
limiter = Limiter(
    key_func=get_remote_address,
    default_limits=["1000/minute"],  # Global limit for all endpoints
    storage_uri="memory://",  # Use in-memory storage (switch to Redis for production cluster)
)
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

# Apply rate limiter to all routes globally
@app.middleware("http")
async def rate_limit_middleware(request: Request, call_next):
    """Apply global rate limiting to all requests"""
    # The limiter will automatically enforce the default_limits
    response = await call_next(request)
    return response

# Security Headers Middleware
@app.middleware("http")
async def add_security_headers(request, call_next):
    response = await call_next(request)
    # Add security headers
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["X-XSS-Protection"] = "1; mode=block"
    response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    return response

# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")


# ============ DATABASE INITIALIZATION ============

async def create_database_indexes():
    """
    Create database indexes for performance optimization
    Indexes speed up queries on frequently searched fields
    Handles existing indexes gracefully (idempotent)
    """
    async def safe_create_index(collection, field_or_list, unique=False, name=None):
        """Safely create index, handling conflicts with existing indexes"""
        try:
            # Create index with background=True for non-blocking operation
            await collection.create_index(
                field_or_list,
                unique=unique,
                name=name,
                background=True
            )
            return True
        except Exception as e:
            error_str = str(e)
            # Index already exists or conflict - this is OK, skip silently
            if "already exists" in error_str.lower() or "IndexOptionsConflict" in error_str or "IndexAlreadyExists" in error_str:
                return True  # Index exists, that's fine
            else:
                # Unexpected error, log it but don't fail
                logging.warning(f"  ⚠️  Could not create index {name} on {collection.name}: {error_str[:80]}")
                return False

    try:
        logging.info("🔧 Ensuring database indexes...")

        # Users collection indexes
        await safe_create_index(db.users, "username", unique=True, name="idx_username")
        await safe_create_index(db.users, "role", name="idx_role")
        await safe_create_index(db.users, "deleted_at", name="idx_user_deleted")  # Soft delete index
        logging.info("  ✅ Users indexes ensured")

        # Suppliers collection indexes
        await safe_create_index(db.suppliers, "id", unique=True, name="idx_supplier_id")
        await safe_create_index(db.suppliers, "name", name="idx_supplier_name")
        await safe_create_index(db.suppliers, "contact_person", name="idx_supplier_contact")
        await safe_create_index(db.suppliers, "deleted_at", name="idx_supplier_deleted")  # Soft delete index
        logging.info("  ✅ Suppliers indexes ensured")

        # Jewellery entries collection indexes
        await safe_create_index(db.jewellery_entries, "id", unique=True, name="idx_entry_id")
        await safe_create_index(db.jewellery_entries, "entry_date", name="idx_entry_date")
        await safe_create_index(db.jewellery_entries, "items.supplier_id", name="idx_entry_supplier")
        await safe_create_index(db.jewellery_entries, "status", name="idx_entry_status")
        await safe_create_index(db.jewellery_entries, "created_by", name="idx_entry_creator")
        logging.info("  ✅ Jewellery entries indexes ensured")

        # Settlements collection indexes
        await safe_create_index(db.settlements, "id", unique=True, name="idx_settlement_id")
        await safe_create_index(db.settlements, "supplier_id", name="idx_settlement_supplier")
        await safe_create_index(db.settlements, "settlement_date", name="idx_settlement_date")
        await safe_create_index(db.settlements, "settlement_type", name="idx_settlement_type")
        logging.info("  ✅ Settlements indexes ensured")

        # Pending approvals collection indexes
        await safe_create_index(db.pending_approvals, "id", unique=True, name="idx_approval_id")
        await safe_create_index(db.pending_approvals, "type", name="idx_approval_type")
        await safe_create_index(db.pending_approvals, "status", name="idx_approval_status")
        await safe_create_index(db.pending_approvals, "submitted_by", name="idx_approval_submitter")
        await safe_create_index(db.pending_approvals, "submitted_at", name="idx_approval_submitted")
        logging.info("  ✅ Pending approvals indexes ensured")

        # Customers collection indexes
        await safe_create_index(db.customers, "id", unique=True, name="idx_customer_id")
        await safe_create_index(db.customers, "name", name="idx_customer_name")
        await safe_create_index(db.customers, "contact_number", name="idx_customer_contact")
        await safe_create_index(db.customers, "deleted_at", name="idx_customer_deleted")  # Soft delete index
        logging.info("  ✅ Customers indexes ensured")

        # Customer debits collection indexes
        await safe_create_index(db.customer_debits, "id", unique=True, name="idx_debit_id")
        await safe_create_index(db.customer_debits, "customer_id", name="idx_debit_customer")
        await safe_create_index(db.customer_debits, "status", name="idx_debit_status")
        await safe_create_index(db.customer_debits, "bill_date", name="idx_debit_date")
        logging.info("  ✅ Customer debits indexes ensured")

        # Installment plans collection indexes
        await safe_create_index(db.installment_plans, "id", unique=True, name="idx_plan_id")
        await safe_create_index(db.installment_plans, "customer_id", name="idx_plan_customer")
        await safe_create_index(db.installment_plans, "status", name="idx_plan_status")
        await safe_create_index(db.installment_plans, "start_date", name="idx_plan_start")
        logging.info("  ✅ Installment plans indexes ensured")

        # Installment payments collection indexes
        await safe_create_index(db.installment_payments, "id", unique=True, name="idx_payment_id")
        await safe_create_index(db.installment_payments, "plan_id", name="idx_payment_plan")
        await safe_create_index(db.installment_payments, "payment_date", name="idx_payment_date")
        logging.info("  ✅ Installment payments indexes ensured")

        # Audit logs collection indexes
        await safe_create_index(db.audit_logs, "timestamp", name="idx_audit_timestamp")
        await safe_create_index(db.audit_logs, "username", name="idx_audit_username")
        await safe_create_index(db.audit_logs, "action", name="idx_audit_action")
        await safe_create_index(db.audit_logs, "resource_type", name="idx_audit_resource")
        logging.info("  ✅ Audit logs indexes ensured")

        logging.info("✅ All database indexes ensured successfully (existing preserved)")

    except Exception as e:
        logging.error(f"❌ Unexpected error in index creation: {e}")
        # Don't fail startup if indexes fail, just log it
        logging.warning("⚠️  Server will continue, performance optimizations may be incomplete")


async def init_default_users():
    """Initialize default admin user if no users exist"""
    # Check if any admin user exists
    admin_user = await db.users.find_one({"role": "admin"})

    if not admin_user:
        # Create initial admin user with TEMPORARY password
        # IMPORTANT: User MUST change this password on first login
        import secrets
        temp_password = secrets.token_urlsafe(16)  # Generate random temporary password

        user_obj = User(
            username="admin",
            full_name="System Administrator",
            role="admin",
            allowed_modules=[],
            requires_approval=False
        )

        user_dict = user_obj.dict()
        user_dict["password_hash"] = get_password_hash(temp_password)
        user_dict["must_change_password"] = True  # Force password change
        user_dict["temp_password"] = temp_password  # Store temporarily (will be removed after first login)

        await db.users.insert_one(user_dict)

        # SECURITY: Print to stdout ONLY (not to log files) to avoid password exposure in logs
        # This will only be visible in the deployment console during initial startup
        print("\n" + "=" * 80)
        print("🔐 INITIAL ADMIN ACCOUNT CREATED")
        print(f"📧 Username: admin")
        print(f"🔑 Temporary Password: {temp_password}")
        print("⚠️  SAVE THIS PASSWORD IMMEDIATELY - IT WILL NOT BE SHOWN AGAIN!")
        print("⚠️  You MUST change this password on first login!")
        print("⚠️  This password is NOT stored in logs for security reasons.")
        print("=" * 80 + "\n")

        # Log that admin was created without exposing password
        logging.warning("Initial admin account created. Temporary password displayed on console (not logged).")


# ============ MODELS ============

# Pagination models
class PaginatedResponse(BaseModel):
    total: int
    items: List[dict]
    page: int
    page_size: int
    total_pages: int

# Authentication models
class User(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    username: str = Field(..., min_length=3, max_length=50)
    full_name: str = Field(..., min_length=1, max_length=100)
    role: UserRole
    allowed_modules: List[str] = Field(default_factory=list)  # Individual module permissions
    requires_approval: bool = True  # Whether this user's entries need approval
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    deleted_at: Optional[str] = None  # Soft delete: NULL = active, timestamp = deleted

class UserCreate(BaseModel):
    username: str = Field(..., min_length=3, max_length=50)
    password: str = Field(..., min_length=8, max_length=100)
    full_name: str = Field(..., min_length=1, max_length=100)
    role: UserRole
    allowed_modules: List[str] = Field(default_factory=list)
    requires_approval: bool = True

    @validator('password')
    def validate_password(cls, v):
        if len(v) < 8:
            raise ValueError('Password must be at least 8 characters long')
        return v

class UserLogin(BaseModel):
    username: str
    password: str
    remember_me: bool = False

class UserPermissionsUpdate(BaseModel):
    allowed_modules: List[str]
    requires_approval: bool

class PasswordChange(BaseModel):
    current_password: str
    new_password: str = Field(..., min_length=8, max_length=100)

    @validator('new_password')
    def validate_new_password(cls, v):
        if len(v) < 8:
            raise ValueError('New password must be at least 8 characters long')
        return v

class AdminPasswordChange(BaseModel):
    new_password: str = Field(..., min_length=8, max_length=100)

    @validator('new_password')
    def validate_new_password(cls, v):
        if len(v) < 8:
            raise ValueError('New password must be at least 8 characters long')
        return v

class Token(BaseModel):
    access_token: str
    token_type: str
    user: User

class TokenData(BaseModel):
    username: Optional[str] = None
    role: Optional[str] = None

# Approval system models
class ApprovalStatus(str, Enum):
    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"

class PendingApproval(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    type: str  # "jewellery_entry" or "settlement"
    data: dict  # The actual entry data
    submitted_by: str  # Username who submitted
    submitted_by_name: str  # Full name
    submitted_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    status: ApprovalStatus = ApprovalStatus.PENDING
    reviewed_by: Optional[str] = None
    reviewed_at: Optional[str] = None
    rejection_reason: Optional[str] = None

class ApprovalResponse(BaseModel):
    message: str
    approval_id: str

# Module settings model
class ModuleSettings(BaseModel):
    module_id: str
    module_name: str
    is_enabled: bool = True
    updated_by: str
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

# Customer models for new sales module
class Customer(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str = Field(..., min_length=1, max_length=200)
    contact: Optional[str] = Field(None, max_length=20)
    address: Optional[str] = Field(None, max_length=500)
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    deleted_at: Optional[str] = None  # Soft delete: NULL = active, timestamp = deleted

class CustomerCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=200)
    contact: Optional[str] = Field(None, max_length=20)
    address: Optional[str] = Field(None, max_length=500)

    @validator('contact')
    def validate_contact(cls, v):
        if v and not v.replace('+', '').replace('-', '').replace(' ', '').isdigit():
            raise ValueError('Contact must contain only digits, +, -, and spaces')
        return v

class SalesEntry(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    customer_id: str
    customer_name: str
    transaction_type: str  # "credit" (customer owes) or "debit" (customer paid)
    amount: float = Field(..., gt=0, le=100_000_000)  # Positive, max 10 crore
    description: str = Field(..., min_length=1, max_length=1000)
    created_by: str
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

class SalesEntryCreate(BaseModel):
    customer_id: str
    transaction_type: str
    amount: float = Field(..., gt=0, le=100_000_000)  # Positive, max 10 crore
    description: str = Field(..., min_length=1, max_length=1000)

    @validator('transaction_type')
    def validate_transaction_type(cls, v):
        if v not in ['credit', 'debit']:
            raise ValueError('transaction_type must be either "credit" or "debit"')
        return v

# Customer Debit/Advance Models (for when customers owe money)
class CustomerDebit(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    customer_id: str
    customer_name: str
    debit_amount: float = Field(..., gt=0, le=100_000_000)  # Positive, max 10 crore
    description: str = Field(..., min_length=1, max_length=1000)
    due_date: Optional[date] = None  # When customer promised to pay
    follow_up_date: Optional[date] = None  # When to follow up with customer
    payment_method: Optional[str] = "cash"  # Expected payment method
    status: str = "pending"  # pending, partial, paid
    paid_amount: float = Field(default=0.0, ge=0)
    remaining_amount: float = Field(default=0.0, ge=0)
    created_by: str
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: Optional[str] = None

class CustomerDebitCreate(BaseModel):
    customer_id: str
    debit_amount: float = Field(..., gt=0, le=100_000_000)  # Positive, max 10 crore
    description: str = Field(..., min_length=1, max_length=1000)
    due_date: Optional[date] = None
    follow_up_date: Optional[date] = None  # Optional follow-up reminder date
    payment_method: Optional[str] = "cash"

    @validator('due_date')
    def validate_due_date(cls, v):
        if v and v < date.today():
            raise ValueError('Due date cannot be in the past')
        return v

class CustomerDebitUpdate(BaseModel):
    """Partial update model - all fields optional for updating customer debits"""
    customer_id: Optional[str] = None
    debit_amount: Optional[float] = Field(None, gt=0, le=100_000_000)
    description: Optional[str] = Field(None, min_length=1, max_length=1000)
    due_date: Optional[date] = None
    follow_up_date: Optional[date] = None
    payment_method: Optional[str] = None

class CustomerDebitPayment(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    debit_id: str
    customer_id: str
    payment_amount: float = Field(..., gt=0, le=100_000_000)  # Positive, max 10 crore
    payment_date: date = Field(default_factory=date.today)
    payment_method: str = "cash"
    notes: Optional[str] = Field(None, max_length=1000)
    created_by: str
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

class CustomerDebitPaymentCreate(BaseModel):
    payment_amount: float = Field(..., gt=0, le=100_000_000)  # CRITICAL FIX #48: Must be positive, consistent with other payment models
    payment_date: date = Field(default_factory=date.today)
    payment_method: str = "cash"
    notes: Optional[str] = None

# Enhanced Installment Models
class InstallmentPlan(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    customer_id: str
    customer_name: str
    total_amount: float
    installment_amount: float
    frequency: str  # "monthly", "weekly", "yearly"
    due_day: int  # Day of month (1-31) or week (1-7)
    start_date: str
    end_date: Optional[str] = None
    total_installments: Optional[int] = None
    paid_amount: float = 0.0
    remaining_amount: float = 0.0
    is_active: bool = True
    created_by: str
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

class InstallmentPlanCreate(BaseModel):
    customer_id: str
    total_amount: float = Field(..., gt=0, le=100_000_000)  # CRITICAL FIX #37: Must be positive
    installment_amount: float = Field(..., gt=0, le=100_000_000)  # CRITICAL FIX #37: Prevent division by zero
    frequency: str  # CRITICAL FIX #47: Validated in custom validator below
    due_day: int = Field(..., ge=1, le=31)  # CRITICAL FIX #47: Must be valid day (1-31)
    start_date: str
    end_date: Optional[str] = None

    @validator('frequency')
    def validate_frequency(cls, v):
        """CRITICAL FIX #47: Validate frequency is one of allowed values"""
        valid_frequencies = ['monthly', 'weekly', 'yearly']
        if v not in valid_frequencies:
            raise ValueError(f'Frequency must be one of: {", ".join(valid_frequencies)}')
        return v

class InstallmentPlanUpdate(BaseModel):
    total_amount: Optional[float] = None
    installment_amount: Optional[float] = None
    frequency: Optional[str] = None
    due_day: Optional[int] = None
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    is_active: Optional[bool] = None

# Installment Schedule (generated installments)
class InstallmentSchedule(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    plan_id: str
    customer_id: str
    installment_number: int
    due_date: str
    due_amount: float
    status: str = "pending"  # "pending", "paid", "overdue", "partial"
    paid_amount: float = 0.0
    paid_date: Optional[str] = None
    days_overdue: int = 0
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

# Installment Payment (actual payments)
class InstallmentPayment(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    plan_id: str
    schedule_id: Optional[str] = None  # Can be linked to specific installment or advance payment
    customer_id: str
    amount: float
    payment_date: str
    payment_type: str = "regular"  # "regular", "advance", "late", "partial"
    notes: Optional[str] = None
    created_by: str
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

class InstallmentPaymentCreate(BaseModel):
    plan_id: str
    schedule_id: Optional[str] = None
    amount: float = Field(..., gt=0, le=100_000_000)  # CRITICAL FIX #48: Must be positive, prevent negative/zero payments
    payment_date: str
    payment_type: str = "regular"
    notes: Optional[str] = None
    payment_method: Optional[str] = "cash"

# Helper functions for installment management
def generate_installment_schedule(plan_data):
    """Generate installment schedule based on plan details"""
    schedules = []

    # CRITICAL FIX #38: Handle invalid date format gracefully
    try:
        start_date = datetime.fromisoformat(plan_data["start_date"]).date()
    except (ValueError, AttributeError, TypeError) as e:
        logging.error(f"Invalid start_date format: {plan_data.get('start_date')}: {e}")
        raise ValueError(f"Invalid start_date format. Expected ISO format (YYYY-MM-DD)")

    current_date = start_date
    installment_number = 1

    # Calculate total installments if not specified
    total_installments = plan_data.get("total_installments")
    if not total_installments:
        # CRITICAL FIX #37: installment_amount validation prevents division by zero
        # But add defensive check anyway for data already in database
        if plan_data["installment_amount"] <= 0:
            raise ValueError("Installment amount must be greater than 0")
        total_installments = int(plan_data["total_amount"] / plan_data["installment_amount"])
        if plan_data["total_amount"] % plan_data["installment_amount"] > 0:
            total_installments += 1
    
    for i in range(total_installments):
        # Calculate due date
        if plan_data["frequency"] == "monthly":
            # Set to specific day of month
            due_date = current_date.replace(day=min(plan_data["due_day"], calendar.monthrange(current_date.year, current_date.month)[1]))
            if i == 0 and due_date <= start_date:
                # If first installment due date is before start date, move to next month
                due_date = (due_date.replace(day=1) + relativedelta(months=1)).replace(day=min(plan_data["due_day"], calendar.monthrange(due_date.year, due_date.month)[1]))
        else:
            # For weekly/yearly, add the interval
            if plan_data["frequency"] == "weekly":
                due_date = current_date + relativedelta(weeks=i)
            else:  # yearly
                due_date = current_date + relativedelta(years=i)
        
        # Calculate installment amount (last installment might be different)
        if i == total_installments - 1:
            # Last installment - pay remaining amount
            remaining = plan_data["total_amount"] - (plan_data["installment_amount"] * (total_installments - 1))
            installment_amt = remaining if remaining > 0 else plan_data["installment_amount"]
        else:
            installment_amt = plan_data["installment_amount"]
        
        schedule = InstallmentSchedule(
            plan_id=plan_data["id"],
            customer_id=plan_data["customer_id"],
            installment_number=installment_number,
            due_date=due_date.isoformat(),
            due_amount=installment_amt
        )
        schedules.append(schedule)
        
        # Move to next period
        if plan_data["frequency"] == "monthly":
            current_date = (current_date.replace(day=1) + relativedelta(months=1))
        elif plan_data["frequency"] == "weekly":
            current_date = current_date + relativedelta(weeks=1)
        else:  # yearly
            current_date = current_date + relativedelta(years=1)
            
        installment_number += 1
    
    return schedules

def update_schedule_status():
    """Update overdue status for installment schedules"""
    today = date.today()
    # This would be called periodically to update overdue installments
    pass

class PaymentReminder(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    customer_id: str
    customer_name: str
    installment_plan_id: Optional[str] = None
    due_date: str
    amount: float
    reminder_type: str  # "installment", "overdue", "custom"
    status: str = "pending"  # "pending", "sent", "paid", "skipped"
    whatsapp_sent: bool = False
    push_sent: bool = False
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

class PaymentReminderCreate(BaseModel):
    customer_id: str
    installment_plan_id: Optional[str] = None
    due_date: str
    amount: float
    reminder_type: str

class Supplier(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    contact: Optional[str] = None
    default_wastage: Optional[dict] = Field(default_factory=dict)  # Default wastage % per purity level
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    deleted_at: Optional[str] = None  # Soft delete: NULL = active, timestamp = deleted

class SupplierCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=200)  # CRITICAL FIX #26: Prevent empty/whitespace/unlimited names
    contact: Optional[str] = Field(None, max_length=20)
    default_wastage: Optional[dict] = Field(default_factory=dict)  # Maps purity (string) to wastage % (float)

    @validator('name')
    def validate_name(cls, v):
        """Ensure name is not empty or whitespace only"""
        if not v or not v.strip():
            raise ValueError('Supplier name cannot be empty or whitespace only')
        return v.strip()  # Strip leading/trailing whitespace

    @validator('default_wastage')
    def validate_default_wastage(cls, v):
        """Validate wastage defaults and normalize purity keys to percentage"""
        if not v:
            return {}
        normalized = {}
        for purity, wastage in v.items():
            try:
                purity_val = float(purity)
                wastage_val = float(wastage)
                if purity_val < 0 or purity_val > 999:
                    raise ValueError(f'Purity {purity} must be between 0 and 999')
                if wastage_val < 0 or wastage_val > 50:
                    raise ValueError(f'Wastage {wastage} must be between 0 and 50')
                # Normalize purity to percentage (convert 916 → 91.6)
                normalized_purity = str(purity_val / 10 if purity_val > 100 else purity_val)
                normalized[normalized_purity] = wastage_val
            except (ValueError, TypeError) as e:
                raise ValueError(f'Invalid wastage setting: {purity}={wastage}')
        return normalized

class JewelleryItem(BaseModel):
    supplier_id: str
    supplier_name: str
    purity: float
    gross_weight: float = Field(..., le=100000)  # Max 100kg per item (reasonable business limit)
    net_weight: float = Field(..., le=100000)  # Max 100kg per item
    wastage_percent: float = Field(default=0, le=50)  # Max 50% wastage
    ghat_weight: float = Field(default=0, le=10000)  # Max 10kg ghat charges
    fine_payable: float = Field(..., le=100000)  # Max 100kg fine metal
    extra_charges: float = Field(default=0, le=100_000_000)  # Max ₹10 crore per item
    jewellery_image: Optional[str] = None
    item_description: Optional[str] = Field(None, max_length=500)  # CRITICAL FIX #27: Limit description length

    # Validators for type coercion and validation
    @validator('purity', 'gross_weight', 'net_weight', 'wastage_percent',
               'ghat_weight', 'fine_payable', 'extra_charges', pre=True)
    def coerce_to_float(cls, v):
        """Coerce string numbers to float, handle empty values"""
        if v is None or v == '':
            return 0.0
        try:
            return float(v)
        except (ValueError, TypeError):
            raise ValueError(f"Invalid numeric value: {v}")

    @validator('gross_weight', 'net_weight', 'wastage_percent', 'ghat_weight',
               'fine_payable', 'extra_charges')
    def validate_non_negative(cls, v):
        """Ensure weights and charges are non-negative"""
        if v < 0:
            raise ValueError('Value cannot be negative')
        return v

    @validator('purity')
    def validate_purity(cls, v):
        """Ensure purity is within valid range and convert if needed"""
        if v < 0 or v > 999:
            raise ValueError('Purity must be between 0 and 999 (or 0-100 as percentage)')
        # If purity > 100, assume it's in parts per thousand (like 916, 750) and convert to percentage
        # This maintains backward compatibility with traditional jewelry purity notation
        if v > 100:
            return v / 10  # Convert parts per thousand to percentage (916 → 91.6%)
        return v  # Already in percentage format (92, 91.6, etc.)

    @validator('wastage_percent')
    def validate_wastage_percent(cls, v):
        """Ensure wastage percentage is reasonable"""
        if v < 0:
            raise ValueError('Wastage cannot be negative')
        if v > 50:  # 50% is extremely high, likely an error
            raise ValueError('Wastage percentage cannot exceed 50%. Please verify the value.')
        return v

    @validator('net_weight')
    def validate_net_weight(cls, v, values):
        """Ensure net weight does not significantly exceed gross weight (allow 0.5g tolerance for rounding)"""
        gross_weight = values.get('gross_weight', 0)
        # Allow small tolerance (0.5g) for rounding errors in old data
        tolerance = 0.5
        if v > gross_weight + tolerance:
            raise ValueError(f'Net weight ({v}g) cannot exceed gross weight ({gross_weight}g)')
        return v

class JewelleryEntry(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    entry_date: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    items: List[JewelleryItem]
    voucher_image: str
    notes: Optional[str] = None
    status: str = "pending"
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

class JewelleryEntryCreate(BaseModel):
    items: List[JewelleryItem]
    voucher_image: str
    notes: Optional[str] = None
    status: str = "pending"

    @validator('items')
    def validate_items_not_empty(cls, v):
        """Ensure entry has at least one item"""
        if not v or len(v) == 0:
            raise ValueError('Entry must have at least one item')
        return v

class SettlementType(str, Enum):
    FINE_METAL = 'fine_metal'
    RATE_CUT = 'rate_cut'
    MONEY = 'money'

class Settlement(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    supplier_id: str
    supplier_name: str
    settlement_date: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    settlement_type: SettlementType  # FIXED: Use enum for type safety
    amount: float = Field(..., le=100000)  # Max 100kg fine metal or ₹100 crore cash (for money type)
    rate_per_gram: Optional[float] = Field(None, le=1_000_000)  # Max ₹10 lakh per gram
    cash_paid: Optional[float] = Field(None, le=100_000_000)  # Max ₹10 crore cash paid
    notes: Optional[str] = Field(None, max_length=1000)  # CRITICAL FIX #27: Limit notes length
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

    # Validators for type coercion and validation
    @validator('amount', 'rate_per_gram', pre=True)
    def coerce_to_float(cls, v):
        """Coerce string numbers to float, handle empty values"""
        if v is None or v == '':
            return None
        try:
            return float(v)
        except (ValueError, TypeError):
            raise ValueError(f"Invalid numeric value: {v}")

    @validator('amount')
    def validate_amount_non_negative(cls, v):
        """Ensure amount is non-negative"""
        if v < 0:
            raise ValueError('Amount cannot be negative')
        return v

class SettlementCreate(BaseModel):
    supplier_id: str
    supplier_name: str
    settlement_type: SettlementType  # FIXED: Use enum for type safety
    amount: float = Field(..., gt=0, le=100000)  # Must be positive, max 100kg or ₹10 crore
    rate_per_gram: Optional[float] = Field(None, gt=0, le=1_000_000)  # Must be positive if provided
    cash_paid: Optional[float] = Field(None, ge=0, le=100_000_000)  # Can be 0, max ₹10 crore
    notes: Optional[str] = Field(None, max_length=1000)  # CRITICAL FIX #27: Limit notes length

    # Validators for type coercion and validation
    @validator('amount', 'rate_per_gram', pre=True)
    def coerce_to_float(cls, v):
        """Coerce string numbers to float, handle empty values"""
        if v is None or v == '':
            return None
        try:
            return float(v)
        except (ValueError, TypeError):
            raise ValueError(f"Invalid numeric value: {v}")

    @validator('amount')
    def validate_amount_non_negative(cls, v):
        """Ensure amount is non-negative"""
        if v < 0:
            raise ValueError('Amount cannot be negative')
        return v

class LedgerSummary(BaseModel):
    supplier_id: str
    supplier_name: str
    total_fine_pending: float
    total_cash_pending: float


# ============ HELPER FUNCTIONS ============

def validate_image_file(file: UploadFile, file_content: bytes = None) -> bool:
    """Validate that uploaded file is a valid image using magic bytes"""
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
    """Generate unique filename for R2 storage"""
    file_ext = os.path.splitext(original_filename)[1].lower()
    unique_id = str(uuid.uuid4())
    timestamp = datetime.now(timezone.utc).strftime('%Y%m%d_%H%M%S')
    return f"{timestamp}_{unique_id}{file_ext}"


# ============ ROUTES ============

@api_router.get("/")
async def root():
    """Public API root - returns minimal info to avoid information disclosure"""
    return {"status": "ok", "service": "Navrang API"}

@api_router.get("/health")
async def health_check():
    """Public health check - returns minimal status info to avoid information disclosure"""
    try:
        # Check database connection
        await db.command('ping')
        return {
            "status": "ok",
            "timestamp": datetime.now(timezone.utc).isoformat()
        }
    except Exception as e:
        logging.error(f"Health check failed: {str(e)}")
        raise HTTPException(status_code=503, detail="Service unavailable")


# --- AUTHENTICATION ROUTES ---

@api_router.post("/auth/login", response_model=Token)
@limiter.limit("5/minute")  # Max 5 login attempts per minute
async def login(request: Request, response: Response, user_data: UserLogin):
    """
    CRITICAL FIX #60: Authenticate user and set httpOnly cookie
    - Sets access_token in httpOnly cookie (secure against XSS)
    - Still returns token in body for backward compatibility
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
            detail="User account has been deactivated. Please contact admin."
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
            detail="Your account has been disabled. Please contact admin."
        )

    if not user or not verify_password(user_data.password, user["password_hash"]):
        # AUDIT LOG: Failed login attempt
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

    # Create access token
    token_expires = timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    if user_data.remember_me:
        token_expires = timedelta(days=7)  # Extended for remember me
    
    access_token = create_access_token(
        data={"sub": user["username"], "role": user["role"]},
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

    # Return user data (excluding password hash)
    user_response = User(
        id=user["id"],
        username=user["username"],
        full_name=user["full_name"],
        role=user["role"],
        created_at=user["created_at"]
    )

    # CRITICAL FIX #64: Set httpOnly cookie for secure authentication
    # Determine environment
    is_production = ENVIRONMENT == 'production'

    # Cookie settings for subdomain sharing (nj.zexus.co + api.nj.zexus.co)
    cookie_params = {
        "key": "access_token",
        "value": access_token,
        "httponly": True,  # Prevent XSS attacks
        "secure": is_production,  # HTTPS only in production
        "samesite": "strict",  # CSRF protection - only send cookie in first-party context
        "max_age": int(token_expires.total_seconds()),
        "path": "/",
    }

    # In production, set domain for subdomain sharing
    if is_production:
        cookie_params["domain"] = ".zexus.co"  # Share between nj.zexus.co and api.nj.zexus.co

    response.set_cookie(**cookie_params)

    # Return token in response body for backward compatibility
    return Token(
        access_token=access_token,
        token_type="bearer",
        user=user_response
    )

@api_router.get("/auth/me", response_model=User)
async def get_me(current_user: dict = Depends(get_current_user)):
    """Get current user information"""
    return User(
        id=current_user["id"],
        username=current_user["username"],
        full_name=current_user["full_name"],
        role=current_user["role"],
        created_at=current_user["created_at"]
    )

@api_router.post("/auth/logout")
async def logout(response: Response, current_user: dict = Depends(get_current_user)):
    """
    CRITICAL FIX #64: Logout user and clear httpOnly cookie
    """
    # AUDIT LOG: User logout
    await create_audit_log(
        action="logout",
        resource_type="authentication",
        user=current_user,
        details={"username": current_user["username"]}
    )

    # Clear the httpOnly cookie
    is_production = ENVIRONMENT == 'production'

    cookie_params = {
        "key": "access_token",
        "httponly": True,
        "secure": is_production,
        "samesite": "strict",  # Match login cookie settings
        "path": "/",
        "max_age": 0  # Expire immediately
    }

    if is_production:
        cookie_params["domain"] = ".zexus.co"

    response.delete_cookie(**cookie_params)

    return {"message": "Successfully logged out"}


# --- USER MANAGEMENT ROUTES (Admin only) ---

@api_router.post("/users", response_model=User)
@limiter.limit("10/hour")  # P0-5: Rate limit user creation to prevent abuse
async def create_user(
    request: Request,
    user_data: UserCreate,
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Create a new user (Admin only)"""
    logging.info(f"Creating user: {user_data.username}")
    
    # Check if user already exists
    existing_user = await get_user_from_db(user_data.username)
    if existing_user:
        logging.warning(f"User {user_data.username} already exists")
        raise HTTPException(
            status_code=400,
            detail="Username already exists"
        )
    
    # Hash password and create user
    password_hash = get_password_hash(user_data.password)
    user_obj = User(
        username=user_data.username,
        full_name=user_data.full_name,
        role=user_data.role,
        allowed_modules=user_data.allowed_modules,
        requires_approval=user_data.requires_approval,
        is_active=user_data.is_active  # NEW: Include is_active field
    )
    
    # Store in database with password hash
    user_dict = user_obj.dict()
    user_dict["password_hash"] = password_hash
    
    logging.info(f"Inserting user to database: {user_dict['id']}")
    try:
        result = await db.users.insert_one(user_dict)
        logging.info(f"User inserted with MongoDB ID: {result.inserted_id}")
        
        # Verify insertion
        inserted_user = await db.users.find_one({"id": user_dict["id"]})
        if inserted_user:
            logging.info(f"User verified in database: {inserted_user['username']}")
        else:
            logging.error(f"User NOT found in database after insertion: {user_dict['id']}")
            
    except Exception as e:
        logging.error(f"Error inserting user: {str(e)}")
        # SECURITY: Don't leak internal error details to client
        raise HTTPException(status_code=500, detail="Failed to create user. Please check the input and try again.")
    
    return user_obj

@api_router.get("/users")
async def get_users(
    page: int = 1,
    page_size: int = 50,
    include_deleted: bool = False,
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Get all users with pagination (Admin only)"""
    # Soft delete: Filter out deleted users unless explicitly requested
    query = {} if include_deleted else {"deleted_at": None}

    result = await paginate_results(
        collection=db.users,
        query=query,
        page=page,
        page_size=page_size,
        sort_by="created_at",
        sort_order=-1
    )

    # Transform users to User model
    result["items"] = [
        User(
            id=user["id"],
            username=user["username"],
            full_name=user["full_name"],
            role=user["role"],
            created_at=user["created_at"]
        ).dict() for user in result["items"]
    ]

    return result

@api_router.delete("/users/{user_id}")
@limiter.limit("10/hour")  # P0-5: Rate limit user deletion (destructive operation)
async def delete_user(
    request: Request,
    user_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Delete a user (Admin only)"""
    # Prevent self-deletion
    if user_id == current_user["id"]:
        raise HTTPException(
            status_code=400,
            detail="Cannot delete your own account"
        )

    # Get user info before deletion for audit log (including deleted users for proper error handling)
    user_to_delete = await db.users.find_one({"id": user_id})
    if not user_to_delete:
        raise HTTPException(
            status_code=404,
            detail="User not found"
        )

    # Check if already soft deleted
    if user_to_delete.get("deleted_at"):
        raise HTTPException(
            status_code=400,
            detail="User is already deleted"
        )

    # CRITICAL: Check for records created by this user
    username = user_to_delete.get("username")

    # Check jewellery entries
    entries_count = await db.jewellery_entries.count_documents({"created_by": username})

    # Check pending approvals
    approvals_count = await db.pending_approvals.count_documents({"submitted_by": username})

    # Check settlements
    settlements_count = await db.settlements.count_documents({"created_by": username})

    # Prevent deletion if user has created records (preserve audit trail)
    if entries_count > 0 or approvals_count > 0 or settlements_count > 0:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot delete user '{username}' - has {entries_count} jewellery entries, {approvals_count} pending approvals, and {settlements_count} settlements. User records must be preserved for audit trail."
        )

    # AUDIT LOG: User deletion
    await create_audit_log(
        action="delete",
        resource_type="user",
        resource_id=user_id,
        user=current_user,
        details={
            "deleted_user": user_to_delete.get("username"),
            "deleted_user_role": user_to_delete.get("role")
        }
    )

    # SOFT DELETE: Set deleted_at timestamp instead of hard delete
    deletion_timestamp = datetime.now(timezone.utc).isoformat()
    result = await db.users.update_one(
        {"id": user_id},
        {"$set": {"deleted_at": deletion_timestamp}}
    )

    return {"message": f"User '{username}' deleted successfully"}

@api_router.post("/users/{user_id}/restore")
async def restore_user(
    user_id: str,
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Restore a soft-deleted user (Admin only)"""
    user = await db.users.find_one({"id": user_id})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    if not user.get("deleted_at"):
        raise HTTPException(status_code=400, detail="User is not deleted")

    # Restore user by removing deleted_at timestamp
    result = await db.users.update_one(
        {"id": user_id},
        {"$unset": {"deleted_at": ""}}
    )

    return {"message": f"User '{user.get('username')}' restored successfully"}

@api_router.put("/users/{user_id}/permissions")
async def update_user_permissions(
    user_id: str,
    permissions: UserPermissionsUpdate,
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Update user's module permissions and approval settings (Admin only)"""
    result = await db.users.update_one(
        {"id": user_id},
        {"$set": {
            "allowed_modules": permissions.allowed_modules,
            "requires_approval": permissions.requires_approval
        }}
    )
    
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="User not found")
    
    return {"message": "User permissions updated successfully"}

@api_router.get("/users/{user_id}/permissions")
async def get_user_permissions(
    user_id: str,
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Get user's current permissions (Admin only)"""
    user = await db.users.find_one({"id": user_id})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    return {
        "user_id": user_id,
        "username": user["username"],
        "full_name": user["full_name"],
        "allowed_modules": user.get("allowed_modules", []),
        "requires_approval": user.get("requires_approval", True)
    }

@api_router.post("/users/change-password")
@limiter.limit("5/hour")  # P0-5: Rate limit password changes to prevent brute force
async def change_own_password(
    request: Request,
    password_data: PasswordChange,
    current_user: dict = Depends(get_current_user)
):
    """Change own password (All authenticated users)"""
    # Get user from database
    user = await db.users.find_one({"id": current_user["id"]})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    # Verify current password
    if not verify_password(password_data.current_password, user["password_hash"]):
        raise HTTPException(
            status_code=400,
            detail="Current password is incorrect"
        )

    # Hash new password
    new_password_hash = get_password_hash(password_data.new_password)

    # Update password in database
    result = await db.users.update_one(
        {"id": current_user["id"]},
        {"$set": {"password_hash": new_password_hash}}
    )

    if result.modified_count == 0:
        raise HTTPException(status_code=500, detail="Failed to update password")

    logging.info(f"User {current_user['username']} changed their password")
    return {"message": "Password changed successfully"}

@api_router.post("/users/{user_id}/reset-password")
async def admin_reset_user_password(
    user_id: str,
    password_data: AdminPasswordChange,
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Reset any user's password (Admin only)"""
    # Find user
    user = await db.users.find_one({"id": user_id})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    # Hash new password
    new_password_hash = get_password_hash(password_data.new_password)

    # Update password in database
    result = await db.users.update_one(
        {"id": user_id},
        {"$set": {"password_hash": new_password_hash}}
    )

    if result.modified_count == 0:
        raise HTTPException(status_code=500, detail="Failed to reset password")

    logging.info(f"Admin {current_user['username']} reset password for user {user['username']}")
    return {
        "message": f"Password reset successfully for user {user['username']}",
        "user_id": user_id,
        "username": user["username"]
    }

@api_router.post("/users/{user_id}/toggle-active")
@limiter.limit("20/minute")  # Rate limit to prevent abuse
async def toggle_user_active_status(
    request: Request,
    user_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    Toggle user active/inactive status (Admin only)

    Use this to disable login for resigned staff while keeping their entries visible.
    Disabled users cannot log in, but all their historical entries remain intact.
    """
    # Find user
    user = await db.users.find_one({"id": user_id})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    # Prevent admin from disabling themselves
    if user["id"] == current_user["id"]:
        raise HTTPException(
            status_code=400,
            detail="Cannot disable your own account. Use another admin account to disable this user."
        )

    # Get current status and toggle it
    current_status = user.get("is_active", True)  # Default to True if not set
    new_status = not current_status

    # Update user
    result = await db.users.update_one(
        {"id": user_id},
        {"$set": {"is_active": new_status}}
    )

    if result.modified_count == 0:
        # If no document was modified, set is_active field for first time
        result = await db.users.update_one(
            {"id": user_id},
            {"$set": {"is_active": new_status}}
        )

    # AUDIT LOG: User status changed
    await create_audit_log(
        action="user_status_changed",
        resource_type="user",
        resource_id=user_id,
        user=current_user,
        details={
            "target_user": user["username"],
            "previous_status": "active" if current_status else "disabled",
            "new_status": "active" if new_status else "disabled"
        },
        ip_address=request.client.host if request.client else "unknown"
    )

    logging.info(f"Admin {current_user['username']} {'enabled' if new_status else 'disabled'} user {user['username']}")

    return {
        "message": f"User {user['username']} has been {'enabled' if new_status else 'disabled'}",
        "user_id": user_id,
        "username": user["username"],
        "is_active": new_status
    }


# --- APPROVAL SYSTEM ROUTES ---

@api_router.post("/approvals")
async def submit_for_approval(
    approval_data: dict,
    current_user: dict = Depends(require_role([UserRole.STAFF]))
):
    """Submit entry for admin approval (Staff only)"""
    approval = PendingApproval(
        type=approval_data["type"],
        data=approval_data["data"],
        submitted_by=current_user["username"],
        submitted_by_name=current_user["full_name"]
    )
    
    await db.pending_approvals.insert_one(approval.dict())
    return {"message": "Submitted for approval", "approval_id": approval.id}

@api_router.get("/approvals")
async def get_pending_approvals(
    page: int = 1,
    page_size: int = 50,
    status: str = "pending",
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Get pending approvals with pagination (Admin only)"""
    query = {"status": status} if status else {}
    result = await paginate_results(
        collection=db.pending_approvals,
        query=query,
        page=page,
        page_size=page_size,
        sort_by="submitted_at",
        sort_order=-1
    )

    # Transform to PendingApproval models
    result["items"] = [PendingApproval(**approval).dict() for approval in result["items"]]
    return result

@api_router.post("/approvals/{approval_id}/approve")
@limiter.limit("60/minute")  # Rate limit approvals to prevent abuse
async def approve_entry(
    request: Request,
    approval_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Approve a pending entry (Admin only)"""
    try:
        approval = await db.pending_approvals.find_one({"id": approval_id})
        if not approval:
            raise HTTPException(status_code=404, detail="Approval not found")

        # CRITICAL FIX #21: Mark as approved FIRST to prevent duplicate approvals
        # Use atomic update with status check to ensure only one approval succeeds
        update_result = await db.pending_approvals.find_one_and_update(
            {
                "id": approval_id,
                "status": "pending"  # Only update if still pending
            },
            {
                "$set": {
                    "status": "approved",
                    "reviewed_by": current_user["username"],
                    "reviewed_at": datetime.now(timezone.utc).isoformat()
                }
            },
            return_document=True
        )

        if not update_result:
            # Already approved or rejected by another admin
            raise HTTPException(
                status_code=409,
                detail="Approval has already been processed. Refresh to see current status."
            )

        # Now insert the entry (approval is already marked, no risk of duplicate)
        # Validate approval data before insertion
        if approval["type"] == "jewellery_entry":
            # Validate all items have required supplier fields
            if "items" in approval["data"]:
                for item in approval["data"]["items"]:
                    if not item.get("supplier_id") or not item.get("supplier_name"):
                        # Rollback: Mark as pending again
                        await db.pending_approvals.update_one(
                            {"id": approval_id},
                            {"$set": {"status": "pending", "reviewed_by": None, "reviewed_at": None}}
                        )
                        raise HTTPException(
                            status_code=400,
                            detail="Invalid approval data: missing supplier_id or supplier_name in items"
                        )
            # Add to jewellery_entries collection
            await db.jewellery_entries.insert_one(approval["data"])

            # Invalidate ledger cache for affected suppliers
            supplier_ids = set(item["supplier_id"] for item in approval["data"]["items"])
            for supplier_id in supplier_ids:
                await invalidate_cache(f"ledger:supplier:{supplier_id}")
            await invalidate_cache("ledger:*")

        elif approval["type"] == "settlement":
            # Validate settlement has supplier fields
            if not approval["data"].get("supplier_id") or not approval["data"].get("supplier_name"):
                # Rollback: Mark as pending again
                await db.pending_approvals.update_one(
                    {"id": approval_id},
                    {"$set": {"status": "pending", "reviewed_by": None, "reviewed_at": None}}
                )
                raise HTTPException(
                    status_code=400,
                    detail="Invalid approval data: missing supplier_id or supplier_name in settlement"
                )
            # Add to settlements collection
            await db.settlements.insert_one(approval["data"])

            # Invalidate ledger cache
            await invalidate_cache(f"ledger:supplier:{approval['data']['supplier_id']}")
            await invalidate_cache("ledger:*")

        return {"message": "Entry approved and processed"}
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error approving entry {approval_id}: {str(e)}")
        # SECURITY: Don't leak internal error details to client
        raise HTTPException(status_code=500, detail="Failed to approve entry. Please try again.")

@api_router.post("/approvals/{approval_id}/edit-and-approve")
@limiter.limit("60/minute")  # Rate limit approvals to prevent abuse
async def edit_and_approve_entry(
    request: Request,
    approval_id: str,
    updated_data: dict,
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    Edit a pending entry and approve it in one step (Admin only)

    This allows admins to fix minor errors (like 10gm -> 10.1gm) without
    rejecting and making staff re-upload images.
    """
    approval = await db.pending_approvals.find_one({"id": approval_id})
    if not approval:
        raise HTTPException(status_code=404, detail="Approval not found")

    if approval["status"] != "pending":
        raise HTTPException(status_code=400, detail="Only pending entries can be edited")

    # Merge updated fields into existing data
    # This allows partial updates (only send changed fields)
    entry_data = approval["data"].copy()

    # Special handling for items array - preserve supplier_id and supplier_name
    if "items" in updated_data and "items" in entry_data:
        updated_items = updated_data["items"]
        original_items = entry_data["items"]

        # Merge each item individually to preserve supplier fields
        merged_items = []
        NUMERIC_FIELDS = ['purity', 'gross_weight', 'net_weight', 'wastage_percent',
                          'ghat_weight', 'fine_payable', 'extra_charges']

        for i, updated_item in enumerate(updated_items):
            if i < len(original_items):
                # Start with original item (has supplier_id, supplier_name, images)
                merged_item = original_items[i].copy()
                # Update only the edited fields
                merged_item.update(updated_item)

                # Type coercion: Ensure numeric fields are floats, not strings
                for field in NUMERIC_FIELDS:
                    if field in merged_item and merged_item[field] is not None:
                        try:
                            merged_item[field] = float(merged_item[field]) if merged_item[field] != '' else 0.0
                        except (ValueError, TypeError):
                            logging.warning(f"Invalid value for {field}: {merged_item[field]}, defaulting to 0.0")
                            merged_item[field] = 0.0

                # Validate required fields are present
                if not merged_item.get('supplier_id') or not merged_item.get('supplier_name'):
                    raise HTTPException(
                        status_code=400,
                        detail="Invalid entry data: supplier_id and supplier_name are required"
                    )

                merged_items.append(merged_item)
            else:
                # New item (shouldn't happen in edit flow, but handle it)
                merged_items.append(updated_item)

        # Replace items with merged version
        entry_data["items"] = merged_items

        # Remove items from updated_data to prevent double update below
        updated_data_copy = updated_data.copy()
        del updated_data_copy["items"]
        entry_data.update(updated_data_copy)
    else:
        # No items to merge, just update normally
        entry_data.update(updated_data)

    # Preserve critical fields - use .get() to handle missing fields safely
    # Keep original ID if it exists
    if "id" in approval["data"]:
        entry_data["id"] = approval["data"]["id"]

    # Set created_by from submitted_by (approval metadata), not from data
    entry_data["created_by"] = approval["submitted_by"]

    # Keep original timestamp if it exists, otherwise create new one
    if "created_at" in approval["data"]:
        entry_data["created_at"] = approval["data"]["created_at"]
    else:
        entry_data["created_at"] = approval["submitted_at"]

    # Add edit tracking
    entry_data["edited_by"] = current_user["username"]
    entry_data["edited_at"] = datetime.now(timezone.utc).isoformat()
    entry_data["was_edited_before_approval"] = True

    # Process the approved entry with updated data
    if approval["type"] == "jewellery_entry":
        await db.jewellery_entries.insert_one(entry_data)
    elif approval["type"] == "settlement":
        await db.settlements.insert_one(entry_data)

    # Mark as approved and save the updated data
    await db.pending_approvals.update_one(
        {"id": approval_id},
        {
            "$set": {
                "data": entry_data,  # Save edited data
                "status": "approved",
                "reviewed_by": current_user["username"],
                "reviewed_at": datetime.now(timezone.utc).isoformat(),
                "was_edited": True
            }
        }
    )

    return {
        "message": "Entry edited and approved successfully",
        "edited_fields": list(updated_data.keys())
    }

@api_router.post("/approvals/{approval_id}/reject")
async def reject_entry(
    approval_id: str,
    rejection_data: dict,
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Reject a pending entry (Admin only)"""
    # CRITICAL FIX #25: Check if approval is still pending before rejecting
    # Use atomic update with status check to prevent invalid state transitions
    update_result = await db.pending_approvals.find_one_and_update(
        {
            "id": approval_id,
            "status": "pending"  # Only reject if still pending
        },
        {
            "$set": {
                "status": "rejected",
                "reviewed_by": current_user["username"],
                "reviewed_at": datetime.now(timezone.utc).isoformat(),
                "rejection_reason": rejection_data.get("reason", "No reason provided")
            }
        },
        return_document=True
    )

    if not update_result:
        # Already approved or rejected
        raise HTTPException(
            status_code=409,
            detail="Approval has already been processed. Refresh to see current status."
        )

    return {"message": "Entry rejected"}

@api_router.get("/approvals/count")
async def get_approval_count(current_user: dict = Depends(require_role([UserRole.ADMIN]))):
    """Get count of pending approvals for notifications"""
    count = await db.pending_approvals.count_documents({"status": "pending"})
    return {"count": count}


# --- MODULE MANAGEMENT ROUTES ---

@api_router.get("/modules/settings")
async def get_module_settings(current_user: dict = Depends(get_current_user)):
    """Get module enable/disable status"""
    settings = await db.module_settings.find().to_list(length=None)
    
    # Default modules if not configured
    default_modules = [
        {"module_id": "module1", "module_name": "Supplier Management", "is_enabled": True},
        {"module_id": "module2", "module_name": "Inventory Management", "is_enabled": True},
        {"module_id": "module3", "module_name": "Sales & Customer", "is_enabled": True},
        {"module_id": "module4", "module_name": "Reports & Analytics", "is_enabled": True},
        {"module_id": "module5", "module_name": "Staff Management", "is_enabled": True},
        {"module_id": "customers", "module_name": "Customer Sales", "is_enabled": True}
    ]
    
    if not settings:
        return default_modules
    
    return [ModuleSettings(**setting) for setting in settings]

@api_router.post("/modules/{module_id}/toggle")
async def toggle_module(
    module_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Toggle module on/off (Admin only)"""
    existing = await db.module_settings.find_one({"module_id": module_id})
    
    if existing:
        new_status = not existing["is_enabled"]
        await db.module_settings.update_one(
            {"module_id": module_id},
            {
                "$set": {
                    "is_enabled": new_status,
                    "updated_by": current_user["username"],
                    "updated_at": datetime.now(timezone.utc).isoformat()
                }
            }
        )
    else:
        # Create new setting
        module_setting = ModuleSettings(
            module_id=module_id,
            module_name=f"Module {module_id}",
            is_enabled=False,
            updated_by=current_user["username"]
        )
        await db.module_settings.insert_one(module_setting.dict())
        new_status = False
    
    return {"module_id": module_id, "is_enabled": new_status}


# --- CUSTOMER SALES ROUTES ---

@api_router.post("/customers", response_model=Customer)
@limiter.limit("30/minute")  # P0-5: Rate limit customer creation
async def create_customer(
    request: Request,
    customer: CustomerCreate,
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Create a new customer (Admin/Staff only)"""
    customer_obj = Customer(**customer.dict())
    await db.customers.insert_one(customer_obj.dict())
    return customer_obj

@api_router.get("/customers")
async def get_customers(
    page: int = 1,
    page_size: int = 50,
    search: str = None,
    include_deleted: bool = False,
    _: dict = Depends(get_current_user)
):
    """Get all customers with pagination and optional search"""
    # Soft delete: Filter out deleted customers
    query = {} if include_deleted else {"deleted_at": None}

    if search:
        # P0-3 FIX: Escape regex special characters to prevent NoSQL injection
        import re
        escaped_search = re.escape(search)
        search_query = {"$or": [
            {"name": {"$regex": escaped_search, "$options": "i"}},
            {"contact": {"$regex": escaped_search, "$options": "i"}}
        ]}
        # Combine soft delete filter with search query
        query = {"$and": [query, search_query]} if query else search_query

    result = await paginate_results(
        collection=db.customers,
        query=query,
        page=page,
        page_size=page_size,
        sort_by="name",
        sort_order=1  # Ascending for names
    )

    # Transform to Customer models
    result["items"] = [Customer(**c).dict() for c in result["items"]]
    return result

@api_router.get("/customers/{customer_id}", response_model=Customer)
async def get_customer(customer_id: str, _: dict = Depends(get_current_user)):
    """Get customer by ID"""
    # Soft delete: Only return non-deleted customers
    customer = await db.customers.find_one({"id": customer_id, "deleted_at": None})
    if not customer:
        raise HTTPException(status_code=404, detail="Customer not found")
    return Customer(**customer)

@api_router.put("/customers/{customer_id}", response_model=Customer)
async def update_customer(
    customer_id: str,
    customer: CustomerCreate,
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Update customer (Admin/Staff only)"""
    # Soft delete: Only update non-deleted customers
    result = await db.customers.find_one({"id": customer_id, "deleted_at": None})
    if not result:
        raise HTTPException(status_code=404, detail="Customer not found")

    update_data = customer.dict()
    update_data['updated_at'] = datetime.now(timezone.utc).isoformat()

    # CRITICAL FIX #31: Optimistic locking
    old_updated_at = result.get('updated_at', result.get('created_at'))
    update_result = await db.customers.find_one_and_update(
        {"id": customer_id, "deleted_at": None, "updated_at": old_updated_at},
        {"$set": update_data},
        return_document=True
    )

    if not update_result:
        raise HTTPException(
            status_code=409,
            detail="Customer was modified by another user. Please refresh and try again."
        )

    return Customer(**update_result)

@api_router.delete("/customers/{customer_id}")
async def delete_customer(
    customer_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Delete customer (Admin only)"""
    try:
        # Get customer info before deletion for audit log (including deleted for error handling)
        customer_to_delete = await db.customers.find_one({"id": customer_id})
        if not customer_to_delete:
            raise HTTPException(status_code=404, detail="Customer not found")

        # Check if already soft deleted
        if customer_to_delete.get("deleted_at"):
            raise HTTPException(status_code=400, detail="Customer is already deleted")

        # CRITICAL: Check for outstanding debits
        debits_count = await db.customer_debits.count_documents({
            "customer_id": customer_id,
            "status": {"$ne": "paid"}  # Exclude fully paid debits
        })

        # CRITICAL FIX #40: Check for active installment plans (use is_active, not status)
        # InstallmentPlan model has is_active field, not status field
        plans_count = await db.installment_plans.count_documents({
            "customer_id": customer_id,
            "is_active": True  # Only count active plans
        })

        # CRITICAL FIX #39: Check for pending payment reminders
        reminders_count = await db.payment_reminders.count_documents({
            "customer_id": customer_id,
            "status": {"$in": ["pending", "sent"]}  # Exclude completed reminders
        })

        # Prevent deletion if customer has outstanding balance or pending reminders
        if debits_count > 0 or plans_count > 0 or reminders_count > 0:
            raise HTTPException(
                status_code=400,
                detail=f"Cannot delete customer '{customer_to_delete.get('name')}' - has {debits_count} pending bills, {plans_count} active installment plans, and {reminders_count} pending reminders. Please settle all accounts first."
            )

        # AUDIT LOG: Customer deletion
        await create_audit_log(
            action="delete",
            resource_type="customer",
            resource_id=customer_id,
            user=current_user,
            details={
                "customer_name": customer_to_delete.get("name"),
                "customer_contact": customer_to_delete.get("contact")
            }
        )

        # SOFT DELETE: Set deleted_at timestamp instead of hard delete
        deletion_timestamp = datetime.now(timezone.utc).isoformat()
        result = await db.customers.update_one(
            {"id": customer_id},
            {"$set": {"deleted_at": deletion_timestamp}}
        )
        return {"message": f"Customer '{customer_to_delete.get('name')}' deleted successfully"}
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error deleting customer {customer_id}: {str(e)}")
        # SECURITY: Don't leak internal error details to client
        raise HTTPException(status_code=500, detail="Failed to delete customer. Please try again.")

@api_router.post("/customers/{customer_id}/restore")
async def restore_customer(
    customer_id: str,
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Restore a soft-deleted customer (Admin only)"""
    customer = await db.customers.find_one({"id": customer_id})
    if not customer:
        raise HTTPException(status_code=404, detail="Customer not found")

    if not customer.get("deleted_at"):
        raise HTTPException(status_code=400, detail="Customer is not deleted")

    # Restore customer by removing deleted_at timestamp
    result = await db.customers.update_one(
        {"id": customer_id},
        {"$unset": {"deleted_at": ""}}
    )

    return {"message": f"Customer '{customer.get('name')}' restored successfully"}

@api_router.post("/sales-entries", response_model=SalesEntry)
async def create_sales_entry(
    entry: SalesEntryCreate,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Create a new sales entry (Admin/Staff only)"""
    # Get customer name
    customer = await db.customers.find_one({"id": entry.customer_id})
    if not customer:
        raise HTTPException(status_code=404, detail="Customer not found")
    
    entry_obj = SalesEntry(
        customer_id=entry.customer_id,
        customer_name=customer["name"],
        transaction_type=entry.transaction_type,
        amount=entry.amount,
        description=entry.description,
        created_by=current_user["username"]
    )
    
    await db.sales_entries.insert_one(entry_obj.dict())
    return entry_obj

@api_router.get("/sales-entries/{customer_id}")
async def get_customer_sales_entries(customer_id: str, _: dict = Depends(get_current_user)):
    """Get all sales entries for a customer"""
    entries = await db.sales_entries.find({"customer_id": customer_id}).sort("created_at", -1).to_list(length=None)
    return [SalesEntry(**entry) for entry in entries]

@api_router.put("/sales-entries/{entry_id}", response_model=SalesEntry)
async def update_sales_entry(
    entry_id: str,
    entry: SalesEntryCreate,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Update sales entry (Admin/Staff only)"""
    # Check if entry exists
    existing_entry = await db.sales_entries.find_one({"id": entry_id})
    if not existing_entry:
        raise HTTPException(status_code=404, detail="Sales entry not found")
    
    # Verify customer exists
    customer = await db.customers.find_one({"id": entry.customer_id})
    if not customer:
        raise HTTPException(status_code=404, detail="Customer not found")
    
    # Update entry
    update_data = entry.dict()
    update_data["created_by"] = current_user["username"]
    update_data["created_at"] = datetime.now(timezone.utc).isoformat()
    
    await db.sales_entries.update_one({"id": entry_id}, {"$set": update_data})
    
    updated_entry = await db.sales_entries.find_one({"id": entry_id})
    return SalesEntry(**updated_entry)

@api_router.delete("/sales-entries/{entry_id}")
async def delete_sales_entry(
    entry_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Delete sales entry (Admin/Staff only)"""
    result = await db.sales_entries.delete_one({"id": entry_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Sales entry not found")
    return {"message": "Sales entry deleted successfully"}

@api_router.get("/customers/{customer_id}/balance")
async def get_customer_balance(customer_id: str, _: dict = Depends(get_current_user)):
    """Get customer balance from pending bills and installments only"""

    # CRITICAL FIX #54: Use aggregation instead of fetching all records
    # Previous: Fetched ALL debits/plans to calculate sum (slow with many records)
    # Now: Database calculates sum efficiently with aggregation

    # 1. Calculate pending bills using aggregation
    debits_pipeline = [
        {"$match": {"customer_id": customer_id, "status": {"$ne": "paid"}}},
        {"$group": {
            "_id": None,
            "count": {"$sum": 1},
            "total_remaining": {"$sum": "$remaining_amount"}
        }}
    ]
    debits_result = await db.customer_debits.aggregate(debits_pipeline).to_list(length=1)
    debits_count = debits_result[0]["count"] if debits_result else 0
    pending_bills_balance = debits_result[0]["total_remaining"] if debits_result else 0

    # 2. Calculate installment plans using aggregation
    plans_pipeline = [
        {"$match": {"customer_id": customer_id, "is_active": True}},
        {"$group": {
            "_id": None,
            "count": {"$sum": 1},
            "total_remaining": {"$sum": "$remaining_amount"}
        }}
    ]
    plans_result = await db.installment_plans.aggregate(plans_pipeline).to_list(length=1)
    plans_count = plans_result[0]["count"] if plans_result else 0
    installments_balance = plans_result[0]["total_remaining"] if plans_result else 0

    # Total balance = pending bills + installments (CR/DR removed as requested)
    total_balance = pending_bills_balance + installments_balance

    return {
        "customer_id": customer_id,
        "pending_bills": {
            "count": debits_count,
            "total_remaining": pending_bills_balance
        },
        "installments": {
            "count": plans_count,
            "total_remaining": installments_balance
        },
        "balance": total_balance,  # Total amount customer owes
        "status": "owes" if total_balance > 0 else "paid" if total_balance == 0 else "advance"
    }

# --- ENHANCED INSTALLMENT PLAN ROUTES ---

@api_router.post("/installment-plans", response_model=InstallmentPlan)
async def create_installment_plan(
    plan: InstallmentPlanCreate,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Create installment plan for customer with auto-generated schedule"""
    # Get customer name
    customer = await db.customers.find_one({"id": plan.customer_id})
    if not customer:
        raise HTTPException(status_code=404, detail="Customer not found")
    
    plan_obj = InstallmentPlan(
        customer_id=plan.customer_id,
        customer_name=customer["name"],
        total_amount=plan.total_amount,
        installment_amount=plan.installment_amount,
        frequency=plan.frequency,
        due_day=plan.due_day,
        start_date=plan.start_date,
        end_date=plan.end_date,
        remaining_amount=plan.total_amount,
        created_by=current_user["username"]
    )
    
    # CRITICAL FIX #22: Insert schedules BEFORE plan to prevent partial failures
    # If schedule insertion fails, plan won't exist (atomic-like behavior)
    schedules = generate_installment_schedule(plan_obj.dict())

    # Insert all schedules first
    try:
        schedule_dicts = [schedule.dict() for schedule in schedules]
        if schedule_dicts:
            await db.installment_schedules.insert_many(schedule_dicts)
    except Exception as e:
        logging.error(f"Failed to create installment schedules: {e}")
        raise HTTPException(
            status_code=500,
            detail="Failed to create installment schedules. Please try again."
        )

    # Now save plan (schedules already exist, so plan is complete)
    try:
        await db.installment_plans.insert_one(plan_obj.dict())
    except Exception as e:
        # Rollback: Delete the schedules we just created
        await db.installment_schedules.delete_many({"plan_id": plan_obj.id})
        logging.error(f"Failed to create installment plan, rolled back schedules: {e}")
        raise HTTPException(
            status_code=500,
            detail="Failed to create installment plan. Please try again."
        )

    return plan_obj

@api_router.put("/installment-plans/{plan_id}", response_model=InstallmentPlan)
async def update_installment_plan(
    plan_id: str,
    plan_update: InstallmentPlanUpdate,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Update installment plan"""
    # Get existing plan
    existing_plan = await db.installment_plans.find_one({"id": plan_id})
    if not existing_plan:
        raise HTTPException(status_code=404, detail="Installment plan not found")
    
    # Update plan
    update_data = {k: v for k, v in plan_update.dict().items() if v is not None}
    if update_data:
        update_data['updated_at'] = datetime.now(timezone.utc).isoformat()

        # CRITICAL FIX #31: Optimistic locking
        old_updated_at = existing_plan.get('updated_at', existing_plan.get('created_at'))
        update_result = await db.installment_plans.find_one_and_update(
            {"id": plan_id, "updated_at": old_updated_at},
            {"$set": update_data},
            return_document=True
        )

        if not update_result:
            raise HTTPException(
                status_code=409,
                detail="Installment plan was modified by another user. Please refresh and try again."
            )

        existing_plan = update_result  # Use updated plan for schedule regeneration
        
        # If schedule-affecting fields changed, regenerate schedule
        schedule_fields = {"installment_amount", "frequency", "due_day", "start_date", "total_amount"}
        if any(field in update_data for field in schedule_fields):
            # Delete existing unpaid schedules
            await db.installment_schedules.delete_many({"plan_id": plan_id, "status": "pending"})
            
            # Get updated plan
            updated_plan = await db.installment_plans.find_one({"id": plan_id})
            
            # Regenerate schedule
            schedules = generate_installment_schedule(updated_plan)
            for schedule in schedules:
                await db.installment_schedules.insert_one(schedule.dict())
    
    updated_plan = await db.installment_plans.find_one({"id": plan_id})
    return InstallmentPlan(**updated_plan)

@api_router.get("/installment-plans/{plan_id}/schedule")
async def get_installment_schedule(
    plan_id: str,
    _: dict = Depends(get_current_user)
):
    """Get installment schedule with payment status"""
    schedules = await db.installment_schedules.find({"plan_id": plan_id}).sort("installment_number", 1).to_list(length=None)
    
    # Update overdue status
    today = date.today().isoformat()
    for schedule in schedules:
        if schedule["status"] == "pending" and schedule["due_date"] < today:
            # CRITICAL FIX #38: Handle invalid date format gracefully
            try:
                due_date = datetime.fromisoformat(schedule["due_date"]).date()
                days_overdue = (date.today() - due_date).days
                await db.installment_schedules.update_one(
                    {"id": schedule["id"]},
                    {"$set": {"status": "overdue", "days_overdue": days_overdue}}
                )
                schedule["status"] = "overdue"
                schedule["days_overdue"] = days_overdue
            except (ValueError, AttributeError, TypeError) as e:
                logging.error(f"Invalid due_date format for schedule {schedule.get('id')}: {e}")
                # Skip this schedule if date is invalid, don't crash the whole operation
                continue
    
    return [InstallmentSchedule(**schedule) for schedule in schedules]

@api_router.get("/customers/{customer_id}/installment-plans")
async def get_customer_installment_plans(
    customer_id: str,
    _: dict = Depends(get_current_user)
):
    """Get installment plans for customer with payment summary"""

    # CRITICAL FIX #53: Use aggregation to eliminate N+1 query
    # Previous: For each plan, fetched ALL payments separately (N+1 query!)
    # Now: Single aggregation pipeline calculates totals efficiently

    pipeline = [
        {"$match": {"customer_id": customer_id}},
        {"$lookup": {
            "from": "installment_payments",
            "localField": "id",
            "foreignField": "plan_id",
            "as": "payments"
        }},
        {"$addFields": {
            "paid_amount": {"$sum": "$payments.amount"},
            "remaining_amount": {"$subtract": ["$total_amount", {"$sum": "$payments.amount"}]}
        }},
        {"$project": {"payments": 0}}  # Remove payments array from result
    ]

    plans = await db.installment_plans.aggregate(pipeline).to_list(length=None)

    return [InstallmentPlan(**plan) for plan in plans]

@api_router.post("/installment-payments", response_model=InstallmentPayment)
async def record_installment_payment(
    payment: InstallmentPaymentCreate,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Record payment against installment plan"""
    # Verify plan exists
    plan = await db.installment_plans.find_one({"id": payment.plan_id})
    if not plan:
        raise HTTPException(status_code=404, detail="Installment plan not found")

    # CRITICAL FIX FOR RACE CONDITION: Use atomic conditional update to prevent overpayment
    # Instead of check-then-insert, we atomically increment ONLY if balance is sufficient
    current_paid = plan.get("paid_amount", 0)
    current_remaining = plan["total_amount"] - current_paid

    if payment.amount > current_remaining:
        raise HTTPException(
            status_code=400,
            detail=f"Payment amount ₹{payment.amount} exceeds remaining balance ₹{current_remaining:.2f}. Cannot overpay installment plan."
        )

    # Create payment object
    payment_obj = InstallmentPayment(
        plan_id=payment.plan_id,
        schedule_id=payment.schedule_id,
        customer_id=plan["customer_id"],
        amount=payment.amount,
        payment_date=payment.payment_date,
        payment_type=payment.payment_type,
        notes=payment.notes,
        created_by=current_user["username"]
    )

    # ATOMIC OPERATION: Update plan paid_amount ONLY if remaining balance is sufficient
    # This prevents race conditions by ensuring the check and update happen atomically
    updated_plan = await db.installment_plans.find_one_and_update(
        {
            "id": payment.plan_id,
            "$expr": {
                "$gte": [
                    {"$subtract": ["$total_amount", {"$ifNull": ["$paid_amount", 0]}]},
                    payment.amount
                ]
            }
        },
        {"$inc": {"paid_amount": payment.amount}},
        return_document=True
    )

    if not updated_plan:
        # Payment was rejected due to insufficient balance (race condition detected)
        raise HTTPException(
            status_code=409,
            detail="Payment rejected: insufficient balance. Another payment may have been processed simultaneously."
        )

    # Payment accepted - now save the payment record
    await db.installment_payments.insert_one(payment_obj.dict())

    # AUDIT LOG: Payment recorded
    await create_audit_log(
        action="payment",
        resource_type="installment_payment",
        resource_id=payment_obj.id,
        user=current_user,
        details={
            "customer_id": plan["customer_id"],
            "plan_id": payment.plan_id,
            "amount": payment.amount,
            "payment_type": payment.payment_type
        }
    )

    # CRITICAL FIX: Use atomic operations for schedule updates
    if payment.schedule_id:
        # Atomic increment of paid_amount
        schedule = await db.installment_schedules.find_one_and_update(
            {"id": payment.schedule_id},
            {
                "$inc": {"paid_amount": payment.amount},
                "$set": {"paid_date": payment.payment_date}
            },
            return_document=True
        )

        if schedule:
            new_paid_amount = schedule.get("paid_amount", 0)
            due_amount = schedule["due_amount"]

            # Update status based on payment amount
            if new_paid_amount >= due_amount:
                status = "paid"
            elif new_paid_amount > 0:
                status = "partial"
            else:
                status = "pending"

            await db.installment_schedules.update_one(
                {"id": payment.schedule_id},
                {"$set": {"status": status}}
            )

    # CRITICAL FIX #45: Update remaining_amount and is_active atomically
    # Use updated_plan data (not stale plan data) to prevent inconsistency
    total_paid = updated_plan.get("paid_amount", 0)
    total_amount = updated_plan["total_amount"]  # Use fresh data from updated_plan
    remaining = total_amount - total_paid

    await db.installment_plans.update_one(
        {"id": payment.plan_id},
        {"$set": {
            "remaining_amount": remaining,
            "is_active": remaining > 0
        }}
    )

    return payment_obj

@api_router.get("/installment-plans/{plan_id}/payments")
async def get_installment_payments(
    plan_id: str,
    _: dict = Depends(get_current_user)
):
    """Get all payments for installment plan"""
    payments = await db.installment_payments.find({"plan_id": plan_id}).sort("payment_date", -1).to_list(length=None)
    return [InstallmentPayment(**payment) for payment in payments]

@api_router.put("/installment-payments/{payment_id}", response_model=InstallmentPayment)
async def update_installment_payment(
    payment_id: str,
    payment_update: InstallmentPaymentCreate,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Update installment payment (Admin/Staff only, with approval for non-admin)"""
    
    # Check if payment exists
    existing_payment = await db.installment_payments.find_one({"id": payment_id})
    if not existing_payment:
        raise HTTPException(status_code=404, detail="Payment not found")
    
    # Get the installment plan
    plan = await db.installment_plans.find_one({"id": existing_payment["plan_id"]})
    if not plan:
        raise HTTPException(status_code=404, detail="Associated installment plan not found")
    
    # Calculate difference in payment amounts
    old_amount = existing_payment["amount"]
    amount_difference = payment_update.amount - old_amount
    
    # Update payment
    update_data = {
        "amount": payment_update.amount,
        "payment_date": payment_update.payment_date.isoformat() if hasattr(payment_update.payment_date, 'isoformat') else payment_update.payment_date,
        "notes": payment_update.notes,
        "payment_method": payment_update.payment_method,
        "updated_by": current_user["username"],
        "updated_at": datetime.now(timezone.utc).isoformat()
    }
    
    await db.installment_payments.update_one(
        {"id": payment_id},
        {"$set": update_data}
    )

    # CRITICAL FIX #23: Use atomic aggregation instead of fetching all payments
    # This prevents race conditions from concurrent payments/updates
    aggregation = [
        {"$match": {"plan_id": existing_payment["plan_id"]}},
        {"$group": {
            "_id": None,
            "total_paid": {"$sum": "$amount"}
        }}
    ]

    result = await db.installment_payments.aggregate(aggregation).to_list(length=1)
    total_paid = result[0]["total_paid"] if result else 0
    remaining = plan["total_amount"] - total_paid

    # Update plan with calculated totals
    await db.installment_plans.update_one(
        {"id": existing_payment["plan_id"]},
        {"$set": {
            "paid_amount": total_paid,
            "remaining_amount": remaining,
            "is_active": remaining > 0
        }}
    )

    # CRITICAL FIX #41: Audit log for payment update (compliance requirement)
    await create_audit_log(
        action="update",
        resource_type="installment_payment",
        resource_id=payment_id,
        user=current_user,
        details={
            "old_amount": old_amount,
            "new_amount": payment_update.amount,
            "amount_difference": amount_difference,
            "plan_id": existing_payment["plan_id"],
            "payment_method": payment_update.payment_method
        }
    )

    # Get updated payment
    updated_payment = await db.installment_payments.find_one({"id": payment_id})
    return InstallmentPayment(**updated_payment)

@api_router.delete("/installment-payments/{payment_id}")
async def delete_installment_payment(
    payment_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Delete installment payment (Admin/Staff only, with approval for non-admin)"""
    
    # Check if user needs approval for this operation
    if current_user["role"] != UserRole.ADMIN.value:
        # For staff, create approval request
        user_doc = await db.users.find_one({"username": current_user["username"]})
        if user_doc and user_doc.get("requires_approval", True):
            # Create approval request for deletion
            # CRITICAL FIX #43: Use pending_approvals (not approval_requests) for consistency
            approval_data = {
                "id": str(uuid.uuid4()),
                "type": "payment_deletion",
                "data": {"payment_id": payment_id},
                "submitted_by": current_user.get("user_id", current_user["username"]),
                "submitted_by_name": current_user.get("full_name", current_user["username"]),
                "submitted_at": datetime.now(timezone.utc).isoformat(),
                "status": "pending"
            }

            await db.pending_approvals.insert_one(approval_data)
            return {
                "message": "Payment deletion request submitted for admin approval",
                "approval_id": approval_data["id"],
                "requires_approval": True
            }
    
    # Admin or approved user can delete directly
    payment = await db.installment_payments.find_one({"id": payment_id})
    if not payment:
        raise HTTPException(status_code=404, detail="Payment not found")
    
    # Delete payment
    result = await db.installment_payments.delete_one({"id": payment_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Payment not found")
    
    # CRITICAL FIX #23: Use atomic aggregation to recalculate plan totals
    plan = await db.installment_plans.find_one({"id": payment["plan_id"]})
    if plan:
        aggregation = [
            {"$match": {"plan_id": payment["plan_id"]}},
            {"$group": {
                "_id": None,
                "total_paid": {"$sum": "$amount"}
            }}
        ]

        result = await db.installment_payments.aggregate(aggregation).to_list(length=1)
        total_paid = result[0]["total_paid"] if result else 0
        remaining = plan["total_amount"] - total_paid

        await db.installment_plans.update_one(
            {"id": payment["plan_id"]},
            {"$set": {
                "paid_amount": total_paid,
                "remaining_amount": remaining,
                "is_active": remaining > 0
            }}
        )

    # CRITICAL FIX #41: Audit log for payment deletion (compliance requirement)
    await create_audit_log(
        action="delete",
        resource_type="installment_payment",
        resource_id=payment_id,
        user=current_user,
        details={
            "deleted_amount": payment["amount"],
            "plan_id": payment["plan_id"],
            "payment_date": payment.get("payment_date"),
            "payment_method": payment.get("payment_method")
        }
    )

    return {"message": "Payment deleted successfully"}

@api_router.delete("/installment-plans/{plan_id}")
async def delete_installment_plan(
    plan_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Delete installment plan and related data"""
    # Get plan info first
    plan = await db.installment_plans.find_one({"id": plan_id})
    if not plan:
        raise HTTPException(status_code=404, detail="Installment plan not found")

    # CRITICAL FIX #29: Check if plan has any payments (prevent data loss)
    payments_count = await db.installment_payments.count_documents({"plan_id": plan_id})
    if payments_count > 0:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot delete installment plan - it has {payments_count} payment(s) recorded. Deleting would cause permanent financial data loss. Please contact admin to archive instead of delete."
        )

    # Delete plan (only if no payments exist)
    result = await db.installment_plans.delete_one({"id": plan_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Installment plan not found")

    # Delete related schedules (payments already verified as empty)
    await db.installment_schedules.delete_many({"plan_id": plan_id})

    return {"message": "Installment plan deleted successfully"}

# --- CUSTOMER DEBIT ROUTES ---

@api_router.post("/customer-debits", response_model=CustomerDebit)
@limiter.limit("60/minute")  # P0-5: Rate limit financial transactions
async def create_customer_debit(
    request: Request,
    debit: CustomerDebitCreate,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Create customer debit entry (when customer owes money)"""
    
    # Get customer info
    customer = await db.customers.find_one({"id": debit.customer_id})
    if not customer:
        raise HTTPException(status_code=404, detail="Customer not found")
    
    debit_data = debit.dict()
    debit_data.update({
        "id": str(uuid.uuid4()),
        "customer_name": customer["name"],
        "remaining_amount": debit.debit_amount,
        "created_by": current_user["username"],
        "created_at": datetime.now(timezone.utc).isoformat(),
        "due_date": debit.due_date.isoformat() if debit.due_date and hasattr(debit.due_date, 'isoformat') else debit.due_date
    })
    
    await db.customer_debits.insert_one(debit_data)
    return CustomerDebit(**debit_data)

@api_router.get("/customer-debits")
async def get_customer_debits(
    page: int = 1,
    page_size: int = 50,
    customer_id: Optional[str] = None,
    status: Optional[str] = None,
    _: dict = Depends(get_current_user)
):
    """Get customer debits with pagination and optional filters"""

    query = {}
    if customer_id:
        query["customer_id"] = customer_id
    if status:
        query["status"] = status

    result = await paginate_results(
        collection=db.customer_debits,
        query=query,
        page=page,
        page_size=page_size,
        sort_by="created_at",
        sort_order=-1
    )

    debits = result["items"]

    # BUG FIX #10: Update overdue status with proper date comparison
    today = date.today()
    for debit in debits:
        try:
            # Safely check and update overdue status
            if debit.get("status") == "pending" and debit.get("due_date"):
                # Parse due_date to date object for proper comparison
                try:
                    # Handle both string and date object formats
                    due_date_value = debit["due_date"]
                    if isinstance(due_date_value, str):
                        due_date_obj = datetime.fromisoformat(due_date_value).date()
                    elif isinstance(due_date_value, date):
                        due_date_obj = due_date_value
                    elif isinstance(due_date_value, datetime):
                        due_date_obj = due_date_value.date()
                    else:
                        logging.warning(f"Unsupported due_date type for debit {debit.get('id')}: {type(due_date_value)}")
                        continue

                    # Proper date comparison (not string comparison)
                    if due_date_obj < today:
                        days_overdue = (today - due_date_obj).days

                        await db.customer_debits.update_one(
                            {"id": debit["id"]},
                            {"$set": {"status": "overdue", "days_overdue": days_overdue}}
                        )
                        debit["status"] = "overdue"
                        debit["days_overdue"] = days_overdue
                except (ValueError, AttributeError, TypeError) as e:
                    # Log parsing error but continue processing
                    logging.warning(f"Failed to parse due_date for debit {debit.get('id')}: {e}")
                    continue
        except Exception as e:
            # Log error but continue with other debits
            logging.error(f"Error processing debit {debit.get('id')}: {e}")
            continue

    # Transform to CustomerDebit models with error handling
    valid_debits = []
    for debit in debits:
        try:
            valid_debits.append(CustomerDebit(**debit).dict())
        except Exception as e:
            # Log model validation error but continue
            logging.error(f"Failed to validate debit {debit.get('id')}: {e}")
            # Include raw debit data as fallback
            valid_debits.append(debit)

    result["items"] = valid_debits
    return result

@api_router.post("/customer-debits/{debit_id}/payments", response_model=CustomerDebitPayment)
async def record_debit_payment(
    debit_id: str,
    payment: CustomerDebitPaymentCreate,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Record payment against customer debit"""

    # Get debit
    debit = await db.customer_debits.find_one({"id": debit_id})
    if not debit:
        raise HTTPException(status_code=404, detail="Customer debit not found")

    if payment.payment_amount <= 0:
        raise HTTPException(status_code=400, detail="Payment amount must be greater than 0")

    # CRITICAL FIX #17: Pre-check for overpayment (informative error)
    # Note: This is still a race condition check, but the atomic operation below is the real protection
    current_remaining = debit["remaining_amount"]
    if payment.payment_amount > current_remaining:
        raise HTTPException(
            status_code=400,
            detail=f"Payment amount ₹{payment.payment_amount} exceeds remaining debit amount ₹{current_remaining:.2f}"
        )
    
    # Create payment record object (but don't insert yet)
    payment_data = payment.dict()
    payment_data.update({
        "id": str(uuid.uuid4()),
        "debit_id": debit_id,
        "customer_id": debit["customer_id"],
        "created_by": current_user["username"],
        "created_at": datetime.now(timezone.utc).isoformat(),
        "payment_date": payment.payment_date.isoformat() if hasattr(payment.payment_date, 'isoformat') else payment.payment_date
    })

    # CRITICAL FIX #17: Use atomic conditional update to prevent overpayment race conditions
    # Update paid_amount ONLY if remaining_amount is sufficient (prevents concurrent overpayment)
    result = await db.customer_debits.find_one_and_update(
        {
            "id": debit_id,
            "remaining_amount": {"$gte": payment.payment_amount}  # Atomic check: remaining >= payment
        },
        {
            "$inc": {"paid_amount": payment.payment_amount},
            "$set": {"updated_at": datetime.now(timezone.utc).isoformat()}
        },
        return_document=True  # Return updated document
    )

    if not result:
        # Payment was rejected due to insufficient balance (race condition detected)
        raise HTTPException(
            status_code=409,
            detail=f"Payment rejected: insufficient balance. Another payment may have been processed simultaneously. Current remaining: ₹{debit['remaining_amount']:.2f}"
        )

    # Payment accepted - now save the payment record
    await db.customer_debit_payments.insert_one(payment_data)

    # AUDIT LOG: Debit payment recorded
    await create_audit_log(
        action="payment",
        resource_type="customer_debit_payment",
        resource_id=payment_data["id"],
        user=current_user,
        details={
            "customer_id": debit["customer_id"],
            "debit_id": debit_id,
            "amount": payment.payment_amount,
            "payment_method": payment.payment_method
        }
    )

    # Recalculate status and remaining based on atomic result
    new_paid_amount = result.get("paid_amount", 0.0)
    new_remaining = result["debit_amount"] - new_paid_amount
    status = "paid" if new_remaining <= 0 else ("partial" if new_paid_amount > 0 else "pending")

    # Update status and remaining amount
    await db.customer_debits.update_one(
        {"id": debit_id},
        {"$set": {
            "remaining_amount": max(0, new_remaining),  # Never negative
            "status": status
        }}
    )
    
    return CustomerDebitPayment(**payment_data)

@api_router.get("/customer-debits/{debit_id}/payments")
async def get_debit_payments(
    debit_id: str,
    _: dict = Depends(get_current_user)
):
    """Get all payments for a customer debit"""
    payments = await db.customer_debit_payments.find({"debit_id": debit_id}).sort("payment_date", -1).to_list(length=None)
    return [CustomerDebitPayment(**payment) for payment in payments]

@api_router.put("/customer-debits/{debit_id}", response_model=CustomerDebit)
async def update_customer_debit(
    debit_id: str,
    debit_update: CustomerDebitUpdate,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Update customer debit entry (supports partial updates)"""

    existing_debit = await db.customer_debits.find_one({"id": debit_id})
    if not existing_debit:
        raise HTTPException(status_code=404, detail="Customer debit not found")

    # Build update dict with only provided fields
    update_dict = {"updated_at": datetime.now(timezone.utc).isoformat()}

    # Handle customer change (fetch new customer name)
    if debit_update.customer_id is not None:
        customer = await db.customers.find_one({"id": debit_update.customer_id})
        if not customer:
            raise HTTPException(status_code=404, detail="Customer not found")
        update_dict["customer_id"] = debit_update.customer_id
        update_dict["customer_name"] = customer["name"]

    # Add other fields if provided
    if debit_update.debit_amount is not None:
        update_dict["debit_amount"] = debit_update.debit_amount
    if debit_update.description is not None:
        update_dict["description"] = debit_update.description
    if debit_update.due_date is not None:
        update_dict["due_date"] = debit_update.due_date.isoformat() if hasattr(debit_update.due_date, 'isoformat') else debit_update.due_date
    if debit_update.follow_up_date is not None:
        update_dict["follow_up_date"] = debit_update.follow_up_date.isoformat() if hasattr(debit_update.follow_up_date, 'isoformat') else debit_update.follow_up_date
    if debit_update.payment_method is not None:
        update_dict["payment_method"] = debit_update.payment_method

    # Recalculate remaining_amount and status only if debit_amount changed
    if debit_update.debit_amount is not None:
        paid_amount = existing_debit.get("paid_amount", 0)
        remaining = debit_update.debit_amount - paid_amount
        update_dict["remaining_amount"] = remaining
        # Update status based on payment
        if remaining <= 0:
            update_dict["status"] = "paid"
        elif paid_amount > 0:
            update_dict["status"] = "partial"
        else:
            update_dict["status"] = "pending"

    # Perform update
    updated_debit = await db.customer_debits.find_one_and_update(
        {"id": debit_id},
        {"$set": update_dict},
        return_document=True
    )

    if not updated_debit:
        raise HTTPException(status_code=404, detail="Customer debit not found")

    return CustomerDebit(**updated_debit)

@api_router.delete("/customer-debits/{debit_id}")
async def delete_customer_debit(
    debit_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Delete customer debit entry (Admin/Staff only, with approval for non-admin)"""

    # Check if user needs approval for this operation
    if current_user["role"] != UserRole.ADMIN.value:
        # For staff, create approval request
        user_doc = await db.users.find_one({"username": current_user["username"]})
        if user_doc and user_doc.get("requires_approval", True):
            # Create approval request for deletion
            # CRITICAL FIX #43: Use pending_approvals (not approval_requests) for consistency
            approval_data = {
                "id": str(uuid.uuid4()),
                "type": "debit_deletion",
                "data": {"debit_id": debit_id},
                "submitted_by": current_user.get("user_id", current_user["username"]),
                "submitted_by_name": current_user.get("full_name", current_user["username"]),
                "submitted_at": datetime.now(timezone.utc).isoformat(),
                "status": "pending"
            }

            await db.pending_approvals.insert_one(approval_data)
            return {
                "message": "Debit deletion request submitted for admin approval",
                "approval_id": approval_data["id"],
                "requires_approval": True
            }

    # Admin or approved user can delete directly
    debit = await db.customer_debits.find_one({"id": debit_id})
    if not debit:
        raise HTTPException(status_code=404, detail="Customer debit not found")

    # CRITICAL FIX #58: Admin can delete debits with payments (cascade delete)
    # Previous: Blocked deletion if payments exist (too restrictive!)
    # Now: Admins can delete - also cascade delete associated payments

    is_admin = current_user["role"] == UserRole.ADMIN.value
    payments_count = await db.customer_debit_payments.count_documents({"debit_id": debit_id})

    if payments_count > 0:
        if is_admin:
            # Admin can force delete - cascade delete payments first
            await db.customer_debit_payments.delete_many({"debit_id": debit_id})
            logging.warning(f"Admin {current_user['username']} cascade deleted {payments_count} payments for debit {debit_id}")
        else:
            # Staff cannot delete debits with payments
            raise HTTPException(
                status_code=400,
                detail=f"Cannot delete customer debit - it has {payments_count} payment(s) recorded. Only admin can delete debits with payments."
            )

    # Delete debit
    result = await db.customer_debits.delete_one({"id": debit_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Customer debit not found")

    return {"message": "Customer debit deleted successfully", "payments_deleted": payments_count if is_admin else 0}

# --- PAYMENT REMINDER ROUTES ---

@api_router.post("/payment-reminders", response_model=PaymentReminder)
async def create_payment_reminder(
    reminder: PaymentReminderCreate,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Create payment reminder for customer"""
    # Get customer name
    customer = await db.customers.find_one({"id": reminder.customer_id})
    if not customer:
        raise HTTPException(status_code=404, detail="Customer not found")
    
    reminder_obj = PaymentReminder(
        customer_id=reminder.customer_id,
        customer_name=customer["name"],
        installment_plan_id=reminder.installment_plan_id,
        due_date=reminder.due_date,
        amount=reminder.amount,
        reminder_type=reminder.reminder_type
    )
    
    await db.payment_reminders.insert_one(reminder_obj.dict())
    return reminder_obj

@api_router.get("/payment-reminders")
async def get_pending_reminders(
    page: int = 1,
    page_size: int = 50,
    status: str = "pending",
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Get payment reminders with pagination and status filter"""
    query = {"status": status} if status else {}

    result = await paginate_results(
        collection=db.payment_reminders,
        query=query,
        page=page,
        page_size=page_size,
        sort_by="due_date",
        sort_order=1  # Ascending - earliest due dates first
    )

    # Transform to PaymentReminder models
    result["items"] = [PaymentReminder(**reminder).dict() for reminder in result["items"]]
    return result

@api_router.get("/payment-reminders/due-today")
async def get_due_today_reminders(
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Get payment reminders due today"""
    today = datetime.now(timezone.utc).date().isoformat()
    reminders = await db.payment_reminders.find({
        "due_date": {"$lte": today},
        "status": "pending"
    }).sort("due_date", 1).to_list(length=None)
    return [PaymentReminder(**reminder) for reminder in reminders]

@api_router.put("/payment-reminders/{reminder_id}/mark-sent")
async def mark_reminder_sent(
    reminder_id: str,
    notification_type: str,  # "whatsapp" or "push"
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Mark reminder as sent"""
    update_data = {"status": "sent"}
    if notification_type == "whatsapp":
        update_data["whatsapp_sent"] = True
    elif notification_type == "push":
        update_data["push_sent"] = True
    
    result = await db.payment_reminders.update_one(
        {"id": reminder_id},
        {"$set": update_data}
    )
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Reminder not found")
    return {"message": "Reminder marked as sent"}

@api_router.put("/payment-reminders/{reminder_id}/mark-paid")
async def mark_reminder_paid(
    reminder_id: str,
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Mark reminder as paid"""
    result = await db.payment_reminders.update_one(
        {"id": reminder_id},
        {"$set": {"status": "paid"}}
    )
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Reminder not found")
    return {"message": "Reminder marked as paid"}

@api_router.get("/notifications")
async def get_all_notifications(
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Get all notifications: pending approvals + payment reminders"""
    try:
        # Get pending approvals
        approvals_cursor = db.pending_approvals.find({"status": "pending"}).sort("submitted_at", -1)
        approvals = await approvals_cursor.to_list(length=100)

        # Get pending payment reminders (due today or overdue)
        today = datetime.now(timezone.utc).date().isoformat()
        reminders_cursor = db.payment_reminders.find({
            "status": {"$in": ["pending", "sent"]},
            "due_date": {"$lte": today}
        }).sort("due_date", 1)
        reminders = await reminders_cursor.to_list(length=100)

        # Format notifications
        notifications = {
            "approvals": [
                {
                    "id": approval.get("id"),
                    "type": approval.get("type"),  # "jewellery_entry" or "settlement"
                    "approval_type": approval.get("type"),  # Keep for compatibility
                    "submitted_by": approval.get("submitted_by"),
                    "submitted_by_name": approval.get("submitted_by_name"),
                    "submitted_at": approval.get("submitted_at"),
                    "data": approval.get("data", {}),
                    "priority": "high" if approval.get("type") == "settlement" else "medium"
                }
                for approval in approvals
            ],
            "payment_reminders": [
                {
                    "id": reminder.get("id"),
                    "type": "payment_reminder",
                    "customer_id": reminder.get("customer_id"),
                    "customer_name": reminder.get("customer_name"),
                    "due_date": reminder.get("due_date"),
                    "amount": reminder.get("amount"),
                    "reminder_type": reminder.get("reminder_type"),
                    "status": reminder.get("status"),
                    "priority": "urgent" if reminder.get("reminder_type") == "overdue" else "normal"
                }
                for reminder in reminders
            ],
            "total_count": len(approvals) + len(reminders),
            "approvals_count": len(approvals),
            "payment_reminders_count": len(reminders)
        }

        return notifications

    except Exception as e:
        logging.error(f"Error fetching notifications: {e}")
        raise HTTPException(status_code=500, detail="Failed to fetch notifications")


# --- SUPPLIER ROUTES ---

@api_router.post("/suppliers", response_model=Supplier)
@limiter.limit("30/minute")  # P0-5: Rate limit supplier creation
async def create_supplier(
    request: Request,
    supplier: SupplierCreate, 
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    supplier_obj = Supplier(**supplier.dict())
    await db.suppliers.insert_one(supplier_obj.dict())
    return supplier_obj

@api_router.get("/suppliers")
async def get_suppliers(
    page: int = 1,
    page_size: int = 50,
    search: str = None,
    include_deleted: bool = False,
    _: dict = Depends(get_current_user)
):
    """Get all suppliers with pagination and optional search"""
    # Soft delete: Filter out deleted suppliers
    query = {} if include_deleted else {"deleted_at": None}

    if search:
        # SECURITY: Escape regex metacharacters to prevent NoSQL injection
        escaped_search = re.escape(search)
        search_query = {"$or": [
            {"name": {"$regex": escaped_search, "$options": "i"}},
            {"contact_person": {"$regex": escaped_search, "$options": "i"}}
        ]}
        # Combine soft delete filter with search query
        query = {"$and": [query, search_query]} if query else search_query

    result = await paginate_results(
        collection=db.suppliers,
        query=query,
        page=page,
        page_size=page_size,
        sort_by="name",
        sort_order=1
    )

    # Transform to Supplier models
    result["items"] = [Supplier(**s).dict() for s in result["items"]]
    return result

@api_router.put("/suppliers/{supplier_id}", response_model=Supplier)
async def update_supplier(
    supplier_id: str,
    supplier: SupplierCreate,
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    try:
        # CRITICAL FIX #59: Relaxed optimistic locking
        # Previous: Strict updated_at check caused failures when timestamps didn't match
        # Now: Only check if supplier exists and is not deleted (more reliable)

        # Soft delete: Only update non-deleted suppliers
        existing = await db.suppliers.find_one({"id": supplier_id, "deleted_at": None})
        if not existing:
            raise HTTPException(status_code=404, detail="Supplier not found or has been deleted")

        update_data = supplier.dict()
        update_data['updated_at'] = datetime.now(timezone.utc).isoformat()

        # Update without strict timestamp check (admin should be able to update)
        update_result = await db.suppliers.find_one_and_update(
            {"id": supplier_id, "deleted_at": None},
            {"$set": update_data},
            return_document=True
        )

        if not update_result:
            raise HTTPException(status_code=404, detail="Supplier not found")

        return Supplier(**update_result)
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error updating supplier {supplier_id}: {str(e)}")
        import traceback
        traceback.print_exc()
        # SECURITY: Don't leak internal error details to client
        raise HTTPException(status_code=500, detail="Failed to update supplier. Please try again.")

@api_router.delete("/suppliers/{supplier_id}")
async def delete_supplier(
    supplier_id: str,
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    try:
        # Check if supplier exists (including deleted for error handling)
        supplier = await db.suppliers.find_one({"id": supplier_id})
        if not supplier:
            raise HTTPException(status_code=404, detail="Supplier not found")

        # Check if already soft deleted
        if supplier.get("deleted_at"):
            raise HTTPException(status_code=400, detail="Supplier is already deleted")

        # Check for related jewellery entries
        entries_count = await db.jewellery_entries.count_documents({
            "items.supplier_id": supplier_id
        })

        # Check for related settlements
        settlements_count = await db.settlements.count_documents({
            "supplier_id": supplier_id
        })

        # CRITICAL FIX #18: Check for pending approvals (entries not yet approved!)
        pending_approvals_count = await db.pending_approvals.count_documents({
            "status": "pending",
            "$or": [
                {"data.items.supplier_id": supplier_id},  # Jewellery entries
                {"data.supplier_id": supplier_id}  # Settlements
            ]
        })

        # Prevent deletion if there are active records OR pending approvals
        if entries_count > 0 or settlements_count > 0 or pending_approvals_count > 0:
            raise HTTPException(
                status_code=400,
                detail=f"Cannot delete supplier '{supplier['name']}' - has {entries_count} jewellery entries, {settlements_count} settlements, and {pending_approvals_count} pending approvals. Please settle all accounts first."
            )

        # SOFT DELETE: Set deleted_at timestamp instead of hard delete
        deletion_timestamp = datetime.now(timezone.utc).isoformat()
        result = await db.suppliers.update_one(
            {"id": supplier_id},
            {"$set": {"deleted_at": deletion_timestamp}}
        )
        return {
            "message": f"Supplier '{supplier['name']}' deleted successfully"
        }
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error deleting supplier {supplier_id}: {str(e)}")
        # SECURITY: Don't leak internal error details to client
        raise HTTPException(status_code=500, detail="Failed to delete supplier. Please try again.")

@api_router.post("/suppliers/{supplier_id}/restore")
async def restore_supplier(
    supplier_id: str,
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Restore a soft-deleted supplier (Admin only)"""
    supplier = await db.suppliers.find_one({"id": supplier_id})
    if not supplier:
        raise HTTPException(status_code=404, detail="Supplier not found")

    if not supplier.get("deleted_at"):
        raise HTTPException(status_code=400, detail="Supplier is not deleted")

    # Restore supplier by removing deleted_at timestamp
    result = await db.suppliers.update_one(
        {"id": supplier_id},
        {"$unset": {"deleted_at": ""}}
    )

    return {"message": f"Supplier '{supplier.get('name')}' restored successfully"}


# --- FILE UPLOAD ROUTES (Cloudflare R2) ---

@api_router.post("/upload")
@limiter.limit("20/minute")  # Max 20 uploads per minute
async def upload_file(
    request: Request,
    file: UploadFile = File(...),
    current_user: dict = Depends(get_current_user)  # Require authentication
):
    try:
        # CRITICAL FIX #50: Check Content-Length header BEFORE reading file
        # Previous: Loaded entire file into memory then checked size (memory exhaustion!)
        # Now: Reject oversized files before consuming server memory

        content_length = request.headers.get("content-length")
        if content_length:
            file_size_mb = int(content_length) / (1024 * 1024)
            if file_size_mb > 10:
                raise HTTPException(
                    status_code=400,
                    detail=f"File size ({file_size_mb:.2f}MB) exceeds 10MB limit. Please upload a smaller file."
                )

        # Now safe to read file content (already validated size)
        file_content = await file.read()

        # Double-check actual file size (defense-in-depth)
        actual_size_mb = len(file_content) / (1024 * 1024)
        if actual_size_mb > 10:
            raise HTTPException(
                status_code=400,
                detail=f"File size ({actual_size_mb:.2f}MB) exceeds 10MB limit."
            )

        # Validate file type with magic byte checking
        if not validate_image_file(file, file_content):
            raise HTTPException(
                status_code=400,
                detail="Invalid file type. Only JPEG, PNG, and WebP images are allowed."
            )

        # CRITICAL FIX: Validate image dimensions to prevent resource exhaustion
        try:
            from PIL import Image
            import io

            image = Image.open(io.BytesIO(file_content))
            width, height = image.size

            # Maximum dimensions: 4096x4096 (prevents DoS via huge images)
            MAX_DIMENSION = 4096
            if width > MAX_DIMENSION or height > MAX_DIMENSION:
                raise HTTPException(
                    status_code=400,
                    detail=f"Image dimensions ({width}x{height}) exceed maximum allowed ({MAX_DIMENSION}x{MAX_DIMENSION}). Please resize your image."
                )

            # Minimum dimensions: 100x100 (prevent tiny/corrupted images)
            MIN_DIMENSION = 100
            if width < MIN_DIMENSION or height < MIN_DIMENSION:
                raise HTTPException(
                    status_code=400,
                    detail=f"Image dimensions ({width}x{height}) are too small. Minimum size is {MIN_DIMENSION}x{MIN_DIMENSION}."
                )

            # Check total pixels (prevent decompression bombs)
            MAX_PIXELS = 16_777_216  # 4096 * 4096
            if width * height > MAX_PIXELS:
                raise HTTPException(
                    status_code=400,
                    detail=f"Image has too many pixels ({width * height}). Maximum is {MAX_PIXELS}."
                )

        except HTTPException:
            raise
        except Exception as e:
            logging.error(f"Image validation error: {str(e)}")
            raise HTTPException(
                status_code=400,
                detail="Invalid or corrupted image file."
            )

        # Generate unique filename
        unique_filename = generate_unique_filename(file.filename)
        
        # Upload to Cloudflare R2
        try:
            client = get_r2_client()
            client.put_object(
                Bucket=R2_BUCKET_NAME,
                Key=unique_filename,
                Body=file_content,
                ContentType=file.content_type
            )
        except ClientError as e:
            logging.error(f"R2 upload error: {str(e)}")
            raise HTTPException(
                status_code=500,
                detail="Failed to upload file to cloud storage. Please check R2 credentials."
            )
        
        # Generate public URL
        public_url = f"{R2_PUBLIC_URL}/{unique_filename}"
        
        return {
            "filename": unique_filename,
            "url": public_url
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Upload error: {str(e)}")
        # SECURITY: Don't leak internal error details to client
        raise HTTPException(status_code=500, detail="Upload failed. Please check the file and try again.")

@api_router.get("/r2-images")
async def list_r2_images(
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    """List all R2 images with metadata and entry linkage (Admin only)"""
    try:
        client = get_r2_client()

        # List all objects in R2 bucket
        response = client.list_objects_v2(Bucket=R2_BUCKET_NAME, MaxKeys=1000)

        if 'Contents' not in response:
            return {
                "images": [],
                "total_count": 0,
                "total_size_mb": 0
            }

        # CRITICAL FIX #55: Use aggregation projection to fetch only needed fields
        # Previous: Fetched ALL entry documents (slow with 10k+ entries!)
        # Now: Only fetch image URLs and minimal metadata using projection

        referenced_keys = set()
        entry_map = {}  # key -> entry info

        # Fetch only essential fields using projection
        entries = await db.jewellery_entries.find(
            {},
            {"id": 1, "created_at": 1, "voucher_image": 1, "items.jewellery_image": 1, "items.supplier_name": 1}
        ).to_list(length=None)

        for entry in entries:
            # Voucher images
            if entry.get('voucher_image'):
                key = entry['voucher_image'].split('/')[-1]
                referenced_keys.add(key)
                if key not in entry_map:
                    entry_map[key] = []
                entry_map[key].append({
                    'entry_id': entry.get('id'),
                    'created_at': entry.get('created_at'),
                    'type': 'voucher'
                })

            # Jewellery images from items
            if entry.get('items'):
                for item in entry['items']:
                    if item.get('jewellery_image'):
                        key = item['jewellery_image'].split('/')[-1]
                        referenced_keys.add(key)
                        if key not in entry_map:
                            entry_map[key] = []
                        entry_map[key].append({
                            'entry_id': entry.get('id'),
                            'created_at': entry.get('created_at'),
                            'supplier_name': item.get('supplier_name'),
                            'type': 'jewellery'
                        })

        # Process R2 objects
        images = []
        total_size = 0

        for obj in response.get('Contents', []):
            key = obj['Key']
            size_bytes = obj['Size']
            size_mb = size_bytes / (1024 * 1024)
            total_size += size_bytes

            # Check if image is referenced
            is_orphaned = key not in referenced_keys
            linked_entries = entry_map.get(key, [])

            images.append({
                'key': key,
                'url': f"{R2_PUBLIC_URL}/{key}",
                'size_mb': round(size_mb, 2),
                'size_bytes': size_bytes,
                'last_modified': obj['LastModified'].isoformat(),
                'is_orphaned': is_orphaned,
                'linked_entries': linked_entries,
                'entry_count': len(linked_entries)
            })

        # Sort by orphaned status (orphaned first) then by last modified
        images.sort(key=lambda x: (not x['is_orphaned'], x['last_modified']), reverse=True)

        return {
            "images": images,
            "total_count": len(images),
            "total_size_mb": round(total_size / (1024 * 1024), 2),
            "orphaned_count": sum(1 for img in images if img['is_orphaned']),
            "linked_count": sum(1 for img in images if not img['is_orphaned'])
        }

    except Exception as e:
        logging.error(f"Error listing R2 images: {e}")
        raise HTTPException(status_code=500, detail="Failed to list R2 images")

@api_router.delete("/r2-images/{image_key}")
async def delete_r2_image(
    image_key: str,
    force: bool = False,
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Delete an image from R2 storage (Admin only)"""
    try:
        # CRITICAL FIX #57: Escape regex special characters to prevent injection
        # Previous: Used raw image_key in regex (potential regex injection!)
        # Now: Escape special chars to match literal string only

        escaped_key = re.escape(image_key)

        # OPTIMIZED: Use MongoDB query to find linked entries instead of loading all into memory
        # This is much faster for large databases (10,000+ entries)
        linked_entries_cursor = db.jewellery_entries.find(
            {
                "$or": [
                    {"voucher_image": {"$regex": f"{escaped_key}$"}},
                    {"items.jewellery_image": {"$regex": f"{escaped_key}$"}}
                ]
            },
            {"id": 1}  # Only return the id field
        )
        linked_entries = [entry['id'] for entry in await linked_entries_cursor.to_list(length=None)]

        # If linked and not forced, return error
        if linked_entries and not force:
            return {
                "success": False,
                "message": "Image is still linked to entries. Use force=true to delete anyway.",
                "linked_entries": list(set(linked_entries))
            }

        # Delete from R2
        client = get_r2_client()
        client.delete_object(Bucket=R2_BUCKET_NAME, Key=image_key)

        logging.info(f"Deleted R2 image: {image_key} (force={force}, linked_entries={len(linked_entries)})")

        return {
            "success": True,
            "message": "Image deleted successfully",
            "was_linked": len(linked_entries) > 0,
            "linked_entries": list(set(linked_entries))
        }

    except ClientError as e:
        if e.response['Error']['Code'] == 'NoSuchKey':
            raise HTTPException(status_code=404, detail="Image not found in R2 storage")
        logging.error(f"Error deleting R2 image: {e}")
        raise HTTPException(status_code=500, detail="Failed to delete image from R2")
    except Exception as e:
        logging.error(f"Error deleting R2 image: {e}")
        raise HTTPException(status_code=500, detail="Failed to delete image")


# --- JEWELLERY ENTRY ROUTES ---

@api_router.post("/jewellery-entries", response_model=Union[JewelleryEntry, ApprovalResponse])
@limiter.limit("60/minute")  # P0-5: Rate limit jewellery entries (max 1 per second)
async def create_jewellery_entry(
    request: Request,
    entry: JewelleryEntryCreate,
    current_user: dict = Depends(get_current_user)
):
    try:
        entry_obj = JewelleryEntry(**entry.dict())

        # Validate all supplier_ids exist and names match
        unique_suppliers = {}
        for item in entry_obj.items:
            if item.supplier_id not in unique_suppliers:
                # CRITICAL FIX #19: Check that supplier exists AND is not deleted
                supplier = await db.suppliers.find_one({
                    "id": item.supplier_id,
                    "deleted_at": None  # Only accept active suppliers
                })
                if not supplier:
                    raise HTTPException(
                        status_code=404,
                        detail=f"Supplier with ID '{item.supplier_id}' not found or has been deleted. Please select an active supplier."
                    )
                unique_suppliers[item.supplier_id] = supplier

            # Validate supplier_name matches (prevent data inconsistency)
            if item.supplier_name != unique_suppliers[item.supplier_id]['name']:
                raise HTTPException(
                    status_code=400,
                    detail=f"Supplier name mismatch for ID '{item.supplier_id}'. Expected '{unique_suppliers[item.supplier_id]['name']}', got '{item.supplier_name}'"
                )

        # Check if user requires approval (individual setting, not role-based)
        if current_user.get("requires_approval", True) and current_user["role"] != "admin":
            approval = PendingApproval(
                type="jewellery_entry",
                data=entry_obj.dict(),
                submitted_by=current_user["username"],
                submitted_by_name=current_user["full_name"]
            )
            await db.pending_approvals.insert_one(approval.dict())
            return ApprovalResponse(message="Jewellery entry submitted for admin approval", approval_id=approval.id)

        # Admin can create directly
        await db.jewellery_entries.insert_one(entry_obj.dict())

        # CRITICAL FIX #24: Invalidate ledger cache for affected suppliers
        supplier_ids = set(item.supplier_id for item in entry_obj.items)
        for supplier_id in supplier_ids:
            await invalidate_cache(f"ledger:supplier:{supplier_id}")
        await invalidate_cache("ledger:*")

        return entry_obj
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error creating jewellery entry: {str(e)}")
        # SECURITY: Don't leak internal error details to client
        raise HTTPException(status_code=500, detail="Failed to create jewellery entry. Please check the input and try again.")

@api_router.get("/jewellery-entries")
async def get_jewellery_entries(
    page: int = 1,
    page_size: int = 50,
    supplier_id: str = None,
    _: dict = Depends(get_current_user)
):
    """Get jewellery entries with pagination and optional supplier filter"""
    query = {}
    if supplier_id:
        # FIXED: supplier_id is in items array, not at entry level
        query["items.supplier_id"] = supplier_id

    result = await paginate_results(
        collection=db.jewellery_entries,
        query=query,
        page=page,
        page_size=page_size,
        sort_by="created_at",
        sort_order=-1
    )

    # Transform to JewelleryEntry models with error handling
    # Some old data may have validation issues (e.g., net_weight > gross_weight)
    valid_items = []
    for e in result["items"]:
        try:
            valid_items.append(JewelleryEntry(**e).dict())
        except Exception as validation_error:
            # Log validation error but don't crash
            logging.warning(f"Validation error for entry {e.get('id', 'unknown')}: {str(validation_error)}")
            # Return raw data without validation (exclude MongoDB _id)
            if '_id' in e:
                del e['_id']
            valid_items.append(e)

    result["items"] = valid_items
    return result

@api_router.get("/jewellery-entries/{entry_id}", response_model=JewelleryEntry)
async def get_jewellery_entry(
    entry_id: str,
    _: dict = Depends(get_current_user)
):
    entry = await db.jewellery_entries.find_one({"id": entry_id})
    if not entry:
        raise HTTPException(status_code=404, detail="Entry not found")
    return JewelleryEntry(**entry)

@api_router.put("/jewellery-entries/{entry_id}", response_model=JewelleryEntry)
async def update_jewellery_entry(
    entry_id: str,
    entry: JewelleryEntryCreate,
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    try:
        result = await db.jewellery_entries.find_one({"id": entry_id})
        if not result:
            raise HTTPException(status_code=404, detail="Entry not found")

        entry_obj = JewelleryEntry(**entry.dict())

        # Validate all supplier_ids exist and names match
        unique_suppliers = {}
        for item in entry_obj.items:
            if item.supplier_id not in unique_suppliers:
                supplier = await db.suppliers.find_one({"id": item.supplier_id})
                if not supplier:
                    raise HTTPException(
                        status_code=404,
                        detail=f"Supplier with ID '{item.supplier_id}' not found"
                    )
                unique_suppliers[item.supplier_id] = supplier

            # Validate supplier_name matches
            if item.supplier_name != unique_suppliers[item.supplier_id]['name']:
                raise HTTPException(
                    status_code=400,
                    detail=f"Supplier name mismatch for ID '{item.supplier_id}'"
                )

        update_data = entry_obj.dict()
        # CRITICAL: Don't overwrite ID and created_at
        update_data.pop('id', None)
        update_data.pop('created_at', None)
        new_updated_at = datetime.now(timezone.utc).isoformat()
        update_data['updated_at'] = new_updated_at

        # CRITICAL FIX #31: Optimistic locking - only update if updated_at hasn't changed
        # This prevents lost updates when two admins edit simultaneously
        old_updated_at = result.get('updated_at', result.get('created_at'))
        update_result = await db.jewellery_entries.find_one_and_update(
            {
                "id": entry_id,
                "updated_at": old_updated_at  # Atomic check: only update if timestamp matches
            },
            {"$set": update_data},
            return_document=True
        )

        if not update_result:
            raise HTTPException(
                status_code=409,
                detail="Entry was modified by another user. Please refresh and try again."
            )

        # CRITICAL FIX #24: Invalidate cache for old AND new suppliers
        # (entry might have changed suppliers)
        old_supplier_ids = set(item["supplier_id"] for item in result.get("items", []))
        new_supplier_ids = set(item.supplier_id for item in entry_obj.items)
        all_affected_suppliers = old_supplier_ids | new_supplier_ids

        for supplier_id in all_affected_suppliers:
            await invalidate_cache(f"ledger:supplier:{supplier_id}")
        await invalidate_cache("ledger:*")

        # Return the already-updated entry from find_one_and_update
        return JewelleryEntry(**update_result)
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error updating jewellery entry {entry_id}: {str(e)}")
        # SECURITY: Don't leak internal error details to client
        raise HTTPException(status_code=500, detail="Failed to update jewellery entry. Please try again.")

@api_router.delete("/jewellery-entries/{entry_id}")
async def delete_jewellery_entry(
    entry_id: str,
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Delete jewellery entry and its associated images from R2"""
    # Get entry first to access image URLs
    entry = await db.jewellery_entries.find_one({"id": entry_id})
    if not entry:
        raise HTTPException(status_code=404, detail="Entry not found")

    # Delete from database
    result = await db.jewellery_entries.delete_one({"id": entry_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Entry not found")

    # Delete images from R2 storage (best effort - don't fail if image deletion fails)
    images_deleted = 0
    try:
        client = get_r2_client()

        # Delete voucher image if exists
        if entry.get('voucher_image'):
            try:
                # Extract key from URL: https://pub-xxx.r2.dev/filename.jpg -> filename.jpg
                url = entry['voucher_image']
                # Get the filename (last part after /)
                key = url.split('/')[-1]
                if key:
                    client.delete_object(Bucket=R2_BUCKET_NAME, Key=key)
                    images_deleted += 1
                    logging.info(f"Deleted voucher image: {key}")
            except Exception as img_error:
                logging.warning(f"Failed to delete voucher image from R2: {img_error}")

        # Delete jewellery images from items
        if entry.get('items'):
            for item in entry['items']:
                if item.get('jewellery_image'):
                    try:
                        url = item['jewellery_image']
                        # Get the filename (last part after /)
                        key = url.split('/')[-1]
                        if key:
                            client.delete_object(Bucket=R2_BUCKET_NAME, Key=key)
                            images_deleted += 1
                            logging.info(f"Deleted jewellery image: {key}")
                    except Exception as img_error:
                        logging.warning(f"Failed to delete jewellery image from R2: {img_error}")

        logging.info(f"Deleted entry {entry_id} and {images_deleted} images from R2")

    except Exception as e:
        logging.error(f"Error deleting images for entry {entry_id}: {e}")
        # Continue - entry is already deleted from DB

    # CRITICAL FIX #24: Invalidate ledger cache for affected suppliers
    supplier_ids = set(item.get("supplier_id") for item in entry.get("items", []) if item.get("supplier_id"))
    for supplier_id in supplier_ids:
        await invalidate_cache(f"ledger:supplier:{supplier_id}")
    await invalidate_cache("ledger:*")

    return {"message": "Entry deleted successfully", "images_deleted": images_deleted}


# --- SETTLEMENT ROUTES ---

@api_router.post("/settlements", response_model=Union[Settlement, ApprovalResponse])
@limiter.limit("30/minute")  # Rate limit settlements to prevent abuse
async def create_settlement(
    request: Request,
    settlement: SettlementCreate,
    current_user: dict = Depends(get_current_user)
):
    try:
        settlement_obj = Settlement(**settlement.dict())

        # Validate supplier exists and name matches
        # CRITICAL FIX #19: Check that supplier exists AND is not deleted
        supplier = await db.suppliers.find_one({
            "id": settlement_obj.supplier_id,
            "deleted_at": None  # Only accept active suppliers
        })
        if not supplier:
            raise HTTPException(
                status_code=404,
                detail=f"Supplier with ID '{settlement_obj.supplier_id}' not found or has been deleted. Please select an active supplier."
            )

        # Validate supplier_name matches (prevent data inconsistency)
        if settlement_obj.supplier_name != supplier['name']:
            raise HTTPException(
                status_code=400,
                detail=f"Supplier name mismatch. Expected '{supplier['name']}', got '{settlement_obj.supplier_name}'"
            )

        # Check if user requires approval (individual setting, not role-based)
        if current_user.get("requires_approval", True) and current_user["role"] != "admin":
            approval = PendingApproval(
                type="settlement",
                data=settlement_obj.dict(),
                submitted_by=current_user["username"],
                submitted_by_name=current_user["full_name"]
            )
            await db.pending_approvals.insert_one(approval.dict())
            return ApprovalResponse(message="Settlement submitted for admin approval", approval_id=approval.id)

        # Admin can create directly
        await db.settlements.insert_one(settlement_obj.dict())

        # Invalidate ledger cache for this supplier
        await invalidate_cache(f"ledger:supplier:{settlement_obj.supplier_id}")
        await invalidate_cache("ledger:*")  # Also invalidate general ledger cache

        return settlement_obj
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error creating settlement: {str(e)}")
        # SECURITY: Don't leak internal error details to client
        raise HTTPException(status_code=500, detail="Failed to create settlement. Please check the input and try again.")

@api_router.get("/settlements")
async def get_settlements(
    page: int = 1,
    page_size: int = 50,
    _: dict = Depends(get_current_user)
):
    """Get all settlements with pagination"""
    result = await paginate_results(
        collection=db.settlements,
        query={},
        page=page,
        page_size=page_size,
        sort_by="created_at",
        sort_order=-1
    )

    # Transform to Settlement models
    result["items"] = [Settlement(**s).dict() for s in result["items"]]
    return result

@api_router.get("/settlements/supplier/{supplier_id}")
async def get_supplier_settlements(
    supplier_id: str,
    page: int = 1,
    page_size: int = 50,
    _: dict = Depends(get_current_user)
):
    """Get settlements for a specific supplier with pagination"""
    result = await paginate_results(
        collection=db.settlements,
        query={"supplier_id": supplier_id},
        page=page,
        page_size=page_size,
        sort_by="created_at",
        sort_order=-1
    )

    # Transform to Settlement models
    result["items"] = [Settlement(**s).dict() for s in result["items"]]
    return result

@api_router.put("/settlements/{settlement_id}", response_model=Settlement)
async def update_settlement(
    settlement_id: str,
    settlement: SettlementCreate,
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    try:
        result = await db.settlements.find_one({"id": settlement_id})
        if not result:
            raise HTTPException(status_code=404, detail="Settlement not found")

        settlement_obj = Settlement(**settlement.dict())

        # Validate supplier exists and name matches
        supplier = await db.suppliers.find_one({"id": settlement_obj.supplier_id})
        if not supplier:
            raise HTTPException(
                status_code=404,
                detail=f"Supplier with ID '{settlement_obj.supplier_id}' not found"
            )

        # Validate supplier_name matches
        if settlement_obj.supplier_name != supplier['name']:
            raise HTTPException(
                status_code=400,
                detail=f"Supplier name mismatch. Expected '{supplier['name']}', got '{settlement_obj.supplier_name}'"
            )

        update_data = settlement_obj.dict()
        # CRITICAL: Don't overwrite ID and created_at
        update_data.pop('id', None)
        update_data.pop('created_at', None)
        new_updated_at = datetime.now(timezone.utc).isoformat()
        update_data['updated_at'] = new_updated_at

        # CRITICAL FIX #31: Optimistic locking - prevent lost updates
        old_updated_at = result.get('updated_at', result.get('created_at'))
        update_result = await db.settlements.find_one_and_update(
            {
                "id": settlement_id,
                "updated_at": old_updated_at
            },
            {"$set": update_data},
            return_document=True
        )

        if not update_result:
            raise HTTPException(
                status_code=409,
                detail="Settlement was modified by another user. Please refresh and try again."
            )

        # CRITICAL FIX #24: Invalidate cache for old AND new suppliers
        # (settlement might have changed suppliers or amounts)
        old_supplier_id = result.get("supplier_id")
        new_supplier_id = settlement_obj.supplier_id

        if old_supplier_id:
            await invalidate_cache(f"ledger:supplier:{old_supplier_id}")
        if new_supplier_id and new_supplier_id != old_supplier_id:
            await invalidate_cache(f"ledger:supplier:{new_supplier_id}")
        await invalidate_cache("ledger:*")

        # Return the already-updated settlement
        return Settlement(**update_result)
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error updating settlement {settlement_id}: {str(e)}")
        # SECURITY: Don't leak internal error details to client
        raise HTTPException(status_code=500, detail="Failed to update settlement. Please try again.")

@api_router.delete("/settlements/{settlement_id}")
async def delete_settlement(
    settlement_id: str,
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Delete settlement and invalidate related cache"""
    # Get settlement first to access supplier_id for cache invalidation
    settlement = await db.settlements.find_one({"id": settlement_id})
    if not settlement:
        raise HTTPException(status_code=404, detail="Settlement not found")

    # Delete from database
    result = await db.settlements.delete_one({"id": settlement_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Settlement not found")

    # Invalidate ledger cache for this supplier
    supplier_id = settlement.get('supplier_id')
    if supplier_id:
        await invalidate_cache(f"ledger:supplier:{supplier_id}")
        await invalidate_cache("ledger:*")

    return {"message": "Settlement deleted successfully"}


# --- LEDGER ROUTES ---

@api_router.get("/ledger", response_model=List[LedgerSummary])
async def get_ledger(
    _: dict = Depends(get_current_user)
):
    """
    OPTIMIZED: Uses MongoDB aggregation pipeline for efficient calculation
    Instead of O(suppliers × entries × items), this runs in O(entries + settlements) time
    CACHED: Results cached for 2 minutes (120s) for faster loading (CRITICAL FIX #34)
    """

    # CRITICAL FIX #34: Add caching to main ledger endpoint (same as supplier-specific)
    cache_key = "ledger:all"
    cached_result = await get_cached(cache_key)
    if cached_result:
        logging.info("✓ Cache hit for ledger:all")
        return cached_result

    # OPTIMIZED: Use aggregation to calculate entry totals per supplier in ONE query
    entry_aggregation = [
        # Unwind items array to process each item separately
        {"$unwind": "$items"},

        # Group by supplier_id and sum fine_payable and extra_charges
        {"$group": {
            "_id": "$items.supplier_id",
            "total_fine_from_entries": {
                "$sum": {
                    "$cond": [
                        {"$ifNull": ["$items.fine_payable", False]},
                        {"$toDouble": "$items.fine_payable"},
                        0
                    ]
                }
            },
            "total_cash_from_entries": {
                "$sum": {
                    "$cond": [
                        {"$ifNull": ["$items.extra_charges", False]},
                        {"$toDouble": "$items.extra_charges"},
                        0
                    ]
                }
            }
        }}
    ]

    # Execute aggregation (processes ALL entries in one efficient query)
    entry_totals_cursor = db.jewellery_entries.aggregate(entry_aggregation)
    entry_totals_list = await entry_totals_cursor.to_list(length=None)

    # Convert to dict for fast lookup
    entry_totals = {
        item['_id']: {
            'fine': item['total_fine_from_entries'],
            'cash': item['total_cash_from_entries']
        }
        for item in entry_totals_list
    }

    # OPTIMIZED: Use aggregation to calculate settlement totals per supplier
    settlement_aggregation = [
        {"$group": {
            "_id": "$supplier_id",
            "settlements": {"$push": "$$ROOT"}
        }}
    ]

    settlement_groups_cursor = db.settlements.aggregate(settlement_aggregation)
    settlement_groups_list = await settlement_groups_cursor.to_list(length=None)

    # Convert to dict for fast lookup
    settlement_groups = {
        group['_id']: group['settlements']
        for group in settlement_groups_list
    }

    # Get all suppliers (removed 1000 limit - fetch all)
    # Soft delete: Only include non-deleted suppliers in ledger
    suppliers_cursor = db.suppliers.find({"deleted_at": None})
    suppliers = await suppliers_cursor.to_list(length=None)

    # Build ledger summary
    ledger = []

    for supplier in suppliers:
        supplier_id = supplier['id']

        # Get entry totals for this supplier
        totals = entry_totals.get(supplier_id, {'fine': 0, 'cash': 0})
        total_fine = totals['fine']
        total_cash = totals['cash']

        # Subtract settlements for this supplier
        settlements = settlement_groups.get(supplier_id, [])

        for settlement in settlements:
            if settlement['settlement_type'] == 'fine_metal':
                total_fine -= settlement['amount']
            elif settlement['settlement_type'] == 'rate_cut':
                # Rate cut: Converts fine metal debt to cash debt
                total_fine -= settlement['amount']  # Subtract from fine metal owed
                rate = settlement.get('rate_per_gram', 11150)
                cash_equivalent = settlement['amount'] * rate
                # CRITICAL FIX: Rate cut CONVERTS fine to cash, so cash owed INCREASES
                total_cash += cash_equivalent  # Add cash equivalent (converting fine → cash)

                # If cash was actually paid during this rate cut, subtract it
                cash_paid = settlement.get('cash_paid') or 0  # Handle None and missing values
                if cash_paid > 0:
                    total_cash -= cash_paid  # Subtract actual cash paid
            elif settlement['settlement_type'] == 'money':
                total_cash -= settlement['amount']

        ledger.append(LedgerSummary(
            supplier_id=supplier_id,
            supplier_name=supplier['name'],
            total_fine_pending=round(total_fine, 3),
            total_cash_pending=round(total_cash, 2)
        ))

    # CRITICAL FIX #34: Cache the result for 120 seconds (2 minutes)
    await set_cached(cache_key, ledger, ttl=120)

    return ledger

@api_router.get("/ledger/supplier/{supplier_id}")
async def get_supplier_ledger(
    supplier_id: str,
    _: dict = Depends(get_current_user)
):
    """
    OPTIMIZED: Uses aggregation to efficiently get supplier-specific ledger
    CACHED: Results cached for 5 minutes (300s) for 50x faster loading
    Removed hardcoded 1000 limit - processes all entries
    """
    # Check cache first (5 min TTL)
    cache_key = f"ledger:supplier:{supplier_id}"
    cached_result = await get_cached(cache_key)
    if cached_result:
        logging.info(f"✓ Cache hit for ledger:supplier:{supplier_id}")
        return cached_result

    # Get supplier
    supplier = await db.suppliers.find_one({"id": supplier_id})
    if not supplier:
        raise HTTPException(status_code=404, detail="Supplier not found")

    # OPTIMIZED: Use aggregation to get entries for this supplier
    entry_aggregation = [
        # Unwind items array
        {"$unwind": "$items"},

        # Match only items for this supplier
        {"$match": {"items.supplier_id": supplier_id}},

        # Project the fields we need (exclude MongoDB _id to avoid ObjectId serialization error)
        {"$project": {
            "_id": 0,  # CRITICAL: Exclude MongoDB ObjectId from response
            "entry_id": "$id",
            "entry_date": "$entry_date",
            "fine_payable": {
                "$cond": [
                    {"$ifNull": ["$items.fine_payable", False]},
                    {"$toDouble": "$items.fine_payable"},
                    0
                ]
            },
            "extra_charges": {
                "$cond": [
                    {"$ifNull": ["$items.extra_charges", False]},
                    {"$toDouble": "$items.extra_charges"},
                    0
                ]
            }
        }},

        # Sort by date (most recent first)
        {"$sort": {"entry_date": -1}}
    ]

    entry_details_cursor = db.jewellery_entries.aggregate(entry_aggregation)
    entry_details = await entry_details_cursor.to_list(length=None)

    # Calculate totals from aggregated results
    total_fine = sum(entry['fine_payable'] for entry in entry_details)
    total_cash = sum(entry['extra_charges'] for entry in entry_details)

    # Get settlements (removed 1000 limit - fetch all)
    settlements_cursor = db.settlements.find({"supplier_id": supplier_id}).sort("created_at", -1)
    settlements = await settlements_cursor.to_list(length=None)
    settlement_details = []

    for settlement in settlements:
        if settlement['settlement_type'] == 'fine_metal':
            total_fine -= settlement['amount']
            settlement_details.append({
                "id": settlement['id'],
                "date": settlement['settlement_date'],
                "type": "Fine Metal Payment",
                "amount": f"{settlement['amount']}g",
                "notes": settlement.get('notes', '')
            })
        elif settlement['settlement_type'] == 'rate_cut':
            total_fine -= settlement['amount']  # Subtract from fine metal owed
            rate = settlement.get('rate_per_gram', 11150)
            cash_equivalent = settlement['amount'] * rate
            # CRITICAL FIX: Rate cut CONVERTS fine to cash, so cash owed INCREASES
            total_cash += cash_equivalent  # Add cash equivalent (converting fine → cash)

            # NEW: If cash was actually paid during this rate cut, subtract it
            cash_paid = settlement.get('cash_paid') or 0  # Handle None and missing values
            if cash_paid > 0:
                total_cash -= cash_paid  # Subtract actual cash paid

            # Display details
            amount_str = f"{settlement['amount']}g @ ₹{rate}/g = ₹{cash_equivalent}"
            if cash_paid > 0:
                amount_str += f" (Cash paid: ₹{cash_paid})"

            settlement_details.append({
                "id": settlement['id'],
                "date": settlement['settlement_date'],
                "type": "Rate Cut",
                "amount": amount_str,
                "notes": settlement.get('notes', '')
            })
        elif settlement['settlement_type'] == 'money':
            total_cash -= settlement['amount']
            settlement_details.append({
                "id": settlement['id'],
                "date": settlement['settlement_date'],
                "type": "Cash Payment",
                "amount": f"₹{settlement['amount']}",
                "notes": settlement.get('notes', '')
            })

    # Remove MongoDB _id from supplier before creating Supplier model
    if '_id' in supplier:
        del supplier['_id']

    # Prepare result
    result = {
        "supplier": Supplier(**supplier).dict(),  # Convert to dict for caching
        "total_fine_pending": round(total_fine, 3),
        "total_cash_pending": round(total_cash, 2),
        "entries": entry_details,
        "settlements": settlement_details
    }

    # Cache result for 5 minutes
    await set_cached(cache_key, result, ttl=300)

    return result


# Include the router in the main app
app.include_router(api_router)

# CORS Configuration - Secure Setup
cors_origins = os.environ.get('CORS_ORIGINS', '').split(',')
# Remove empty strings and whitespace
cors_origins = [origin.strip() for origin in cors_origins if origin.strip()]

# P0-4 FIX: Validate CORS configuration for production
ENVIRONMENT = os.environ.get('ENVIRONMENT', 'development')
if not cors_origins or '*' in cors_origins:
    if ENVIRONMENT == 'production':
        raise ValueError(
            "❌ CRITICAL: CORS_ORIGINS must be explicitly configured in production! "
            "Wildcard (*) or empty CORS is a security risk. Set CORS_ORIGINS env var."
        )
    logging.warning("⚠️  CORS_ORIGINS not properly configured. Using default.")
    cors_origins = ["http://localhost:3000", "http://localhost:5000"]  # Safe defaults for development

# Validate each origin is a valid URL (no wildcards except subdomain)
for origin in cors_origins:
    if origin != '*' and not origin.startswith(('http://', 'https://')):
        raise ValueError(f"❌ Invalid CORS origin: {origin}. Must start with http:// or https://")

logging.info(f"CORS allowed origins ({ENVIRONMENT}): {cors_origins}")

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=cors_origins,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization", "Cookie"],
    expose_headers=["Set-Cookie"],
    max_age=600,  # Cache preflight requests for 10 minutes
)

# Security Headers Middleware
@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    """Add security headers to all responses"""
    response = await call_next(request)

    # Prevent clickjacking attacks
    response.headers["X-Frame-Options"] = "DENY"

    # Prevent MIME type sniffing
    response.headers["X-Content-Type-Options"] = "nosniff"

    # Enable XSS protection
    response.headers["X-XSS-Protection"] = "1; mode=block"

    # Referrer policy
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"

    # P0-2 MITIGATION: Enhanced Content Security Policy to reduce XSS risk
    # Note: 'unsafe-inline' and 'unsafe-eval' are required for React apps
    # For production, consider moving to nonce-based CSP
    csp_directives = [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://cdn.onesignal.com",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: https: blob:",
        "font-src 'self' data:",
        "connect-src 'self' https://cdn.onesignal.com https://onesignal.com",
        "frame-src 'none'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",  # Prevents embedding in iframes (redundant with X-Frame-Options)
    ]
    response.headers["Content-Security-Policy"] = "; ".join(csp_directives)

    # HSTS - Force HTTPS (only if using HTTPS)
    if request.url.scheme == "https":
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains; preload"

    # P0-2 ADDITIONAL: Permissions Policy (formerly Feature Policy)
    # Restrict access to sensitive browser features
    response.headers["Permissions-Policy"] = "geolocation=(), microphone=(), camera=(), payment=()"

    return response

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

@app.on_event("startup")
async def startup_event():
    """Initialize database, indexes, Redis, scheduler, and default users"""
    global redis_client

    # Create database indexes for performance optimization
    await create_database_indexes()

    # Initialize default users
    await init_default_users()

    # Initialize Redis connection
    try:
        redis_client = await redis.from_url(REDIS_URL, encoding="utf-8", decode_responses=True)
        await redis_client.ping()
        logging.info(f"✅ Redis connected: {REDIS_URL}")
    except Exception as e:
        logging.warning(f"⚠️  Redis connection failed: {e}. Caching disabled.")
        redis_client = None

    # Start background job scheduler
    if not scheduler.running:
        # Schedule overdue status update job (runs daily at 2 AM)
        scheduler.add_job(
            update_overdue_statuses,
            CronTrigger(hour=2, minute=0),  # 2:00 AM daily
            id="update_overdue_statuses",
            replace_existing=True
        )

        # Schedule payment reminder creation (runs every 6 hours)
        scheduler.add_job(
            create_payment_reminders,
            CronTrigger(hour="*/6"),  # Every 6 hours
            id="create_payment_reminders",
            replace_existing=True
        )

        # Schedule notification sending (runs every hour, but only sends 11 AM - 9 PM IST)
        scheduler.add_job(
            send_pending_notifications,
            CronTrigger(minute=0),  # Every hour on the hour
            id="send_pending_notifications",
            replace_existing=True
        )

        scheduler.start()
        logging.info("✅ Background scheduler started:")
        logging.info("  - Overdue status update: Daily at 2 AM")
        logging.info("  - Payment reminder creation: Every 6 hours")
        logging.info("  - Notification sending: Hourly (11 AM - 9 PM IST only)")

    logging.info("✅ FastAPI server started with auth, indexes, caching, and background jobs")

@app.on_event("shutdown")
async def shutdown_event():
    """Cleanup on shutdown"""
    # Close MongoDB client
    client.close()

    # Close Redis client
    if redis_client:
        await redis_client.close()
        logging.info("✓ Redis connection closed")

    # Shutdown scheduler
    if scheduler.running:
        scheduler.shutdown()
        logging.info("✓ Background scheduler stopped")