"""
notify_user — single entry point to notify a user.

Writes a persistent per-user `notifications` document (for the in-app feed/bell)
AND fires a web-push (for closed-app delivery). Both are best-effort and fully
swallowed: calling this must NEVER break the business operation that triggered
it. Wrap the call site in try/except too for belt-and-suspenders.

This is purely additive — it touches only the new `notifications` and
`push_subscriptions` collections, never any financial record.
"""
import logging
import uuid

from app import database
from app.utils.datetime_utils import get_ist_now_isoformat
from app.utils.push import send_web_push_to_user


async def create_notification(user_id: str, title: str, body: str = "",
                              url: str = "/", ntype: str = "general") -> bool:
    """Insert one in-app notification doc. Returns True on success."""
    if not user_id:
        return False
    try:
        await database.db.notifications.insert_one({
            "id": str(uuid.uuid4()),
            "user_id": user_id,
            "type": ntype,
            "title": title,
            "body": body,
            "url": url,
            "read": False,
            "created_at": get_ist_now_isoformat(),
        })
        return True
    except Exception as e:
        logging.warning(f"notify: create_notification failed: {e}")
        return False


async def notify_user(user_id: str, title: str, body: str = "",
                      url: str = "/", ntype: str = "general", tag: str = "") -> dict:
    """Create an in-app record and attempt web-push, reporting separate counts."""
    result = {"in_app": 0, "push_accepted": 0}
    try:
        result["in_app"] = int(await create_notification(user_id, title, body, url, ntype))
    except Exception as e:
        logging.warning(f"notify: in-app record failed: {e}")
    try:
        result["push_accepted"] = await send_web_push_to_user(user_id, title, body, url=url, tag=tag or ntype)
    except Exception as e:
        logging.warning(f"notify: push failed: {e}")
    return result


async def notify_admins(title: str, body: str = "", url: str = "/",
                        ntype: str = "general", tag: str = "") -> dict:
    """Notify active admins, reporting in-app inserts and push-service accepts."""
    result = {"admins": 0, "in_app": 0, "push_accepted": 0}
    try:
        # Legacy admin rows carry is_active = null (missing), not True. Filtering
        # on True silently notified nobody: every approval request landed with no
        # alert for the owner. Treat only an explicit False as inactive.
        admins = await database.db.users.find(
            {"role": "admin", "is_active": {"$ne": False}, "deleted_at": None}, {"id": 1}
        ).to_list(length=50)
        result["admins"] = len(admins)
        for admin in admins:
            delivery = await notify_user(admin.get("id"), title, body, url, ntype, tag)
            result["in_app"] += delivery["in_app"]
            result["push_accepted"] += delivery["push_accepted"]
    except Exception as e:
        logging.warning(f"notify_admins failed: {e}")
    return result


async def notify_username(username: str, title: str, body: str = "", url: str = "/",
                          ntype: str = "general", tag: str = "") -> None:
    """Notify a single user looked up by username. Best-effort, never raises."""
    if not username:
        return
    try:
        u = await database.db.users.find_one(
            {"username": username, "deleted_at": None}, {"id": 1}
        )
        if u and u.get("id"):
            await notify_user(u["id"], title, body, url, ntype, tag)
    except Exception as e:
        logging.warning(f"notify_username failed: {e}")


async def notify_roles(roles: list, title: str, body: str = "", url: str = "/",
                       ntype: str = "general", tag: str = "") -> None:
    """Notify every active user with one of the given roles. Never raises."""
    try:
        users = await database.db.users.find(
            {"role": {"$in": roles}, "is_active": True, "deleted_at": None}, {"id": 1}
        ).to_list(length=200)
        for u in users:
            await notify_user(u.get("id"), title, body, url, ntype, tag)
    except Exception as e:
        logging.warning(f"notify_roles failed: {e}")
