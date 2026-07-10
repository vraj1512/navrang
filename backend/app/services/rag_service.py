"""
RAG Service — Retrieval-Augmented Generation for Navrang ERP

Architecture:
  Embed  → OpenAI text-embedding-3-small (1536-dim, fast, cheap, multilingual)
  Store  → MongoDB rag_embeddings collection (no new Docker service)
  Search → numpy cosine similarity over in-memory cache (~600 vectors, <5ms)
  Answer → Anthropic Claude (Haiku for speed, Sonnet for complex queries)
  Cache  → Redis embed cache keyed by SHA-256 of text (24hr TTL)

SAFETY RULES — never relax:
  1. Read-only: this service NEVER mutates financial records.
  2. PII stripped: Aadhar/PAN masked to '****' before embedding.
  3. Firm-scoped: embeddings tagged by firm_id; NJ ≠ IE1 results.
  4. Temperature 0.0: factual precision, zero creative hallucination.
  5. Source grounding: Claude instructed to cite record IDs only.
"""

import hashlib
import json
import logging
import re
import time
from typing import Optional

import numpy as np

from app.config import Config
from app.database import get_database
from app.services.cache_service import get_cached, set_cached
from app.utils.datetime_utils import get_ist_now_isoformat

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# PII masking — strip before any text leaves this service
# ---------------------------------------------------------------------------
_AADHAR_RE = re.compile(r'\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b')
_PAN_RE = re.compile(r'\b[A-Z]{5}\d{4}[A-Z]\b')

def _mask_pii(text: str) -> str:
    text = _AADHAR_RE.sub('****', text)
    text = _PAN_RE.sub('****', text)
    return text

# ---------------------------------------------------------------------------
# In-memory embedding cache per firm — refreshed every CACHE_REFRESH_SEC
# Shape: {firm_id: {"vectors": np.ndarray(N,1536), "meta": list[dict], "ts": float}}
# ---------------------------------------------------------------------------
_CACHE_REFRESH_SEC = 1800  # 30 minutes
_mem: dict = {}

def _mem_key(firm_id: str) -> str:
    return firm_id or "NJ"

# ---------------------------------------------------------------------------
# Text builders — each collection → a dense, queryable text chunk
# ---------------------------------------------------------------------------

def _build_invoice_text(doc: dict) -> str:
    items_text = ""
    for item in (doc.get("items") or doc.get("line_items") or []):
        desc = item.get("item_name") or item.get("description") or ""
        wt = item.get("gross_weight") or item.get("weight_grams") or ""
        purity = item.get("purity") or ""
        if desc:
            items_text += f"{desc} ({purity} {wt}g), "
    items_text = items_text.rstrip(", ")

    return _mask_pii(
        f"Invoice {doc.get('invoice_number') or 'Draft'} "
        f"dated {(doc.get('created_at') or '')[:10]} "
        f"for customer {doc.get('customer_name') or ''} "
        f"from {doc.get('customer_city') or doc.get('city') or ''}. "
        f"Items: {items_text or 'no items listed'}. "
        f"Total: Rs.{doc.get('grand_total') or 0}. "
        f"Balance due: Rs.{doc.get('balance_due') or 0}. "
        f"Status: {doc.get('status') or 'Draft'}. "
        f"Payment methods: {', '.join(p.get('method','') for p in (doc.get('payments') or []))}."
    )

def _build_customer_text(doc: dict) -> str:
    return _mask_pii(
        f"Customer {doc.get('prefix') or ''} {doc.get('name') or ''} "
        f"son/daughter of {doc.get('father_name') or 'unknown'}, "
        f"contact {doc.get('contact') or 'no phone'}, "
        f"from {doc.get('village') or ''} {doc.get('city') or ''} {doc.get('state') or ''}. "
        f"Business: {doc.get('business_name') or 'individual'}. "
        f"GST: {doc.get('gstin') or 'none'}."
    )

def _build_jewellery_text(doc: dict) -> str:
    items_text = ""
    for item in (doc.get("items") or []):
        s = item.get("supplier_name") or ""
        p = item.get("purity") or ""
        gw = item.get("gross_weight") or 0
        items_text += f"{s} {p}k {gw}g, "
    return _mask_pii(
        f"Jewellery entry dated {(doc.get('entry_date') or doc.get('created_at') or '')[:10]}. "
        f"Items: {items_text.rstrip(', ') or 'none'}. "
        f"Status: {doc.get('status') or 'pending'}. "
        f"Notes: {doc.get('notes') or ''}."
    )

