"""
Zaveri Bazaar catalog sync — pulls ZB wholesale data into the isolated mirror.

Two ingestion paths:
  - `ingest_captured_flow()` : the phone-app capture path. The mitmproxy
    addon writes flows JSONL on the Oracle VPS; the capture ingest script
    (zaveri-re/capture/vps/ingest_flows.py) inserts raw request/response
    pairs into `zb_api_log`; the flow-normalizer below promotes catalog
    payloads into `zb_catalog_items`.
  - `sync_catalog_once()`  : the live pull path. Uses Navrang's own ZB
    account (token in `zb_auth_state`) to fetch the same endpoints the app
    uses, so the mirror stays fresh even when no phone is capturing.

Exact response SHAPES are still being finalized from captured fixtures, so
the normalizer here is defensive: it stores the raw payload verbatim and
only sets normalized fields it can prove. Run `python -m scripts.zb_sync_once`
to trigger one pass.
"""
import asyncio
import logging
from typing import Optional

from app.config import Config
from app import zb_mirror
from app.models.zb_mirror import ZbCatalogItem
from app.services.zb_client import ZbClient, ZbAuthRequired
from app.utils.datetime_utils import get_ist_now_isoformat

logger = logging.getLogger(__name__)

# Endpoints the retailer app uses to browse the wholesale catalog.
# Verified path list from FINDINGS.md; params finalized after capture.
CATALOG_ENDPOINTS = [
    "/jewellery_type/list",
    "/jewellery_category_type/list",
    "/products/categorywise",
    "/products/wholesellerwisecategory/",
    "/products/fresh-stock",
    "/live_stock_product",
    "/new_posts/list-by-wholesaler",
    "/dealer_profile/index_group_by_firm",
]


def _extract_id(item: dict) -> Optional[str]:
    """Return a stable ZB product id from a raw item dict."""
    for key in ("product_id", "id", "post_id", "live_stock_id"):
        val = item.get(key)
        if val is not None:
            return str(val)
    return None


def _normalize_item(item: dict, ingestor: str = "pull") -> Optional[dict]:
    """Promote a raw ZB item into a normalized mirror doc (best-effort)."""
    zb_product_id = _extract_id(item)
    if not zb_product_id:
        return None
    doc = {
        "zb_product_id": zb_product_id,
        "post_id": item.get("post_id"),
        "metal": (item.get("metal") or "").upper() or None,
        "purity": item.get("purity") or item.get("melting") or None,
        "category": item.get("category") or item.get("category_name") or None,
        "subcategory": item.get("subcategory") or item.get("sub_category") or None,
        "weight_grams": item.get("weight") or item.get("gross_weight") or None,
        "images": item.get("images") or ([item["image_url"]] if item.get("image_url") else []),
        "video_url": item.get("video_url"),
        "brand": item.get("brand"),
        "dealer_id": str(item["dealer_id"]) if item.get("dealer_id") else None,
        "firm_id": str(item["firm_id"] or item.get("firm")) if item.get("firm_id") or item.get("firm") else None,
        "firm_name": item.get("firm_name") or item.get("wholesaler") or None,
        "raw": item,
        "ingestor": ingestor,
        "last_synced_at": get_ist_now_isoformat(),
        "is_stale": False,
    }
    if isinstance(doc["images"], str):
        doc["images"] = [doc["images"]]
    return doc


async def upsert_catalog_items(items: list, ingestor: str = "pull") -> int:
    """Upsert raw ZB items into the mirror, returning the count written."""
    db = zb_mirror.get_mirror_db()
    if db is None:
        logger.warning("⚠️  ZB mirror not ready; skipping upsert")
        return 0
    written = 0
    for item in items or []:
        doc = _normalize_item(item, ingestor=ingestor)
        if not doc:
            continue
        result = await db.zb_catalog_items.replace_one(
            {"zb_product_id": doc["zb_product_id"]},
            doc,
            upsert=True,
        )
        written += 1
    if written:
        logger.info("✅ Upserted %d ZB catalog items (%s)", written, ingestor)
    return written


async def sync_catalog_once(ingestor: str = "pull") -> dict:
    """One pull pass over the catalog endpoints. Returns per-endpoint counts."""
    db = zb_mirror.get_mirror_db()
    if db is None:
        return {"error": "zb mirror not ready"}
    client = ZbClient()
    summary = {}
    try:
        for path in CATALOG_ENDPOINTS:
            try:
                payload = await client.get(path)
            except ZbAuthRequired:
                summary[path] = {"error": "auth_required"}
                continue
            except Exception as exc:  # noqa: BLE001
                summary[path] = {"error": str(exc)[:200]}
                continue

            # Defensive unwrap: some ZB responses are {data: [...]}, some [{...}]
            raw_items = payload.get("data") if isinstance(payload, dict) and isinstance(payload.get("data"), list) else payload
            if not isinstance(raw_items, list):
                summary[path] = {"type": type(payload).__name__, "ignored": True}
                continue
            written = await upsert_catalog_items(raw_items, ingestor=ingestor)
            summary[path] = {"count": len(raw_items), "written": written}
    finally:
        client.close()

    # Mark anything untouched for a while as stale (mirror bookkeeping only).
    import datetime
    cutoff = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(hours=24)).isoformat()
    await db.zb_catalog_items.update_many(
        {"last_synced_at": {"$lt": cutoff}, "is_stale": False},
        {"$set": {"is_stale": True}},
    )
    logger.info("✅ ZB catalog sync pass complete")
    return summary


async def sync_loop(minutes: Optional[int] = None) -> None:
    """Periodic sync loop for the scheduler (only starts when enabled)."""
    interval = minutes or Config.ZB_SYNC_INTERVAL_MINUTES
    while True:
        try:
            await sync_catalog_once()
        except Exception as exc:  # noqa: BLE001
            logger.warning("⚠️  ZB sync pass failed: %s", str(exc)[:200])
        await asyncio.sleep(interval * 60)


def run_sync_once_sync() -> dict:
    """Synchronous entry point for scripts/cron."""
    return asyncio.run(sync_catalog_once())