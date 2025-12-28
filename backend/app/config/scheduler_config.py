"""
⏰ SCHEDULER CONFIGURATION - Phase 15

Configures APScheduler for automated WhatsApp reminders.

Scheduled Jobs:
- Delivery reminders: Daily at 10:00 AM IST
- Payment reminders: Daily at 5:00 PM IST
- Overdue alerts: Daily at 11:00 AM IST
"""

import logging
import asyncio
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.cron import CronTrigger
from app.services.scheduled_reminders import (
    send_delivery_reminders,
    send_payment_reminders,
    send_overdue_delivery_alerts
)

scheduler = None


def start_scheduler():
    """
    Initialize and start the APScheduler for automated reminders.

    This runs in the background and executes jobs at scheduled times.
    """
    global scheduler

    if scheduler is not None:
        logging.warning("⚠️ Scheduler already running")
        return

    try:
        # Create AsyncIOScheduler
        scheduler = AsyncIOScheduler(timezone='Asia/Kolkata')

        # Job 1: Delivery Reminders - Daily at 10:00 AM IST
        scheduler.add_job(
            send_delivery_reminders,
            trigger=CronTrigger(hour=10, minute=0, timezone='Asia/Kolkata'),
            id='delivery_reminders',
            name='Send Delivery Reminders',
            replace_existing=True,
            max_instances=1
        )
        logging.info("✅ Scheduled: Delivery reminders at 10:00 AM IST daily")

        # Job 2: Payment Reminders - Daily at 5:00 PM IST
        scheduler.add_job(
            send_payment_reminders,
            trigger=CronTrigger(hour=17, minute=0, timezone='Asia/Kolkata'),
            id='payment_reminders',
            name='Send Payment Reminders',
            replace_existing=True,
            max_instances=1
        )
        logging.info("✅ Scheduled: Payment reminders at 5:00 PM IST daily")

        # Job 3: Overdue Delivery Alerts - Daily at 11:00 AM IST
        scheduler.add_job(
            send_overdue_delivery_alerts,
            trigger=CronTrigger(hour=11, minute=0, timezone='Asia/Kolkata'),
            id='overdue_alerts',
            name='Send Overdue Delivery Alerts',
            replace_existing=True,
            max_instances=1
        )
        logging.info("✅ Scheduled: Overdue alerts at 11:00 AM IST daily")

        # Start the scheduler
        scheduler.start()
        logging.info("🚀 APScheduler started successfully")

    except Exception as e:
        logging.error(f"❌ Failed to start scheduler: {e}", exc_info=True)


def stop_scheduler():
    """
    Stop the scheduler gracefully.
    """
    global scheduler

    if scheduler is not None:
        scheduler.shutdown()
        scheduler = None
        logging.info("🛑 Scheduler stopped")


def get_scheduler_status():
    """
    Get current scheduler status and job details.

    Returns:
        dict: Scheduler status with job information
    """
    global scheduler

    if scheduler is None:
        return {
            "running": False,
            "jobs": []
        }

    jobs = []
    for job in scheduler.get_jobs():
        jobs.append({
            "id": job.id,
            "name": job.name,
            "next_run": job.next_run_time.isoformat() if job.next_run_time else None,
            "trigger": str(job.trigger)
        })

    return {
        "running": True,
        "timezone": "Asia/Kolkata",
        "jobs": jobs
    }