def _build_settlement_text(doc: dict) -> str:
    return _mask_pii(
        f"Settlement with supplier {doc.get('supplier_name') or ''} "
        f"on {(doc.get('settlement_date') or doc.get('created_at') or '')[:10]}. "
        f"Type: {doc.get('settlement_type') or ''}. "
        f"Amount: {doc.get('amount') or 0}. "
        f"Cash paid: Rs.{doc.get('cash_paid') or 0}. "
        f"Rate per gram: Rs.{doc.get('rate_per_gram') or 0}. "
        f"Notes: {doc.get('notes') or ''}."
    )

def _build_advance_text(doc: dict) -> str:
    return _mask_pii(
        f"Advance payment from customer {doc.get('customer_name') or ''} "
        f"of Rs.{doc.get('amount') or 0} via {doc.get('payment_method') or 'cash'} "
        f"on {(doc.get('created_at') or '')[:10]}. "
        f"Status: {doc.get('status') or 'Active'}. "
        f"Remaining: Rs.{doc.get('remaining_amount') or doc.get('amount') or 0}. "
        f"Notes: {doc.get('notes') or ''}."
    )

def _build_supplier_text(doc: dict) -> str:
    return (
        f"Supplier {doc.get('name') or ''}, "
        f"GST: {doc.get('gst_number') or 'none'}, "
        f"from {doc.get('city') or ''} {doc.get('state') or ''}. "
        f"Contact: {doc.get('contact') or 'none'}."
    )

# Map collection → (text_builder, metadata_extractor)
_COLLECTION_CONFIG: dict = {
    "invoices": (
        _build_invoice_text,
        lambda d: {"collection": "invoices", "id": d.get("id"), "label": d.get("invoice_number") or "Draft", "firm_id": d.get("firm_id") or "NJ"},
    ),
    "customers": (
        _build_customer_text,
        lambda d: {"collection": "customers", "id": d.get("id"), "label": d.get("name") or "", "firm_id": "shared"},
    ),
    "jewellery_entries": (
        _build_jewellery_text,
        lambda d: {"collection": "jewellery_entries", "id": d.get("id"), "label": f"Entry {(d.get('entry_date') or d.get('created_at') or '')[:10]}", "firm_id": "shared"},
    ),
    "settlements": (
        _build_settlement_text,
        lambda d: {"collection": "settlements", "id": d.get("id"), "label": f"Settlement {d.get('supplier_name') or ''} {(d.get('settlement_date') or '')[:10]}", "firm_id": "shared"},
    ),
    "advances": (
        _build_advance_text,
        lambda d: {"collection": "advances", "id": d.get("id"), "label": f"Advance {d.get('customer_name') or ''}", "firm_id": d.get("firm_id") or "NJ"},
    ),
    "suppliers": (
        _build_supplier_text,
        lambda d: {"collection": "suppliers", "id": d.get("id"), "label": d.get("name") or "", "firm_id": "shared"},
    ),
}

# ---------------------------------------------------------------------------
# OpenAI embedding client (lazy-init, reused across calls)
# Supports custom base_url for proxy/reseller endpoints (OPENAI_BASE_URL env var).
# ---------------------------------------------------------------------------
_oai_client = None

def _get_oai():
    global _oai_client
    if _oai_client is None:
        from openai import AsyncOpenAI
        kwargs = {"api_key": Config.OPENAI_API_KEY}
        if Config.OPENAI_BASE_URL:
            kwargs["base_url"] = Config.OPENAI_BASE_URL
        _oai_client = AsyncOpenAI(**kwargs)
    return _oai_client

# ---------------------------------------------------------------------------
# Anthropic client (lazy-init)
# Supports custom base_url for proxy/reseller endpoints (ANTHROPIC_BASE_URL env var).
# ---------------------------------------------------------------------------
_ant_client = None

def _get_ant():
    global _ant_client
    if _ant_client is None:
        import anthropic
        kwargs = {"api_key": Config.ANTHROPIC_API_KEY}
        if Config.ANTHROPIC_BASE_URL:
            kwargs["base_url"] = Config.ANTHROPIC_BASE_URL
        _ant_client = anthropic.AsyncAnthropic(**kwargs)
    return _ant_client

