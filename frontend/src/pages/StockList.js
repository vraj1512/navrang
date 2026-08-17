import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Boxes, CheckCircle2, ChevronLeft, ChevronRight, ImageOff, MapPin, Package, Pencil, Plus, Printer, RefreshCw, ScanLine, Search, Send, Tag, Trash2, X } from 'lucide-react';
import { get, post, del } from '../utils/api';
import { convertToApiUrl } from '../utils/imageUtils';
import { toast } from 'sonner';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';
import { getBatchList } from '../features/stock/stockBatchUtils';
import { useAuth } from '../contexts/AuthContext';

// Status values mirror backend StockStatus enum (app/models/stock.py) exactly.
const STATUS_LABELS = {
  pending_hallmark: 'Pending Hallmark',
  sent_for_hallmarking: 'Sent for Hallmarking',
  in_stock: 'In Stock',
  reserved: 'Reserved',
  on_approval: 'On Approval',
  sold: 'Sold',
  returned: 'Returned',
  damaged: 'Damaged',
  melted: 'Melted',
};
const STATUS_OPTIONS = Object.keys(STATUS_LABELS);
const LOCATION_OPTIONS = ['showroom', 'vault', 'karigar', 'other'];

const STATUS_COLORS = {
  in_stock: 'bg-green-100 text-green-700',
  pending_hallmark: 'bg-amber-100 text-amber-700',
  sent_for_hallmarking: 'bg-amber-100 text-amber-700',
  reserved: 'bg-blue-100 text-blue-700',
  on_approval: 'bg-indigo-100 text-indigo-700',
  sold: 'bg-gray-200 text-gray-600',
  returned: 'bg-orange-100 text-orange-700',
  damaged: 'bg-red-100 text-red-700',
  melted: 'bg-gray-300 text-gray-700',
};

function fmtWeight(g) {
  if (g === null || g === undefined || g === '') return '-';
  return `${Number(g).toFixed(3)}g`;
}

function tagWorkflowState(item) {
  if (item.tag_workflow_state) return item.tag_workflow_state;
  if (item.rfid_epc && item.rfid_tid) return 'attached_tallied';
  return 'product_added';
}

function canPrintRfid(item) {
  if (['sold', 'melted'].includes(item.status) || item.invoice_id || item.deleted_at) return false;
  return ['product_added', 'print_failed'].includes(tagWorkflowState(item));
}

const TAG_WORKFLOW = {
  product_added: { label: 'Product added. Tag not printed.', className: 'text-amber-800', Icon: Tag },
  print_queued: { label: 'Tag queued for printing', className: 'text-blue-700', Icon: Printer },
  printing: { label: 'Printer is writing the tag', className: 'text-blue-700', Icon: Printer },
  tag_printed: { label: 'Tag printed. Attach and scan it.', className: 'text-amber-800', Icon: ScanLine },
  print_failed: { label: 'Tag print failed', className: 'text-red-700', Icon: AlertTriangle },
  print_unknown: { label: 'Printer result uncertain', className: 'text-red-700', Icon: AlertTriangle },
  attached_tallied: { label: 'Tag attached and tallied', className: 'text-green-700', Icon: CheckCircle2 },
};

function getStockImageUrl(item) {
  const firstImage = Array.isArray(item?.image_urls) ? item.image_urls[0] : null;
  return convertToApiUrl(item?.thumbnail_url || firstImage || item?.jewellery_image);
}

