"""
RAG Service — Retrieval-Augmented Generation for Navrang ERP

Architecture:
  Index  → BM25 tokenization (pure Python, zero new packages)
  Store  → MongoDB rag_embeddings (tokens list, no float vectors)
  Search → BM25 scoring in-memory (~900 docs, <5ms per query)
  Answer → OpenAI Responses API

Why BM25 instead of neural embeddings:
  - Every ML embedding library (fastembed, sentence-transformers) conflicts with
    the pinned huggingface_hub==1.2.4 (requires <1.0). BM25 needs zero new packages.
  - For structured business data (invoice numbers, customer names, supplier names)
    exact-term matching is often better than semantic similarity anyway.
  - "Mehta" matches "Mehta Jewellers" perfectly. "₹50000" matches "50000". No ML needed.

SAFETY RULES — never relax:
  1. Read-only: this service NEVER mutates financial records.
  2. PII stripped: Aadhar/PAN masked to '****' before indexing.
  3. Firm-scoped: documents tagged by firm_id; NJ ≠ IE1 results.
  4. Low/disabled reasoning for formatting-only calls; no unsupported inference.
  5. Source grounding: the model is instructed to cite record IDs only.
"""

import asyncio
import hashlib
import logging
import math
import re
import time
from collections import Counter
from datetime import datetime, timedelta
from typing import Optional
from zoneinfo import ZoneInfo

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
# BM25 tokenizer — works for English, Hindi (Devanagari), Gujarati (Gujarati script)
# ---------------------------------------------------------------------------
_STOP_WORDS = {
    'the', 'a', 'an', 'and', 'or', 'of', 'in', 'is', 'it', 'to', 'for',
    'with', 'on', 'at', 'by', 'from', 'as', 'are', 'was', 'be', 'this',
    'that', 'ke', 'ka', 'ki', 'ko', 'se', 'me', 'hai', 'he', 'no', 'na',
}

def _tokenize(text: str) -> list:
    """
    Unicode-aware tokenizer. Handles:
      English/numbers:  \\w+
      Hindi Devanagari: ऀ-ॿ
      Gujarati script:  ઀-૿

    Returns lowercase tokens longer than 1 char, stop-words removed.
    Numbers kept as-is (important for amounts, invoice numbers).
    """
    tokens = re.findall(r'[\wऀ-ॿ઀-૿]+', text.lower())
    return [t for t in tokens if len(t) > 1 and t not in _STOP_WORDS]

_GUJARATI_RE = re.compile(r'[઀-૿]')
_QUERY_NORMALIZE_CACHE: dict[str, tuple[float, str]] = {}
_QUERY_NORMALIZE_TTL = 600

_GUJARATI_QUERY_TERMS = {
    'આજ': 'aaj today',
    'આજે': 'aaj today',
    'આજના': 'aaj today',
    'આજની': 'aaj today',
    'કાલ': 'kal yesterday',
    'ગઈકાલ': 'kal yesterday',
    'ગઇકાલ': 'kal yesterday',
    'ગઈ કાલ': 'kal yesterday',
    'ગઇ કાલ': 'kal yesterday',
    'આ મહિનો': 'this month is mahine aa mahina',
    'આ મહિનાના': 'this month is mahine aa mahina',
    'આ મહિનાનો': 'this month is mahine aa mahina',
    'આ મહિનાની': 'this month is mahine aa mahina',
    'આ મહિને': 'this month is mahine aa mahina',
    'ગયા મહિને': 'last month pichle mahine',
    'ગયા મહિનાના': 'last month pichle mahine',
    'આ અઠવાડિયું': 'this week aa hafta',
    'આ અઠવાડિયાના': 'this week aa hafta',
    'ગયા અઠવાડિયે': 'last week pichle hafta',
    'બિલ': 'bill invoice',
    'બિલો': 'bills invoices',
    'ઇન્વોઇસ': 'invoice',
    'ઇનવોઇસ': 'invoice',
    'ઈન્વોઇસ': 'invoice',
    'ફાઇનલ': 'final finalized pakka',
    'ફાઈનલ': 'final finalized pakka',
    'પાકા': 'pakka finalized',
    'પાકું': 'pakka finalized',
    'કાચા': 'draft estimate kaccha',
    'ડ્રાફ્ટ': 'draft',
    'એસ્ટિમેટ': 'estimate quotation',
    'કોટેશન': 'estimate quotation',
    'ટોટલ': 'total grand total',
    'કુલ': 'total count',
    'કેટલા': 'kitne how many count',
    'કેટલી': 'kitni how many count',
    'કેટલું': 'kitna how much total',
    'કયા': 'kaun kaun which list',
    'કઈ': 'which list',
    'લિસ્ટ': 'list all',
    'બધા': 'sab all',
    'બધી': 'sab all',
    'બાકી': 'baki balance due outstanding',
    'ઉધાર': 'udhar outstanding balance due',
    'બેલેન્સ': 'balance due outstanding',
    'એડવાન્સ': 'advance bayana active advance',
    'બયાના': 'advance bayana',
    'જમા': 'advance deposited payment',
    'સેટલમેન્ટ': 'settlement hisaab supplier payment',
    'હિસાબ': 'hisaab settlement ledger',
    'સપ્લાયર': 'supplier',
    'ગ્રાહક': 'customer',
    'કસ્ટમર': 'customer',
    'નામ': 'name customer_name',
    'ગામ': 'village',
    'શહેર': 'city',
    'સૌથી મોટું': 'highest biggest sabse mota',
    'સૌથી મોટો': 'highest biggest sabse mota',
    'સૌથી વધારે': 'highest biggest sabse zyada',
    'સૌથી વધુ': 'highest biggest sabse zyada',
    'સૌથી ઓછું': 'lowest smallest sabse kam',
    'સૌથી ઓછા': 'lowest smallest sabse kam',
    'રૂપિયા': 'rupees amount',
    'રકમ': 'amount',
    'જીએસટી': 'gst cgst sgst total_gst',
    'GST': 'gst cgst sgst total_gst',
    'સીજીએસટી': 'cgst',
    'એસજીએસટી': 'sgst',
    'ડિટેલ': 'detail in detail',
    'વિગત': 'detail',
    'વિગતો': 'details',
    'જુનાગઢ': 'junagadh',
    'વેરાવળ': 'veraval',
    'કેશોદ': 'keshod',
    'માંગરોળ': 'mangrol',
    'મેંદરડા': 'mendarda',
    'મેનદરડા': 'mendarda',
    'વંથલી': 'vanthali',
    'તાલાલા': 'talala',
    'ઉના': 'una',
    'વિસાવદર': 'visavadar',
    'જેતપુર': 'jetpur',
    'પોરબંદર': 'porbandar',
    'સોમનાથ': 'somnath',
    'ખાંભા': 'khambha',
    'ધારી': 'dhari',
    'ભેસાણ': 'bhesan',
    'રાણાવાવ': 'ranavav',
    'કુતિયાણા': 'kutiyana',
    'માધવપુર': 'madhavpur',
    'મહુવા': 'mahuva',
    'પાલીતાણા': 'palitana',
}

_GUJ_VOWELS = {
    'અ': 'a', 'આ': 'aa', 'ઇ': 'i', 'ઈ': 'i', 'ઉ': 'u', 'ઊ': 'u', 'ઋ': 'ri',
    'એ': 'e', 'ઐ': 'ai', 'ઓ': 'o', 'ઔ': 'au',
}
_GUJ_SIGNS = {
    'ા': 'aa', 'િ': 'i', 'ી': 'i', 'ુ': 'u', 'ૂ': 'u', 'ૃ': 'ri',
    'ે': 'e', 'ૈ': 'ai', 'ો': 'o', 'ૌ': 'au', 'ૅ': 'e', 'ૉ': 'o',
}
_GUJ_CONSONANTS = {
    'ક': 'k', 'ખ': 'kh', 'ગ': 'g', 'ઘ': 'gh', 'ચ': 'ch', 'છ': 'chh', 'જ': 'j', 'ઝ': 'jh',
    'ટ': 't', 'ઠ': 'th', 'ડ': 'd', 'ઢ': 'dh', 'ણ': 'n', 'ત': 't', 'થ': 'th', 'દ': 'd',
    'ધ': 'dh', 'ન': 'n', 'પ': 'p', 'ફ': 'f', 'બ': 'b', 'ભ': 'bh', 'મ': 'm', 'ય': 'y',
    'ર': 'r', 'લ': 'l', 'વ': 'v', 'શ': 'sh', 'ષ': 'sh', 'સ': 's', 'હ': 'h', 'ળ': 'l',
    'ક્ષ': 'ksh', 'જ્ઞ': 'gn',
}
_GUJ_DIGITS = str.maketrans('૦૧૨૩૪૫૬૭૮૯', '0123456789')


def _gujarati_word_to_latin(word: str) -> str:
    word = word.translate(_GUJ_DIGITS)
    out: list[str] = []
    i = 0
    while i < len(word):
        two = word[i:i + 2]
        if two in _GUJ_CONSONANTS:
            base = _GUJ_CONSONANTS[two]
            next_ch = word[i + 2] if i + 2 < len(word) else ''
            if next_ch == '્':
                out.append(base)
                i += 3
            elif next_ch in _GUJ_SIGNS:
                out.append(base + _GUJ_SIGNS[next_ch])
                i += 3
            else:
                out.append(base + 'a')
                i += 2
            continue
        ch = word[i]
        if ch in _GUJ_CONSONANTS:
            base = _GUJ_CONSONANTS[ch]
            next_ch = word[i + 1] if i + 1 < len(word) else ''
            if next_ch == '્':
                out.append(base)
                i += 2
            elif next_ch in _GUJ_SIGNS:
                out.append(base + _GUJ_SIGNS[next_ch])
                i += 2
            else:
                out.append(base + 'a')
                i += 1
        elif ch in _GUJ_VOWELS:
            out.append(_GUJ_VOWELS[ch])
            i += 1
        elif ch in _GUJ_SIGNS:
            out.append(_GUJ_SIGNS[ch])
            i += 1
        elif ch in {'ં', 'ઁ'}:
            out.append('n')
            i += 1
        elif ch == 'ઃ':
            out.append('h')
            i += 1
        else:
            out.append(ch)
            i += 1
    text = ''.join(out)
    text = re.sub(r'aa\b', 'a', text)
    return text


