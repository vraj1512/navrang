"""
Navrang Jewellers API Server - Phase 2 (Modular Architecture)

This is the main FastAPI application that integrates all modular routers.
All 74 API endpoints are now organized into 15 router modules.
"""
from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded
import redis.asyncio as redis
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.cron import CronTrigger
import os
import logging
from pathlib import Path
from datetime import datetime, timezone, date
from app.utils.datetime_utils import get_ist_now_isoformat, get_ist_now

# Import configuration and core modules
from app.config import Config
from app.database import connect_to_mongodb, close_mongodb_connection
from app.services.cache_service import connect_redis, close_redis

# Import all routers
from app.routers import (
    core_router,
    auth_router,
    users_router,
    approvals_router,
    modules_router,
    customers_router,
    installments_router,
    debits_router,
    reminders_router,
    notifications_router,
    suppliers_router,
    files_router,
    jewellery_router,
    settlements_router,
    ledger_router,
    analytics_router,
    health_router,
    exports_router,
    reports_router,
    purge_router,
    # 📦 ORDER MANAGEMENT SYSTEM
    gold_rates_router,
    orders_router,
    order_templates_router,  # Phase 16
    inventory_router,  # Phase 17
    customer_portal_router,  # Phase 18
    # 🤖 AI SERVICES
    ai_router,
    # 📱 WHATSAPP WEB
    whatsapp_web_router,
    # 📨 BULK WHATSAPP
    bulk_whatsapp_router,
)

# Validate configuration on startup
Config.validate()

# Global variables
ENVIRONMENT = os.environ.get('ENVIRONMENT', 'development')
redis_client = None
scheduler = AsyncIOScheduler()

# ============ FASTAPI APP INITIALIZATION ============

app = FastAPI(
    title="Navrang Jewellers API",
    description="Business Management System for Jewellery Operations - Phase 2 Modular Architecture",
    version="2.0.0",
    docs_url="/api/docs",  # Enable API documentation
    redoc_url="/api/redoc"
)

# ============ RATE LIMITING SETUP ============

# 🚨 P1 FIX: Use Redis for rate limiting (supports multiple server instances)
# Global rate limit: 1000 requests per minute per IP (prevents DoS)
# Individual endpoints can have stricter limits
limiter = Limiter(
    key_func=get_remote_address,
    default_limits=["1000/minute"],  # Global limit for all endpoints
    storage_uri=Config.REDIS_URL,  # Redis storage for production cluster support
)
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

# ============ INCLUDE ALL ROUTERS ============

# Core routes (root, health check) - no prefix
app.include_router(core_router)

# All API routes with /api prefix
app.include_router(auth_router, prefix="/api")
app.include_router(users_router, prefix="/api")
app.include_router(approvals_router, prefix="/api")
app.include_router(modules_router, prefix="/api")
app.include_router(customers_router, prefix="/api")
app.include_router(installments_router, prefix="/api")
app.include_router(debits_router, prefix="/api")
app.include_router(reminders_router, prefix="/api")
app.include_router(notifications_router, prefix="/api")
app.include_router(suppliers_router, prefix="/api")
app.include_router(files_router, prefix="/api")
app.include_router(jewellery_router, prefix="/api")
app.include_router(settlements_router, prefix="/api")
app.include_router(ledger_router, prefix="/api")
app.include_router(analytics_router, prefix="/api")
# 🎯 NEW PHASE IMPLEMENTATIONS
app.include_router(health_router, prefix="/api")
app.include_router(exports_router, prefix="/api")
app.include_router(reports_router, prefix="/api")
app.include_router(purge_router, prefix="/api")

# 📦 ORDER MANAGEMENT SYSTEM
app.include_router(gold_rates_router, prefix="/api")
app.include_router(orders_router, prefix="/api")
app.include_router(order_templates_router, prefix="/api")  # Phase 16: Order Templates
app.include_router(inventory_router, prefix="/api")  # Phase 17: Inventory Integration
app.include_router(customer_portal_router, prefix="/api")  # Phase 18: Customer Portal

# 🤖 AI SERVICES (Phase 13 & 14)
app.include_router(ai_router, prefix="/api")

# 📱 WHATSAPP WEB (Phase 15)
app.include_router(whatsapp_web_router, prefix="/api")

