"""
Presigned URL Utilities

Generates short-lived presigned URLs for Cloudflare R2 objects.
Allows secure, temporary access to private R2 files without proxying.
"""

import logging
from ..services.r2_service import get_r2_client
from ..config import Config


def get_presigned_url(
    object_key: str,
    expiration_seconds: int = 300,
    http_method: str = 'GET'
) -> str:
    """
    Generate presigned URL for R2 object (5-minute expiry).
    
    Args:
        object_key: R2 object key (e.g., "20251223_070215_abc.jpg")
        expiration_seconds: URL validity (default 300 = 5 min)
        http_method: HTTP method (default 'GET')
    
    Returns:
        Presigned URL with query params for authentication
        
    Security:
    - Signed with R2 credentials
    - Cannot be forged
    - Expires after 5 minutes
    
    Example:
        >>> url = get_presigned_url("20251223_070215_abc.jpg")
        >>> # Returns: https://bucket.r2.cloudflarestorage.com/...?X-Amz-Algorithm=...
    """
    try:
        client = get_r2_client()

        presigned_url = client.generate_presigned_url(
            'get_object',
            Params={
                'Bucket': Config.R2_BUCKET_NAME,
                'Key': object_key
            },
            ExpiresIn=expiration_seconds,
            HttpMethod=http_method
        )

        logging.debug(f"✅ Presigned URL generated for {object_key} (expires in {expiration_seconds}s)")
        return presigned_url

    except Exception as e:
        logging.error(f"❌ Presigned URL generation failed for {object_key}: {e}")
        raise
