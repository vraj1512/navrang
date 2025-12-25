"""
Image Utility Functions

Handles image URL parsing and conversion for R2 storage.
"""

from urllib.parse import urlparse
from typing import Optional


def extract_r2_key_from_url(url: str) -> Optional[str]:
    """
    Extract R2 object key (filename) from any URL format.

    Handles:
    - Old R2 public URLs: https://images.nj.zexus.co/file.jpg → file.jpg
    - New API URLs: /api/images/file.jpg → file.jpg
    - Full API URLs: http://localhost:8000/api/images/file.jpg → file.jpg
    - Relative paths: /uploads/file.jpg → file.jpg
    - Just filenames: file.jpg → file.jpg

    Args:
        url: Image URL in any format

    Returns:
        R2 object key (just the filename), or None if invalid

    Examples:
        >>> extract_r2_key_from_url('/api/images/test.jpg')
        'test.jpg'
        >>> extract_r2_key_from_url('https://images.nj.zexus.co/old.jpg')
        'old.jpg'
        >>> extract_r2_key_from_url('simple.jpg')
        'simple.jpg'
    """
    if not url:
        return None

    # If it's an API URL, extract filename after /api/images/
    if '/api/images/' in url:
        parts = url.split('/api/images/')
        filename = parts[-1]
        # Remove query parameters
        return filename.split('?')[0]

    # For other URLs, parse and get just the filename
    parsed = urlparse(url)
    key = parsed.path.lstrip('/')

    # If the key has path components (like "uploads/file.jpg"), take just the filename
    # R2 keys are just the filename without subdirectories
    if '/' in key:
        key = key.split('/')[-1]

    # Remove query parameters
    key = key.split('?')[0]

    return key if key else None
