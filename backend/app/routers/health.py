"""
Health Check API Routes
System monitoring and status endpoints
"""
from fastapi import APIRouter, Depends, BackgroundTasks
from datetime import datetime, timezone
from app.utils.datetime_utils import get_ist_now_isoformat, get_ist_now
import logging

from app import database
from app.services import cache_service
from app.dependencies import get_current_user, require_role
from app.models.user import UserRole
from app.tasks.voucher_cleanup import cleanup_old_vouchers, get_voucher_cleanup_stats
from app.routers.system_ops import _backup_health



router = APIRouter()
@router.get("/health")
async def health_check():
    """
    🚨 P1 FIX: Health check endpoint for monitoring and load balancers
    
    Returns system health status without authentication (public endpoint)
    Used by: Kubernetes/Docker health checks, monitoring tools, load balancers
    """
    status = {
        "status": "healthy",
        "timestamp": get_ist_now_isoformat(),
        "services": {}
    }
    
    # Check MongoDB connection
    try:
        await database.db.command('ping')
        status["services"]["mongodb"] = "healthy"
    except Exception as e:
        logging.error(f"MongoDB health check failed: {e}")
        status["services"]["mongodb"] = "unhealthy"
        status["status"] = "degraded"
    
    # Check Redis connection (optional service)
    try:
        if cache_service.redis_client:
            await cache_service.redis_client.ping()
            status["services"]["redis"] = "healthy"
        else:
            status["services"]["redis"] = "disabled"
    except Exception as e:
        logging.warning(f"Redis health check failed: {e}")
        status["services"]["redis"] = "unhealthy"
        # Redis failure doesn't mark system as degraded (it's optional)

    # Scheduler freshness (review #6): surface job heartbeats so an uptime
    # monitor pinging /health sees a dead scheduler worker without auth.
    # "unknown" (no Redis / fresh deploy) does NOT degrade the API status.
    try:
        from app.scheduler.heartbeat import build_scheduler_health

        scheduler_health = await build_scheduler_health(cache_service.redis_client)
        status["services"]["scheduler"] = scheduler_health.get("status", "unknown")
        status["scheduler"] = {
            "status": scheduler_health.get("status", "unknown"),
            "stale_jobs": scheduler_health.get("stale_jobs", []),
        }
        if scheduler_health.get("status") == "stale":
            status["status"] = "degraded"
    except Exception as e:
        logging.warning(f"Scheduler health check failed: {e}")
        status["services"]["scheduler"] = "unknown"

    return status
@router.get("/health/detailed")
async def detailed_health_check(_: dict = Depends(get_current_user)):
    """
    🚨 P1 FIX: Detailed health check with metrics (requires authentication)

    Returns detailed system metrics for admin monitoring
    Requires authentication to prevent information disclosure
    """
    from app.config import Config
    import os

    # Read version from VERSION file (git commit hash)
    version = "unknown"
    try:
        version_file = os.path.join(os.path.dirname(__file__), "..", "..", "VERSION")
        if os.path.exists(version_file):
            with open(version_file, 'r') as f:
                version = f.read().strip()
    except Exception as e:
        logging.warning(f"Failed to read VERSION file: {e}")

    detailed_status = {
        "status": "healthy",
        "timestamp": get_ist_now_isoformat(),
        "version": version,  # Git commit hash
        "environment": Config.ENVIRONMENT,  # 🚨 LOW FIX #2: Use actual environment from config
        "services": {},
        "metrics": {}
    }
    
    # MongoDB detailed check
    try:
        await database.db.command('ping')
        # Get collection counts for metrics
        users_count = await database.db.users.count_documents({})
        customers_count = await database.db.customers.count_documents({"deleted_at": None})
        suppliers_count = await database.db.suppliers.count_documents({"deleted_at": None})
        
        detailed_status["services"]["mongodb"] = {
            "status": "healthy",
            "connection": "active"
        }
        detailed_status["metrics"]["users"] = users_count
        detailed_status["metrics"]["active_customers"] = customers_count
        detailed_status["metrics"]["active_suppliers"] = suppliers_count
        
    except Exception as e:
        logging.error(f"MongoDB detailed check failed: {e}")
        detailed_status["services"]["mongodb"] = {
            "status": "unhealthy",
            "error": str(e)
        }
        detailed_status["status"] = "unhealthy"
    
    # Redis detailed check
    try:
        if cache_service.redis_client:
            await cache_service.redis_client.ping()
            # Get cache stats if available
            info = await cache_service.redis_client.info('stats')
            detailed_status["services"]["redis"] = {
                "status": "healthy",
                "total_commands_processed": info.get('total_commands_processed', 0)
            }
        else:
            detailed_status["services"]["redis"] = {
                "status": "disabled",
                "message": "Caching is disabled"
            }
    except Exception as e:
        logging.warning(f"Redis detailed check failed: {e}")
        detailed_status["services"]["redis"] = {
            "status": "unhealthy",
            "error": str(e)
        }
    
    # R2 Storage check
    try:
        if Config.R2_ACCOUNT_ID != 'YOUR_ACCOUNT_ID':
            # 🚨 LOW FIX #3: Remove bucket name to prevent reconnaissance
            detailed_status["services"]["r2_storage"] = {
                "status": "configured"
                # "bucket": Config.R2_BUCKET_NAME  # Removed for security
            }
        else:
            detailed_status["services"]["r2_storage"] = {
                "status": "not_configured"
            }
    except Exception as e:
        detailed_status["services"]["r2_storage"] = {
            "status": "error",
            "error": str(e)
        }
    
    return detailed_status
