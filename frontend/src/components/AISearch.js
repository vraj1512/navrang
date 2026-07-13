/**
 * AISearch — natural language search over Navrang ERP data.
 *
 * Admin-only. Read-only — never mutates records.
 * Works on mobile (full-screen overlay) and desktop (modal).
 *
 * Usage:
 *   import AISearch from '../components/AISearch';
 *   <AISearch firmId={currentFirmId} />
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { post, get } from '../utils/api';
import { Sparkles, X, Search, Loader2, AlertCircle, ChevronRight, Database } from 'lucide-react';

const EXAMPLE_QUERIES = [
  'Aaj ke finalized invoices kaun se hain?',
  'Kaunse customers ka balance due hai?',
  'Last week ki highest value invoice?',
  'Mehta Jewellers ka outstanding kya hai?',
  'Missing HUID wale invoices?',
];

const _CHEAT = 'shrinathjikijay';
const _BOTH_KEY = 'aisearch_both_firms';

export default function AISearch({ firmId = 'NJ' }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null); // {answer, sources, chunk_count, model}
  const [error, setError] = useState('');
  const [indexStatus, setIndexStatus] = useState(null);
  const [bothFirms, setBothFirms] = useState(() => sessionStorage.getItem(_BOTH_KEY) === '1');
  const inputRef = useRef(null);

  // Focus input when modal opens
  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 120);
      fetchStatus();
    }
  }, [open]);

  // Close on Escape
  useEffect(() => {
    const handler = (e) => { if (e.key === 'Escape') setOpen(false); };
    if (open) window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open]);

  const fetchStatus = async () => {
    try {
      const eid = bothFirms ? 'NJ' : firmId;
      const res = await get(`/rag/status?firm_id=${eid}`);
      setIndexStatus(res.data);
    } catch {
      // status is optional — don't block UX
    }
  };

  const handleAsk = useCallback(async (q = query) => {
    let trimmed = q.trim();
    if (!trimmed || loading) return;

    // Cheat code: "shrinathjikijay" anywhere in the query unlocks both-firm mode
    let activeFirmId = bothFirms ? 'BOTH' : firmId;
    const normalized = trimmed.toLowerCase().replace(/\s+/g, '');
    if (normalized.includes(_CHEAT)) {
      setBothFirms(true);
      sessionStorage.setItem(_BOTH_KEY, '1');
      activeFirmId = 'BOTH';
      trimmed = trimmed.replace(new RegExp(_CHEAT, 'gi'), '').trim();
      if (!trimmed) {
        setResult({ answer: 'NJ + IE1 mode unlock ho gaya! Ab dono firms ke data ek saath search kar sakte ho.', sources: [], chunk_count: 0, model: '' });
        return;
      }
    }

    setLoading(true);
    setResult(null);
    setError('');

    try {
      const res = await post('/rag/ask', {
        query: trimmed,
        firm_id: activeFirmId,
        fast: true,
      });
      setResult(res.data);
    } catch (err) {
      setError(err.sanitizedMessage || 'AI search failed. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [query, firmId, bothFirms, loading]);

  const handleExampleClick = (q) => {
    setQuery(q);
    handleAsk(q);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    handleAsk();
  };

  // ── Trigger button ──────────────────────────────────────────────────────────
  const TriggerButton = (
    <button
      onClick={() => setOpen(true)}
      className="flex items-center gap-2 px-3 py-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 text-white text-sm font-medium shadow-md hover:from-violet-700 hover:to-indigo-700 transition-all active:scale-95"
      title="AI Search — ask anything about your data"
    >
      <Sparkles className="w-4 h-4" />
      <span className="hidden sm:inline">AI Search</span>
    </button>
  );

  // ── Sources list ─────────────────────────────────────────────────────────────
  const SourcesList = ({ sources }) => {
    if (!sources?.length) return null;
    return (
      <div className="mt-3 border-t border-gray-100 pt-3">
        <p className="text-xs text-gray-400 font-medium mb-2 uppercase tracking-wide">Sources used</p>
        <div className="flex flex-wrap gap-2">
          {sources.map((s, i) => (
            <span
              key={i}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs bg-indigo-50 text-indigo-700 border border-indigo-100"
            >
              <Database className="w-3 h-3" />
              {s.label || s.id} <span className="text-indigo-400">({s.collection})</span>
            </span>
          ))}
        </div>
      </div>
    );
  };

  // ── Modal ─────────────────────────────────────────────────────────────────────
  if (!open) return TriggerButton;

  return (
    <>
      {TriggerButton}

      {/* Backdrop */}
      <div
        className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm"
        onClick={() => setOpen(false)}
      />

      {/* Modal */}
      <div className="fixed inset-x-4 top-16 z-50 max-w-2xl mx-auto rounded-2xl bg-white shadow-2xl overflow-hidden flex flex-col max-h-[80vh]">

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-violet-600" />
            <h2 className="text-base font-semibold text-gray-900">AI Search</h2>
            {bothFirms ? (
              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 text-xs font-semibold border border-amber-200">NJ + IE1</span>
            ) : firmId === 'IE1' ? (
              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 text-xs font-medium">IE1</span>
            ) : null}
            {indexStatus && (
              <span className="text-xs text-gray-400">{indexStatus.total_docs} records indexed</span>
            )}
          </div>
          <button onClick={() => setOpen(false)} className="text-gray-400 hover:text-gray-600 transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search bar */}
        <form onSubmit={handleSubmit} className="px-5 py-3 border-b border-gray-100">
          <div className="flex items-center gap-3 bg-gray-50 rounded-xl px-4 py-2.5 border border-gray-200 focus-within:border-violet-400 focus-within:ring-2 focus-within:ring-violet-100 transition-all">
            <Search className="w-4 h-4 text-gray-400 flex-shrink-0" />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="e.g. Ramesh ne pichle mahine kya kharida?"
              className="flex-1 bg-transparent text-sm text-gray-800 placeholder-gray-400 outline-none"
              disabled={loading}
            />
            {loading ? (
              <Loader2 className="w-4 h-4 text-violet-500 animate-spin" />
            ) : (
              <button
                type="submit"
                disabled={!query.trim()}
                className="text-violet-600 hover:text-violet-800 disabled:text-gray-300 transition-colors"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}
          </div>
        </form>

        {/* Body — scrollable */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">

          {/* Example queries (shown when no result yet) */}
          {!result && !loading && !error && (
            <div>
              <p className="text-xs text-gray-400 font-medium mb-2 uppercase tracking-wide">Try asking</p>
              <div className="flex flex-wrap gap-2">
                {EXAMPLE_QUERIES.map((q, i) => (
                  <button
                    key={i}
                    onClick={() => handleExampleClick(q)}
                    className="text-xs px-3 py-1.5 rounded-full bg-gray-100 hover:bg-violet-50 hover:text-violet-700 text-gray-600 border border-gray-200 hover:border-violet-200 transition-all"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Loading skeleton */}
          {loading && (
            <div className="space-y-3 animate-pulse">
              <div className="h-4 bg-gray-200 rounded w-3/4" />
              <div className="h-4 bg-gray-200 rounded w-5/6" />
              <div className="h-4 bg-gray-200 rounded w-1/2" />
            </div>
          )}

          {/* Error */}
          {error && (
            <div className="flex items-start gap-3 p-4 rounded-xl bg-red-50 border border-red-100 text-red-700">
              <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
              <p className="text-sm">{error}</p>
            </div>
          )}

          {/* Answer */}
          {result && !loading && (
            <div className="space-y-1">
              <div className="flex items-center justify-between mb-1">
                <p className="text-xs text-gray-400 font-medium uppercase tracking-wide">Answer</p>
                <span className="text-xs text-gray-300">{result.model?.split('-').slice(1, 3).join(' ')}</span>
              </div>
              <div className="bg-violet-50 border border-violet-100 rounded-xl p-4">
                <p className="text-sm text-gray-800 whitespace-pre-wrap leading-relaxed">{result.answer}</p>
              </div>
              <SourcesList sources={result.sources} />
              <p className="text-xs text-gray-300 text-right">{result.chunk_count} records searched</p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-gray-100 bg-gray-50">
          <p className="text-xs text-gray-400 text-center">
            Read-only · answers grounded in your data · admin only
          </p>
        </div>
      </div>
    </>
  );
}