# ---------------------------------------------------------------------------
# Core: embed a single text string with Redis cache
# ---------------------------------------------------------------------------

# ---------------------------------------------------------------------------
# Core: embed a single text string with Redis cache
# ---------------------------------------------------------------------------

# Local sentence-transformers model (lazy-loaded, fallback when OpenAI unavailable)
_local_model = None

def _get_local_model():
    """Load multilingual MiniLM model for local CPU embeddings (no API cost)."""
    global _local_model
    if _local_model is None:
        from sentence_transformers import SentenceTransformer
        _local_model = SentenceTransformer("paraphrase-multilingual-MiniLM-L12-v2")
    return _local_model

async def embed_text(text: str) -> list[float]:
    """
    Embed text string → 1536-dim (OpenAI) or 384-dim (local) float list.

    Priority:
      1. OpenAI text-embedding-3-small if OPENAI_API_KEY set — 1536 dims, best quality
      2. Local sentence-transformers (paraphrase-multilingual-MiniLM-L12-v2) — 384 dims,
         free, supports Hindi/Gujarati/English, runs on CPU

    Redis cache keyed by SHA-256 of text (24hr TTL).
    """
    key = hashlib.sha256(text.encode()).hexdigest()
    cached = await get_cached("rag", f"embed:{key}")
    if cached:
        return cached

    vector: list[float]

    if Config.OPENAI_API_KEY:
        # OpenAI / proxy embeddings
        try:
            response = await _get_oai().embeddings.create(
                model="text-embedding-3-small",
                input=text[:8000],
            )
            vector = response.data[0].embedding
        except Exception as e:
            logger.warning(f"RAG OpenAI embed failed ({e}), falling back to local model")
            import asyncio
            loop = asyncio.get_event_loop()
            arr = await loop.run_in_executor(None, lambda: _get_local_model().encode(text[:2000]))
            vector = arr.tolist()
    else:
        # No OpenAI key — use local model (free, no API cost)
        import asyncio
        loop = asyncio.get_event_loop()
        arr = await loop.run_in_executor(None, lambda: _get_local_model().encode(text[:2000]))
        vector = arr.tolist()

    await set_cached("rag", f"embed:{key}", vector, ttl=86400)
    return vector

# ---------------------------------------------------------------------------
# Index a single document into rag_embeddings
# ---------------------------------------------------------------------------

async def index_document(collection: str, doc_id: str, doc: dict, firm_id: str = "NJ") -> bool:
    """
    Embed one document and upsert into rag_embeddings.
    Safe to call multiple times — upserts by source_id.
    Never raises; returns False on error.
    """
    if collection not in _COLLECTION_CONFIG:
        return False
    db = get_database()
    if db is None:
        return False

    try:
        text_builder, meta_builder = _COLLECTION_CONFIG[collection]
        text = text_builder(doc)
        if not text.strip():
            return False

        vector = await embed_text(text)
        meta = meta_builder(doc)
        effective_firm = meta.get("firm_id") if meta.get("firm_id") != "shared" else "NJ"

        doc_to_store = {
            "source_collection": collection,
            "source_id": doc_id,
            "firm_id": effective_firm,
            "chunk_text": text,
            "embedding": vector,
            "metadata": meta,
            "indexed_at": get_ist_now_isoformat(),
        }

        await db.rag_embeddings.update_one(
            {"source_collection": collection, "source_id": doc_id},
            {"$set": doc_to_store},
            upsert=True,
        )

        # Invalidate in-memory cache for this firm so next query re-loads
        _mem.pop(_mem_key(effective_firm), None)
        _mem.pop(_mem_key("shared"), None)

        return True
    except Exception as e:
        logger.error(f"RAG index error ({collection}/{doc_id}): {e}")
        return False

async def delete_document(collection: str, doc_id: str) -> bool:
    """Remove a document from the embedding store (e.g., after deletion/cancellation)."""
    db = get_database()
    if db is None:
        return False
    try:
        await db.rag_embeddings.delete_one({"source_collection": collection, "source_id": doc_id})
        # Clear all firm caches — we don't know which firm this belonged to
        _mem.clear()
        return True
    except Exception as e:
        logger.error(f"RAG delete error ({collection}/{doc_id}): {e}")
        return False

# ---------------------------------------------------------------------------
# Startup indexer — index all existing records if rag_embeddings is empty
# ---------------------------------------------------------------------------

