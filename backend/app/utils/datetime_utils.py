"""
Datetime utilities for consistent timezone handling across the application.

All timestamps in the Navrang Jewellers app use IST (Asia/Kolkata) timezone.
SECURITY FIX #4: Added timezone validation helpers to prevent timezone drift in reports.
"""
from datetime import datetime, timezone, date, timedelta
from typing import Optional, Tuple
import pytz
import logging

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


# ============================================================================
# SECURITY FIX #4: TIMEZONE VALIDATION HELPERS
# ============================================================================

def get_ist_date_range(report_date: date) -> Tuple[datetime, datetime]:
    """
    Get IST timezone-aware start and end datetime for a given date.
    
    SECURITY FIX #4: Use this for reports to ensure consistent date boundaries.
    Prevents transactions from "disappearing" due to UTC/IST mismatch.
    
    Args:
        report_date: The date to get range for
        
    Returns:
        Tuple of (start_datetime, end_datetime) both in IST
        
    Example:
        start, end = get_ist_date_range(date(2025, 1, 15))
        # start = 2025-01-15 00:00:00+05:30
        # end = 2025-01-16 00:00:00+05:30
    """
    start_dt = IST.localize(datetime.combine(report_date, datetime.min.time()))
    end_dt = IST.localize(datetime.combine(report_date + timedelta(days=1), datetime.min.time()))
    return start_dt, end_dt


def get_ist_month_range(year: int, month: int) -> Tuple[datetime, datetime]:
    """
    Get IST timezone-aware start and end datetime for a given month.
    
    Args:
        year: Year (e.g., 2025)
        month: Month (1-12)
        
    Returns:
        Tuple of (start_datetime, end_datetime) both in IST
    """
    start_dt = IST.localize(datetime(year, month, 1))
    
    # Calculate end of month
    if month == 12:
        end_dt = IST.localize(datetime(year + 1, 1, 1))
    else:
        end_dt = IST.localize(datetime(year, month + 1, 1))
    
    return start_dt, end_dt


def validate_datetime_timezone(dt: datetime, expected_tz: str = "IST") -> bool:
    """
    Validate that a datetime has the expected timezone.
    
    Args:
        dt: Datetime to validate
        expected_tz: Expected timezone ("IST" or "UTC")
        
    Returns:
        True if timezone matches, False otherwise
    """
    if dt.tzinfo is None:
        logging.warning(f"Naive datetime detected (no timezone): {dt}")
        return False
    
    tz_name = str(dt.tzinfo)
    
    if expected_tz == "IST":
        return "Asia/Kolkata" in tz_name or "+05:30" in str(dt)
    elif expected_tz == "UTC":
        return "UTC" in tz_name or "+00:00" in str(dt)
    
    return False


def ensure_ist_aware(dt: Optional[datetime]) -> Optional[datetime]:
    """
    Ensure a datetime is IST timezone-aware.
    
    Args:
        dt: Datetime to check (can be naive or aware)
        
    Returns:
        IST-aware datetime, or None if input was None
    """
    if dt is None:
        return None
    
    if dt.tzinfo is None:
        # Assume naive datetime is IST (common in this application)
        logging.debug(f"Converting naive datetime to IST: {dt}")
        return IST.localize(dt)
    
    # Convert to IST if different timezone
    return dt.astimezone(IST)
