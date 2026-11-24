"""
One-pass ZB catalog sync (sync entry point for cron / docker / debug).

Usage (from backend/):
    python -m app.scripts.zb_sync_once        # async path
or via the sync wrapper:
    python -c "from app.services.zb_catalog_sync import run_sync_once_sync; print(run_sync_once_sync())"

Requirements: ZB_MIRROR_ENABLED=true, ZB_PHONE set, a token stored in
`navrang_zb_mirror.zb_auth_state` (login via /api/zb/login or the captured
x-token ingested by the capture pipeline).
"""
import asyncio
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from app import zb_mirror  # noqa: E402


async def main():
    await zb_mirror.connect_to_zb_mirror()
    if zb_mirror.get_mirror_db() is None:
        print("ZB mirror not ready (ZB_MIRROR_ENABLED=false or Mongo down)")
        return
    from app.services.zb_catalog_sync import sync_catalog_once
    summary = await sync_catalog_once()
    print("sync summary:", summary)
    await zb_mirror.close_zb_mirror()


if __name__ == "__main__":
    asyncio.run(main())