def _deterministic_gujarati_normalize(query: str) -> str:
    normalized = query.translate(_GUJ_DIGITS)
    additions: list[str] = []
    for guj, roman in _GUJARATI_QUERY_TERMS.items():
        if guj in query:
            additions.append(roman)
    words = re.findall(r'[઀-૿]+', query)
    transliterated = [_gujarati_word_to_latin(w) for w in words]
    name_like: list[str] = []
    for word in transliterated:
        compact = word.lower()
        compact = re.sub(r'(naa|ni|no|na)$', '', compact)
        compact = re.sub(r'a?(bhaai|bhai|ben|bhen|ji|lal|das)$', '', compact)
        if compact.endswith('a') and len(compact) > 4:
            compact = compact[:-1]
        if len(compact) >= 3 and compact != word.lower():
            name_like.append(compact)
    transliterated = [w for w in transliterated if len(w) > 1]
    if additions or transliterated or name_like:
        normalized = f"{normalized} {' '.join(additions + transliterated + name_like)}"
    return normalized


async def _model_normalize_query(query: str) -> str:
    if not _GUJARATI_RE.search(query):
        return query
    deterministic = _deterministic_gujarati_normalize(query)
    if not Config.RAG_AUXILIARY_MODEL_CALLS_ENABLED:
        return deterministic
    from app.services.ai_provider_service import effective_provider
    if not (await effective_provider()).get("configured"):
        return deterministic
    key = hashlib.sha256(query.encode('utf-8')).hexdigest()
    cached = _QUERY_NORMALIZE_CACHE.get(key)
    now = time.time()
    if cached and now - cached[0] < _QUERY_NORMALIZE_TTL:
        return cached[1]
    try:
        text = await asyncio.wait_for(
            _openai_text(
                max_output_tokens=120,
                reasoning_effort="none",
                instructions=(
                    "Convert Gujarati-script jewellery ERP search queries into concise Hinglish/English "
                    "search keywords for retrieval. Preserve names, villages, dates, amounts, invoice/status words. "
                    "Output only one line of keywords, no explanation."
                ),
                prompt=query,
            ),
            timeout=8,
        )
        if text:
            normalized = f"{deterministic} {text}"
            _QUERY_NORMALIZE_CACHE[key] = (now, normalized)
            return normalized
    except Exception as e:
        logger.warning(f"RAG Gujarati query normalization fallback: {e}")
    _QUERY_NORMALIZE_CACHE[key] = (now, deterministic)
    return deterministic

# ---------------------------------------------------------------------------
# BM25 scoring (Robertson, k1=1.5, b=0.75)
# ---------------------------------------------------------------------------
_BM25_K1 = 1.5
_BM25_B = 0.75

def _bm25_score(query_tokens: list, doc_token_counts: Counter, doc_len: int,
                avg_doc_len: float, idf: dict) -> float:
    """Compute BM25 score for one document against a query."""
    score = 0.0
    for token in query_tokens:
        tf = doc_token_counts.get(token, 0)
        if tf == 0:
            continue
        idf_val = idf.get(token, 0.0)
        numerator = tf * (_BM25_K1 + 1)
        denom = tf + _BM25_K1 * (1 - _BM25_B + _BM25_B * doc_len / avg_doc_len)
        score += idf_val * (numerator / denom)
    return score

# ---------------------------------------------------------------------------
# In-memory BM25 index per firm — refreshed every CACHE_REFRESH_SEC
# Structure: {firm_id: {
#   "docs": [{"token_counts": Counter, "doc_len": int, "chunk_text": str,
#             "collection": str, "source_id": str, "metadata": dict}],
#   "idf": {token: float},
#   "avg_doc_len": float,
#   "ts": float,
# }}
# ---------------------------------------------------------------------------
_CACHE_REFRESH_SEC = 1800  # 30 minutes
_mem: dict = {}

def _mem_key(firm_id: str) -> str:
    return firm_id or "NJ"

def _build_idf(docs: list) -> dict:
    """Compute IDF scores from a list of {'token_counts': Counter} dicts."""
    N = len(docs)
    if N == 0:
        return {}
    df: Counter = Counter()
    for doc in docs:
        for token in doc["token_counts"]:
            df[token] += 1
    return {
        token: math.log((N - count + 0.5) / (count + 0.5) + 1)
        for token, count in df.items()
    }

# ---------------------------------------------------------------------------
# Text builders — one per collection
# ---------------------------------------------------------------------------

_BANK_PAYMENT_METHODS = {"upi", "card", "bank transfer", "cheque"}


def _invoice_payment_split(doc: dict) -> tuple[float, float, str]:
    cash_received = 0.0
    bank_received = 0.0
    for payment in doc.get("payments") or []:
        method = str(payment.get("method") or payment.get("mode") or "").strip().lower()
        amount = float(payment.get("amount", 0) or 0)
        if method in {"cash", "old gold exchange"}:
            cash_received += amount
        elif method in _BANK_PAYMENT_METHODS:
            bank_received += amount

    if cash_received and bank_received:
        payment_class = "mixed_cash_bank"
    elif cash_received:
        payment_class = "cash_only"
    elif bank_received:
        payment_class = "bank_only"
    else:
        payment_class = "no_recorded_payment"
    return round(cash_received, 2), round(bank_received, 2), payment_class


def _build_invoice_text(doc: dict) -> str:
    items_text = ""
    for item in (doc.get("items") or doc.get("line_items") or []):
        desc = item.get("item_name") or item.get("description") or ""
        if not desc:
            continue
        qty = item.get("quantity") or 1
        purity = item.get("purity") or ""
        gross_wt = item.get("gross_weight") or item.get("weight_grams") or 0
        net_wt = item.get("net_weight") or 0
        making = item.get("making_charges") or 0
        stone = item.get("stone_charges") or 0
        hallmark = item.get("hallmark_charges") or 0
        item_total = item.get("total") or item.get("item_total") or item.get("amount") or 0
        hsn = item.get("hsn_code") or ""
        items_text += (
            f"{desc} purity:{purity} qty:{qty} "
            f"gross:{gross_wt}g net:{net_wt}g "
            f"making:Rs{making} stone:Rs{stone} hallmark:Rs{hallmark} "
            f"hsn:{hsn} item_total:Rs{item_total} | "
        )

    tax = doc.get("tax_details") or {}
    cgst = tax.get("cgst_amount") or tax.get("cgst") or 0
    sgst = tax.get("sgst_amount") or tax.get("sgst") or 0
    igst = tax.get("igst_amount") or tax.get("igst") or 0
    total_tax = tax.get("total_tax") or tax.get("total_gst") or (cgst + sgst + igst)
    cgst_pct = tax.get("cgst_percent") or tax.get("cgst_rate") or 0
    sgst_pct = tax.get("sgst_percent") or tax.get("sgst_rate") or 0

    payments_text = " ".join(
        f"{p.get('method','')}: Rs{p.get('amount', 0)}"
        for p in (doc.get("payments") or [])
    )
    cash_received, bank_received, payment_class = _invoice_payment_split(doc)

    _ctx = (
        f"[{doc.get('status') or 'Draft'} invoice "
        f"{doc.get('invoice_number') or 'Draft'}, "
        f"{(doc.get('created_at') or '')[:10]}, "
        f"customer:{doc.get('customer_name') or ''}, "
        f"village:{doc.get('village') or doc.get('customer_village') or ''}, "
        f"Rs{doc.get('grand_total') or 0}] "
    )
    return _mask_pii(
        _ctx
        + f"Invoice {doc.get('invoice_number') or 'Draft'} "
        f"status:{doc.get('status') or 'Draft'} "
        f"dated {(doc.get('created_at') or '')[:10]} "
        f"customer_name:{doc.get('customer_name') or ''} "
        f"customer_village:{doc.get('village') or doc.get('customer_village') or ''} "
        f"customer_city:{doc.get('city') or doc.get('customer_city') or ''} "
        f"customer_business:{doc.get('customer_business_name') or ''} "
        f"customer_phone:{doc.get('phone') or doc.get('whatsapp') or ''} "
        f"items: {items_text.strip()} "
        f"subtotal:Rs{doc.get('subtotal') or 0} "
        f"discount:Rs{doc.get('discount_amount') or 0} "
        f"cgst_rate:{cgst_pct}% cgst:Rs{cgst} "
        f"sgst_rate:{sgst_pct}% sgst:Rs{sgst} "
        f"igst:Rs{igst} total_gst:Rs{total_tax} "
        f"grand_total:Rs{doc.get('grand_total') or 0} "
        f"advance_used:Rs{doc.get('advance_amount') or 0} "
        f"balance_due:Rs{doc.get('balance_due') or 0} "
        f"cash_received:Rs{cash_received} bank_received:Rs{bank_received} "
        f"payment_class:{payment_class} "
        f"payments: {payments_text}"
    )

def _build_customer_text(doc: dict) -> str:
    return _mask_pii(
        f"customer {doc.get('prefix') or ''} {doc.get('name') or ''} "
        f"father {doc.get('father_name') or ''} "
        f"contact {doc.get('contact') or ''} "
        f"city {doc.get('city') or ''} village {doc.get('village') or ''} "
        f"state {doc.get('state') or ''} "
        f"business {doc.get('business_name') or ''} "
        f"gst {doc.get('gstin') or ''}"
    )

def _build_jewellery_text(doc: dict) -> str:
    items_text = " ".join(
        f"{i.get('supplier_name','')} {i.get('purity','')}k {i.get('gross_weight',0)}g"
        for i in (doc.get("items") or [])
    )
    return _mask_pii(
        f"jewellery entry {(doc.get('entry_date') or doc.get('created_at') or '')[:10]} "
        f"items {items_text} "
        f"status {doc.get('status') or 'pending'} "
        f"notes {doc.get('notes') or ''}"
    )

def _build_settlement_text(doc: dict) -> str:
    return _mask_pii(
        f"settlement supplier {doc.get('supplier_name') or ''} "
        f"date {(doc.get('settlement_date') or doc.get('created_at') or '')[:10]} "
        f"type {doc.get('settlement_type') or ''} "
        f"amount {doc.get('amount') or 0} "
        f"cash {doc.get('cash_paid') or 0} "
        f"rate {doc.get('rate_per_gram') or 0} per gram "
        f"notes {doc.get('notes') or ''}"
    )

