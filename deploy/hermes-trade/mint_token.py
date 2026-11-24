#!/usr/bin/env python3
"""Mint a long-lived navrang admin token for the Hermes trade monitor.

Why this script exists
----------------------
Backend default token expiry is Config.ACCESS_TOKEN_EXPIRE_MINUTES = 480
(8 hours) — too short for an unattended monitor. create_access_token()
accepts an explicit expires_delta, so a 30-day token is possible. BUT a
valid JWT alone is NOT enough: backend auth (dependencies.py
validate_authenticated_token) also requires an ACTIVE server-side session
record in db.sessions keyed by SHA-256 of the full token. So this script:

  1. reuses the backend's own create_access_token() (same claims as login),
  2. inserts the matching session record (same shape as session_service),
  3. prints the token to put in deploy/hermes-trade/.env.

The token is revocable like any login: revoke its session from the admin
sessions UI, or run this script with --revoke <token>.

Usage (run on the server, from the repo root, with the backend venv):

  backend/.venv/bin/python deploy/hermes-trade/mint_token.py \
      --username <admin-username> --days 30

Requires backend/.env to be present (Config loads JWT_SECRET_KEY, MONGO_URL,
DB_NAME from it) or those vars exported. Note: importing Config runs the
backend's full Config.validate(), so run this on the server where the normal
backend env exists, not on a bare laptop. Read-only against the broker: this
only touches the users/sessions collections, never Angel One.
"""

import argparse
import asyncio
import sys
from datetime import datetime, timedelta
from pathlib import Path

# Reuse the backend's own config + token creation. backend/app/config loads
# backend/.env itself; importing Config validates JWT_SECRET_KEY is set.
REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "backend"))

from app.config import Config  # noqa: E402
from app.utils.security import create_access_token, hash_string  # noqa: E402


async def mint(username: str, days: int) -> str:
    from pymongo import AsyncMongoClient  # pymongo>=4.13; backend pins 4.20

    client = AsyncMongoClient(Config.MONGO_URL)
    db = client[Config.DB_NAME]
    try:
        user = await db.users.find_one(
            {"username": username, "deleted_at": None}
        )
        if not user:
            raise SystemExit(f"error: no active user '{username}'")
        if user.get("is_active") is False:
            raise SystemExit(f"error: user '{username}' is disabled")
        if user.get("role") != "admin":
            raise SystemExit(
                f"error: user '{username}' has role '{user.get('role')}', "
                "agent-feed requires admin"
            )

        expires_in = timedelta(days=days)
        # Same claim shape as routers/auth.py login(), minus MFA flags which
        # default permissive for non-MFA users.
        token = create_access_token(
            data={
                "sub": user["username"],
                "role": user["role"],
                "allowed_modules": user.get("allowed_modules", []),
                "requires_approval": user.get("requires_approval", True),
                "mfa_verified": True,
                "mfa_required": False,
            },
            expires_delta=expires_in,
        )

        now = datetime.utcnow()
        await db.sessions.insert_one(
            {
                "id": f"sess_hermes_{now.strftime('%Y%m%d%H%M%S%f')}",
                "user_id": user["id"],
                "username": user["username"],
                "full_name": user.get("full_name", user["username"]),
                "session_token": hash_string(token),  # full SHA-256
                "user_agent": "hermes-trade-monitor",
                "device_type": "server",
                "browser": "hermes",
                "os": "docker",
                "ip_address": "",
                "location": "hermes-trade monitor token",
                "login_time": now.isoformat(),
                "last_activity": now.isoformat(),
                "expires_at": (now + expires_in).isoformat(),
                "is_active": True,
                "revoked": False,
                "revoke_reason": None,
                "login_successful": True,
                "failed_attempts": 0,
            }
        )
        return token
    finally:
        await client.close()


async def revoke(token: str) -> None:
    from pymongo import AsyncMongoClient

    client = AsyncMongoClient(Config.MONGO_URL)
    db = client[Config.DB_NAME]
    try:
        res = await db.sessions.update_one(
            {"session_token": hash_string(token)},
            {"$set": {"is_active": False, "revoked": True,
                      "revoke_reason": "mint_token.py --revoke"}},
        )
        print(f"revoked {res.modified_count} session(s)")
    finally:
        await client.close()


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("--username", help="admin username to mint the token for")
    p.add_argument("--days", type=int, default=30, help="token lifetime (default 30)")
    p.add_argument("--revoke", metavar="TOKEN", help="revoke a previously minted token")
    args = p.parse_args()

    if args.revoke:
        asyncio.run(revoke(args.revoke))
        return
    if not args.username:
        p.error("--username is required (or use --revoke TOKEN)")
    if not 1 <= args.days <= 90:
        p.error("--days must be between 1 and 90")

    token = asyncio.run(mint(args.username, args.days))
    print(f"# {args.days}-day admin token for '{args.username}'. "
          "Put this in deploy/hermes-trade/.env as NAVRANG_ADMIN_TOKEN:")
    print(token)


if __name__ == "__main__":
    main()