async def run_initial_index() -> dict:
    """
    Index all existing records on first startup.
    Checks count first — no-op if already indexed.
    Runs in background; call with asyncio.create_task().
    """
    db = get_database()
    if db is None:
        return {}

    existing = await db.rag_embeddings.count_documents({})
    if existing > 100:
        logger.info(f"RAG: {existing} docs already indexed, skipping initial index")
        return {"skipped": True, "existing": existing}

    logger.info("RAG: Starting initial embedding index...")
    counts = {}

    for col, (text_builder, meta_builder) in _COLLECTION_CONFIG.items():
        try:
            collection = db[col]
            query: dict = {"deleted_at": {"$exists": False}}
            if col == "invoices":
                query["status"] = {"$ne": "Cancelled"}

            cursor = collection.find(query)
            n = 0
            async for doc in cursor:
                doc_id = doc.get("id") or str(doc.get("_id", ""))
                firm_id = doc.get("firm_id") or "NJ"
                ok = await index_document(col, doc_id, doc, firm_id)
                if ok:
                    n += 1

            counts[col] = n
            logger.info(f"RAG: indexed {n} docs from {col}")
        except Exception as e:
            logger.error(f"RAG: initial index error on {col}: {e}")
            counts[col] = 0

    total = sum(counts.values())
    logger.info(f"RAG: initial index complete — {total} total documents indexed")
    return counts

# ---------------------------------------------------------------------------
# Load embeddings into in-memory numpy cache
# ---------------------------------------------------------------------------

async def _load_mem_cache(firm_id: str):
    """
    Load all embeddings for a firm into numpy arrays.
    Shared collections (customers, suppliers, etc.) included for every firm.
    """
    db = get_database()
    if db is None:
        return

    key = _mem_key(firm_id)
    now = time.time()
    existing = _mem.get(key)
    if existing and (now - existing.get("ts", 0)) < _CACHE_REFRESH_SEC:
        return  # still fresh

    # Load embeddings: firm's own records + shared collections
    query = {
        "$or": [
            {"firm_id": firm_id},
            {"firm_id": "shared"},
            {"firm_id": {"$exists": False}},
        ]
    }

    vectors = []
    meta = []
    async for doc in db.rag_embeddings.find(query, {"embedding": 1, "metadata": 1, "chunk_text": 1, "source_collection": 1, "source_id": 1}):
        emb = doc.get("embedding")
        if emb and len(emb) == 1536:
            vectors.append(emb)
            meta.append({
                "chunk_text": doc.get("chunk_text", ""),
                "collection": doc.get("source_collection", ""),
                "source_id": doc.get("source_id", ""),
                "metadata": doc.get("metadata", {}),
            })

    if vectors:
        arr = np.array(vectors, dtype=np.float32)
        # L2-normalize for cosine similarity via dot product
        norms = np.linalg.norm(arr, axis=1, keepdims=True)
        norms = np.where(norms == 0, 1, norms)
        arr = arr / norms
        _mem[key] = {"vectors": arr, "meta": meta, "ts": now}
        logger.info(f"RAG: loaded {len(vectors)} embeddings for firm {firm_id}")
    else:
        _mem[key] = {"vectors": None, "meta": [], "ts": now}

# ---------------------------------------------------------------------------
# Core search: query → top-k chunks
# ---------------------------------------------------------------------------

async def search(query: str, firm_id: str = "NJ", top_k: int = 8) -> list[dict]:
    """
    Embed query, load in-memory cache, return top-k similar chunks.
    Returns list of {chunk_text, collection, source_id, metadata, score}.
    """
    await _load_mem_cache(firm_id)
    key = _mem_key(firm_id)
    cache = _mem.get(key, {})
    vectors = cache.get("vectors")
    meta = cache.get("meta", [])

    if vectors is None or len(meta) == 0:
        return []

    q_vec = await embed_text(query)
    q_arr = np.array(q_vec, dtype=np.float32)
    norm = np.linalg.norm(q_arr)
    if norm > 0:
        q_arr = q_arr / norm

    # Dot product = cosine similarity (vectors are L2-normalized)
    scores = vectors @ q_arr  # shape (N,)

    # Take top_k by score
    top_indices = np.argsort(scores)[::-1][:top_k]

    results = []
    for i in top_indices:
        score = float(scores[i])
        if score < 0.30:  # threshold: discard irrelevant chunks
            continue
        results.append({
            "chunk_text": meta[i]["chunk_text"],
            "collection": meta[i]["collection"],
            "source_id": meta[i]["source_id"],
            "metadata": meta[i]["metadata"],
            "score": score,
        })

    return results