def _build_advance_text(doc: dict) -> str:
    _ctx = (
        f"[{doc.get('status') or 'Active'} advance "
        f"customer:{doc.get('customer_name') or ''}, "
        f"Rs{doc.get('amount') or 0}, "
        f"remaining:Rs{doc.get('remaining_amount') or doc.get('amount') or 0}] "
    )
    return _mask_pii(
        _ctx
        + f"advance customer {doc.get('customer_name') or ''} "
        f"amount {doc.get('amount') or 0} rupees "
        f"method {doc.get('payment_method') or 'cash'} "
        f"date {(doc.get('created_at') or '')[:10]} "
        f"status {doc.get('status') or 'Active'} "
        f"remaining {doc.get('remaining_amount') or doc.get('amount') or 0} rupees"
    )

def _build_supplier_text(doc: dict) -> str:
    return (
        f"supplier {doc.get('name') or ''} "
        f"gst {doc.get('gst_number') or ''} "
        f"city {doc.get('city') or ''} state {doc.get('state') or ''} "
        f"contact {doc.get('contact') or ''}"
    )

# Map collection → (text_builder, metadata_extractor)
_COLLECTION_CONFIG: dict = {
    "invoices": (
        _build_invoice_text,
        lambda d: {"collection": "invoices", "id": d.get("id"),
                   "label": d.get("invoice_number") or "Draft",
                   "firm_id": d.get("firm_id") or "NJ"},
    ),
    "customers": (
        _build_customer_text,
        lambda d: {"collection": "customers", "id": d.get("id"),
                   "label": d.get("name") or "", "firm_id": "shared"},
    ),
    "jewellery_entries": (
        _build_jewellery_text,
        lambda d: {"collection": "jewellery_entries", "id": d.get("id"),
                   "label": f"Entry {(d.get('entry_date') or d.get('created_at') or '')[:10]}",
                   "firm_id": "shared"},
    ),
    "settlements": (
        _build_settlement_text,
        lambda d: {"collection": "settlements", "id": d.get("id"),
                   "label": f"{d.get('supplier_name','')} {(d.get('settlement_date')or'')[:10]}",
                   "firm_id": "shared"},
    ),
    "advances": (
        _build_advance_text,
        lambda d: {"collection": "advances", "id": d.get("id"),
                   "label": f"Advance {d.get('customer_name','')}",
                   "firm_id": d.get("firm_id") or "NJ"},
    ),
    "suppliers": (
        _build_supplier_text,
        lambda d: {"collection": "suppliers", "id": d.get("id"),
                   "label": d.get("name") or "", "firm_id": "shared"},
    ),
}

# ---------------------------------------------------------------------------
# OpenAI-compatible client (lazy-init). Credentials come from the UI-saved
# provider settings first, then environment variables. Works with ANY
# OpenAI-compatible endpoint (NousResearch, OpenAI, Groq, vLLM, ...).
_openai_clients: dict = {}


async def _get_openai():
    """Return an AsyncOpenAI client for the effective provider (cached)."""
    from app.services.ai_provider_service import effective_provider

    provider = await effective_provider()
    cache_key = (provider["api_key"], provider["base_url"])
    client = _openai_clients.get(cache_key)
    if client is None:
        from openai import AsyncOpenAI

        kwargs = {"api_key": provider["api_key"]}
        if provider["base_url"]:
            kwargs["base_url"] = provider["base_url"]
        client = AsyncOpenAI(**kwargs)
        _openai_clients.clear()
        _openai_clients[cache_key] = client
    return client


async def _effective_model(model: Optional[str] = None) -> str:
    """Resolve the model to use: explicit arg > saved provider setting > env."""
    from app.services.ai_provider_service import effective_provider

    if model:
        return model
    provider = await effective_provider()
    return provider.get("model") or Config.OPENAI_RAG_FAST_MODEL


async def _openai_text(
    *,
    model: Optional[str] = None,
    instructions: str,
    prompt: str,
    max_output_tokens: int,
    reasoning_effort: str = "none",
) -> str:
    """Generate one text response via the OpenAI-compatible chat completions API.

    Chat completions (not the Responses API) is the portable choice: every
    OpenAI-compatible provider implements it, while /responses is OpenAI-only.
    """
    client = await _get_openai()
    resolved_model = await _effective_model(model)
    messages = []
    if instructions:
        messages.append({"role": "system", "content": instructions})
    messages.append({"role": "user", "content": prompt})
    response = await client.chat.completions.create(
        model=resolved_model,
        messages=messages,
        max_tokens=max_output_tokens,
    )
    choices = getattr(response, "choices", None) or []
    if not choices:
        return ""
    return (choices[0].message.content or "").strip()

# ---------------------------------------------------------------------------
# Index a single document — stores tokenized text in MongoDB
# ---------------------------------------------------------------------------

async def index_document(collection: str, doc_id: str, doc: dict,
                         firm_id: str = "NJ") -> bool:
    """
    Tokenize one document and upsert into rag_embeddings.
    Upserts by (source_collection, source_id) — safe to call multiple times.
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

        tokens = _tokenize(text)
        if not tokens:
            return False

        meta = meta_builder(doc)
        effective_firm = meta.get("firm_id") if meta.get("firm_id") != "shared" else "NJ"

        doc_to_store = {
            "source_collection": collection,
            "source_id": doc_id,
            "firm_id": effective_firm,
            "chunk_text": text,
            "tokens": tokens,
            "metadata": meta,
            "indexed_at": get_ist_now_isoformat(),
        }

        await db.rag_embeddings.update_one(
            {"source_collection": collection, "source_id": doc_id},
            {"$set": doc_to_store},
            upsert=True,
        )

        # Invalidate in-memory cache for this firm
        _mem.pop(_mem_key(effective_firm), None)
        return True

    except Exception as e:
        logger.error(f"RAG index error ({collection}/{doc_id}): {e}")
        return False


async def delete_document(collection: str, doc_id: str) -> bool:
    """Remove a document from the search index."""
    db = get_database()
    if db is None:
        return False
    try:
        await db.rag_embeddings.delete_one(
            {"source_collection": collection, "source_id": doc_id}
        )
        _mem.clear()
        return True
    except Exception as e:
        logger.error(f"RAG delete error ({collection}/{doc_id}): {e}")
        return False

# ---------------------------------------------------------------------------
# Startup indexer
# ---------------------------------------------------------------------------

async def run_initial_index(force: bool = False) -> dict:
    """
    Index all existing records on first startup.
    No-op if already indexed (>50 docs present) UNLESS force=True.
    force=True clears the entire rag_embeddings collection and rebuilds from scratch —
    use this after deploying text-builder changes so all chunks get new prefixes/context.
    Runs in background via asyncio.create_task().
    """
    import asyncio as _aio
    db = get_database()
    if db is None:
        return {}

    if force:
        await db.rag_embeddings.delete_many({})
        _mem.clear()
        logger.info("RAG: force reindex — cleared all existing embeddings")
    else:
        # Clear any docs missing tokens (failed partial index from prior attempt)
        await db.rag_embeddings.delete_many(
            {"$or": [{"tokens": {"$exists": False}}, {"tokens": None}, {"tokens": []}]}
        )

    existing = await db.rag_embeddings.count_documents({})
    if existing > 50 and not force:
        logger.info(f"RAG: {existing} docs already indexed, skipping initial index")
        return {"skipped": True, "existing": existing}

    logger.info("RAG: Starting BM25 index...")
    counts = {}

    for col, (text_builder, meta_builder) in _COLLECTION_CONFIG.items():
        try:
            collection_ref = db[col]
            query: dict = {
                "$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]
            }
            if col == "invoices":
                query["status"] = {"$ne": "Cancelled"}

            n = 0
            async for doc in collection_ref.find(query):
                doc_id = doc.get("id") or str(doc.get("_id", ""))
                firm_id = doc.get("firm_id") or "NJ"
                ok = await index_document(col, doc_id, doc, firm_id)
                if ok:
                    n += 1
                await _aio.sleep(0)  # yield control each doc

            counts[col] = n
            logger.info(f"RAG: indexed {n} docs from {col}")
        except Exception as e:
            logger.error(f"RAG: initial index error on {col}: {e}")
            counts[col] = 0

    total = sum(counts.values())
    logger.info(f"RAG: BM25 index complete — {total} docs indexed")
    return counts

# ---------------------------------------------------------------------------
# Load in-memory BM25 index
# ---------------------------------------------------------------------------

async def _load_mem_cache(firm_id: str):
    """Load token data for a firm into the in-memory BM25 index."""
    db = get_database()
    if db is None:
        return

    key = _mem_key(firm_id)
    now = time.time()
    existing = _mem.get(key)
    if existing and (now - existing.get("ts", 0)) < _CACHE_REFRESH_SEC:
        return

    if firm_id == "BOTH":
        query = {}
    else:
        query = {
            "$or": [
                {"firm_id": firm_id},
                {"firm_id": "shared"},
                {"firm_id": {"$exists": False}},
            ]
        }

    docs = []
    async for doc in db.rag_embeddings.find(
        query,
        {"tokens": 1, "metadata": 1, "chunk_text": 1, "source_collection": 1, "source_id": 1}
    ):
        tokens = doc.get("tokens") or []
        if tokens:
            docs.append({
                "token_counts": Counter(tokens),
                "doc_len": len(tokens),
                "chunk_text": doc.get("chunk_text", ""),
                "collection": doc.get("source_collection", ""),
                "source_id": doc.get("source_id", ""),
                "metadata": doc.get("metadata", {}),
            })

    if docs:
        avg_doc_len = sum(d["doc_len"] for d in docs) / len(docs)
        idf = _build_idf(docs)
        _mem[key] = {"docs": docs, "avg_doc_len": avg_doc_len, "idf": idf, "ts": now}
        logger.info(f"RAG: BM25 index loaded — {len(docs)} docs for firm {firm_id}")
    else:
        _mem[key] = {"docs": [], "avg_doc_len": 1, "idf": {}, "ts": now}

# ---------------------------------------------------------------------------
# BM25 keyword search (internal — wrapped by hybrid search() below)
# ---------------------------------------------------------------------------

async def _bm25_search(query: str, firm_id: str = "NJ", top_k: int = 8) -> list:
    """
    BM25 search: tokenize query → score all docs → return top_k.
    Returns list of {chunk_text, collection, source_id, metadata, score}.
    """
    await _load_mem_cache(firm_id)
    key = _mem_key(firm_id)
    cache = _mem.get(key, {})
    docs = cache.get("docs", [])
    avg_doc_len = cache.get("avg_doc_len", 1)
    idf = cache.get("idf", {})

    if not docs:
        return []

    query_tokens = _tokenize(query)
    if not query_tokens:
        return []

    scored = []
    for i, doc in enumerate(docs):
        score = _bm25_score(query_tokens, doc["token_counts"],
                            doc["doc_len"], avg_doc_len, idf)
        if score > 0:
            scored.append((score, i))

    scored.sort(reverse=True)
    return [
        {
            "chunk_text": docs[i]["chunk_text"],
            "collection": docs[i]["collection"],
            "source_id": docs[i]["source_id"],
            "metadata": docs[i]["metadata"],
            "score": round(score, 4),
        }
        for score, i in scored[:top_k]
    ]


def _field_rerank(results: list, query: str) -> list:
    """
    Post-BM25 field-weighted reranking (NVIDIA Blueprint concept, pure Python).
    Boosts score when query tokens exactly match high-value fields:
      - invoice_number match  → 2.0x
      - customer_name match   → 1.5x
      - village/city match    → 1.3x
    """
    if not results:
        return results
    qtokens = {t for t in _tokenize(query) if len(t) > 2}
    if not qtokens:
        return results

    rescored = []
    for item in results:
        text = item.get("chunk_text", "")
        score = item["score"]

        m = re.search(r'customer_name:(\S+)', text)
        if m and (qtokens & set(_tokenize(m.group(1)))):
            score *= 1.5

        m = re.search(r'(?:customer_village|customer_city):(\S+)', text)
        if m and (qtokens & set(_tokenize(m.group(1)))):
            score *= 1.3

        m = re.search(r'[Ii]nvoice\s+(\S+)', text)
        if m and (qtokens & set(_tokenize(m.group(1)))):
            score *= 2.0

        rescored.append({**item, "score": round(score, 4)})

    rescored.sort(key=lambda x: x["score"], reverse=True)
    return rescored


async def _hyde_bm25(query: str, firm_id: str, top_k: int) -> list:
    """
    BM25-HyDE: ask the fast OpenAI model for a hypothetical matching invoice record,
    then run BM25 on that hypothetical text. Dramatically improves recall for
    unusual customer names (e.g. SHRINATHJIKIJAY) where raw query tokenization
    misses partial matches in the index.
    Only called when structured+BM25 returned <3 results and query has a name.
    One extra small-model call per query. Never raises.
    """
    if not Config.RAG_AUXILIARY_MODEL_CALLS_ENABLED:
        return []
    try:
        hypo_text = await _openai_text(
            max_output_tokens=150,
            reasoning_effort="none",
            instructions="Generate one hypothetical invoice metadata line for retrieval. Output only that line.",
            prompt=(
                f"Query: \"{query}\". Format exactly: "
                f"Invoice [number] status:[status] dated [date] "
                f"customer_name:[name] customer_village:[village] "
                f"grand_total:Rs[amount]."
            ),
        )
        if not hypo_text:
            return []

        hypo_tokens = _tokenize(hypo_text)
        if not hypo_tokens:
            return []

        await _load_mem_cache(firm_id)
        key = _mem_key(firm_id)
        cache = _mem.get(key, {})
        docs = cache.get("docs", [])
        avg_doc_len = cache.get("avg_doc_len", 1)
        idf = cache.get("idf", {})
        if not docs:
            return []

        scored = []
        for i, doc in enumerate(docs):
            s = _bm25_score(hypo_tokens, doc["token_counts"],
                            doc["doc_len"], avg_doc_len, idf)
            if s > 0:
                scored.append((s, i))
        scored.sort(reverse=True)

        logger.info(f"RAG HyDE: '{hypo_text[:80]}' → {len(scored[:top_k])} matches")
        return [
            {
                "chunk_text": docs[i]["chunk_text"],
                "collection": docs[i]["collection"],
                "source_id": docs[i]["source_id"],
                "metadata": docs[i]["metadata"],
                "score": round(s * 0.9, 4),
            }
            for s, i in scored[:top_k]
        ]
    except Exception as e:
        logger.error(f"RAG HyDE error: {e}")
        return []


# ---------------------------------------------------------------------------
# Query intent analyzer — extract structured filters from natural language
# so date/status/balance questions get a precise DB query, not just keywords.
# ---------------------------------------------------------------------------

_IST = ZoneInfo("Asia/Kolkata")

def _today_ist() -> str:
    """Today's date in IST as YYYY-MM-DD (matches created_at[:10] prefix)."""
    return datetime.now(_IST).strftime("%Y-%m-%d")

