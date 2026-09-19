"""
Cloudflare R2 File Storage Service

Manages file uploads to Cloudflare R2 (S3-compatible object storage).
"""

import asyncio
import boto3
from botocore.config import Config as BotoConfig  # 🚨 P1 FIX: For timeout configuration
import logging
import threading  # 🚨 P0 FIX: Thread safety for client initialization
from fastapi import HTTPException

from ..config import Config


# R2 client (lazy initialization)
s3_client = None
# 🚨 P0 FIX: Thread lock to prevent race condition in client initialization
_client_lock = threading.Lock()


def get_r2_client():
    """
    Get or create R2 client (lazy initialization)

    🚨 P0 FIX: Now thread-safe with double-checked locking pattern

    Returns:
        boto3.client: S3-compatible client for Cloudflare R2

    Raises:
        HTTPException: If R2 is not configured or initialization fails
    """
    global s3_client

    # Double-checked locking: First check without lock for performance
    if s3_client is None:
        # 🚨 P0 FIX: Acquire lock to prevent race condition
        with _client_lock:
            # Second check with lock (another thread might have initialized it)
            if s3_client is None:
                # Check if credentials are configured
                if Config.R2_ACCOUNT_ID == 'YOUR_ACCOUNT_ID':
                    raise HTTPException(
                        status_code=500,
                        detail="Cloudflare R2 is not configured. Please add your R2 credentials to backend/.env file."
                    )

                try:
                    # 🚨 P1 FIX: Add timeout configuration to prevent hung uploads
                    boto_config = BotoConfig(
                        connect_timeout=10,  # 10 seconds to establish connection
                        read_timeout=300,    # 5 minutes for file upload/download
                        retries={
                            'max_attempts': 3,
                            'mode': 'standard'
                        }
                    )

                    s3_client = boto3.client(
                        's3',
                        endpoint_url=f'https://{Config.R2_ACCOUNT_ID}.r2.cloudflarestorage.com',
                        aws_access_key_id=Config.R2_ACCESS_KEY_ID,
                        aws_secret_access_key=Config.R2_SECRET_ACCESS_KEY,
                        region_name='auto',
                        config=boto_config
                    )
                    logging.info("✅ R2 client initialized successfully with timeout config")

                except Exception as e:
                    logging.error(f"❌ Failed to initialize R2 client: {e}")
                    raise HTTPException(
                        status_code=500,
                        detail=f"Failed to initialize R2 client: {str(e)}"
                    )

    return s3_client


def delete_file_from_r2(file_url: str, max_retries: int = 3) -> bool:
    """
    Delete a file from R2 storage given its public URL or key, with retries.

    Args:
        file_url: Full public URL, API path, or object key
        max_retries: Number of retry attempts (default: 3)

    Returns:
        bool: True if deletion succeeded, False otherwise
    """
    if not file_url:
        return False

    # Extract object key with robust URL parsing
    object_key = file_url

    if file_url.startswith('http'):
        # Try .r2.dev/ format first (public R2 URLs)
        if '.r2.dev/' in file_url:
            object_key = file_url.split('.r2.dev/', 1)[1]
        # Try .r2.cloudflarestorage.com/ format (R2 endpoint URLs)
        elif '.r2.cloudflarestorage.com/' in file_url:
            parts = file_url.split('.r2.cloudflarestorage.com/', 1)
            if len(parts) == 2:
                path_parts = parts[1].split('/', 1)
                object_key = path_parts[1] if len(path_parts) > 1 else path_parts[0]
        else:
            # Custom domain: https://domain.com/key
            from urllib.parse import urlparse
            parsed = urlparse(file_url)
            object_key = parsed.path.lstrip('/')

    elif file_url.startswith('/api/images/'):
        object_key = file_url.replace('/api/images/', '', 1)

    # Try deletion with retries
    for attempt in range(max_retries):
        try:
            # Get R2 client and delete
            client = get_r2_client()
            client.delete_object(
                Bucket=Config.R2_BUCKET_NAME,
                Key=object_key
            )

            logging.info(f"✅ Deleted file from R2: {object_key}")
            return True

        except Exception as e:
            if attempt < max_retries - 1:
                logging.warning(f"⚠️ Retry {attempt + 1}/{max_retries} for {object_key}: {e}")
                # Continue to next retry
            else:
                # Final attempt failed
                logging.error(f"❌ Failed to delete file from R2 after {max_retries} attempts: {file_url} - {e}")
                return False

    return False