@router.get("/health/version")
async def version_check(_: dict = Depends(get_current_user)):
    """
    🚨 LOW FIX #1: Version endpoint now requires authentication.

    Previously public, version information can aid attackers in:
    - Fingerprinting specific vulnerable versions
    - Cross-referencing with known CVEs
    - Planning targeted exploits

    Now requires authentication to access.
    """
    import os

    version = "unknown"
    try:
        version_file = os.path.join(os.path.dirname(__file__), "..", "..", "VERSION")
        if os.path.exists(version_file):
            with open(version_file, 'r') as f:
                version = f.read().strip()
    except Exception as e:
        logging.warning(f"Failed to read VERSION file: {e}")

    return {
        "version": version,
        "timestamp": get_ist_now_isoformat()
    }
@router.get("/ping")
async def ping():
    """
    Simple ping endpoint for basic connectivity checks
    Returns immediately without any database calls
    """
    return {"pong": True, "timestamp": get_ist_now_isoformat()}
@router.get("/system/voucher-cleanup/stats")
async def voucher_cleanup_stats(_: dict = Depends(require_role([UserRole.ADMIN]))):
    """
    Get statistics about vouchers that would be cleaned up.
    Admin only - for monitoring storage usage.
    """
    return await get_voucher_cleanup_stats()
@router.post("/system/voucher-cleanup/run")
async def run_voucher_cleanup(
    background_tasks: BackgroundTasks,
    dry_run: bool = False,
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    Trigger voucher cleanup manually or schedule it.
    Admin only - for manual cleanup trigger.

    Args:
        dry_run: If true, only report what would be deleted
    """
    def cleanup_task():
        import asyncio
        asyncio.run(cleanup_old_vouchers(dry_run=dry_run))

    # Run in background
    background_tasks.add_task(cleanup_task)

    return {
        "message": "Voucher cleanup task started",
        "dry_run": dry_run,
        "timestamp": get_ist_now_isoformat()
    }
@router.get("/system/health")
async def system_health_metrics(_: dict = Depends(require_role([UserRole.ADMIN]))):
    """
    System health metrics for SystemHubDashboard.
    Returns database size, storage info, uptime, and API response time.
    """
    import time
    import os

    backup = _backup_health()
    result = {
        "database_size": 0,
        "storage_used": 0,
        "backup_status": backup["health"],
        "last_backup": backup["last_run_at"],
        "uptime": 0,
        "api_response_time": 0
    }

    try:
        # Database stats
        start = time.time()
        db_stats = await database.db.command("dbStats")
        api_response_time = int((time.time() - start) * 1000)

        result["database_size"] = db_stats.get("dataSize", 0)
        result["storage_used"] = db_stats.get("storageSize", 0)
        result["api_response_time"] = api_response_time

        # Uptime from MongoDB server status
        try:
            server_status = await database.db.command("serverStatus")
            result["uptime"] = server_status.get("uptime", 0)
        except Exception:
            result["uptime"] = 0

    except Exception as e:
        logging.error(f"Error fetching system health: {e}")

    return result
@router.post("/system/backup")
async def create_system_backup(
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    Trigger a database backup via mongodump.
    Runs synchronously so the frontend gets the real outcome (success + file size, or error).
    """
    import subprocess
    import os
    from fastapi import HTTPException
    from app.config import Config

    backup_dir = "/app/backups"
    os.makedirs(backup_dir, exist_ok=True)

    timestamp = get_ist_now().strftime("%Y%m%d_%H%M%S")
    archive_name = f"navrang-{timestamp}.gz"
    backup_path = os.path.join(backup_dir, archive_name)

    cmd = [
        "mongodump",
        f"--uri={Config.MONGO_URL}",
        f"--archive={backup_path}",
        "--gzip",
    ]

    try:
        subprocess.run(cmd, timeout=300, capture_output=True, text=True, check=True)
        size_mb = round(os.path.getsize(backup_path) / (1024 * 1024), 2)
        logging.info(f"Backup completed: {backup_path} ({size_mb} MB)")
        return {
            "message": "Backup created successfully",
            "filename": archive_name,
            "size_mb": size_mb,
            "timestamp": get_ist_now_isoformat(),
        }
    except FileNotFoundError:
        logging.error("mongodump not found in container")
        raise HTTPException(status_code=500, detail="mongodump not found — rebuild the backend container")
    except subprocess.CalledProcessError as e:
        err = (e.stderr or "")[:300]
        logging.error(f"Backup failed: {err}")
        raise HTTPException(status_code=500, detail=f"Backup failed: {err}")
    except subprocess.TimeoutExpired:
        raise HTTPException(status_code=504, detail="Backup timed out after 5 minutes")
    except Exception as e:
        logging.error(f"Backup error: {e}")
        raise HTTPException(status_code=500, detail="Backup failed unexpectedly")