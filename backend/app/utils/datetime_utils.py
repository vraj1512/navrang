"""
Datetime utilities for consistent timezone handling across the application.

All timestamps in the Navrang Jewellers app use IST (Asia/Kolkata) timezone.
"""
from datetime import datetime, timezone
import pytz

# IST Timezone - Asia/Kolkata (UTC+5:30)
IST = pytz.timezone('Asia/Kolkata')


def get_ist_now():
    """
    Get current datetime in IST timezone.

    Returns:
        datetime: Current datetime with IST timezone
    """
    return datetime.now(IST)


def get_ist_now_isoformat():
    """
    Get current datetime in IST timezone as ISO format string.

    Returns:
        str: Current datetime in ISO format with IST timezone
    """
    return get_ist_now().isoformat()


def utc_to_ist(utc_dt):
    """
    Convert UTC datetime to IST timezone.

    Args:
        utc_dt (datetime): UTC datetime object

    Returns:
        datetime: Datetime converted to IST timezone
    """
    if utc_dt.tzinfo is None:
        # If naive datetime, assume it's UTC
        utc_dt = pytz.utc.localize(utc_dt)
    return utc_dt.astimezone(IST)


def ist_to_utc(ist_dt):
    """
    Convert IST datetime to UTC timezone.

    Args:
        ist_dt (datetime): IST datetime object

    Returns:
        datetime: Datetime converted to UTC timezone
    """
    if ist_dt.tzinfo is None:
        # If naive datetime, assume it's IST
        ist_dt = IST.localize(ist_dt)
    return ist_dt.astimezone(pytz.utc)
