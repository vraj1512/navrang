#!/usr/bin/env python3
"""
Standalone ingest: promote mitmproxy-captured ZB flows into the mirror MongoDB.

Runs on the Oracle VPS (cron). Reads capture/flows/*.jsonl produced by the
zb_capture addon and:
  1. Stores every request/response pair in navrang_zb_mirror.zb_api_log
     (append-only evidence trail; dedupes on ts+url+method).
  2. Promotes catalog endpoints (/products*, /live_stock_product,
     /new_posts*, /jewellery*) into zb_catalog_items (normalized + raw).

Same normalization as backend/app/services/zb_catalog_sync.py. Kept
standalone so the ingest never needs the web app.

Usage: FLOWS_DIR=/flows MONGO_URL=mongodb://... ZB_MIRROR_DB_NAME=navrang_zb_mirror python3 ingest_flows.py [--once]
"""
import json
import logging
import os
import re
from pathlib import Path

import pymongo

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("zb-ingest")

FLOWS_DIR = os.environ.get("FLOWS_DIR", "flows")
MONGO_URL = os.environ.get("MONGO_URL")
DB_NAME = os.environ.get("ZB_MIRROR_DB_NAME", "navrang_zb_mirror")

CATALOG_RE = re.compile(
    r"/(products|live_stock_product|new_posts|jewellery_type|jewellery_category_type|dealer_profile|home/)",
    re.I,
)


def extract_id(item: dict):
    for key in ("product_id", "id", "post_id", "live_stock_id"):
        val = item.get(key)
        if val is not None:
            return str(val)
    return None


def normalize(item: dict, ingestor: str = "capture"):
    pid = extract_id(item)
    if not pid:
        return None
    images = item.get("images") or ([item["image_url"]] if item.get("image_url") else [])
    if isinstance(images, str):
        images = [images]
    return {
        "zb_product_id": pid,
        "post_id": item.get("post_id"),
        "metal": (item.get("metal") or "").upper() or None,
        "purity": item.get("purity") or item.get("melting") or None,
        "category": item.get("category") or item.get("category_name") or None,
        "subcategory": item.get("subcategory") or item.get("sub_category") or None,
        "weight_grams": item.get("weight") or item.get("gross_weight") or None,
        "images": images,
        "video_url": item.get("video_url"),
        "brand": item.get("brand"),
        "dealer_id": str(item["dealer_id"]) if item.get("dealer_id") else None,
        "firm_id": str(item.get("firm_id") or item.get("firm")) if item.get("firm_id") or item.get("firm") else None,
        "firm_name": item.get("firm_name") or item.get("wholesaler") or " ".join(str(item.get("firm_name", "")).split()),
        "raw": item,
        "ingestor": ingestor,
        "last_synced_at": None,  # set to "now" on write
    }


def main():
    import datetime
    client = pymongo.MongoClient(MONGO_URL, serverSelectionTimeoutMS=5000)
    db = client[DB_NAME]

    seen_log = set()
    for d in db.zb_api_log.find({}, {"ts": 1, "url": 1, "method": 1}):
        seen_log.add((str(d.get("ts")), str(d.get("url")), str(d.get("method"))))

    written_log = 0
    promoted = 0
    now = datetime.datetime.now(datetime.timezone.utc).isoformat()

    for path in sorted(Path(FLOWS_DIR).glob("*.jsonl")):
        for line in path.read_text(encoding="utf-8").splitlines():
            try:
                rec = json.loads(line)
            except Exception:
                continue
            key = (str(rec.get("ts")), str(rec.get("url")), str(rec.get("method")))
            if key in seen_log:
                continue
            seen_log.add(key)

            event = rec.get("event")
            if event == "request":
                db.zb_api_log.insert_one({**rec, "captured_at": now})
                written_log += 1
                continue
            if event != "response":
                continue

            # Pair with the stored request by url+method (latest request seen).
            req = db.zb_api_log.find_one(
                {"url": rec.get("url"), "method": rec.get("method"), "response_body": {"$exists": False}},
                sort=[("captured_at", -1)],
            )
            db.zb_api_log.update_one({"_id": req["_id"]}, {"$set": {"status": rec.get("status"), "response_body": rec.get("body")}}) if req else None
            written_log += 1

            # Promote catalog payloads.
            if CATALOG_RE.search(rec.get("url") or "") and rec.get("status") == 200:
                try:
                    payload = json.loads(rec.get("body") or "null")
                except Exception:
                    payload = None
                items = payload.get("data") if isinstance(payload, dict) and isinstance(payload.get("data"), list) else payload
                if isinstance(items, list):
                    for item in items:
                        doc = normalize(item)
                        if not doc:
                            continue
                        doc["last_synced_at"] = now
                        db.zb_catalog_items.replace_one({"zb_product_id": doc["zb_product_id"]}, doc, upsert=True)
                        promoted += 1

    log.info("done: log entries=%d, catalog promoted=%d", written_log, promoted)


if __name__ == "__main__":
    main()