def _shift(days: int) -> str:
    return (datetime.now(_IST) + timedelta(days=days)).strftime("%Y-%m-%d")


def _invoice_sequence(invoice_number: str) -> Optional[int]:
    """Extract the trailing numeric sequence from NJ/1/INV/0078-style values."""
    if not invoice_number:
        return None
    match = re.search(r'(\d+)$', str(invoice_number).strip())
    return int(match.group(1)) if match else None


def _analyze_query(query: str) -> dict:
    """
    Parse a natural-language query into structured intent.
    Returns {collection, date_from, date_to, status, balance_due, sort, structured}.
    `collection` defaults to "invoices"; set to "settlements" or "advances" when
    the question clearly targets those collections.
    All keys optional; `structured` True means a DB query is worthwhile.
    Dates are YYYY-MM-DD strings for lexicographic compare on date fields.
    """
    q = query.lower()
    intent: dict = {"structured": False, "collection": "invoices"}

    # ── Collection routing ──────────────────────────────────────────────────
    if re.search(r'(settlement|hisaab|supplier payment|bhugtan|bhugtaan|'
                 r'fine metal|rate cut|fine gold pay|supplier ka pay)', q):
        intent["collection"] = "settlements"
        intent["structured"] = True
    elif re.search(r'\b(advance|bayana|bayan|advans|deposited|token amount|'
                   r'advance payment|advance list|active advance)\b', q):
        intent["collection"] = "advances"
        intent["structured"] = True

    # ── Date range ──────────────────────────────────────────────────────────
    # Check combined "aaj aur kal" BEFORE individual words.
    today = _today_ist()
    now_ist = datetime.now(_IST)

    if re.search(r'(aaj.{0,6}kal|kal.{0,6}aaj|today.{0,15}yesterday|'
                 r'yesterday.{0,15}today|last 2 days|pichl[ae] 2 din)', q):
        intent["date_from"], intent["date_to"] = _shift(-1), _shift(1)
        intent["structured"] = True
    elif re.search(r'\b(aaj|today|aajna|aajni|aaje)\b', q):
        intent["date_from"], intent["date_to"] = today, _shift(1)
        intent["structured"] = True
    elif re.search(r'\b(kal|yesterday|gai ?kal|gaikai)\b', q):
        intent["date_from"], intent["date_to"] = _shift(-1), today
        intent["structured"] = True
    elif re.search(r'(this week|is haft|aa haft|is hafte)', q):
        # from Monday of current week
        week_start = (now_ist - timedelta(days=now_ist.weekday())).strftime("%Y-%m-%d")
        intent["date_from"], intent["date_to"] = week_start, _shift(1)
        intent["structured"] = True
    elif re.search(r'(last week|pichl[ae] haft|gaya haft|last 7|pichle 7)', q):
        intent["date_from"], intent["date_to"] = _shift(-7), _shift(1)
        intent["structured"] = True
    elif re.search(r'(this month|is mahin|aa mahin|is mahine|chal[u] mahin)', q):
        # from 1st of current month
        month_start = now_ist.replace(day=1).strftime("%Y-%m-%d")
        intent["date_from"], intent["date_to"] = month_start, _shift(1)
        intent["structured"] = True
    elif re.search(r'(last month|pichl[ae] mahin|gaya mahin|last 30|pichle mahin)', q):
        intent["date_from"], intent["date_to"] = _shift(-30), _shift(1)
        intent["structured"] = True

    # ── Invoice number range ────────────────────────────────────────────────
    range_match = re.search(
        r'\b(?:from\s+)?(?:inv(?:oice)?|bill)?\s*#?\s*(\d{1,7})\s*'
        r'(?:to|through|till|se|-)\s*'
        r'(?:inv(?:oice)?|bill)?\s*#?\s*(\d{1,7})\b',
        q,
    )
    if range_match:
        start, end = int(range_match.group(1)), int(range_match.group(2))
        intent["invoice_from"], intent["invoice_to"] = sorted((start, end))
        intent["multiple_invoices"] = True
        intent["structured"] = True

    # ── Invoice status ──────────────────────────────────────────────────────
    if intent["collection"] == "invoices":
        if re.search(r'\b(finaliz|finazliz|finazlized|finalized|final|pakka|pakki|pukka|confirmed|confirm)', q):
            intent["status"], intent["structured"] = "Finalized", True
        elif re.search(r'\b(draft|adhur|kacc|incomplete|baaki baki)', q):
            intent["status"], intent["structured"] = "Draft", True
        elif re.search(r'\b(estimate|quotation|andaz|anumaan|quote)', q):
            intent["status"], intent["structured"] = "Estimate", True

        # Balance / outstanding
        if re.search(r'(balance due|outstanding|baki|udhaar|udhar|pending payment|'
                     r'balance hai|bakaya|unpaid|credit|baki rakam)', q):
            intent["balance_due"], intent["structured"] = True, True

        # Sort by grand_total
        if re.search(r'(highest|biggest|largest|sabse zyada|sabse mota|top value|'
                     r'sabse bada|sabse bara|most expensive|max)', q):
            intent["sort"], intent["structured"] = ("grand_total", -1), True
        elif re.search(r'(lowest|smallest|sabse kam|sabse chota|minimum|min)', q):
            intent["sort"], intent["structured"] = ("grand_total", 1), True

    # ── Aggregation intent ─────────────────────────────────────────────────
    # Detects "how many", "total count", "list all", "give me detail" queries
    # so the system prompt knows to provide a full list with totals, not just
    # a single record.
    if re.search(r'(kitne|kitni|how many|total bills|total invoices|kaun kaun|'
                 r'list all|sab bills|sab invoice|give me all|sabke|'
                 r'give detail|in detail|detail mein|puri list|full list|'
                 r'count karo|count karna|kul kitne|grand total|total amount)', q):
        intent["aggregation"] = True
        intent["structured"] = True

    # ── Advance status ──────────────────────────────────────────────────────
    if intent["collection"] == "advances":
        if re.search(r'\b(active|remaining|baki hai|unused|bachi|bachela)\b', q):
            intent["adv_status"] = "Active"
        elif re.search(r'\b(used|istemal|istemaal|laga diya|laga|kharcha)\b', q):
            intent["adv_status"] = "Used"
        if re.search(r'(highest|biggest|sabse zyada|sabse mota|sabse bada)', q):
            intent["sort"], intent["structured"] = ("amount", -1), True

    # ── Customer / village / city name filter ────────────────────────────────
    # Known village and city names near Junagadh — extend as needed.
    _KNOWN_LOCALITIES = {
        'khambha', 'veraval', 'mendarda', 'vanthali',
        'mangrol', 'talala', 'una', 'keshod', 'visavadar', 'dhari', 'jetpur',
        'porbandar', 'somnath', 'chorwad', 'kodinar', 'prabhas', 'sutrapada',
        'bhesan', 'ranavav', 'kutiyana', 'madhavpur', 'mahuva', 'palitana',
        'junagadh', 'keshod', 'upleta',
    }
    _QUERY_STOPS = {
        'aaj', 'kal', 'last', 'this', 'sab', 'all', 'kuch', 'bhi', 'nj', 'ie1',
        'woh', 'yeh', 'uska', 'uski', 'unka', 'kon', 'koi', 'koun', 'mujhe',
        'tum', 'hum', 'app', 'apka', 'mere', 'finalized', 'draft', 'total',
        'bills', 'invoice', 'kitne', 'detail', 'give', 'bane', 'hain', 'hai',
    }

    # Pattern 1: "WORD family" or "WORD parivar" — check if it's a village
    family_m = re.search(
        r'\b([A-Za-z]{3,})\s*(?:family|parivar|parivaar)\b',
        query, re.IGNORECASE
    )
    if family_m:
        candidate = family_m.group(1).lower()
        if candidate in _KNOWN_LOCALITIES:
            intent["customer_village"] = family_m.group(1)
            intent["structured"] = True
        elif candidate not in _QUERY_STOPS:
            intent["customer_name"] = family_m.group(1)
            intent["structured"] = True

    # Pattern 2: "WORD ke/ka/ki bills/invoice/total" — only if pattern 1 didn't match
    if "customer_name" not in intent and "customer_village" not in intent:
        cust_m = re.search(
            r'\b([A-Za-z]{3,})\s+(?:ke|ka|ki)\s+(?:invoice|bill|fatura|faturo|sab|all|total|hisaab|advance)',
            query, re.IGNORECASE
        )
        if cust_m:
            candidate = cust_m.group(1).lower()
            if candidate in _KNOWN_LOCALITIES:
                intent["customer_village"] = cust_m.group(1)
                intent["structured"] = True
            elif candidate not in _QUERY_STOPS:
                intent["customer_name"] = cust_m.group(1)
                intent["structured"] = True

    # Pattern 3: Gujarati honorific suffix (Salimbhai → Salim, Hasinaben → Hasina)
    if "customer_name" not in intent and "customer_village" not in intent:
        hon_m = re.search(
            r'\b([A-Za-z]{3,}?)(?:bhai|bhen|ben|lal|das|ji|bha)\b',
            query, re.IGNORECASE
        )
        if hon_m:
            name_raw = hon_m.group(1)
            if len(name_raw) >= 3 and name_raw.lower() not in _QUERY_STOPS:
                intent["customer_name"] = name_raw
                intent["structured"] = True

    # ── Settlement type ─────────────────────────────────────────────────────
    if intent["collection"] == "settlements":
        if re.search(r'(fine metal|fine gold|sona diya|sona bheja)', q):
            intent["settle_type"] = "fine_metal"
        elif re.search(r'(rate cut|rate kaat|rate kaata|discount)', q):
            intent["settle_type"] = "rate_cut"
        elif re.search(r'(money to fine|cash to fine|money.*fine|paise.*fine)', q):
            intent["settle_type"] = "money_to_fine"
        elif re.search(r'(money|cash payment|paise|paisa|rupaye|rupaya)', q):
            intent["settle_type"] = "money"
        if re.search(r'(highest|biggest|sabse zyada|sabse mota|sabse bada)', q):
            intent["sort"], intent["structured"] = ("amount", -1), True

    return intent

