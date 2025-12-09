"""
Background Job Scheduler

🎯 PHASE 2: Automatic status updates for overdue items
Runs daily to update:
- Overdue customer debits
- Overdue installment schedules  
- Overdue payment reminders
"""
import logging
import asyncio
from datetime import datetime, timezone, date
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.cron import CronTrigger

from ..database import get_database


# Global scheduler instance
scheduler = None


async def update_overdue_debits():
    """
    🎯 AUTO-UPDATE: Mark pending debits as overdue if past due_date
    Runs daily at 1:00 AM
    """
    try:
        db = get_database()
        today = date.today().isoformat()
        
        result = await db.customer_debits.update_many(
            {
                "status": {"$in": ["pending", "partial"]},
                "due_date": {"$ne": None, "$lt": today}
            },
            {"$set": {"status": "overdue"}}
        )
        
        if result.modified_count > 0:
            logging.info(f"✅ Background Job: Updated {result.modified_count} overdue debits")
        else:
            logging.debug("Background Job: No overdue debits to update")
            
    except Exception as e:
        logging.error(f"❌ Background Job Failed (overdue_debits): {e}")


async def update_overdue_schedules():
    """
    🎯 AUTO-UPDATE: Mark pending installment schedules as overdue
    Runs daily at 1:05 AM
    """
    try:
        db = get_database()
        today = date.today().isoformat()
        
        result = await db.installment_schedules.update_many(
            {
                "status": "pending",
                "due_date": {"$lt": today}
            },
            {"$set": {"status": "overdue"}}
        )
        
        if result.modified_count > 0:
            logging.info(f"✅ Background Job: Updated {result.modified_count} overdue schedules")
        else:
            logging.debug("Background Job: No overdue schedules to update")
            
    except Exception as e:
        logging.error(f"❌ Background Job Failed (overdue_schedules): {e}")


async def send_due_reminders():
    """
    🎯 AUTO-NOTIFY: Send payment reminders for items due today
    Runs daily at 9:00 AM
    """
    try:
        db = get_database()
        today = datetime.now(timezone.utc).date().isoformat()
        
        # Find reminders due today that haven't been sent
        reminders = await db.payment_reminders.find({
            "due_date": today,
            "status": "pending",
            "$or": [
                {"retry_count": {"$exists": False}},
                {"retry_count": {"$lt": 3}}
            ]
        }).to_list(length=100)
        
        if reminders:
            logging.info(f"✅ Background Job: Found {len(reminders)} reminders due today")
            # NOTE: Actual notification sending would integrate with OneSignal/WhatsApp here
            # For now, just log them
            for reminder in reminders:
                logging.info(f"  📧 Reminder due: Customer {reminder.get('customer_name')} - ₹{reminder.get('amount')}")
        else:
            logging.debug("Background Job: No reminders due today")
            
    except Exception as e:
        logging.error(f"❌ Background Job Failed (due_reminders): {e}")


async def cleanup_old_cache():
    """
    🎯 MAINTENANCE: Clean up expired cache entries (if using Redis)
    Runs daily at 2:00 AM
    """
    try:
        from ..services.cache_service import redis_client
        
        if redis_client:
            # Redis handles expiry automatically, but we can log stats
            info = await redis_client.info('stats')
            logging.info(f"✅ Cache Stats: {info.get('total_commands_processed', 0)} commands processed")
        else:
            logging.debug("Background Job: Redis not configured, skipping cache cleanup")
            
    except Exception as e:
        logging.error(f"❌ Background Job Failed (cleanup_cache): {e}")


def start_scheduler():
    """
    Start the background job scheduler
    Called during application startup
    """
    global scheduler
    
    if scheduler is not None:
        logging.warning("Scheduler already running")
        return
    
    scheduler = AsyncIOScheduler()
    
    # Schedule jobs with cron triggers
    # Daily at 1:00 AM - Update overdue debits
    scheduler.add_job(
        update_overdue_debits,
        CronTrigger(hour=1, minute=0),
        id='update_overdue_debits',
        name='Update Overdue Debits',
        replace_existing=True
    )
    
    # Daily at 1:05 AM - Update overdue schedules
    scheduler.add_job(
        update_overdue_schedules,
        CronTrigger(hour=1, minute=5),
        id='update_overdue_schedules',
        name='Update Overdue Schedules',
        replace_existing=True
    )
    
    # Daily at 9:00 AM - Send payment reminders
    scheduler.add_job(
        send_due_reminders,
        CronTrigger(hour=9, minute=0),
        id='send_due_reminders',
        name='Send Payment Reminders',
        replace_existing=True
    )
    
    # Daily at 2:00 AM - Cache cleanup
    scheduler.add_job(
        cleanup_old_cache,
        CronTrigger(hour=2, minute=0),
        id='cleanup_old_cache',
        name='Cache Cleanup',
        replace_existing=True
    )
    
    scheduler.start()
    logging.info("✅ Background Scheduler Started - 4 jobs scheduled")
    logging.info("  📅 1:00 AM - Update overdue debits")
    logging.info("  📅 1:05 AM - Update overdue schedules")
    logging.info("  📅 9:00 AM - Send payment reminders")
    logging.info("  📅 2:00 AM - Cache cleanup")


def stop_scheduler():
    """
    Stop the background job scheduler
    Called during application shutdown
    """
    global scheduler
    
    if scheduler:
        scheduler.shutdown()
        scheduler = None
        logging.info("✅ Background Scheduler Stopped")