# 📨 BULK WHATSAPP MARKETING
app.include_router(bulk_whatsapp_router, prefix="/api")

logging.info("✅ All 150+ API endpoints loaded across 24 routers (including AI, WhatsApp & Bulk Marketing)")

# ============ CORS CONFIGURATION ============

cors_origins = os.environ.get('CORS_ORIGINS', '').split(',')
cors_origins = [origin.strip() for origin in cors_origins if origin.strip()]

# Validate CORS configuration for production
if not cors_origins or '*' in cors_origins:
    if ENVIRONMENT == 'production':
        raise ValueError(
            "❌ CRITICAL: CORS_ORIGINS must be explicitly set for production! "
            "Wildcard (*) is insecure. Set CORS_ORIGINS env var with comma-separated origins."
        )
    else:
        # Development: Allow all origins
        cors_origins = ["*"]
        logging.warning("⚠️ CORS set to allow all origins (development mode)")

if cors_origins:
    from starlette.middleware.cors import CORSMiddleware
    app.add_middleware(
        CORSMiddleware,
        allow_origins=cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["*"]
    )
    logging.info(f"✅ CORS enabled for origins: {cors_origins}")

# ============ BACKGROUND JOBS ============

async def update_overdue_statuses():
    """Check and update overdue installments and debits daily"""
    from app.database import db
    logging.info("Running scheduled job: update_overdue_statuses")

    try:
        # Update overdue installment plans
        today = date.today().isoformat()
        result = await db.installment_plans.update_many(
            {
                "status": {"$ne": "completed"},
                "end_date": {"$lt": today}
            },
            {"$set": {"status": "overdue"}}
        )
        logging.info(f"Updated {result.modified_count} overdue installment plans")

        # Update overdue customer debits
        result = await db.customer_debits.update_many(
            {
                "payment_status": {"$ne": "fully_paid"},
                "due_date": {"$lt": today}
            },
            {"$set": {"payment_status": "overdue"}}
        )
        logging.info(f"Updated {result.modified_count} overdue customer debits")

    except Exception as e:
        logging.error(f"Error updating overdue statuses: {str(e)}")

async def create_payment_reminders():
    """Create payment reminders for upcoming dues"""
    from app.database import db
    from datetime import date, timedelta
    import uuid

    logging.info("Running scheduled job: create_payment_reminders")

    try:
        # Check installments due in next 3 days
        today = date.today()
        target_date = (today + timedelta(days=3)).isoformat()

        # Find upcoming installment payments
        plans = await db.installment_plans.find({
            "status": "active",
            "next_payment_date": {"$lte": target_date}
        }).to_list(None)

        for plan in plans:
            # Check if reminder already exists for this payment
            existing = await db.payment_reminders.find_one({
                "customer_id": plan["customer_id"],
                "plan_id": plan["id"],
                "due_date": plan["next_payment_date"],
                "status": "pending"
            })

            if not existing:
                reminder = {
                    "id": str(uuid.uuid4()),
                    "customer_id": plan["customer_id"],
                    "customer_name": plan["customer_name"],
                    "plan_id": plan["id"],
                    "amount_due": plan["installment_amount"],
                    "due_date": plan["next_payment_date"],
                    "reminder_type": "installment",
                    "status": "pending",
                    "retry_count": 0,
                    "created_at": get_ist_now_isoformat()
                }
                await db.payment_reminders.insert_one(reminder)
                logging.info(f"Created reminder for customer {plan['customer_name']}")

    except Exception as e:
        logging.error(f"Error creating payment reminders: {str(e)}")