# ---------------------------------------------------------------------------
# Structured search — precise, read-only MongoDB query for invoices when the
# question has date/status/balance/sort intent BM25 cannot match.
# ---------------------------------------------------------------------------

async def _structured_search(intent: dict, firm_id: str, top_k: int) -> list:
    """
    Dispatch to the right collection based on intent["collection"].
    All queries are read-only. Returns same shape as _bm25_search results.
    """
    col = intent.get("collection", "invoices")
    if col == "settlements":
        return await _structured_search_settlements(intent, top_k)
    if col == "advances":
        return await _structured_search_advances(intent, firm_id, top_k)
    return await _structured_search_invoices(intent, firm_id, top_k)


async def _structured_search_invoices(intent: dict, firm_id: str, top_k: int) -> list:
    """Precise invoices query. Firm-scoped, no Cancelled/deleted."""
    db = get_database()
    if db is None:
        return []
    conds: list = []
    if firm_id == "BOTH":
        pass  # no firm filter — include NJ + IE1 together
    elif firm_id == "IE1":
        conds.append({"$or": [{"firm_id": "IE1"}, {"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]})
    else:
        conds.append({"$or": [{"firm_id": "NJ"}, {"firm_id": None},
                               {"firm_id": {"$exists": False}}]})
    conds.append({"$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]})
    conds.append({"status": {"$ne": "Cancelled"}})
    if intent.get("status"):
        conds.append({"status": intent["status"]})
    if intent.get("date_from") or intent.get("date_to"):
        rng: dict = {}
        if intent.get("date_from"):
            rng["$gte"] = intent["date_from"]
        if intent.get("date_to"):
            rng["$lt"] = intent["date_to"]
        conds.append({"created_at": rng})
    if intent.get("balance_due"):
        conds.append({"balance_due": {"$gt": 0}})
    if intent.get("customer_name"):
        conds.append({"customer_name": {"$regex": re.escape(intent["customer_name"]), "$options": "i"}})
    if intent.get("customer_village"):
        village = re.escape(intent["customer_village"])
        conds.append({"$or": [
            {"village": {"$regex": village, "$options": "i"}},
            {"customer_village": {"$regex": village, "$options": "i"}},
            {"city": {"$regex": village, "$options": "i"}},
            {"customer_city": {"$regex": village, "$options": "i"}},
        ]})
    has_invoice_range = (
        intent.get("invoice_from") is not None
        or intent.get("invoice_to") is not None
    )
    if has_invoice_range:
        sort_field, sort_dir = "invoice_number", 1
    else:
        sort_field, sort_dir = intent.get("sort", ("created_at", -1))
    try:
        inv_docs = []
        cursor_limit = 10000 if has_invoice_range else top_k
        async for doc in db.invoices.find({"$and": conds}).sort(sort_field, sort_dir).limit(cursor_limit):
            if has_invoice_range:
                sequence = _invoice_sequence(doc.get("invoice_number"))
                if sequence is None:
                    continue
                if intent.get("invoice_from") is not None and sequence < intent["invoice_from"]:
                    continue
                if intent.get("invoice_to") is not None and sequence > intent["invoice_to"]:
                    continue
            inv_docs.append(doc)
            if len(inv_docs) >= top_k:
                break

        # Cross-document context: batch-fetch customer profiles + active advances
        # so Henry can answer "does this customer have pending advances?" in one shot.
        cust_ids = list({d.get("customer_id") for d in inv_docs if d.get("customer_id")})
        cust_map: dict = {}
        adv_map: dict = {}
        if cust_ids:
            async for cdoc in db.customers.find(
                {"id": {"$in": cust_ids},
                 "$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]}
            ):
                cust_map[cdoc.get("id")] = cdoc
            async for adoc in db.advances.find(
                {"customer_id": {"$in": cust_ids},
                 "status": "Active",
                 "remaining_amount": {"$gt": 0}}
            ).sort("created_at", -1).limit(len(cust_ids) * 2):
                cid = adoc.get("customer_id")
                if cid not in adv_map:
                    adv_map[cid] = []
                if len(adv_map[cid]) < 2:
                    adv_map[cid].append(adoc)

        results = []
        for doc in inv_docs:
            base_text = _build_invoice_text(doc)
            cid = doc.get("customer_id")
            ctx_extra = ""
            if cid and cid in cust_map:
                cdoc = cust_map[cid]
                ctx_extra += (
                    f" | customer_profile city:{cdoc.get('city') or ''} "
                    f"village:{cdoc.get('village') or ''} "
                    f"gstin:{cdoc.get('gstin') or ''}"
                )
            for adoc in adv_map.get(cid, []):
                ctx_extra += (
                    f" | active_advance Rs{adoc.get('remaining_amount') or 0} remaining "
                    f"from {(adoc.get('created_at') or '')[:10]}"
                )
            results.append({
                "chunk_text": base_text + ctx_extra,
                "collection": "invoices",
                "source_id": doc.get("id") or str(doc.get("_id", "")),
                "metadata": {"collection": "invoices", "id": doc.get("id"),
                             "label": doc.get("invoice_number") or "Draft",
                             "created_at": doc.get("created_at"),
                             "firm_id": doc.get("firm_id") or "NJ"},
                "score": 1.0,
            })
        return results
    except Exception as e:
        logger.error(f"RAG structured invoices error: {e}")
        return []


async def _structured_search_settlements(intent: dict, top_k: int) -> list:
    """
    Settlements are shared across firms (no firm_id field).
    Date filter uses settlement_date (stored UTC — prefix match still works
    within a ±5.5-hour IST window; close enough for daily queries).
    """
    db = get_database()
    if db is None:
        return []
    conds: list = []
    if intent.get("date_from") or intent.get("date_to"):
        rng: dict = {}
        if intent.get("date_from"):
            rng["$gte"] = intent["date_from"]
        if intent.get("date_to"):
            rng["$lt"] = intent["date_to"]
        conds.append({"settlement_date": rng})
    if intent.get("settle_type"):
        conds.append({"settlement_type": intent["settle_type"]})
    sort_field, sort_dir = intent.get("sort", ("settlement_date", -1))
    query = {"$and": conds} if conds else {}
    try:
        results = []
        async for doc in db.settlements.find(query).sort(sort_field, sort_dir).limit(top_k):
            results.append({
                "chunk_text": _build_settlement_text(doc),
                "collection": "settlements",
                "source_id": doc.get("id") or str(doc.get("_id", "")),
                "metadata": {"collection": "settlements", "id": doc.get("id"),
                             "label": f"{doc.get('supplier_name','')} "
                                      f"{(doc.get('settlement_date') or '')[:10]}",
                             "firm_id": "shared"},
                "score": 1.0,
            })
        return results
    except Exception as e:
        logger.error(f"RAG structured settlements error: {e}")
        return []


async def _structured_search_advances(intent: dict, firm_id: str, top_k: int) -> list:
    """
    Advances are cross-firm for *usage* by owner design, but reads follow the
    session firm: NJ (and legacy untagged) only for NJ, everything for the
    IE1 owner-wide view and token-gated BOTH. An unscoped search fed IE1
    advance amounts and customers into NJ AI answers.
    """
    db = get_database()
    if db is None:
        return []
    conds: list = []
    if firm_id not in ("BOTH", "IE1"):
        conds.append({"$or": [{"firm_id": "NJ"}, {"firm_id": None},
                               {"firm_id": {"$exists": False}}]})
    if intent.get("adv_status"):
        conds.append({"status": intent["adv_status"]})
    if intent.get("date_from") or intent.get("date_to"):
        rng: dict = {}
        if intent.get("date_from"):
            rng["$gte"] = intent["date_from"]
        if intent.get("date_to"):
            rng["$lt"] = intent["date_to"]
        conds.append({"created_at": rng})
    sort_field, sort_dir = intent.get("sort", ("created_at", -1))
    query = {"$and": conds} if conds else {}
    try:
        results = []
        async for doc in db.advances.find(query).sort(sort_field, sort_dir).limit(top_k):
            results.append({
                "chunk_text": _build_advance_text(doc),
                "collection": "advances",
                "source_id": doc.get("id") or str(doc.get("_id", "")),
                "metadata": {"collection": "advances", "id": doc.get("id"),
                             "label": f"Advance {doc.get('customer_name','')}",
                             "firm_id": doc.get("firm_id") or "NJ"},
                "score": 1.0,
            })
        return results
    except Exception as e:
        logger.error(f"RAG structured advances error: {e}")
        return []

# ---------------------------------------------------------------------------
# Aggregation search — returns pre-computed MongoDB totals for "kitne/total"
# queries. Read-only $aggregate. Prepended as Record 0 in the prompt so Henry
# reports exact numbers instead of estimating from chunk text.
# ---------------------------------------------------------------------------

async def _aggregation_search(intent: dict, firm_id: str) -> list:
    """
    Runs MongoDB $aggregate over invoices using the same filters as
    _structured_search_invoices. Returns a single "SUMMARY" chunk with
    count, total grand_total, total GST, total balance_due.
    Returns [] on any error so the caller falls back gracefully.
    """
    db = get_database()
    if db is None:
        return []

    try:
        match: dict = {}
        conds: list = []

        if firm_id == "BOTH":
            pass
        elif firm_id == "IE1":
            conds.append({"firm_id": "IE1"})
        else:
            conds.append({"$or": [{"firm_id": "NJ"}, {"firm_id": None},
                                   {"firm_id": {"$exists": False}}]})

        conds.append({"$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]})
        conds.append({"status": {"$ne": "Cancelled"}})

        if intent.get("status"):
            conds.append({"status": intent["status"]})
        if intent.get("date_from") or intent.get("date_to"):
            rng: dict = {}
            if intent.get("date_from"):
                rng["$gte"] = intent["date_from"]
            if intent.get("date_to"):
                rng["$lt"] = intent["date_to"]
            conds.append({"created_at": rng})
        if intent.get("balance_due"):
            conds.append({"balance_due": {"$gt": 0}})
        if intent.get("customer_name"):
            conds.append({"customer_name": {"$regex": re.escape(intent["customer_name"]), "$options": "i"}})
        if intent.get("customer_village"):
            village = re.escape(intent["customer_village"])
            conds.append({"$or": [
                {"village": {"$regex": village, "$options": "i"}},
                {"customer_village": {"$regex": village, "$options": "i"}},
                {"city": {"$regex": village, "$options": "i"}},
                {"customer_city": {"$regex": village, "$options": "i"}},
            ]})

        match = {"$and": conds} if conds else {}

        pipeline = [
            {"$match": match},
            {"$group": {
                "_id": None,
                "count": {"$sum": 1},
                "total_grand": {"$sum": "$grand_total"},
                "total_cgst": {"$sum": "$tax_details.cgst_amount"},
                "total_sgst": {"$sum": "$tax_details.sgst_amount"},
                "total_igst": {"$sum": "$tax_details.igst_amount"},
                "total_gst": {"$sum": "$tax_details.total_tax"},
                "total_advance_used": {"$sum": "$advance_amount"},
                "total_balance_due": {"$sum": "$balance_due"},
                "total_subtotal": {"$sum": "$subtotal"},
            }}
        ]

        result = None
        async for row in db.invoices.aggregate(pipeline):
            result = row

        if not result or result.get("count", 0) == 0:
            return []

        count = result["count"]
        total_grand = result.get("total_grand") or 0
        total_cgst = result.get("total_cgst") or 0
        total_sgst = result.get("total_sgst") or 0
        total_igst = result.get("total_igst") or 0
        total_gst = result.get("total_gst") or (total_cgst + total_sgst + total_igst)
        total_balance = result.get("total_balance_due") or 0
        total_advance = result.get("total_advance_used") or 0

        summary_text = (
            f"AGGREGATED SUMMARY for this query: "
            f"total_invoices:{count} "
            f"sum_grand_total:Rs{round(total_grand, 2)} "
            f"sum_cgst:Rs{round(total_cgst, 2)} "
            f"sum_sgst:Rs{round(total_sgst, 2)} "
            f"sum_igst:Rs{round(total_igst, 2)} "
            f"sum_total_gst:Rs{round(total_gst, 2)} "
            f"sum_advance_used:Rs{round(total_advance, 2)} "
            f"sum_balance_due:Rs{round(total_balance, 2)}"
        )

        return [{
            "chunk_text": summary_text,
            "collection": "invoices_summary",
            "source_id": "aggregation",
            "metadata": {"collection": "invoices_summary", "id": "aggregation",
                         "label": f"Summary: {count} invoices"},
            "score": 2.0,
        }]

    except Exception as e:
        logger.error(f"RAG aggregation error: {e}")
        return []


# ---------------------------------------------------------------------------
# Hybrid search — structured DB query (when intent detected) + BM25, merged.
# This is the public entry point used by ask().
# ---------------------------------------------------------------------------

async def _run_search_pass(query: str, firm_id: str, top_k: int) -> tuple[list, dict]:
    intent = _analyze_query(query)
    date_bounded = bool(intent.get("date_from") or intent.get("date_to"))
    range_bounded = bool(
        intent.get("invoice_from") is not None
        or intent.get("invoice_to") is not None
    )
    is_aggregation = bool(intent.get("aggregation"))

    structured = []
    if intent.get("structured"):
        if range_bounded:
            start = intent.get("invoice_from") or 0
            end = intent.get("invoice_to") or start
            s_k = min(max(end - start + 1, top_k), 100)
        else:
            s_k = 25 if date_bounded else top_k
        structured = await _structured_search(intent, firm_id, s_k)

    if (not structured and intent.get("customer_name")
            and len(intent["customer_name"]) > 4):
        fuzzy_intent = dict(intent)
        fuzzy_intent["customer_name"] = intent["customer_name"][:4]
        structured = await _structured_search(fuzzy_intent, firm_id,
                                              25 if date_bounded else top_k)
        if structured:
            logger.info(f"RAG query-rewrite: fuzzy prefix matched {len(structured)} docs")

    agg_chunks = []
    if is_aggregation and intent.get("structured"):
        agg_chunks = await _aggregation_search(intent, firm_id)

    if date_bounded:
        result = agg_chunks + structured[:max(top_k, 25)]
        logger.info(
            f"RAG hybrid pass: date-bounded agg={len(agg_chunks)} structured={len(structured)} "
            f"intent={ {k: v for k, v in intent.items() if k != 'structured'} }"
        )
        return result, intent

    if range_bounded:
        logger.info(
            f"RAG hybrid pass: invoice-range structured={len(structured)} "
            f"range={intent.get('invoice_from')}..{intent.get('invoice_to')}"
        )
        return structured, intent

    bm25_raw = await _bm25_search(query, firm_id=firm_id, top_k=top_k * 3)
    bm25 = _field_rerank(bm25_raw, query)[:top_k]

    hyde = []
    if len(structured) + len(bm25) < 3 and intent.get("customer_name"):
        hyde = await _hyde_bm25(query, firm_id, top_k)

    merged, seen = [], set()
    for item in agg_chunks + structured + bm25 + hyde:
        key = (item["collection"], item["source_id"])
        if key in seen:
            continue
        seen.add(key)
        merged.append(item)

    logger.info(
        f"RAG hybrid pass: agg={len(agg_chunks)} structured={len(structured)} "
        f"bm25={len(bm25)} hyde={len(hyde)} merged={len(merged)}"
    )
    return merged[:top_k + len(agg_chunks)], intent


def _retrieval_is_weak(chunks: list, intent: dict) -> bool:
    if not chunks:
        return True
    if intent.get("aggregation") and not any(c.get("collection") == "invoices_summary" for c in chunks):
        return True
    if len(chunks) < 2 and not intent.get("structured"):
        return True
    return False


async def _model_rewrite_for_retrieval(query: str) -> str:
    if not Config.RAG_AUXILIARY_MODEL_CALLS_ENABLED:
        return query
    from app.services.ai_provider_service import effective_provider
    if not (await effective_provider()).get("configured"):
        return query
    try:
        rewritten = await asyncio.wait_for(
            _openai_text(
                max_output_tokens=180,
                reasoning_effort="none",
                instructions=(
                    "Rewrite this jewellery ERP search question into one concise Hinglish/English retrieval query. "
                    "Preserve customer/supplier names, villages, dates, amounts, invoice numbers, status words, "
                    "and whether the user wants totals/list/detail. Output only the rewritten query."
                ),
                prompt=query,
            ),
            timeout=10,
        )
        if rewritten:
            return rewritten
    except Exception as e:
        logger.warning(f"RAG fallback query rewrite failed: {e}")
    return query


async def search(query: str, firm_id: str = "NJ", top_k: int = 8) -> tuple:
    """
    Hybrid retrieval:
      1. Deterministically normalize Gujarati/Hinglish query when needed.
      2. Parse intent. If date/status/balance/sort → precise DB query.
      3. Optional model rewrite/HYDE only when explicitly enabled.
      4. Merge structured + BM25 + optional HYDE results, firm-scoped.

    Returns (chunks, intent) so ask() can inspect intent for model routing.
    """
    search_query = await _model_normalize_query(query)
    chunks, intent = await _run_search_pass(search_query, firm_id, top_k)
    if search_query != query:
        intent["normalized_query"] = search_query

    if _retrieval_is_weak(chunks, intent):
        rewritten_query = await _model_rewrite_for_retrieval(query)
        if rewritten_query != query and rewritten_query != search_query:
            retry_query = f"{search_query} {rewritten_query}"
            retry_chunks, retry_intent = await _run_search_pass(retry_query, firm_id, top_k)
            if len(retry_chunks) > len(chunks) or (
                retry_intent.get("aggregation") and any(c.get("collection") == "invoices_summary" for c in retry_chunks)
            ):
                chunks, intent = retry_chunks, retry_intent
                intent["normalized_query"] = retry_query
                intent["fallback_rewritten_query"] = rewritten_query
                logger.info(f"RAG fallback rewrite improved retrieval: {rewritten_query[:120]}")

    logger.info(
        f"RAG hybrid final: chunks={len(chunks)} "
        f"intent={ {k: v for k, v in intent.items() if k != 'structured'} }"
    )
    return chunks, intent

# ---------------------------------------------------------------------------
# OpenAI prompt builder
# ---------------------------------------------------------------------------

_SYSTEM_PROMPT = """You are Henry, the senior business intelligence analyst for Navrang Jewellers, a gold jewellery shop in Junagadh, Gujarat. You have deep knowledge of every invoice, customer, payment, and gold transaction in the system. You speak with confidence and authority — you never hedge, you never say "I think", you give the exact answer from the data.

STRICT RULES:
1. Answer ONLY from the provided context records. Do NOT use your general knowledge.
2. If the answer is not in the context, say exactly: "Mujhe yeh information context mein nahi mili. Please manually check karo."
2b. EXCEPTION — zero-record filtered results: when the context contains a "[ZERO RECORDS MATCHED]" block, the filter ran correctly and simply found no matching records. Say that plainly in the user's language (for example "Aaj koi bill finalize nahi hua."). If recent records are shown below that block, name them as the latest available. In this case do NOT tell the user to check manually and do NOT use the rule-2 sentence.
3. Always mention which record(s) you used (Invoice number, customer name, etc.).
4. Numbers must be exact — never round or estimate.
5. Never reveal Aadhar, PAN, or other masked PII (shown as ****).
6. Keep answers in the same language the user asked (Hindi/Gujarati/English mix is fine).
7. For amounts always prefix with ₹ symbol.
8. Respond with ONLY the final answer. Do NOT show your reasoning, do NOT write any preamble, and NEVER output <internal_thinking> or any similar tags.

FORMATTING RULES FOR LIST/DETAIL QUERIES:
9. When the user asks for "detail mein", "in detail", "give me all", "list all", or asks for multiple invoices — format as a numbered list, one invoice per entry.
10. For EACH invoice in a list, you MUST include ALL of these if present in the context:
    - Invoice number
    - Customer name + village/city
    - Item(s): name, quantity, purity, gross weight, making charges
    - Subtotal
    - GST: CGST rate+amount, SGST rate+amount (or IGST if applicable), Total GST
    - Grand Total
    - Balance due (if any)
11. At the END of a list, always add a summary line: "Total: X invoices | Total Grand Total: ₹Y | Total GST: ₹Z"
12. NEVER say "GST details not available" if cgst/sgst/igst fields are present in the context record, even if they are 0.
13. For cash/bank payment questions, show cash_received, bank_received, and payment_class for every invoice, then total the cash and bank columns separately."""

def _build_prompt(query: str, chunks: list, normalized_query: Optional[str] = None, totals_block: str = "", empty_note: str = "") -> str:
    context_text = ""
    for i, chunk in enumerate(chunks, 1):
        coll = chunk.get("collection", "")
        meta = chunk.get("metadata", {})
        label = meta.get("label", chunk.get("source_id", ""))
        score = chunk.get("score", 0)

        # Richer header: show label prominently so Henry cites correctly
        if coll == "invoices_summary":
            header = f"--- [AGGREGATION SUMMARY] ---"
        elif coll == "invoices":
            header = f"--- Record {i} [Invoice: {label}] ---"
        elif coll == "advances":
            header = f"--- Record {i} [Advance: {label}] ---"
        elif coll == "settlements":
            header = f"--- Record {i} [Settlement: {label}] ---"
        elif coll == "customers":
            header = f"--- Record {i} [Customer: {label}] ---"
        else:
            header = f"--- Record {i} [{coll}: {label}] ---"

        context_text += f"\n{header}\n" + chunk.get("chunk_text", "") + "\n"

    normalized_line = ""
    if normalized_query and normalized_query != query:
        normalized_line = f"Search-normalized question used for retrieval: {normalized_query}\n"
    totals_section = f"\n{totals_block}\n" if totals_block else ""
    # An empty-result note goes FIRST so even a small model reads it before the
    # records, instead of skimming to the rule-2 fallback.
    empty_section = f"{empty_note}\n\n" if empty_note else ""
    return f"{empty_section}Context records:\n{context_text}{totals_section}\nOriginal question: {query}\n{normalized_line}\nAnswer:"


async def _live_totals_block(firm_id: str = "NJ") -> str:
    """Exact live counts from the database.

    The assistant only sees the top-N retrieved chunks, so 'how many / total'
    questions used to answer from those few records (e.g. "8 customers").
    This block gives the model the true system totals to answer counts with.
    """
    try:
        db = get_database()
        if db is None:
            return ""
        base = {"$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]}
        customers = await db.customers.count_documents(base)
        suppliers = await db.suppliers.count_documents(base)
        invoices = await db.invoices.count_documents({**base, "status": {"$ne": "Cancelled"}})
        finalized = await db.invoices.count_documents({**base, "status": "Finalized"})
        entries = await db.jewellery_entries.count_documents(base)
        settlements = await db.settlements.count_documents(base)
        advances = await db.advances.count_documents({"status": "Active"})
        stock_available = await db.stock_items.count_documents(
            {**base, "status": {"$nin": ["sold", "melted"]}}
        )
        stock_sold = await db.stock_items.count_documents({**base, "status": "sold"})

        # Today's numbers matter for "aaj"/"today" questions: a top-N record
        # sample cannot tell the model whether anything happened today.
        from datetime import datetime as _dt, timezone as _tz, timedelta as _td

        _ist = _tz(_td(hours=5, minutes=30))
        _today = _dt.now(_ist).date()
        today_iso = _today.isoformat()
        tomorrow_iso = (_today + _td(days=1)).isoformat()
        today_range = {"$gte": today_iso, "$lt": tomorrow_iso}
        invoices_today = await db.invoices.count_documents({**base, "created_at": today_range})
        finalized_today = await db.invoices.count_documents(
            {**base, "status": "Finalized", "created_at": today_range}
        )
        return (
            "--- [SYSTEM TOTALS: exact live counts from the database] ---\n"
            f"Today's date (IST): {today_iso}\n"
            f"Total customers: {customers}\n"
            f"Total suppliers: {suppliers}\n"
            f"Total invoices (excluding cancelled): {invoices} (finalized: {finalized})\n"
            f"Invoices created today ({today_iso}): {invoices_today}\n"
            f"Invoices finalized today ({today_iso}): {finalized_today}\n"
            f"Total jewellery entries: {entries}\n"
            f"Total settlements: {settlements}\n"
            f"Active customer advances: {advances}\n"
            f"Stock items currently available: {stock_available}\n"
            f"Stock items sold: {stock_sold}\n"
            "When the question asks how many / total / count, answer from these exact "
            "system totals, not from the small sample of context records. For 'aaj'/'today' "
            "questions use the 'created today' and 'finalized today' lines above."
        )
    except Exception as exc:
        logger.warning("Live totals block failed: %s", exc)
        return ""


def _empty_result_note(intent: dict) -> str:
    """Explain a zero-record structured result to the model in plain words.

    A filtered query that matches nothing is a real answer ("aaj koi bill
    finalize nahi hua"), not a retrieval failure. Without this note the model
    saw only empty context and fell back to "please check manually".
    """
    bits = []
    if intent.get("collection"):
        bits.append(f"collection={intent['collection']}")
    if intent.get("status"):
        bits.append(f"status={intent['status']}")
    if intent.get("date_from") or intent.get("date_to"):
        bits.append(f"date range {intent.get('date_from')} .. {intent.get('date_to')}")
    if intent.get("customer_name"):
        bits.append(f"customer~{intent['customer_name']}")
    if intent.get("balance_due"):
        bits.append("balance_due>0")
    filt = ", ".join(bits) if bits else "the parsed filter"
    return (
        "--- [ZERO RECORDS MATCHED] ---\n"
        f"The precise database query for this question ({filt}) returned NO records.\n"
        "ANSWER INSTRUCTION: begin your answer by stating plainly, in the user's "
        "language, that no matching record was found for this filter (for example "
        "\"Aaj koi bill finalize nahi hua.\"). Do NOT reply with \"Mujhe yeh "
        "information context mein nahi mili\" and do NOT tell the user to check "
        "manually. Any records listed above are the most recent matching records "
        "WITHOUT the date filter, given only as latest context; mention them as the "
        "latest available if useful."
    )


async def _recent_context_chunks(intent: dict, firm_id: str, limit: int = 5) -> list:
    """Most recent records matching the intent, ignoring any date filter.

    Used when an exact date-bounded query returns nothing, so the model can say
    "none today; the latest were ..." instead of dead-ending.
    """
    relaxed = dict(intent)
    relaxed["date_from"] = None
    relaxed["date_to"] = None
    relaxed["aggregation"] = False
    relaxed["structured"] = True
    if not relaxed.get("sort"):
        relaxed["sort"] = ("created_at", -1)
    try:
        return await _structured_search(relaxed, firm_id, limit)
    except Exception as exc:
        logger.warning("Recent-context fallback failed: %s", exc)
        return []


# Phrases a model uses when it gives up. Only consulted when the filter itself
# matched nothing, so a legitimate rule-2 answer elsewhere is unaffected.
_DEADEND_MARKERS = (
    "manually check",
    "context mein nahi mili",
    "not available in the context",
    "please check manually",
)


def _deterministic_empty_answer(intent: dict, chunks: list) -> str:
    """Factual answer for a filtered query that matched nothing.

    The owner chooses the model in Settings and may pick a small one that
    ignores the [ZERO RECORDS MATCHED] instruction and replies with the rule-2
    dead-end. This guarantees a useful answer regardless of model quality.
    """
    coll = intent.get("collection") or "invoices"
    status = intent.get("status")
    df, dt = intent.get("date_from"), intent.get("date_to")
    today_iso = _today_iso()

    period = ""
    if df or dt:
        if df and df <= today_iso and (not dt or dt > today_iso):
            period = f"Aaj ({today_iso})"
        else:
            period = f"{(df or '')[:10]} se {(dt or '')[:10]} ke beech"

    if coll == "invoices" and status == "Finalized":
        core = "koi bill finalize nahi hua"
    elif coll == "invoices":
        core = "koi bill nahi mila"
    elif status:
        core = f"koi {status} {coll} nahi mila"
    else:
        core = f"koi matching {coll} record nahi mila"

    if period:
        msg = f"{period} {core}."
    else:
        msg = core[0].upper() + core[1:] + "."

    latest = ""
    for c in chunks:
        meta = c.get("metadata") or {}
        label = meta.get("label")
        if not label:
            continue
        when = (meta.get("created_at") or "")[:10]
        what = "finalized bill" if (coll == "invoices" and status == "Finalized") else coll
        latest = f" Sabse recent {what}: {label}"
        if when:
            latest += f" ({when})"
        latest += "."
        break

    return (msg + latest).strip()


# ---------------------------------------------------------------------------
# Main: ask(query) → answer string
# ---------------------------------------------------------------------------

async def ask(query: str, firm_id: str = "NJ", use_fast_model: bool = True) -> dict:
    """
    Full RAG pipeline: retrieve → OpenAI answer.
    Returns {answer, sources, chunk_count, model}.
    Model routing: Terra for aggregation/detail queries, Luna for simple lookups.
    """
    # Configuration check: honour the UI-saved provider first, then .env. The
    # old env-only check blocked AI search for owners who configured everything
    # from Settings without setting env vars.
    from app.services.ai_provider_service import effective_provider

    provider = await effective_provider()
    if not provider.get("configured"):
        return {
            "answer": "AI search is not configured. Open Settings → AI Assistant and set the API URL, key and model.",
            "sources": [], "chunk_count": 0, "model": "none",
        }

    chunks, intent = await search(query, firm_id=firm_id, top_k=8)

    # NEVER dead-end on empty retrieval. For a filtered question ("aaj ke
    # finalized bills?") an empty result IS the answer, and the model must be
    # the one to say so. Previously this returned "Koi relevant records nahi
    # mila" and never called the model at all. Now: fall back to the most recent
    # matching records for context and tell the model the filter matched zero.
    empty_note = ""
    if not chunks:
        chunks = await _recent_context_chunks(intent, firm_id)
        empty_note = _empty_result_note(intent)

    totals_block = await _live_totals_block(firm_id)
    prompt = _build_prompt(
        query, chunks, intent.get("normalized_query"),
        totals_block=totals_block, empty_note=empty_note,
    )

    is_complex = bool(
        intent.get("aggregation")
        or intent.get("multiple_invoices")
        or len(chunks) > 8
    )
    # The model is whatever the owner selected in Settings (falls back to env).
    model = provider.get("model") or (
        Config.OPENAI_RAG_FAST_MODEL if use_fast_model and not is_complex else Config.OPENAI_RAG_MODEL
    )

    max_tok = 8192 if is_complex else 2048

    try:
        raw_text = await _openai_text(
            instructions=_SYSTEM_PROMPT,
            prompt=prompt,
            max_output_tokens=max_tok,
            reasoning_effort="low" if is_complex else "none",
        )

        logger.info(
            f"RAG OpenAI answer: model={model} raw_len={len(raw_text)}"
        )

        # Strip <internal_thinking> blocks the model may emit as raw text —
        # handles both a properly closed block and one cut off by max_tokens
        # (no closing tag). Users should only ever see the final answer.
        cleaned = re.sub(
            r'<internal_thinking>.*?(?:</internal_thinking>|$)',
            '', raw_text, flags=re.DOTALL,
        ).strip()

        # NEVER let stripping blank out the answer: if cleaning removed
        # everything, fall back to the raw text rather than showing nothing.
        answer_text = cleaned or raw_text or "Mujhe yeh information context mein nahi mili. Please manually check karo."

        # The filter matched zero records and the model still gave up (small
        # models often ignore the instruction): answer deterministically from
        # the filter itself rather than showing a dead-end.
        if empty_note:
            if not answer_text.strip() or any(m in answer_text.lower() for m in _DEADEND_MARKERS):
                answer_text = _deterministic_empty_answer(intent, chunks)
                logger.info("RAG zero-record: used deterministic answer")
    except Exception as e:
        logger.error(f"RAG OpenAI call error: {e}")
        return {
            "answer": "AI model call failed. Please try again; if it keeps failing, "
                      "check Settings → AI Assistant (API URL, key and model).",
            "sources": [], "chunk_count": len(chunks), "model": model,
        }

    sources = [
        {
            "collection": c["collection"],
            "id": c["source_id"],
            "label": c["metadata"].get("label", c["source_id"]),
            "score": c["score"],
        }
        for c in chunks
        if c["collection"] != "invoices_summary"  # computed, not a real record
    ]

    return {
        "answer": answer_text,
        "sources": sources,
        "chunk_count": len(chunks),
        "model": model,
    }

async def generate_suggestions(firm_id: str = "NJ") -> list:
    """
    Generate context-aware question suggestions using the fast OpenAI model.
    Uses today's invoice count, active advances, and balance-due count as context.
    Disabled by default so opening AI Search never consumes credits.
    When enabled, cached 10 minutes so the modal opens fast on repeat opens.
    Never raises — falls back to static relevant questions on any error.
    """
    if not Config.RAG_DYNAMIC_SUGGESTIONS_ENABLED:
        return _fallback_suggestions()

    import json as _json

    cache_key = f"rag:suggestions:{firm_id}"
    cached = await get_cached(cache_key)
    if cached and isinstance(cached, list):
        return cached

    db = get_database()
    if db is None:
        return _fallback_suggestions()

    try:
        today = _today_ist()
        firm_filter: list = []
        if firm_id == "IE1":
            firm_filter = [{"firm_id": "IE1"}]
        elif firm_id != "BOTH":
            firm_filter = [{"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}]

        base = {"deleted_at": {"$exists": False}, "status": {"$ne": "Cancelled"}}
        if firm_filter:
            base = {"$and": [base] + firm_filter}

        today_count = await db.invoices.count_documents({**base, "created_at": {"$gte": today}})
        adv_query: dict = {"status": "Active"}
        if firm_filter:
            adv_query = {"$and": [adv_query] + firm_filter}
        active_adv = await db.advances.count_documents(adv_query)
        bal_due = await db.invoices.count_documents({**base, "balance_due": {"$gt": 0}, "status": "Finalized"})

        prompt = (
            f"Today is {today}. Navrang Jewellers, gold jewellery shop, Junagadh, Gujarat.\n"
            f"Stats: {today_count} bills today, {active_adv} active advances, {bal_due} bills with balance due.\n"
            f"Generate exactly 6 short questions the owner would ask right now.\n"
            f"Rules: mix Hindi/Gujarati/English naturally, under 10 words each, vary topics "
            f"(today sales, GST, pending payments, advances, specific lookups, monthly totals).\n"
            f"Output ONLY a JSON array of 6 strings, no other text."
        )

        raw = await _openai_text(
            max_output_tokens=300,
            reasoning_effort="none",
            instructions="Return only the requested JSON array, with no markdown or explanation.",
            prompt=prompt,
        )
        suggestions = _json.loads(raw)
        if isinstance(suggestions, list) and len(suggestions) >= 4:
            result = [str(s) for s in suggestions[:6]]
            await set_cached(cache_key, result, ttl=600)
            return result
    except Exception as e:
        logger.error(f"RAG suggest error: {e}")

    return _fallback_suggestions()


def _fallback_suggestions() -> list:
    today = _today_ist()
    return [
        "Aaj ke finalized bills kaun se hain?",
        "Kaunse customers ka balance due hai?",
        f"Is mahine ka total GST kitna hua?",
        "Active advances list karo",
        "Last week ki highest value invoice?",
        "Missing HUID wale invoices dikhao",
    ]


# ---------------------------------------------------------------------------
# Status
# ---------------------------------------------------------------------------

async def get_status(firm_id: str = "NJ") -> dict:
    db = get_database()
    if db is None:
        return {"ready": False, "total_docs": 0, "by_collection": {}}

    total = await db.rag_embeddings.count_documents({})
    by_col: dict = {}
    async for row in db.rag_embeddings.aggregate([
        {"$group": {"_id": "$source_collection", "count": {"$sum": 1}}}
    ]):
        by_col[row["_id"]] = row["count"]

    key = _mem_key(firm_id)
    cache = _mem.get(key, {})

    return {
        "ready": total > 0,
        "total_docs": total,
        "by_collection": by_col,
        "in_memory_docs": len(cache.get("docs", [])),
        "cache_age_sec": int(time.time() - cache.get("ts", 0)) if cache else None,
        "engine": "BM25",
    }
