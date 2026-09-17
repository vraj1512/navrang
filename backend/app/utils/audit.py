"""
Audit Logging System

Tracks all user actions for security and compliance.
"""

import logging
import uuid
from typing import Optional

from ..database import get_database
from app.utils.datetime_utils import get_ist_now_isoformat


async def create_audit_log(
    action: str,
    resource_type: str,
    resource_id: Optional[str] = None,
    user: Optional[dict] = None,
    details: Optional[dict] = None,
    ip_address: Optional[str] = None,
    firm_id: str = "NJ",
    session=None,
):
    """
    Create an audit log entry for security and compliance tracking

    Args:
        action: Action performed (e.g., 'create', 'update', 'delete', 'login', 'payment')
        resource_type: Type of resource (e.g., 'user', 'customer', 'debit', 'settlement')
        resource_id: ID of the affected resource
        user: User who performed the action
        details: Additional details about the action
        ip_address: IP address of the request
        firm_id: Firm context for multi-firm support ("NJ" or "IE1", defaults to "NJ")
        session: Optional MongoDB ClientSession. When provided the audit insert
            joins the caller's transaction, so the audit entry commits or
            rolls back together with the business writes it describes.

    Example:
        await create_audit_log(
            action='payment',
            resource_type='settlement',
            resource_id=settlement_id,
            user=current_user,
            details={'amount': 50000, 'type': 'cash'},
            ip_address=request.client.host
        )
    """
    try:
        db = get_database()

        audit_entry = {
            "id": str(uuid.uuid4()),
            "timestamp": get_ist_now_isoformat(),
            "action": action,
            "resource_type": resource_type,
            "resource_id": resource_id,
            "user_id": user.get("id") if user else None,
            "username": user.get("username") if user else "system",
            "user_role": user.get("role") if user else None,
            "details": details or {},
            "ip_address": ip_address,
            "firm_id": firm_id
        }

        # Insert into audit_logs collection
        await db.audit_logs.insert_one(audit_entry, session=session)
        logging.debug(f"Audit log created: {action} for user {audit_entry['username']}")

        # Also log critical actions to application logs
        if action in ['delete', 'login_failed', 'password_reset', 'payment']:
            logging.warning(f"🔔 AUDIT: {action} on {resource_type} by {audit_entry['username']}")

    except Exception as e:
        if session is not None:
            # Transactional callers (financial writes) explicitly joined a Mongo
            # transaction. A lost audit entry for a money operation IS data loss
            # — the books would show a change with no trace of who made it.
            # Re-raise so the surrounding transaction rolls back everything.
            raise
        # Never fail the main operation due to audit logging error
        logging.error(f"Failed to create audit log for {action}: {str(e)}", exc_info=True)