function StockImagePreview({ item, onOpen }) {
  const imageUrl = getStockImageUrl(item);
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [imageUrl]);

  return (
    <button
      type="button"
      onClick={() => imageUrl && !imageFailed && onOpen({ item, imageUrl })}
      disabled={!imageUrl || imageFailed}
      className="group relative h-20 w-20 shrink-0 overflow-hidden rounded-lg border border-[#E7D9BE] bg-[#F7F4EF] text-[#A99889] transition hover:border-[#B58A3A] disabled:cursor-default disabled:opacity-80 md:h-24 md:w-24"
      aria-label={imageUrl && !imageFailed ? `View jewellery photo for tag ${item.tag_number}` : `No jewellery photo for tag ${item.tag_number}`}
      title={imageUrl && !imageFailed ? 'View jewellery photo' : 'No jewellery photo available'}
    >
      {imageUrl && !imageFailed ? (
        <img
          src={imageUrl}
          alt={`${item.item_name || 'Jewellery'} · tag ${item.tag_number}`}
          loading="lazy"
          decoding="async"
          onError={() => setImageFailed(true)}
          className="h-full w-full object-cover transition duration-200 group-hover:scale-105"
        />
      ) : (
        <span className="flex h-full flex-col items-center justify-center gap-1 px-1 text-center text-[10px] leading-tight">
          <ImageOff size={20} />
          No photo
        </span>
      )}
    </button>
  );
}

