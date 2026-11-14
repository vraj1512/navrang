import React, { useCallback, useEffect, useState } from 'react';
import { Bot, CheckCircle2, Loader2, RefreshCw, Save, Sparkles, Wand2 } from 'lucide-react';
import { toast } from 'sonner';
import { get, post, put } from '../utils/api';

const inputCls = 'h-11 w-full rounded-xl border border-stone-200 px-3 text-sm outline-none focus:border-[hsl(var(--success)/0.3)]';

const PRESETS = [
  { label: 'NousResearch', url: 'https://inference-api.nousresearch.com/v1' },
  { label: 'OpenAI', url: 'https://api.openai.com/v1' },
  { label: 'Groq', url: 'https://api.groq.com/openai/v1' },
  { label: 'Local (vLLM/Ollama)', url: 'http://localhost:11434/v1' },
];

/**
 * Admin-only AI provider settings.
 * Works with ANY OpenAI-compatible endpoint: enter the API URL + key, fetch the
 * provider's live model list (NousResearch exposes 430+), then pick the model
 * that the AI assistant / RAG search should use.
 */
export default function AIProviderSettings() {
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [keyMasked, setKeyMasked] = useState('');
  const [model, setModel] = useState('');
  const [embeddingModel, setEmbeddingModel] = useState('');
  const [models, setModels] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [configured, setConfigured] = useState(false);
  const [source, setSource] = useState('none');
  const [filter, setFilter] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await get('/settings/ai-provider');
      const data = res.data || res;
      setBaseUrl(data.base_url || '');
      setModel(data.model || '');
      setEmbeddingModel(data.embedding_model || '');
      setKeyMasked(data.api_key_masked || '');
      setConfigured(Boolean(data.configured));
      setSource(data.source || 'none');
    } catch (error) {
      toast.error(error?.response?.data?.detail || 'Could not load AI settings');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  async function save() {
    setBusy('save');
    try {
      const res = await put('/settings/ai-provider', {
        base_url: baseUrl,
        model,
        embedding_model: embeddingModel,
        // Only send the key when the admin typed a new one
        ...(apiKey.trim() ? { api_key: apiKey.trim() } : {}),
      });
      const data = res.data || res;
      setKeyMasked(data.api_key_masked || '');
      setConfigured(Boolean(data.configured));
      setSource(data.source || 'none');
      setApiKey('');
      toast.success('AI provider saved');
    } catch (error) {
      toast.error(error?.response?.data?.detail || 'Could not save AI settings');
    } finally {
      setBusy('');
    }
  }

  async function fetchModels() {
    setBusy('models');
    try {
      const res = await post(`/settings/ai-provider/models?base_url=${encodeURIComponent(baseUrl)}`, {});
      const data = res.data || res;
      setModels(data.models || []);
      toast.success(`Found ${data.count} models`);
      if (!model && data.models?.length) setModel(data.models[0].id);
    } catch (error) {
      toast.error(error?.response?.data?.detail || 'Could not fetch models');
    } finally {
      setBusy('');
    }
  }

  async function testConnection() {
    setBusy('test');
    try {
      const res = await post('/settings/ai-provider/test', {});
      const data = res.data || res;
      toast.success(`Model "${data.model}" replied: ${data.reply || 'ok'}`);
    } catch (error) {
      toast.error(error?.response?.data?.detail || 'Connection test failed');
    } finally {
      setBusy('');
    }
  }

  const visible = filter.trim()
    ? models.filter((m) => m.id.toLowerCase().includes(filter.trim().toLowerCase()))
    : models;

  // Embedding families that do NOT contain the word "embed" in their name:
  // BGE, GTE, E5, Nomic, mxbai, Jina, Voyage, LaBSE... The old plain /embed/
  // test hid baai/bge-m3, baai/bge-large-en-v1.5, thenlper/gte-large,
  // intfloat/e5-large-v2 and friends from the embedding picker even though the
  // provider returns them. Rerankers are a different job, so they are excluded.
  const EMBEDDING_RE = /(embed|bge|gte|nomic|mxbai|jina|voyage|labse|instructor|sentence|(^|[\/_-])e5([\/_-]|$))/i;
  const isEmbeddingModel = (id) => EMBEDDING_RE.test(id) && !/rerank/i.test(id);
  const embeddingOptions = models.filter((m) => isEmbeddingModel(m.id));

  return (
    <div className="mb-6">
      <div className="px-4 py-2 text-xs font-bold text-stone-500 dark:text-stone-400 tracking-wider uppercase flex items-center gap-1.5">
        <Bot size={13} /> AI Assistant
      </div>
      <div className="bg-card rounded-card shadow-card border border-stone-100 p-4 space-y-3">
        {loading ? (
          <div className="flex items-center gap-2 text-sm text-stone-500 dark:text-stone-400"><Loader2 size={15} className="animate-spin" /> Loading…</div>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm text-stone-600 dark:text-stone-300">
                Point the assistant and search at any OpenAI-compatible provider.
              </p>
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                configured ? 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))]' : 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B]'
              }`}>
                {configured ? 'Connected' : 'Not set'}
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => setBaseUrl(p.url)}
                  className="rounded-lg border border-stone-200 px-2 py-1 text-[11px] font-semibold text-stone-600 dark:text-stone-300 hover:bg-stone-50"
                >
                  {p.label}
                </button>
              ))}
            </div>

            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-stone-600 dark:text-stone-300">API URL</span>
              <input className={inputCls} value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://inference-api.nousresearch.com/v1" />
            </label>

            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-stone-600 dark:text-stone-300">
                API key {keyMasked && <span className="font-normal text-stone-500 dark:text-stone-400">(saved: {keyMasked} — type to replace)</span>}
              </span>
              <input className={inputCls} type="password" autoComplete="off" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder={keyMasked ? 'Leave blank to keep current key' : 'sk-...'} />
            </label>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={fetchModels}
                disabled={busy === 'models' || !baseUrl}
                className="flex h-10 items-center gap-1.5 rounded-xl border border-stone-200 px-3 text-xs font-semibold text-stone-700 dark:text-stone-300 disabled:opacity-50"
              >
                {busy === 'models' ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Fetch models
              </button>
              {models.length > 0 && (
                <input
                  className="h-10 flex-1 rounded-xl border border-stone-200 px-3 text-xs outline-none focus:border-[hsl(var(--success)/0.3)]"
                  placeholder={`Filter ${models.length} models…`}
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                />
              )}
            </div>

            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-stone-600 dark:text-stone-300">
                Model {models.length > 0 && <span className="font-normal text-stone-500 dark:text-stone-400">({visible.length} of {models.length})</span>}
              </span>
              {models.length > 0 ? (
                <select className={inputCls} value={model} onChange={(e) => setModel(e.target.value)}>
                  {!visible.some((m) => m.id === model) && model && <option value={model}>{model}</option>}
                  {visible.map((m) => <option key={m.id} value={m.id}>{m.id}</option>)}
                </select>
              ) : (
                <input className={inputCls} value={model} onChange={(e) => setModel(e.target.value)} placeholder="Click 'Fetch models' or type a model id" />
              )}
            </label>

            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-stone-600 dark:text-stone-300">
                Embedding model <span className="font-normal text-stone-500 dark:text-stone-400">
                  (optional — for semantic search{embeddingOptions.length > 0 ? ` — ${embeddingOptions.length} found` : ''})
                </span>
              </span>
              <input
                className={inputCls}
                value={embeddingModel}
                onChange={(e) => setEmbeddingModel(e.target.value)}
                placeholder="e.g. baai/bge-m3"
                list="ai-embedding-options"
              />
              {embeddingOptions.length > 0 && (
                <datalist id="ai-embedding-options">
                  {embeddingOptions.map((m) => <option key={m.id} value={m.id} />)}
                </datalist>
              )}
            </label>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={save}
                disabled={busy === 'save' || !baseUrl}
                className="flex h-10 items-center gap-1.5 rounded-xl bg-[hsl(var(--success))] px-4 text-sm font-semibold text-white disabled:opacity-50"
              >
                {busy === 'save' ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />} Save
              </button>
              <button
                type="button"
                onClick={testConnection}
                disabled={busy === 'test' || !configured}
                className="flex h-10 items-center gap-1.5 rounded-xl border border-stone-200 px-4 text-sm font-semibold text-stone-700 dark:text-stone-300 disabled:opacity-50"
              >
                {busy === 'test' ? <Loader2 size={15} className="animate-spin" /> : <Wand2 size={15} />} Test
              </button>
              {configured && (
                <span className="flex items-center gap-1 text-xs text-[hsl(var(--success))]">
                  <CheckCircle2 size={13} /> {source === 'settings' ? 'Using saved settings' : 'Using server .env'}
                </span>
              )}
            </div>
            <p className="flex items-start gap-1.5 text-[11px] leading-4 text-stone-500 dark:text-stone-400">
              <Sparkles size={12} className="mt-0.5 shrink-0" />
              Saved settings take priority over server .env values, so you can switch models without a redeploy.
            </p>
          </>
        )}
      </div>
    </div>
  );
}