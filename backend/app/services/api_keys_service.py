"""Public API keys: scoped, revocable, read-only.

The public REST API is how the shop's own tools (a spreadsheet, a dealer's
dashboard, a stock script) read WhatsApp data without borrowing a staff login.
That makes a key the only thing standing between the outside world and the
customer list, so three rules are enforced here rather than hoped for:

  - the full key is shown exactly once, at creation; only its SHA-256 hash and
    a short prefix survive in the database,
  - a revoked key stops working immediately, without waiting for anything to
    expire,
  - keys are born read-only. There is no send path behind a key, so a leaked
    one cannot message a customer.

The router turns a ValueError into a 400 and a missing row into a 404; nothing
here speaks HTTP, so the same functions stay usable from a seed script or a
future CLI.
"""

from __future__ import annotations

import logging
import secrets
import uuid
from typing import Any, Dict, List, Optional

from app import database
from app.utils.datetime_utils import get_ist_now_isoformat
from app.utils.security import hash_string

logger = logging.getLogger(__name__)

# Every key carries this marker so a leaked string is recognisable in logs and
# secret scanners. It is also what authenticate() screens on before hashing.
KEY_PREFIX = "njw_live_"
# secrets.token_urlsafe(24) yields 32 url-safe characters.
KEY_RANDOM_BYTES = 24
# First 10 characters, e.g. "njw_live_a", enough to identify a key in a list
# without being enough to guess the rest.
PREFIX_CHARS = 10
KEY_NAME_MAX = 80
DEFAULT_SCOPES = ["read"]


def _now() -> str:
    return get_ist_now_isoformat()


def generate_key() -> str:
    """A fresh, unguessable key: prefix plus 32 url-safe random characters."""
    return KEY_PREFIX + secrets.token_urlsafe(KEY_RANDOM_BYTES)


def _mask(doc: Dict[str, Any]) -> Dict[str, Any]:
    """What a listing may show. Never the hash, never the full key."""
    return {
        "id": doc.get("id"),
        "name": doc.get("name") or "",
        "prefix": doc.get("prefix") or "",
        "scopes": list(doc.get("scopes") or DEFAULT_SCOPES),
        "created_by": doc.get("created_by"),
        "created_at": doc.get("created_at"),
        "last_used_at": doc.get("last_used_at"),
        "revoked": bool(doc.get("revoked")),
        "revoked_at": doc.get("revoked_at"),
    }


async def create_key(name: str, user: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Mint a key. The full value is in the return and nowhere else, ever.

    The caller (the admin screen) shows it once; a lost key is revoked and
    replaced rather than looked up, because the hash cannot be reversed.
    """
    clean_name = str(name or "").strip()
    if not clean_name:
        raise ValueError("Give the key a name so you can tell them apart.")
    if len(clean_name) > KEY_NAME_MAX:
        raise ValueError(f"Keep the name to {KEY_NAME_MAX} characters or fewer.")

    full_key = generate_key()
    now = _now()
    doc: Dict[str, Any] = {
        "id": str(uuid.uuid4()),
        "name": clean_name,
        "prefix": full_key[:PREFIX_CHARS],
        "key_hash": hash_string(full_key),
        "scopes": list(DEFAULT_SCOPES),
        "created_by": (user or {}).get("username") or (user or {}).get("id"),
        "created_at": now,
        "last_used_at": None,
        "revoked": False,
        "revoked_at": None,
    }
    await database.db.api_keys.insert_one(dict(doc))

    return {
        "key": full_key,
        "id": doc["id"],
        "prefix": doc["prefix"],
        "name": doc["name"],
        "scopes": doc["scopes"],
        "created_at": now,
    }


async def list_keys() -> List[Dict[str, Any]]:
    """Every key, newest first, masked. Empty DB or a dead collection is [].

    A listing is a read, so it must not 500 the admin screen just because the
    collection has not been created yet.
    """
    try:
        rows = [d async for d in database.db.api_keys.find({}, {"_id": 0})]
    except Exception:
        logger.warning("api_keys listing failed; returning empty list", exc_info=True)
        return []
    rows.sort(key=lambda d: str(d.get("created_at") or ""), reverse=True)
    return [_mask(d) for d in rows]


async def revoke_key(key_id: str) -> Optional[Dict[str, Any]]:
    """Mark a key revoked. Returns the masked row, or None if it never existed.

    Revocation flips a flag rather than deleting the row, so the audit trail of
    what was created, by whom, survives the key itself.
    """
    try:
        doc = await database.db.api_keys.find_one({"id": key_id}, {"_id": 0})
    except Exception:
        logger.warning("api_keys lookup failed during revoke", exc_info=True)
        return None
    if not doc:
        return None

    if not doc.get("revoked"):
        revoked_at = _now()
        try:
            await database.db.api_keys.update_one(
                {"id": key_id},
                {"$set": {"revoked": True, "revoked_at": revoked_at}},
            )
        except Exception:
            logger.warning("api_keys revoke write failed", exc_info=True)
            return None
        doc["revoked"] = True
        doc["revoked_at"] = revoked_at

    return _mask(doc)


async def authenticate(api_key: Optional[str]) -> Optional[Dict[str, Any]]:
    """Resolve a presented key to its record, or None.

    Unknown, malformed and revoked all collapse to None so a caller cannot tell
    a wrong key from a revoked one. On success the last-used stamp is written
    best-effort: a failed bookkeeping write must not deny a valid read.
    """
    raw = str(api_key or "").strip()
    if not raw or not raw.startswith(KEY_PREFIX):
        return None

    try:
        doc = await database.db.api_keys.find_one(
            {"key_hash": hash_string(raw)}, {"_id": 0}
        )
    except Exception:
        logger.warning("api_keys lookup failed during authenticate", exc_info=True)
        return None

    if not doc or doc.get("revoked"):
        return None

    try:
        await database.db.api_keys.update_one(
            {"id": doc.get("id")}, {"$set": {"last_used_at": _now()}}
        )
    except Exception:
        logger.warning("api_keys last_used_at write failed", exc_info=True)

    return _mask(doc)