function StockImageDialog({ preview, onClose }) {
  useEffect(() => {
    if (!preview) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [preview, onClose]);

  if (!preview) return null;

  const { item, imageUrl } = preview;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-5"
      role="presentation"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-xl overflow-hidden rounded-xl border border-[#E7D9BE] bg-white shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="stock-image-dialog-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#EEE5D8] px-4 py-3">
          <div className="min-w-0">
            <h2 id="stock-image-dialog-title" className="truncate text-base font-semibold text-[#35251E]">{item.item_name || 'Jewellery photo'}</h2>
            <p className="mt-0.5 text-xs text-[#6E5A4E]">Tag #{item.tag_number}{item.huid ? ` · HUID ${item.huid}` : ''}</p>
          </div>
          <button type="button" onClick={onClose} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-[#6E5A4E] hover:bg-[#F7F4EF]" aria-label="Close jewellery photo">
            <X size={18} />
          </button>
        </div>

        <div className="flex items-center justify-center bg-[#F7F4EF] p-3 sm:p-5">
          <img
            src={imageUrl}
            alt={`${item.item_name || 'Jewellery'} · tag ${item.tag_number}`}
            className="max-h-[65vh] w-full rounded-lg object-contain sm:max-h-[70vh]"
          />
        </div>

        <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-[#EEE5D8] px-4 py-3 text-xs text-[#6E5A4E]">
          {item.category && <span>{item.category}</span>}
          {item.purity && <span>{item.purity}</span>}
          {item.net_weight_grams !== undefined && <span>Net {fmtWeight(item.net_weight_grams)}</span>}
          {item.location && <span>{item.location}</span>}
        </div>
      </div>
    </div>
  );
}

export default function StockList() {
  const navigate = useNavigate();
  const { user, hasModuleAccess } = useAuth();
  const isAdmin = user?.role === 'admin';
  const canEditStock = isAdmin || hasModuleAccess('stock.edit');
  const canChangeStatus = isAdmin || hasModuleAccess('stock.status');
  const canPrintStock = isAdmin || hasModuleAccess('stock.print');
  const canDeleteStock = isAdmin || hasModuleAccess('stock.delete');
  const canMeltStock = isAdmin || hasModuleAccess('stock.melt');
  const [items, setItems] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [accessDenied, setAccessDenied] = useState(false);
  const [printingTags, setPrintingTags] = useState(() => new Set());
  const [recentBatches, setRecentBatches] = useState([]);
  const [imagePreview, setImagePreview] = useState(null);

  // filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [locationFilter, setLocationFilter] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('page', String(page));
      params.set('page_size', '20');
      if (statusFilter) params.set('status', statusFilter);
      if (locationFilter) params.set('location', locationFilter);
      if (tagFilter) params.set('tag_workflow', tagFilter);
      if (search.trim()) params.set('search', search.trim());
      const res = await get(`/stock?${params.toString()}`);
      const data = res.data || res;
      setItems(data.items || []);
      setTotalPages(data.total_pages || 1);
      setTotal(data.total || 0);
      setAccessDenied(false);
    } catch (e) {
      if (e?.response?.status === 403) { setAccessDenied(true); }
      else { toast.error('Could not load stock'); }
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, locationFilter, tagFilter, search]);

  useEffect(() => { load(); }, [load]);

  // Stats are cheap and independent of filters, so load them once.
  useEffect(() => {
    get('/stock/stats/summary')
      .then((res) => setStats(res.data || res))
      .catch(() => { /* stats are optional; ignore */ });
  }, []);

  useEffect(() => {
    get('/stock/batches/recent?limit=6')
      .then((res) => setRecentBatches(getBatchList(res.data || res).slice(0, 6)))
      .catch(() => { /* stock list remains usable if batch history is unavailable */ });
  }, []);

  async function changeStatus(tagNumber, newStatus) {
    try {
      await post(`/stock/${tagNumber}/status`, { new_status: newStatus });
      toast.success(`Tag ${tagNumber} → ${STATUS_LABELS[newStatus] || newStatus}`);
      load();
    } catch {
      toast.error('Status change failed');
    }
  }

  async function printLabel(tagNumber) {
    setPrintingTags((current) => new Set(current).add(tagNumber));
    try {
      const res = await post('/stock/print-queue', { tag_number: Number(tagNumber) });
      const data = res.data || res;
      if (!data?.job?.id && !data?.job_id && !data?.id) throw new Error('Print queue did not return a job');
      toast.success('RFID tag queued for printer. Scan after printing to verify.');
      load();
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Could not queue RFID tag');
    } finally {
      setPrintingTags((current) => {
        const next = new Set(current);
        next.delete(tagNumber);
        return next;
      });
    }
  }

  async function removeItem(tagNumber) {
    if (!window.confirm(`Delete tag ${tagNumber}? It moves to Trash (soft-delete). Sold/invoiced items cannot be deleted.`)) return;
    try {
      await del(`/stock/${tagNumber}`);
      toast.success(`Tag ${tagNumber} deleted`);
      load();
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Delete failed');
    }
  }

  if (accessDenied) {
    return (
      <AppLayout>
        <div className="p-6 text-center text-gray-600">
          You do not have access to Stock. Ask an admin for the <b>inventory_read</b> permission.
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <div className="max-w-6xl mx-auto px-3 pb-24 md:pb-6">
        {/* Header */}
        <div className="flex items-center justify-between py-3">
          <div className="flex items-center gap-2">
            <button onClick={() => navigate(-1)} className="p-1.5 rounded-lg hover:bg-gray-100">
              <ChevronLeft size={20} />
            </button>
            <h1 className="text-lg font-semibold flex items-center gap-2">
              <Package size={18} /> Stock Items
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={load} className="p-2 rounded-lg hover:bg-gray-100" title="Refresh">
              <RefreshCw size={16} />
            </button>
            {canEditStock && (
              <button
                type="button"
                onClick={() => navigate('/stock/hallmark-dispatches')}
                className="grid h-9 w-9 place-items-center rounded-lg border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                title="Hallmark dispatch"
                aria-label="Open hallmark dispatch"
              >
                <Send size={16} />
              </button>
            )}
            <button
              onClick={() => navigate('/stock/new')}
              className="flex items-center gap-1 bg-amber-600 text-white text-sm px-3 py-2 rounded-lg hover:bg-amber-700"
            >
              <Plus size={16} /> Add item
            </button>
          </div>
        </div>

        {/* Stats */}
        {stats && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-3">
            <div className="bg-white border rounded-lg p-3">
              <div className="text-xs text-gray-500">Ready for sale</div>
              <div className="text-xl font-semibold text-green-700">{stats.ready_items_in_stock ?? stats.total_items_in_stock ?? '-'}</div>
            </div>
            <div className="bg-white border rounded-lg p-3">
              <div className="text-xs text-gray-500">Tag work pending</div>
              <div className="text-xl font-semibold text-amber-700">{stats.tag_pending_items ?? '-'}</div>
            </div>
            <div className="bg-white border rounded-lg p-3">
              <div className="text-xs text-gray-500">All in-stock records</div>
              <div className="text-xl font-semibold">{stats.total_items_in_stock ?? '-'}</div>
            </div>
            <div className="bg-white border rounded-lg p-3">
              <div className="text-xs text-gray-500">Showing</div>
              <div className="text-xl font-semibold">{total} matches</div>
            </div>
          </div>
        )}

        {recentBatches.length > 0 && (
          <section className="mb-4 rounded-2xl border border-[#E7D9BE] bg-[#F7EEDB] p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#4A2F1E]"><Boxes size={16} /> Recent stock batches</div>
              <button type="button" onClick={() => navigate('/stock/new?mode=batch')} className="text-xs font-semibold text-[#7A1A2C] hover:underline">Add mixed items</button>
            </div>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {recentBatches.map((batch) => {
                const id = batch.batch_id || batch.id;
                const count = batch.item_count ?? batch.total_items ?? batch.count ?? batch.items?.length ?? 0;
                return (
                  <button key={id} type="button" onClick={() => navigate(`/stock/batches/${encodeURIComponent(id)}`)} className="min-w-[14rem] rounded-xl border border-[#E7D9BE] bg-white p-3 text-left transition hover:-translate-y-0.5 hover:border-[#B58A3A]">
                    <div className="flex items-center justify-between gap-2"><span className="truncate font-mono text-xs font-semibold text-[#5C0E1B]">{id}</span><ChevronRight size={14} className="text-[#9A8674]" /></div>
                    <div className="mt-1 truncate text-xs text-[#5C4A3F]">{batch.supplier_name || batch.supplier_names?.join(', ') || 'Supplier'} · {count} items</div>
                    <div className="mt-2 text-[10px] text-[#9A8674]">{Math.max(0, count - (batch.print_pending_count ?? count))} sent to print · {batch.tag_ready_count ?? batch.attached_count ?? batch.verified_count ?? 0} scanned</div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Filters */}
        <div className="flex flex-wrap gap-2 mb-3">
          <div className="flex items-center gap-1 bg-white border rounded-lg px-2 flex-1 min-w-[180px]">
            <Search size={16} className="text-gray-400" />
            <input
              value={search}
              onChange={(e) => { setPage(1); setSearch(e.target.value); }}
              placeholder="Search name / HUID / tag…"
              className="py-2 text-sm outline-none w-full"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => { setPage(1); setStatusFilter(e.target.value); }}
            className="bg-white border rounded-lg px-2 py-2 text-sm"
          >
            <option value="">All statuses</option>
            {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
          </select>
          <select
            value={locationFilter}
            onChange={(e) => { setPage(1); setLocationFilter(e.target.value); }}
            className="bg-white border rounded-lg px-2 py-2 text-sm"
          >
            <option value="">All locations</option>
            {LOCATION_OPTIONS.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
          <select
            value={tagFilter}
            onChange={(e) => { setPage(1); setTagFilter(e.target.value); }}
            className="bg-white border rounded-lg px-2 py-2 text-sm"
          >
            <option value="">All tag stages</option>
            <option value="pending">Needs tag work</option>
            <option value="complete">Attached and tallied</option>
          </select>
        </div>

        {/* List */}
        {loading ? (
          <div className="text-center text-gray-400 py-10">Loading…</div>
        ) : items.length === 0 ? (
          <div className="text-center text-gray-400 py-10">No items found.</div>
        ) : (
          <div className="space-y-2">
            {items.map((it) => {
              const tagState = tagWorkflowState(it);
              const tagWorkflow = TAG_WORKFLOW[tagState] || TAG_WORKFLOW.product_added;
              const TagIcon = tagWorkflow.Icon;
              return (
              <div key={it.id} className="bg-white border rounded-lg p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-sm font-semibold">#{it.tag_number}</span>
                      <span className="font-medium truncate">{it.item_name}</span>
                      <span className={`text-[11px] px-1.5 py-0.5 rounded ${STATUS_COLORS[it.status] || 'bg-gray-100 text-gray-600'}`}>
                        {STATUS_LABELS[it.status] || it.status}
                      </span>
                    </div>
                    <div className="text-xs text-gray-500 mt-0.5">
                      {it.category} · {it.purity} · net {fmtWeight(it.net_weight_grams)}
                      {it.huid ? ` · HUID ${it.huid}` : ''}
                      {it.location ? ` · ${it.location}` : ''}
                      {it.shelf ? ` (${it.shelf})` : ''}
                    </div>
                    {(it.supplier_name || it.wastage_percent !== undefined) && (
                      <div className="mt-1 text-[11px] text-[#7A685C]">
                        {it.supplier_name || 'No supplier'} · supplier wastage {Number(it.wastage_percent || 0)}%
                      </div>
                    )}
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[#7A685C]">
                      {it.batch_id && <button type="button" onClick={() => navigate(`/stock/batches/${encodeURIComponent(it.batch_id)}`)} className="inline-flex items-center gap-1 rounded-md bg-[#F7EEDB] px-2 py-1 font-mono text-[#7A5A24] hover:bg-[#EEDDB9]"><Boxes size={12} /> {it.batch_id}</button>}
                      {it.storage_location_name ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-1 font-semibold text-emerald-800"><MapPin size={12} /> {it.storage_location_name}</span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md bg-gray-100 px-2 py-1 font-semibold text-gray-600"><MapPin size={12} /> Location not assigned</span>
                      )}
                    </div>
                    <div className={`text-xs mt-1.5 flex items-center gap-1.5 ${tagWorkflow.className}`}>
                      <TagIcon size={14} /> {tagWorkflow.label}
                    </div>
                  </div>
                  <div className="flex items-start gap-2 shrink-0">
                    <StockImagePreview item={it} onOpen={setImagePreview} />
                    <div className="flex items-center gap-1">
                      {canPrintStock && (
                        <button
                          onClick={() => printLabel(it.tag_number)}
                          disabled={printingTags.has(it.tag_number) || !canPrintRfid(it)}
                          className="h-10 w-10 inline-flex items-center justify-center rounded hover:bg-gray-100 disabled:opacity-40"
                          title={it.rfid_epc ? 'Use Edit to reprint this RFID tag' : 'Print RFID tag'}
                          aria-label={it.rfid_epc ? `RFID tag ${it.tag_number} is already encoded` : `Print RFID tag ${it.tag_number}`}
                        >
                          <Printer size={15} />
                        </button>
                      )}
                      {canEditStock && tagState === 'tag_printed' && (
                        <button onClick={() => navigate(`/stock/${it.tag_number}/edit`)} className="h-10 w-10 inline-flex items-center justify-center rounded hover:bg-amber-50 text-amber-700" title="Attach and tally tag" aria-label={`Attach and tally tag ${it.tag_number}`}>
                          <ScanLine size={16} />
                        </button>
                      )}
                      {canEditStock && (
                        <button onClick={() => navigate(`/stock/${it.tag_number}/edit`)} className="h-10 w-10 inline-flex items-center justify-center rounded hover:bg-gray-100" title="Edit" aria-label={`Edit tag ${it.tag_number}`}>
                          <Pencil size={15} />
                        </button>
                      )}
                      {canDeleteStock && (
                        <button onClick={() => removeItem(it.tag_number)} className="h-10 w-10 inline-flex items-center justify-center rounded hover:bg-gray-100 text-red-600" title="Delete" aria-label={`Delete tag ${it.tag_number}`}>
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
                {/* quick status change */}
                {canChangeStatus && (canMeltStock || it.status !== 'melted') && <div className="mt-2 flex items-center gap-2">
                  <span className="text-[11px] text-gray-400">Set status:</span>
                  <select
                    value={it.status}
                    onChange={(e) => changeStatus(it.tag_number, e.target.value)}
                    className="text-xs border rounded px-1 py-0.5 bg-gray-50"
                  >
                    {STATUS_OPTIONS.filter((s) => canMeltStock || s !== 'melted').map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
                  </select>
                </div>}
              </div>
              );
            })}
          </div>
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-center gap-3 mt-4">
            <button
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1.5 text-sm border rounded-lg disabled:opacity-40"
            >Prev</button>
            <span className="text-sm text-gray-500">Page {page} / {totalPages}</span>
            <button
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-3 py-1.5 text-sm border rounded-lg disabled:opacity-40"
            >Next</button>
          </div>
        )}
      </div>
      <BottomNavigation />
      <StockImageDialog preview={imagePreview} onClose={() => setImagePreview(null)} />
    </AppLayout>
  );
}
