"""
Voucher PDF Auto-Deletion Task

Deletes voucher PDFs from R2 storage after a configurable retention period.
This helps reduce storage costs and maintains data hygiene.

Retention Period: 72-98 hours (configurable via VOUCHER_RETENTION_HOURS env var)
"""
import asyncio
import logging
from datetime import datetime, timedelta, timezone
from typing import Optional

from app import database
from app.services.r2_service import get_r2_client
from app.config import Config


async def cleanup_old_vouchers(
    dry_run: bool = False,
    retention_hours: Optional[int] = None
) -> dict:
    """
    Delete voucher PDFs older than configured retention period.

    Args:
        dry_run: If True, only report what would be deleted without actually deleting
        retention_hours: Override default retention period (for testing)

    Returns:
        Dict with cleanup results: deleted_count, total_size_bytes, errors
    """
    # Use configured or provided retention hours
    cutoff_hours = retention_hours or Config.VOUCHER_RETENTION_HOURS
    cutoff_time = datetime.now(timezone.utc) - timedelta(hours=cutoff_hours)

    logging.info(f"🧹 Voucher cleanup task started")
    logging.info(f"   Retention period: {cutoff_hours} hours")
    logging.info(f"   Cutoff time: {cutoff_time.isoformat()}")
    logging.info(f"   Dry run: {dry_run}")

    try:
        # Find settlements with old voucher_pdf_url
        # Only settlements that are older than retention period
        old_vouchers = await database.db.settlements.find({
            "voucher_pdf_url": {"$exists": True, "$ne": None, "$ne": ""},
            "created_at": {"$lt": cutoff_time.isoformat()}
        }).to_list(None)

        if not old_vouchers:
            logging.info("✅ No old vouchers found to clean up")
            return {
                "deleted_count": 0,
                "total_size_bytes": 0,
                "errors": [],
                "dry_run": dry_run
            }

        logging.info(f"   Found {len(old_vouchers)} vouchers for cleanup")

        client = get_r2_client()
        deleted_count = 0
        total_size_bytes = 0
        errors = []

        for settlement in old_vouchers:
            try:
                voucher_url = settlement.get('voucher_pdf_url')
                if not voucher_url:
                    continue

                settlement_id = settlement.get('id', 'unknown')

                # Extract R2 key from URL
                # URL format: https://<bucket>.r2.cloudflarestorage.com/<key>
                # or: https://<custom-domain>/<key>
                key = extract_r2_key_from_url(voucher_url)

                if not key:
                    logging.warning(f"   Could not extract R2 key from URL: {voucher_url}")
                    errors.append({
                        "settlement_id": settlement_id,
                        "error": "Could not extract R2 key from URL"
                    })
                    continue

                # Validate key is safe (no path traversal)
                if '/' in key or '..' in key or '\\' in key:
                    logging.warning(f"   Unsafe key detected, skipping: {key}")
                    errors.append({
                        "settlement_id": settlement_id,
                        "error": "Unsafe key detected"
                    })
                    continue

                if not dry_run:
                    # Delete from R2
                    client.delete_object(
                        Bucket=Config.R2_BUCKET_NAME,
                        Key=key
                    )

                # Update database to remove the URL
                if not dry_run:
                    await database.db.settlements.update_one(
                        {"id": settlement_id},
                        {"$unset": {"voucher_pdf_url": ""}}
                    )

                deleted_count += 1
                logging.info(f"   ✓ Deleted voucher for settlement {settlement_id}: {key}")

            except Exception as e:
                error_msg = f"Failed to delete voucher for settlement {settlement.get('id', 'unknown')}: {str(e)}"
                logging.error(f"   {error_msg}")
                errors.append({
                    "settlement_id": settlement.get('id', 'unknown'),
                    "error": str(e)
                })

        result = {
            "deleted_count": deleted_count,
            "total_size_bytes": total_size_bytes,
            "errors": errors,
            "dry_run": dry_run
        }

        if dry_run:
            logging.info(f"🔍 DRY RUN: Would delete {deleted_count} vouchers")
        else:
            logging.info(f"✅ Voucher cleanup completed: {deleted_count} vouchers deleted")

        if errors:
            logging.warning(f"   ⚠️ {len(errors)} errors occurred during cleanup")

        return result

    except Exception as e:
        logging.error(f"❌ Voucher cleanup task failed: {e}")
        raise


