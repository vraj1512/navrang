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
import { Sparkles, X, Search, Loader2, AlertCircle, ChevronRight, Database, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../contexts/AuthContext';

function renderMarkdown(text) {
  if (!text) return null;

  const inline = (str, baseKey) => {
    const parts = str.split(/(\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*|_[^_]+_)/g);
    return parts.map((part, i) => {
      if ((part.startsWith('**') && part.endsWith('**')) || (part.startsWith('__') && part.endsWith('__'))) {
        return <strong key={`${baseKey}-${i}`} className="font-semibold text-stone-950">{part.slice(2, -2)}</strong>;
      }
      if ((part.startsWith('*') && part.endsWith('*')) || (part.startsWith('_') && part.endsWith('_'))) {
        return <em key={`${baseKey}-${i}`} className="italic">{part.slice(1, -1)}</em>;
      }
      return part;
    });
  };

  const blocks = [];
  let paragraph = [];
  let listItems = [];
  let listType = null;

  const flushParagraph = () => {
    if (!paragraph.length) return;
    const textBlock = paragraph.join(' ').trim();
    if (textBlock) {
      blocks.push(
        <p key={`p-${blocks.length}`} className="leading-relaxed text-stone-800 dark:text-stone-100">
          {inline(textBlock, `p-${blocks.length}`)}
        </p>
      );
    }
    paragraph = [];
  };

  const flushList = () => {
    if (!listItems.length) return;
    const Tag = listType === 'ol' ? 'ol' : 'ul';
    const cls = listType === 'ol'
      ? 'list-decimal list-outside pl-5 space-y-1.5 my-2 marker:text-[#5C4A3F] dark:marker:text-[#CBBBA9]'
      : 'list-disc list-outside pl-5 space-y-1.5 my-2 marker:text-[#5C4A3F] dark:marker:text-[#CBBBA9]';
    blocks.push(<Tag key={`list-${blocks.length}`} className={cls}>{listItems}</Tag>);
    listItems = [];
    listType = null;
  };

  text.split('\n').forEach((rawLine, i) => {
    const line = rawLine.trim();

    if (!line) {
      flushParagraph();
      flushList();
      return;
    }

    const heading = line.match(/^#{1,4}\s+(.+)$/);
    if (heading) {
      flushParagraph();
      flushList();
      blocks.push(
        <p key={`h-${i}`} className="font-semibold text-stone-950 mt-3 mb-1">
          {inline(heading[1], `h-${i}`)}
        </p>
      );
      return;
    }

    const ordered = line.match(/^\s*(\d+)[.)]\s+(.+)$/);
    if (ordered) {
      flushParagraph();
      if (listType && listType !== 'ol') flushList();
      listType = 'ol';
      listItems.push(
        <li key={`ol-${i}`} className="pl-1 leading-relaxed">
          {inline(ordered[2], `ol-${i}`)}
        </li>
      );
      return;
    }

    const bullet = line.match(/^\s*[-*•]\s+(.+)$/);
    if (bullet) {
      flushParagraph();
      if (listType && listType !== 'ul') flushList();
      listType = 'ul';
      listItems.push(
        <li key={`ul-${i}`} className="pl-1 leading-relaxed">
          {inline(bullet[1], `ul-${i}`)}
        </li>
      );
      return;
    }

    flushList();
    paragraph.push(line);
  });

  flushParagraph();
  flushList();
  return blocks;
}

const _STATIC_SUGGESTIONS = [
  'Aaj ke finalized invoices kaun se hain?',
  'Kaunse customers ka balance due hai?',
  'Last week ki highest value invoice?',
  'Is mahine ka total GST kitna hua?',
  'Active advances list karo',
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
  const [suggestions, setSuggestions] = useState(_STATIC_SUGGESTIONS);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [reindexing, setReindexing] = useState(false);
  const { user } = useAuth();
  const isAdminUser = user?.role === 'admin';
  const inputRef = useRef(null);

  const handleReindex = async () => {
    if (reindexing) return;
    if (!window.confirm('Rebuild the AI search index from scratch?\n\nSearch keeps working during the rebuild (a few minutes). Only admins can do this.')) return;
    setReindexing(true);
    try {
      await post('/rag/reindex', {});
      toast.success('AI index rebuild started — check back in a few minutes');
      setTimeout(fetchStatus, 5000);
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Could not start reindex');
    } finally {
      setReindexing(false);
    }
  };

  // Focus input when modal opens
  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 120);
      fetchStatus();
      fetchSuggestions();
    }
  }, [open]); // eslint-disable-line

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

  const fetchSuggestions = async () => {
    setSuggestLoading(true);
    try {
      const eid = bothFirms ? 'NJ' : firmId;
      const res = await get(`/rag/suggest?firm_id=${eid}`);
      if (res.data?.suggestions?.length) setSuggestions(res.data.suggestions);
    } catch {
      // keep static fallback
    } finally {
      setSuggestLoading(false);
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
      }, { timeout: 600000 });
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
      className="flex items-center gap-2 px-3 py-2 rounded-xl bg-primary text-white text-sm font-medium shadow-md transition-colors active:scale-95"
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
      <div className="mt-3 border-t border-stone-100 pt-3">
        <p className="text-xs text-stone-500 dark:text-stone-400 font-medium mb-2 uppercase tracking-wide">Sources used</p>
        <div className="flex flex-wrap gap-2">
          {sources.map((s, i) => (
            <span
              key={i}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9] border border-border"
            >
              <Database className="w-3 h-3" />
              {s.label || s.id} <span className="text-[#5C4A3F] dark:text-[#CBBBA9]">({s.collection})</span>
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
        className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-sm"
        onClick={() => setOpen(false)}
      />

      {/* Modal */}
      <div className="fixed inset-x-4 top-16 z-[65] max-w-2xl mx-auto rounded-card bg-card shadow-card-lg overflow-hidden flex flex-col max-h-[80vh]">

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-stone-100">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[#5C4A3F] dark:text-[#CBBBA9]" />
            <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">AI Search</h2>
            {firmId === 'IE1' && !bothFirms && (
              <span className="px-2 py-0.5 rounded-full bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B] text-xs font-medium">IE1</span>
            )}
            {indexStatus && (
              <span className="text-xs text-stone-500 dark:text-stone-400">{indexStatus.total_docs} records indexed</span>
            )}
            {isAdminUser && indexStatus && (
              <button
                type="button"
                onClick={handleReindex}
                disabled={reindexing}
                className="inline-flex items-center gap-1 rounded-full border border-[#D9C9A8] dark:border-[#4A3D2A] px-2 py-0.5 text-[10px] font-semibold text-[#7A591D] dark:text-[#C89B4B] hover:bg-[#F7EEDB] dark:hover:bg-[#3A2F1D] disabled:opacity-50"
                title="Force rebuild of the AI search index (admin)"
              >
                <RefreshCw className={`w-3 h-3 ${reindexing ? 'animate-spin' : ''}`} />
                {reindexing ? 'Starting…' : 'Reindex'}
              </button>
            )}
          </div>
          <button onClick={() => setOpen(false)} className="text-stone-500 dark:text-stone-400 hover:text-stone-600 dark:hover:text-stone-300 transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search bar */}
        <form onSubmit={handleSubmit} className="px-5 py-3 border-b border-stone-100">
          <div className="flex items-center gap-3 bg-stone-50 rounded-xl px-4 py-2.5 border border-stone-200 focus-within:border-border focus-within:ring-2 focus-within:ring-ring transition-colors">
            <Search className="w-4 h-4 text-stone-500 dark:text-stone-400 flex-shrink-0" />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="e.g. Ramesh ne pichle mahine kya kharida?"
              className="flex-1 bg-transparent text-sm text-stone-800 dark:text-stone-100 placeholder-stone-400 outline-none"
              disabled={loading}
            />
            {loading ? (
              <Loader2 className="w-4 h-4 text-[#5C4A3F] dark:text-[#CBBBA9] animate-spin" />
            ) : (
              <button
                type="submit"
                disabled={!query.trim()}
                className="text-[#5C4A3F] dark:text-[#CBBBA9] hover:text-[#5C4A3F] dark:hover:text-[#CBBBA9] disabled:text-stone-300 transition-colors"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}
          </div>
        </form>

        {/* Body — scrollable */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">

          {/* Suggestions (shown when no result yet) */}
          {!result && !loading && !error && (
            <div>
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs text-stone-500 dark:text-stone-400 font-medium uppercase tracking-wide">Try asking</p>
                <button
                  onClick={fetchSuggestions}
                  disabled={suggestLoading}
                  className="flex items-center gap-1 text-xs text-stone-500 dark:text-stone-400 hover:text-[#5C4A3F] dark:hover:text-[#CBBBA9] transition-colors disabled:opacity-40"
                  title="Generate new suggestions"
                >
                  <RefreshCw className={`w-3 h-3 ${suggestLoading ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {suggestions.map((q, i) => (
                  <button
                    key={i}
                    onClick={() => handleExampleClick(q)}
                    className="text-xs px-3 py-1.5 rounded-full bg-stone-100 hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] hover:text-[#5C4A3F] dark:hover:text-[#CBBBA9] text-stone-600 dark:text-stone-300 border border-stone-200 hover:border-border transition-colors"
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
              <div className="h-4 bg-stone-200 rounded w-3/4" />
              <div className="h-4 bg-stone-200 rounded w-5/6" />
              <div className="h-4 bg-stone-200 rounded w-1/2" />
            </div>
          )}

          {/* Error */}
          {error && (
            <div className="flex items-start gap-3 p-4 rounded-xl bg-[hsl(var(--destructive)/0.08)] border border-[hsl(var(--destructive)/0.3)] text-destructive">
              <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
              <p className="text-sm">{error}</p>
            </div>
          )}

          {/* Answer */}
          {result && !loading && (
            <div className="space-y-1">
              <div className="flex items-center justify-between mb-1">
                <p className="text-xs text-stone-500 dark:text-stone-400 font-medium uppercase tracking-wide">Answer</p>
                <span className="text-xs text-stone-300">{result.model?.split('-').slice(1, 3).join(' ')}</span>
              </div>
              <div className="bg-[#F1ECE3] dark:bg-[#2A231D] border border-border rounded-xl p-4">
                <div className="text-sm text-stone-800 dark:text-stone-100 space-y-2">{renderMarkdown(result.answer)}</div>
              </div>
              <SourcesList sources={result.sources} />
              <p className="text-xs text-stone-300 text-right">{result.chunk_count} records searched</p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-stone-100 bg-stone-50">
          <p className="text-xs text-stone-500 dark:text-stone-400 text-center">
            Read-only · answers grounded in your data · admin only
          </p>
        </div>
      </div>
    </>
  );
}