def delete_files_from_r2(file_urls: list[str]) -> dict:
    """
    Delete multiple files from R2 storage with aggressive retry.

    Args:
        file_urls: List of full public URLs

    Returns:
        dict: {
            "deleted": int,
            "failed": int,
            "failed_urls": list[str]  # URLs that failed after all retries
        }
    """
    deleted_count = 0
    failed_count = 0
    failed_urls = []

    logging.info(f"🗑️ Batch deleting {len(file_urls)} files from R2...")

    for url in file_urls:
        if delete_file_from_r2(url, max_retries=3):
            deleted_count += 1
        else:
            failed_count += 1
            failed_urls.append(url)
            logging.error(f"💰 COST ALERT: Failed to delete {url} - will cost $$$ in R2 storage!")

    if failed_urls:
        logging.error(f"💸 URGENT: {len(failed_urls)} orphaned images in R2 - MANUAL CLEANUP NEEDED:")
        for url in failed_urls:
            logging.error(f"  🔗 {url}")

    return {
        "deleted": deleted_count,
        "failed": failed_count,
        "failed_urls": failed_urls
    }


def generate_presigned_url(object_key: str, expires_in: int = 3600) -> str:
    """
    🔒 SECURITY: Generate a temporary signed URL for private R2 files
    
    This allows authenticated users to access private images/PDFs without making bucket public.
    
    Args:
        object_key: R2 object key (e.g., "uploads/orders/design123.jpg")
        expires_in: URL validity in seconds (default: 3600 = 1 hour)
    
    Returns:
        str: Temporary signed URL that expires after specified time
    
    Example:
        url = generate_presigned_url("uploads/orders/design.jpg", expires_in=3600)
        # Returns: https://...r2.cloudflarestorage.com/...?X-Amz-Signature=...
        # URL works for 1 hour, then expires
    
    Security Notes:
        - URL includes cryptographic signature (cannot be forged)
        - Expires after specified time (default 1 hour)
        - No credentials exposed in URL
        - User must be authenticated to call this function (enforced by API endpoint)
    """
    try:
        client = get_r2_client()
        
        # Generate presigned URL
        url = client.generate_presigned_url(
            'get_object',
            Params={
                'Bucket': Config.R2_BUCKET_NAME,
                'Key': object_key
            },
            ExpiresIn=expires_in
        )
        
        logging.info(f"✅ Generated signed URL for {object_key} (expires in {expires_in}s)")
        return url
        
    except Exception as e:
        logging.error(f"❌ Failed to generate signed URL for {object_key}: {e}")
        raise HTTPException(
            status_code=500,
            detail=f"Failed to generate signed URL: {str(e)}"
        )


def extract_r2_key_from_url(file_url: str) -> str:
    """
    Extract R2 object key from full R2 URL

    DELEGATES to the canonical parser in app.utils.image_utils, which handles
    every dialect actually present in the DB (bare keys, images.nj.zexus.co
    public URLs, /api/images/ proxy paths, r2.dev / cloudflarestorage URLs).
    The previous local implementation only knew r2.dev-style URLs and returned
    full URLs UNCHANGED for anything else — which made R2 CopyObject fail with
    NoSuchKey during supplier purge (Maangalya, Sep 2026).

    Args:
        file_url: Full R2 URL (e.g., "https://images.nj.zexus.co/file.jpg"
                  or "https://pub-xxx.r2.dev/uploads/design.jpg")

    Returns:
        str: Object key (e.g., "file.jpg"); falls back to the input string
             if nothing can be extracted (never raises).
    """
    from app.utils.image_utils import extract_r2_key_from_url as _robust_extract
    try:
        key = _robust_extract(file_url)
    except Exception:
        key = None
    return key or (file_url or "")


async def list_r2_objects() -> list[dict]:
    """List every object in the R2 bucket.

    Runs the synchronous boto3 paginator in a thread-pool so it doesn't block
    the FastAPI event loop. Returns a list of dicts with `key`, `size` (bytes),
    and `last_modified` (ISO-8601 string). Returns [] on any error so callers
    can degrade gracefully.
    """
    try:
        client = get_r2_client()
        bucket = Config.R2_BUCKET_NAME

        def _paginate() -> list[dict]:
            result: list[dict] = []
            paginator = client.get_paginator("list_objects_v2")
            for page in paginator.paginate(Bucket=bucket):
                for obj in page.get("Contents", []):
                    result.append({
                        "key": obj["Key"],
                        "size": obj["Size"],
                        "last_modified": obj["LastModified"].isoformat(),
                    })
            return result

        return await asyncio.to_thread(_paginate)

    except Exception as exc:
        logging.error(f"list_r2_objects failed: {exc}")
        return []