def extract_r2_key_from_url(url: str) -> Optional[str]:
    """
    Extract R2 object key from URL.

    Handles various URL formats:
    - https://bucket.r2.cloudflarestorage.com/key
    - https://custom-domain.com/key
    - https://api.nj.zexus.co/api/images/key

    Args:
        url: The voucher PDF URL

    Returns:
        The R2 object key, or None if extraction fails
    """
    try:
        from urllib.parse import urlparse

        parsed = urlparse(url)
        path = parsed.path

        # Remove leading slash and /api/images/ prefix if present
        if path.startswith('/api/images/'):
            key = path[12:]  # Remove '/api/images/'
        elif path.startswith('/'):
            key = path[1:]  # Remove leading slash
        else:
            key = path

        # Validate key contains only safe characters
        # R2 keys can contain letters, numbers, -, _, ., and /
        if not key:
            return None

        # Additional safety: only return filename (no directory traversal)
        # Settlement vouchers are stored flat without subdirectories
        if '/' in key:
            # If there's a slash, take only the last part (filename)
            key = key.split('/')[-1]

        return key if key else None

    except Exception as e:
        logging.error(f"Error extracting R2 key from URL {url}: {e}")
        return None


async def get_voucher_cleanup_stats() -> dict:
    """
    Get statistics about vouchers that would be cleaned up.

    Returns:
        Dict with stats: total_vouchers, old_vouchers, total_size_estimate
    """
    try:
        retention_hours = Config.VOUCHER_RETENTION_HOURS
        cutoff_time = datetime.now(timezone.utc) - timedelta(hours=retention_hours)

        # Count total vouchers
        total_vouchers = await database.db.settlements.count_documents({
            "voucher_pdf_url": {"$exists": True, "$ne": None, "$ne": ""}
        })

        # Count old vouchers
        old_vouchers = await database.db.settlements.count_documents({
            "voucher_pdf_url": {"$exists": True, "$ne": None, "$ne": ""},
            "created_at": {"$lt": cutoff_time.isoformat()}
        })

        # Estimate average size (assuming ~500KB per voucher PDF)
        avg_size_bytes = 500 * 1024  # 500 KB
        total_size_estimate = old_vouchers * avg_size_bytes

        return {
            "total_vouchers": total_vouchers,
            "old_vouchers": old_vouchers,
            "total_size_estimate_bytes": total_size_estimate,
            "total_size_estimate_mb": round(total_size_estimate / (1024 * 1024), 2),
            "retention_hours": retention_hours,
            "cutoff_time": cutoff_time.isoformat()
        }

    except Exception as e:
        logging.error(f"Error getting voucher cleanup stats: {e}")
        return {
            "total_vouchers": 0,
            "old_vouchers": 0,
            "total_size_estimate_bytes": 0,
            "total_size_estimate_mb": 0,
            "error": str(e)
        }


if __name__ == "__main__":
    # For manual testing
    import asyncio

    async def main():
        print("=== Voucher Cleanup Stats ===")
        stats = await get_voucher_cleanup_stats()
        print(f"Total vouchers: {stats['total_vouchers']}")
        print(f"Old vouchers (> {stats['retention_hours']}h): {stats['old_vouchers']}")
        print(f"Estimated size to free: {stats['total_size_estimate_mb']} MB")

        print("\n=== Running Dry Run ===")
        result = await cleanup_old_vouchers(dry_run=True)
        print(f"Would delete: {result['deleted_count']} vouchers")

        # Uncomment to actually run:
        # print("\n=== Running Actual Cleanup ===")
        # result = await cleanup_old_vouchers(dry_run=False)
        # print(f"Deleted: {result['deleted_count']} vouchers")

    asyncio.run(main())