async def process_order_reminders():
    """
    Process order reminders for upcoming deliveries and production tracking.

    PHASE 6 IMPLEMENTATION - Order-specific reminders:
    1. Check orders due within reminder window
    2. Create reminder records if not exists
    3. Send via WhatsApp/Push (when integrated)

    Reminder Types:
    - START_PRODUCTION: 30 days before delivery
    - PRODUCTION_FOLLOWUP: Weekly during production
    - DELIVERY_TOMORROW: Day before delivery
    - DELIVERY_TODAY: Morning of delivery
    - PAYMENT_DUE: When payment expected
    - LOW_ADVANCE_WARNING: If advance < 30%
    """
    from app.database import db
    from datetime import date, timedelta
    import uuid

    logging.info("Running scheduled job: process_order_reminders")

    try:
        today = date.today()

        # 1. Find orders needing production start reminder (30 days before delivery)
        production_start_date = today + timedelta(days=30)
        orders_needing_production = await db.orders.find({
            "deleted_at": None,
            "status": "booked",
            "expected_delivery_date": {"$lte": production_start_date.isoformat()}
        }).to_list(None)

        for order in orders_needing_production:
            # Check if reminder already exists
            existing = await db.order_reminders.find_one({
                "order_id": order["id"],
                "reminder_type": "start_production",
                "status": {"$in": ["pending", "sent"]}
            })

            if not existing:
                reminder = {
                    "id": str(uuid.uuid4()),
                    "order_id": order["id"],
                    "order_number": order["order_number"],
                    "customer_name": order["customer_name"],
                    "customer_phone": order.get("customer_phone"),
                    "reminder_type": "start_production",
                    "reminder_date": today.isoformat(),
                    "target": "shop",
                    "message": f"Start production for {order['order_number']} - {order['customer_name']}. Delivery: {order['expected_delivery_date']}",
                    "status": "pending",
                    "channel": "push",
                    "created_at": get_ist_now_isoformat()
                }
                await db.order_reminders.insert_one(reminder)
                logging.info(f"Created production start reminder for {order['order_number']}")

        # 2. Find orders with delivery tomorrow
        tomorrow = (today + timedelta(days=1)).isoformat()
        orders_due_tomorrow = await db.orders.find({
            "deleted_at": None,
            "status": {"$nin": ["delivered", "cancelled"]},
            "expected_delivery_date": tomorrow
        }).to_list(None)

        for order in orders_due_tomorrow:
            existing = await db.order_reminders.find_one({
                "order_id": order["id"],
                "reminder_type": "delivery_tomorrow",
                "reminder_date": today.isoformat()
            })

            if not existing:
                reminder = {
                    "id": str(uuid.uuid4()),
                    "order_id": order["id"],
                    "order_number": order["order_number"],
                    "customer_name": order["customer_name"],
                    "customer_phone": order.get("customer_phone"),
                    "reminder_type": "delivery_tomorrow",
                    "reminder_date": today.isoformat(),
                    "target": "shop",
                    "message": f"DELIVERY TOMORROW: {order['order_number']} - {order['customer_name']}. Balance: Rs.{order.get('balance_remaining', 0):,.0f}",
                    "status": "pending",
                    "channel": "push",
                    "created_at": get_ist_now_isoformat()
                }
                await db.order_reminders.insert_one(reminder)
                logging.info(f"Created delivery tomorrow reminder for {order['order_number']}")

        # 3. Find low advance orders (< 30% paid, not reminded this week)
        week_ago = (today - timedelta(days=7)).isoformat()
        low_advance_orders = await db.orders.find({
            "deleted_at": None,
            "status": {"$nin": ["delivered", "cancelled"]},
            "payment_percentage": {"$lt": 30}
        }).to_list(None)

        for order in low_advance_orders:
            existing = await db.order_reminders.find_one({
                "order_id": order["id"],
                "reminder_type": "low_advance_warning",
                "created_at": {"$gte": week_ago}
            })

            if not existing:
                reminder = {
                    "id": str(uuid.uuid4()),
                    "order_id": order["id"],
                    "order_number": order["order_number"],
                    "customer_name": order["customer_name"],
                    "customer_phone": order.get("customer_phone"),
                    "reminder_type": "low_advance_warning",
                    "reminder_date": today.isoformat(),
                    "target": "shop",
                    "message": f"LOW ADVANCE: {order['order_number']} - Only {order.get('payment_percentage', 0):.0f}% paid. Contact {order['customer_name']}",
                    "status": "pending",
                    "channel": "push",
                    "created_at": get_ist_now_isoformat()
                }
                await db.order_reminders.insert_one(reminder)
                logging.info(f"Created low advance reminder for {order['order_number']}")

        logging.info(f"Order reminder processing complete")

    except Exception as e:
        logging.error(f"Error in process_order_reminders: {str(e)}")


