"""
Zaveri Bazaar Mirror database — isolated storage for ZB wholesale data.

Isolation contract (owner decision, 2026-11-21):
  - Zaveri Bazaar wholesale data NEVER shares a database with Navrang
    production (`navratna_production`). Everything ZB-related lives in
    `navrang_zb_mirror` (Config.ZB_MIRROR_DB_NAME).
  - Only the zb-sync worker writes to the mirror; app routes only read it
    through /api/zb/*; production collections never embed ZB payloads.
  - A mirror outage must never block the main application: all connect/index
    helpers here fail soft (log, disable, continue).

This module mirrors the conventions of `database.py` but points at the
separate mirror database.
"""

import logging
from motor.motor_asyncio import AsyncIOMotorClient
from pymongo.errors import OperationFailure

from .config import Config

logger = logging.getLogger(__name__)

mirror_client: AsyncIOMotorClient = None
mirror_db = None
mirror_ready = False


def mirror_enabled() -> bool:
    return bool(Config.ZB_MIRROR_ENABLED) and bool(Config.ZB_MIRROR_DB_NAME)


def get_mirror_db():
    """Return the mirror DB handle, or None (never raises)."""
    return mirror_db if mirror_ready else None


async def connect_to_zb_mirror():
    """Connect to the isolated ZB mirror database. Fail soft."""
    global mirror_client, mirror_db, mirror_ready
    if not mirror_enabled():
        logger.info("ℹ️  ZB mirror disabled (ZB_MIRROR_ENABLED is false)")
        return
    try:
        url = Config.ZB_MIRROR_MONGO_URL or Config.MONGO_URL
        mirror_client = AsyncIOMotorClient(
            url,
            serverSelectionTimeoutMS=5000,
            connectTimeoutMS=5000,
            socketTimeoutMS=30000,
            maxPoolSize=5,
            minPoolSize=0,
            maxIdleTimeMS=45000,
        )
        mirror_db = mirror_client[Config.ZB_MIRROR_DB_NAME]
        await mirror_client.admin.command("ping")
        await create_zb_mirror_indexes()
        mirror_ready = True
        logger.info("✅ ZB mirror connected: %s", Config.ZB_MIRROR_DB_NAME)
    except Exception as exc:  # noqa: BLE001 - intentional fail-soft boundary
        mirror_ready = False
        logger.warning("⚠️  ZB mirror unavailable (%s); mirror features disabled", str(exc)[:120])


async def close_zb_mirror():
    global mirror_client, mirror_db, mirror_ready
    if mirror_client:
        mirror_client.close()
    mirror_client = None
    mirror_db = None
    mirror_ready = False


async def create_zb_mirror_indexes():
    """Idempotent indexes for the mirror collections (mirror DB only)."""
    if mirror_db is None:
        return

    async def safe_index(collection, keys, unique=False, name=None, sparse=False, partial=None):
        kwargs = {"unique": unique, "name": name}
        if sparse:
            kwargs["sparse"] = sparse
        if partial is not None:
            kwargs["partialFilterExpression"] = partial
        try:
            await collection.create_index(keys, **kwargs)
            return True
        except OperationFailure as exc:
            if exc.code == 68 or "already exists" in str(exc).lower():
                return True
            logger.warning("  ⚠️  Index %s on %s: %s", name, collection.name, str(exc)[:80])
            return False
        except Exception as exc:  # noqa: BLE001
            logger.warning("  ⚠️  Index %s on %s: %s", name, collection.name, str(exc)[:80])
            return False

    # Catalog items — dedupe on ZB's own product id.
    await safe_index(mirror_db.zb_catalog_items, "zb_product_id", unique=True, name="idx_zb_catalog_product")
    await safe_index(mirror_db.zb_catalog_items, "metal", name="idx_zb_catalog_metal")
    await safe_index(mirror_db.zb_catalog_items, "category", name="idx_zb_catalog_category")
    await safe_index(mirror_db.zb_catalog_items, "purity", name="idx_zb_catalog_purity")
    await safe_index(mirror_db.zb_catalog_items, [("last_synced_at", 1)], name="idx_zb_catalog_synced")
    await safe_index(mirror_db.zb_catalog_items, "zb_firm_id", name="idx_zb_catalog_firm")

    # Suppliers (ZB firms) in the mirror only.
    await safe_index(mirror_db.zb_suppliers, "zb_firm_id", unique=True, name="idx_zb_suppliers_firm")
    await safe_index(mirror_db.zb_suppliers, "city", name="idx_zb_suppliers_city")

    # Auth state — one row per phone (Navrang's own ZB account).
    await safe_index(mirror_db.zb_auth_state, "phone", unique=True, name="idx_zb_auth_phone")

    # Orders placed with ZB suppliers (mirror-side procurement tracking).
    await safe_index(mirror_db.zb_orders, "id", unique=True, name="idx_zb_orders_id")
    await safe_index(mirror_db.zb_orders, "status", name="idx_zb_orders_status")

    # API call log (append-only evidence trail).
    await safe_index(mirror_db.zb_api_log, "ts", name="idx_zb_apilog_ts")
    await safe_index(mirror_db.zb_api_log, "path", name="idx_zb_apilog_path")

    logger.info("✅ ZB mirror indexes ready")