import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, ChevronLeft, FolderTree, RefreshCw, Save, Tags } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import AppLayout from '../components/AppLayout';
import { get, getApiErrorMessage, post } from '../utils/api';

const inputCls = 'h-10 w-full rounded-lg border border-[#E7D9BE] bg-white px-2.5 text-sm text-[#1F1612] outline-none transition focus:border-[#B58A3A] focus:ring-2 focus:ring-[#B58A3A]/15';

function CatalogTable({ title, icon: Icon, rows, values, onChange, label }) {
  return (
    <section className="overflow-hidden rounded-card border border-[#E7D9BE] bg-card shadow-card">
      <div className="flex items-center gap-2 border-b border-[#E7D9BE] px-4 py-3">
        <Icon size={17} className="text-[#5C0E1B]" />
        <h2 className="text-sm font-semibold text-[#1F1612]">{title}</h2>
        <span className="ml-auto text-xs text-[#9A8674]">{rows.length} values</span>
      </div>
      <div className="divide-y divide-[#F0E6D0]">
        {rows.map((row) => {
          const next = values[row.value] ?? row.value;
          const changed = next.trim() !== row.value;
          return (
            <div key={row.value} className="grid gap-3 px-4 py-3 md:grid-cols-[minmax(0,1fr)_minmax(220px,1fr)_auto] md:items-center">
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-[#1F1612]">{row.value}</div>
                <div className="mt-1 flex flex-wrap gap-x-2 text-xs text-[#9A8674]">
                  <span>{row.total_count} imported</span>
                  <span>{row.pending_count} pending</span>
                  <span>{row.live_stock_count} live</span>
                  {row.sample_refs?.length ? <span className="font-mono">{row.sample_refs.join(', ')}</span> : null}
                </div>
              </div>
              <input className={inputCls} value={next} aria-label={`${label} replacement for ${row.value}`} onChange={(event) => onChange(row.value, event.target.value)} />
              <div className={`inline-flex items-center gap-1 text-xs font-semibold ${changed ? 'text-[hsl(var(--success))]' : 'text-[#9A8674]'}`}>
                {changed ? <><Check size={14} /> Will change</> : 'Keep'}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export default function StockImportCatalog() {
  const navigate = useNavigate();
  const [catalog, setCatalog] = useState({ item_names: [], categories: [] });
  const [nameValues, setNameValues] = useState({});
  const [categoryValues, setCategoryValues] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadCatalog = useCallback(() => {
    setLoading(true);
    get('/stock-import/catalog')
      .then((response) => setCatalog(response.data || response))
      .catch((error) => toast.error(getApiErrorMessage(error, 'Could not load imported names and categories')))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { loadCatalog(); }, [loadCatalog]);

  const itemNameMap = useMemo(() => Object.fromEntries(
    Object.entries(nameValues).filter(([source, target]) => target.trim() && target.trim() !== source),
  ), [nameValues]);
  const categoryMap = useMemo(() => Object.fromEntries(
    Object.entries(categoryValues).filter(([source, target]) => target.trim() && target.trim() !== source),
  ), [categoryValues]);
  const changeCount = Object.keys(itemNameMap).length + Object.keys(categoryMap).length;

  async function applyChanges() {
    if (!changeCount) {
      toast.message('There are no changes to apply');
      return;
    }
    if (!window.confirm(`Apply ${changeCount} selected name/category change${changeCount === 1 ? '' : 's'} to imported staging records and their matching live stock?`)) return;
    setSaving(true);
    try {
      const response = await post('/stock-import/catalog/apply', { item_name_map: itemNameMap, category_map: categoryMap });
      const result = response.data || response;
      toast.success(`Updated ${result.staging_updates} import records and ${result.stock_updates} live stock records`);
      setNameValues({});
      setCategoryValues({});
      loadCatalog();
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'Could not apply catalog changes'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppLayout>
      <div className="min-h-screen bg-[#FBF8F1] pb-24">
        <header className="sticky top-0 z-30 border-b border-[#E7D9BE] bg-[#5C0E1B] text-white">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3.5 md:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <button type="button" onClick={() => navigate('/stock/import')} className="grid h-10 w-10 shrink-0 place-items-center rounded-full hover:bg-white/10" aria-label="Back to old-stock import"><ChevronLeft size={20} /></button>
              <div className="min-w-0"><p className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#D8BB7B]">Old stock cleanup</p><h1 className="text-lg font-semibold">Imported names &amp; categories</h1></div>
            </div>
            <button type="button" onClick={loadCatalog} className="grid h-10 w-10 shrink-0 place-items-center rounded-full hover:bg-white/10" aria-label="Refresh catalog"><RefreshCw size={18} /></button>
          </div>
        </header>

        <main className="mx-auto max-w-5xl px-4 py-5 md:px-6">
          <div className="mb-5 border-l-4 border-[#B58A3A] bg-[#F7EEDB] px-4 py-3 text-sm text-[#5C4A3F]">Only rows you edit are changed. The same selected replacement updates both the old import record and its matching live product. Nothing is merged automatically.</div>
          {loading ? <div className="rounded-card border border-[#E7D9BE] bg-card p-8 text-center text-[#9A8674] shadow-card">Loading imported catalog...</div> : (
            <div className="space-y-5">
              <CatalogTable title="Imported item names" icon={Tags} rows={catalog.item_names || []} values={nameValues} label="Item name" onChange={(source, value) => setNameValues((current) => ({ ...current, [source]: value }))} />
              <CatalogTable title="Imported categories" icon={FolderTree} rows={catalog.categories || []} values={categoryValues} label="Category" onChange={(source, value) => setCategoryValues((current) => ({ ...current, [source]: value }))} />
            </div>
          )}
        </main>

        <div className="fixed bottom-0 left-0 right-0 z-[180] border-t border-[#E7D9BE] bg-[#FFFDF8]/95 px-4 pt-3 backdrop-blur-md" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 12px)' }}>
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3"><span className="text-sm text-[#7A685C]">{changeCount} selected</span><button type="button" onClick={applyChanges} disabled={saving || !changeCount} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#5C0E1B] px-4 text-sm font-semibold text-white disabled:opacity-50"><Save size={16} /> {saving ? 'Applying...' : 'Apply changes'}</button></div>
        </div>
      </div>
    </AppLayout>
  );
}