async def send_pending_notifications():
    """Send pending payment reminder notifications via OneSignal"""
    from app.database import db
    from app.services.notification_service import send_onesignal_notification
    from app.config import Config
    
    # Only run during business hours (11 AM - 9 PM IST)
    import pytz
    ist = pytz.timezone('Asia/Kolkata')
    current_hour = datetime.now(ist).hour

    if current_hour < 11 or current_hour > 21:
        logging.debug("Outside notification window (11 AM - 9 PM IST)")
        return

    logging.info("Running scheduled job: send_pending_notifications")

    try:
        # Get pending reminders that haven't been sent yet
        # Include logic to avoid retrying too quickly if needed, but for now simple pending check
        reminders = await db.payment_reminders.find({
            "status": "pending", 
            "sent_at": {"$exists": False}
        }).limit(50).to_list(None)

        if not Config.ONESIGNAL_ENABLED:
            logging.warning("OneSignal not configured, skipping notifications")
            return

        for reminder in reminders:
            try:
                # Retry safeguard: Don't process if max retries exceeded (in case status wasn't updated)
                retry_count = reminder.get("retry_count", 0)
                if retry_count >= 3:
                     await db.payment_reminders.update_one(
                        {"id": reminder["id"]},
                        {"$set": {"status": "failed"}}
                     )
                     continue

                message = f"Payment reminder: ₹{reminder['amount_due']} due on {reminder['due_date']} for {reminder['customer_name']}"

                # Send notification
                # FIX: Changed 'heading' to 'title' to match notification_service.py signature
                success = await send_onesignal_notification(
                    message=message,
                    title="Payment Reminder", 
                    data={
                        "type": "payment_reminder",
                        "reminder_id": reminder["id"],
                        "customer_id": reminder["customer_id"]
                    }
                )

                if success:
                    # Mark as sent AND update status to 'sent'
                    await db.payment_reminders.update_one(
                        {"id": reminder["id"]},
                        {"$set": {
                            "status": "sent",
                            "sent_at": get_ist_now_isoformat(),
                            "retry_count": retry_count
                        }}
                    )
                    logging.info(f"Sent notification for reminder {reminder['id']}")
                else:
                    # Handle Failure: Increment retry count
                    new_retry_count = retry_count + 1
                    status = "failed" if new_retry_count >= 3 else "pending"
                    
                    await db.payment_reminders.update_one(
                        {"id": reminder["id"]},
                        {"$set": {
                            "status": status,
                            "retry_count": new_retry_count,
                            "last_retry_at": get_ist_now_isoformat()
                        }}
                    )
                    logging.warning(f"Failed to send reminder {reminder['id']}. Attempt {new_retry_count}/3")

            except Exception as e:
                logging.error(f"Error sending notification for reminder {reminder['id']}: {str(e)}")

    except Exception as e:
        logging.error(f"Error in send_pending_notifications: {str(e)}")


async def cleanup_old_cache():
    """
    Maintenance job: Clean up expired cache entries and log stats
    Runs daily at 3:00 AM IST

    Note: Redis handles TTL expiry automatically, but this provides visibility
    into cache performance and can trigger manual cleanup if needed.
    """
    logging.info("Running scheduled job: cleanup_old_cache")

    try:
        # Get Redis client
        if redis_client:
            # Get cache statistics
            info = await redis_client.info('stats')
            total_commands = info.get('total_commands_processed', 0)

            # Get keyspace info
            keyspace_info = await redis_client.info('keyspace')
            db_keys = keyspace_info.get('db0', {})

            logging.info(f"✅ Cache Stats: {total_commands} commands processed")
            if db_keys:
                logging.info(f"   Cache Keys: {db_keys}")

            # Optional: Clear dashboard cache to force fresh data
            # (Uncomment if you want aggressive cache clearing)
            # await redis_client.delete(*await redis_client.keys("dashboard:*"))
            # logging.info("   Cleared dashboard cache keys")
        else:
            logging.debug("Redis not configured, skipping cache cleanup")

    except Exception as e:
        logging.error(f"Error in cleanup_old_cache: {str(e)}")


# ============ STARTUP/SHUTDOWN EVENTS ============

