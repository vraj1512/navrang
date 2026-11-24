"""Mint (or rotate) the Godview trade-proxy service session.

The GEV panel on the VPS proxies read-only angel-trade API calls with a
server-side admin JWT (`NAVRANG_TRADE_TOKEN`). A bare JWT is not enough:
`validate_authenticated_token` requires an active `sessions` row keyed by
the full token hash. This script creates that pair exactly like a login
does, tags it as the Godview service, and prints ONLY the token to stdout
so the installer can capture it into a 0600 env file.

Run inside the backend container:
    docker exec nj-backend python scripts/godview_trade_token.py --username <admin> [--days 30]

Revoking the printed session in Settings > Sessions immediately kills the
proxy's access; rerun this script to mint a fresh pair.
"""

import argparse
import asyncio
from datetime import timedelta

from app import database
from app.dependencies import get_user_from_db
from app.services.session_service import create_authenticated_session
from app.utils.security import create_access_token


class _ServiceRequest:
    """Minimal Request stand-in: create_authenticated_session only reads
    headers and client.host. The session is labelled as the Godview service."""

    headers = {"user-agent": "godview-trade-proxy (server-side service)"}

    class client:  # noqa: N801 - mimics Request.client
        host = "127.0.0.1"


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--username", required=True, help="admin username to act as")
    parser.add_argument("--days", type=int, default=30, help="session lifetime in days")
    args = parser.parse_args()

    await database.connect_to_mongodb()
    user = await get_user_from_db(args.username)
    if user is None:
        raise SystemExit(f"user not found or inactive: {args.username}")
    if str(user.get("role")) not in ("admin", "UserRole.ADMIN"):
        raise SystemExit("the Godview trade proxy needs an admin account")

    expires_in = timedelta(days=args.days)
    token = create_access_token(
        data={
            "sub": user["username"],
            "role": user["role"],
            "allowed_modules": user.get("allowed_modules", []),
            "requires_approval": user.get("requires_approval", True),
            "mfa_verified": True,
            "mfa_required": user.get("mfa_enabled", False),
        },
        expires_delta=expires_in,
    )
    session = await create_authenticated_session(
        access_token=token,
        user=user,
        request=_ServiceRequest(),
        expires_in=expires_in,
    )
    await database.db.sessions.update_one(
        {"session_token": session.session_token, "user_id": user["id"]},
        {"$set": {"service": "godview-trade-proxy"}},
    )
    # Token only, nothing else: the caller redirects stdout into a 0600 file.
    print(token)


if __name__ == "__main__":
    asyncio.run(main())