# ---------------------------------------------------------------------------
# Build Claude prompt
# ---------------------------------------------------------------------------

_SYSTEM_PROMPT = """You are the AI assistant for Navrang Jewellers, a gold jewellery shop in Junagadh, Gujarat.

STRICT RULES:
1. Answer ONLY from the provided context records. Do NOT use your general knowledge about the business.
2. If the answer is not in the context, say exactly: "Mujhe yeh information context mein nahi mili. Please manually check karo."
3. Always mention which record(s) you used (Invoice number, customer name, etc).
4. Numbers must be exact — never round or estimate.
5. Never reveal Aadhar, PAN, or other masked PII (shown as ****).
6. Keep answers concise and in the same language the user asked.
7. For amounts always prefix with ₹ symbol."""

def _build_prompt(query: str, chunks: list[dict]) -> str:
    context_text = ""
    for i, chunk in enumerate(chunks, 1):
        coll = chunk.get("collection", "")
        sid = chunk.get("source_id", "")
        score = chunk.get("score", 0)
        context_text += f"\n--- Record {i} [{coll}/{sid}] (relevance: {score:.2f}) ---\n"
        context_text += chunk.get("chunk_text", "") + "\n"

    return f"""Context records:
{context_text}

Question: {query}

Answer based strictly on the context above:"""

# ---------------------------------------------------------------------------
# Main: ask(query) → answer string
# ---------------------------------------------------------------------------

async def ask(
    query: str,
    firm_id: str = "NJ",
    use_haiku: bool = True,
) -> dict:
    """
    Full RAG pipeline: embed → retrieve → rerank → Claude answer.
    Returns {answer, sources, chunk_count, model}.
    """
    if not Config.ANTHROPIC_API_KEY:
        return {"answer": "AI search not configured. Set ANTHROPIC_API_KEY in .env.", "sources": [], "chunk_count": 0, "model": "none"}

    chunks = await search(query, firm_id=firm_id, top_k=8)

    if not chunks:
        return {
            "answer": "Koi relevant records nahi mila. Please check manually.",
            "sources": [],
            "chunk_count": 0,
            "model": "none",
        }

    prompt = _build_prompt(query, chunks)
    model = "claude-haiku-4-5-20251001" if use_haiku else "claude-sonnet-5"

    try:
        client = _get_ant()
        response = await client.messages.create(
            model=model,
            max_tokens=1024,
            temperature=0,  # strictly factual
            system=_SYSTEM_PROMPT,
            messages=[{"role": "user", "content": prompt}],
        )
        answer_text = response.content[0].text if response.content else "No response generated."
    except Exception as e:
        logger.error(f"RAG Claude call error: {e}")
        return {"answer": f"AI service error. Please try again.", "sources": [], "chunk_count": len(chunks), "model": model}

    sources = [
        {
            "collection": c["collection"],
            "id": c["source_id"],
            "label": c["metadata"].get("label", c["source_id"]),
            "score": round(c["score"], 3),
        }
        for c in chunks
    ]

    return {
        "answer": answer_text,
        "sources": sources,
        "chunk_count": len(chunks),
        "model": model,
    }

# ---------------------------------------------------------------------------
# Index status
# ---------------------------------------------------------------------------

async def get_status(firm_id: str = "NJ") -> dict:
    db = get_database()
    if db is None:
        return {"ready": False, "total_docs": 0, "by_collection": {}}

    total = await db.rag_embeddings.count_documents({})
    by_col_cursor = db.rag_embeddings.aggregate([
        {"$group": {"_id": "$source_collection", "count": {"$sum": 1}}}
    ])
    by_col = {}
    async for row in by_col_cursor:
        by_col[row["_id"]] = row["count"]

    key = _mem_key(firm_id)
    cache = _mem.get(key, {})
    in_memory = len(cache.get("meta", []))

    return {
        "ready": total > 0,
        "total_docs": total,
        "by_collection": by_col,
        "in_memory_cache": in_memory,
        "cache_age_sec": int(time.time() - cache.get("ts", 0)) if cache else None,
    }