@app.on_event("startup")
async def startup_event():
    """Initialize database, Redis, scheduler, and default users"""
    global redis_client

    logging.info("=" * 80)
    logging.info("🚀 Starting Navrang Jewellers API - Phase 2 Modular Architecture")
    logging.info("=" * 80)

    # Connect to MongoDB
    await connect_to_mongodb()

    # Create database indexes for performance
    from app.database import create_database_indexes, init_default_users
    await create_database_indexes()

    # Initialize default users
    await init_default_users()

    # Connect to Redis
    redis_client = await connect_redis()

    # Start background scheduler
    scheduler.add_job(
        update_overdue_statuses,
        CronTrigger(hour=2, minute=0),  # Run daily at 2 AM
        id="update_overdue",
        replace_existing=True
    )

    scheduler.add_job(
        create_payment_reminders,
        CronTrigger(hour="*/6"),  # Run every 6 hours
        id="create_reminders",
        replace_existing=True
    )

    scheduler.add_job(
        send_pending_notifications,
        CronTrigger(hour="*"),  # Run hourly (every hour at minute 0)
        id="send_notifications",
        replace_existing=True
    )

    # Order Management Reminders (Phase 6)
    scheduler.add_job(
        process_order_reminders,
        CronTrigger(hour=8, minute=0),  # Run daily at 8 AM IST
        id="order_reminders",
        replace_existing=True
    )

    # Cache cleanup and maintenance
    scheduler.add_job(
        cleanup_old_cache,
        CronTrigger(hour=3, minute=0),  # Run daily at 3 AM IST
        id="cache_cleanup",
        replace_existing=True
    )

    # WhatsApp Reminder Jobs (Phase 15)
    from app.services.scheduled_reminders import (
        send_delivery_reminders,
        send_payment_reminders,
        send_overdue_delivery_alerts
    )

    scheduler.add_job(
        send_delivery_reminders,
        CronTrigger(hour=10, minute=0, timezone='Asia/Kolkata'),  # 10 AM IST
        id="whatsapp_delivery_reminders",
        replace_existing=True
    )

    scheduler.add_job(
        send_payment_reminders,
        CronTrigger(hour=17, minute=0, timezone='Asia/Kolkata'),  # 5 PM IST
        id="whatsapp_payment_reminders",
        replace_existing=True
    )

    scheduler.add_job(
        send_overdue_delivery_alerts,
        CronTrigger(hour=11, minute=0, timezone='Asia/Kolkata'),  # 11 AM IST
        id="whatsapp_overdue_alerts",
        replace_existing=True
    )

    scheduler.start()
    logging.info("✅ Background scheduler started with 8 jobs:")
    logging.info("   • 02:00 AM - Update overdue statuses")
    logging.info("   • 03:00 AM - Cache cleanup & maintenance")
    logging.info("   • 08:00 AM - Process order reminders")
    logging.info("   • 10:00 AM - WhatsApp delivery reminders")
    logging.info("   • 11:00 AM - WhatsApp overdue delivery alerts")
    logging.info("   • 05:00 PM - WhatsApp payment reminders")
    logging.info("   • Every 6h - Create payment reminders")
    logging.info("   • Hourly   - Send pending notifications (11 AM - 9 PM)")

    logging.info("=" * 80)
    logging.info("✅ Server startup complete - Ready to accept requests")
    logging.info("=" * 80)

@app.on_event("shutdown")
async def shutdown_event():
    """Clean up resources on shutdown"""
    logging.info("🛑 Shutting down Navrang Jewellers API...")

    # Stop scheduler
    if scheduler.running:
        scheduler.shutdown(wait=False)
        logging.info("✅ Background scheduler stopped")

    # Close Redis connection
    await close_redis()

    # Close MongoDB connection
    await close_mongodb_connection()

    logging.info("✅ Server shutdown complete")

# ============ SERVER INFO ============

@app.get("/api/server-info")
async def server_info():
    """Get server information"""
    return {
        "name": "Navrang Jewellers API",
        "version": "2.0.0",
        "architecture": "Phase 2 - Modular",
        "routers": 15,
        "endpoints": 74,
        "environment": ENVIRONMENT,
        "features": {
            "authentication": "JWT with httpOnly cookies",
            "rate_limiting": "SlowAPI (1000/min global)",
            "caching": "Redis",
            "file_storage": "Cloudflare R2",
            "notifications": "OneSignal",
            "error_monitoring": "Sentry" if Config.SENTRY_DSN else None,
            "audit_logging": "Enabled",
            "database_indexes": "Automatic on startup"
        }
    }

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(
        "server:app",
        host="0.0.0.0",
        port=int(os.environ.get("PORT", 8000)),
        reload=True if ENVIRONMENT == "development" else False,
        log_level="info"
    )
