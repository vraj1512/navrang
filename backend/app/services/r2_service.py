"""
Cloudflare R2 File Storage Service

Manages file uploads to Cloudflare R2 (S3-compatible object storage).
"""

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


def delete_file_from_r2(file_url: str) -> bool:
    """
    Delete a file from R2 storage given its public URL.

    Args:
        file_url: Full public URL of the file (e.g., https://pub-xxx.r2.dev/images/abc123.jpg)

    Returns:
        bool: True if deletion succeeded, False otherwise

    Example:
        delete_file_from_r2("https://pub-xxx.r2.dev/images/photo.jpg")
    """
    try:
        if not file_url or not file_url.startswith('http'):
            logging.warning(f"Invalid file URL for deletion: {file_url}")
            return False

        # Extract the object key from the URL
        # URL format: https://pub-xxx.r2.dev/path/to/file.jpg
        # We need: path/to/file.jpg
        parts = file_url.split('.r2.dev/')
        if len(parts) < 2:
            logging.warning(f"Could not parse R2 URL: {file_url}")
            return False

        object_key = parts[1]

        # Get R2 client and delete
        client = get_r2_client()
        client.delete_object(
            Bucket=Config.R2_BUCKET_NAME,
            Key=object_key
        )

        logging.info(f"✅ Deleted file from R2: {object_key}")
        return True

    except Exception as e:
        logging.error(f"❌ Failed to delete file from R2: {file_url} - {e}")
        return False


def delete_files_from_r2(file_urls: list[str]) -> dict:
    """
    Delete multiple files from R2 storage.

    Args:
        file_urls: List of full public URLs

    Returns:
        dict: {"deleted": int, "failed": int}
    """
    deleted_count = 0
    failed_count = 0

    for url in file_urls:
        if delete_file_from_r2(url):
            deleted_count += 1
        else:
            failed_count += 1

    return {"deleted": deleted_count, "failed": failed_count}
