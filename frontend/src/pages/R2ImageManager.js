import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useSecondFirm } from '../contexts/SecondFirmContext';
import { get, post, put, del } from '../utils/api';
import { convertToApiUrl } from '../utils/imageUtils';
import { toast } from 'sonner';
import ImageModal from '../components/ImageModal';
import AppLayout from '../components/AppLayout';
import {
  RefreshCw, Image, Sparkles, ChevronLeft, ChevronRight,
  FileText, Link2, AlertTriangle, Trash2, HardDrive, Download,
  Package, RotateCcw, RotateCw, Database, CheckCircle, Check, Copy,
} from 'lucide-react';

// ── helpers ───────────────────────────────────────────────────────────────────

const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';

const fmtBytes = (bytes) => {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

const TABS = [
  { id: 'invoices',   label: 'Invoice Images', Icon: Image },
  { id: 'entries',    label: 'Entry Images',   Icon: Sparkles },
  { id: 'vouchers',   label: 'Voucher Images', Icon: FileText },
  { id: 'duplicates', label: 'Duplicates',     Icon: Copy },
  { id: 'linked',     label: 'Linked',         Icon: Link2 },
  { id: 'orphaned',   label: 'Orphaned',       Icon: AlertTriangle },
];

// ── shared sub-components ─────────────────────────────────────────────────────

function Spinner({ label = 'Loading…' }) {
  return (
    <div className="flex flex-col items-center justify-center py-20 gap-3 text-stone-500 dark:text-stone-400">
      <RefreshCw size={28} className="animate-spin" />
      <span className="text-sm">{label}</span>
    </div>
  );
}

function Empty({ label, hint, firmId }) {
  return (
    <div className="flex flex-col items-center justify-center py-20 gap-3 text-stone-500 dark:text-stone-400">
      <Image size={36} className="opacity-40" />
      <p className="text-sm font-medium">No {label} found{firmId ? ` for ${firmId}` : ''}</p>
      {hint && <p className="text-xs text-center">{hint}</p>}
    </div>
  );
}

function Thumbnail({
  presignedUrl,
  description,
  onClick,
  selectable = false,
  selected = false,
  onToggleSelect,
  onRotate,
  onDownload,
  rotation = 0,
}) {
  const [errored, setErrored] = useState(false);
  return (
    <div className={`relative group w-full aspect-square rounded-xl overflow-hidden bg-stone-100 dark:bg-white/5 border transition-colors ${selected ? 'border-[hsl(var(--success)/0.3)] ring-2 ring-green-500/30' : 'border-stone-200 dark:border-white/10 hover:border-[hsl(var(--success)/0.3)] dark:hover:border-[hsl(var(--success)/0.3)]'}`}>
      <button
        onClick={onClick}
        title={description || 'View image'}
        className="w-full h-full focus:outline-none focus:ring-2 focus:ring-ring"
      >
        {errored ? (
          <div className="w-full h-full flex flex-col items-center justify-center gap-1 text-stone-500 dark:text-stone-400">
            <Image size={20} />
            <span className="text-[9px]">unavailable</span>
          </div>
        ) : (
          <img
            src={presignedUrl}
            alt={description || 'jewellery'}
            loading="lazy"
            onError={() => setErrored(true)}
            className="w-full h-full object-cover transition-transform duration-200"
            style={{ transform: `rotate(${rotation}deg)` }}
          />
        )}
        {description && (
          <div className="absolute bottom-0 inset-x-0 bg-black/50 text-white text-[9px] px-1.5 py-1 truncate opacity-0 group-hover:opacity-100 transition-opacity">
            {description}
          </div>
        )}
      </button>
      {selectable && (
        <button
          type="button"
          onClick={(event) => { event.stopPropagation(); onToggleSelect(); }}
          className={`absolute left-1.5 top-1.5 grid h-7 w-7 place-items-center rounded-md shadow-sm ${selected ? 'bg-[hsl(var(--success))] text-white' : 'bg-white/90 text-stone-600 dark:text-stone-300 hover:bg-white'} `}
          title={selected ? 'Remove from ZIP' : 'Select for ZIP'}
          aria-label={selected ? 'Remove image from ZIP' : 'Select image for ZIP'}
        >
          {selected ? <Check size={15} /> : <span className="h-3.5 w-3.5 border-2 border-current rounded-sm" />}
        </button>
      )}
      {onRotate && (
        <button
          type="button"
          onClick={(event) => { event.stopPropagation(); onRotate(); }}
          className="absolute right-1.5 top-1.5 grid h-7 w-7 place-items-center rounded-md bg-card text-stone-700 dark:text-stone-300 shadow-sm hover:bg-card"
          title={`Rotate image${rotation ? ` · saved ${rotation}°` : ''}`}
          aria-label="Rotate image"
        >
          <RotateCw size={14} />
        </button>
      )}
      {onDownload && (
        <button
          type="button"
          onClick={(event) => { event.stopPropagation(); onDownload(); }}
          className="absolute bottom-1.5 right-1.5 grid h-7 w-7 place-items-center rounded-md bg-black/65 text-white shadow-sm hover:bg-black/80"
          title="Download image"
          aria-label="Download image"
        >
          <Download size={14} />
        </button>
      )}
      {rotation !== 0 && <span className="absolute bottom-1.5 left-1.5 rounded bg-black/65 px-1.5 py-0.5 text-[9px] font-semibold text-white">{rotation}°</span>}
    </div>
  );
}

function ImageGrid({
  images,
  getLabel,
  onImageClick,
  selectable,
  selected,
  onToggleSelect,
  onRotate,
  onDownload,
  rotation,
}) {
  return (
    <div className="p-3 grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2">
      {images.map((img, i) => (
        <Thumbnail
          key={img.image_url || `${img.invoice_id || img.entry_id || 'img'}-${i}`}
          presignedUrl={convertToApiUrl(img.image_url)}
          description={getLabel(img, i)}
          onClick={() => onImageClick(convertToApiUrl(img.image_url), getLabel(img, i), img)}
          selectable={selectable}
          selected={typeof selected === 'function' ? selected(img, i) : selected}
          onToggleSelect={onToggleSelect ? () => onToggleSelect(img, i) : undefined}
          onRotate={onRotate ? () => onRotate(img, i) : undefined}
          onDownload={onDownload ? () => onDownload(img, i) : undefined}
          rotation={typeof rotation === 'function' ? rotation(img, i) : rotation}
        />
      ))}
    </div>
  );
}

function InvoiceGroup({ group, onImageClick }) {
  return (
    <div className="bg-white dark:bg-white/[0.03] border border-stone-200 dark:border-white/10 rounded-card overflow-hidden shadow-card">
      <div className="px-4 py-3 border-b border-stone-100 dark:border-white/[0.06] flex items-center justify-between">
        <div className="min-w-0">
          <span className="text-[11px] font-bold font-mono text-[hsl(var(--success))] bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)] px-1.5 py-0.5 rounded mr-2">
            {group.invoice_number}
          </span>
          <span className="text-[13px] font-semibold text-stone-800 dark:text-white truncate">{group.customer_name}</span>
        </div>
        <span className="text-[11px] text-stone-500 dark:text-stone-400 flex-shrink-0 ml-2">{fmtDate(group.invoice_date)}</span>
      </div>
      <ImageGrid
        images={group.images}
        getLabel={(img, i) => `${group.invoice_number} — ${img.item_description || `Item ${i + 1}`}`}
        onImageClick={onImageClick}
      />
    </div>
  );
}

function EntryGroup({ group, onImageClick, ...thumbnailProps }) {
  return (
    <div className="bg-white dark:bg-white/[0.03] border border-stone-200 dark:border-white/10 rounded-card overflow-hidden shadow-card">
      <div className="px-4 py-3 border-b border-stone-100 dark:border-white/[0.06] flex items-center justify-between">
        <span className="text-[13px] font-semibold text-stone-800 dark:text-white truncate">{group.supplier_name || 'Unknown Supplier'}</span>
        <span className="text-[11px] text-stone-500 dark:text-stone-400 flex-shrink-0 ml-2">{fmtDate(group.entry_date)}</span>
      </div>
      <ImageGrid
        images={group.images}
        getLabel={(img, i) => `${group.supplier_name} — ${img.item_description || `Item ${i + 1}`}`}
        onImageClick={onImageClick}
        {...thumbnailProps}
      />
    </div>
  );
}

function VoucherGroup({ group, dateKey, nameKey, onImageClick }) {
  return (
    <div className="bg-white dark:bg-white/[0.03] border border-stone-200 dark:border-white/10 rounded-card overflow-hidden shadow-card">
      <div className="px-4 py-3 border-b border-stone-100 dark:border-white/[0.06] flex items-center justify-between">
        <span className="text-[13px] font-semibold text-stone-800 dark:text-white truncate">{group[nameKey] || '—'}</span>
        <span className="text-[11px] text-stone-500 dark:text-stone-400 flex-shrink-0 ml-2">{fmtDate(group[dateKey])}</span>
      </div>
      <ImageGrid
        images={group.images}
        getLabel={(img, i) => `${group[nameKey]} — ${img.label || `Image ${i + 1}`}`}
        onImageClick={onImageClick}
      />
    </div>
  );
}

function VoucherSection({ title, Icon, items, nameKey, dateKey, onImageClick }) {
  if (!items || items.length === 0) {
    return (
      <div className="text-center py-8 text-stone-500 dark:text-stone-400 text-sm">
        No {title.toLowerCase()} with images found.
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <h3 className="text-xs font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400 flex items-center gap-1.5 px-1">
        <Icon size={12} />
        {title}
      </h3>
      {items.map((group, i) => (
        <VoucherGroup
          key={group.id || `${group[nameKey] || 'g'}-${group[dateKey] || ''}-${i}`}
          group={group}
          nameKey={nameKey}
          dateKey={dateKey}
          onImageClick={onImageClick}
        />
      ))}
    </div>
  );
}

function Pagination({ page, totalPages, onPrev, onNext }) {
  if (totalPages <= 1) return null;
  return (
    <div className="flex items-center justify-center gap-3 mt-4">
      <button
        onClick={onPrev}
        disabled={page <= 1}
        className="p-2 rounded-lg border border-stone-200 dark:border-white/10 disabled:opacity-30 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors"
      >
        <ChevronLeft size={16} className="text-stone-600 dark:text-stone-400" />
      </button>
      <span className="text-sm text-stone-500 dark:text-stone-400 tabular-nums">{page} / {totalPages}</span>
      <button
        onClick={onNext}
        disabled={page >= totalPages}
        className="p-2 rounded-lg border border-stone-200 dark:border-white/10 disabled:opacity-30 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors"
      >
        <ChevronRight size={16} className="text-stone-600 dark:text-stone-400" />
      </button>
    </div>
  );
}

function StatCard({ icon: Icon, label, count, colorClass, onClick }) {
  return (
    <button
      onClick={onClick}
      className="bg-white dark:bg-white/[0.03] border border-stone-200 dark:border-white/10 rounded-card p-4 flex items-center gap-3 text-left hover:border-[hsl(var(--success)/0.3)] dark:hover:border-[hsl(var(--success)/0.3)] hover:shadow-card transition-colors w-full"
    >
      <div className={`w-10 h-10 rounded-xl grid place-items-center flex-shrink-0 ${colorClass}`}>
        <Icon size={18} className="text-white" />
      </div>
      <div>
        <p className="text-xl font-bold text-stone-900 dark:text-white tabular-nums">{count ?? '—'}</p>
        <p className="text-[11px] text-stone-500 dark:text-stone-400 leading-tight">{label}</p>
      </div>
    </button>
  );
}

function OrphanedRow({ item, deleting, onDelete, onView }) {
  return (
    <div className="bg-white dark:bg-white/[0.03] border border-stone-200 dark:border-white/10 rounded-xl px-4 py-3 flex items-center gap-3">
      <button
        onClick={onView}
        className="w-12 h-12 flex-shrink-0 rounded-lg overflow-hidden bg-stone-100 dark:bg-white/5 hover:opacity-80 transition-opacity"
        title="Preview"
      >
        <img
          src={convertToApiUrl(item.image_url)}
          alt={item.key}
          loading="lazy"
          className="w-full h-full object-cover"
          onError={(e) => { e.currentTarget.style.display = 'none'; }}
        />
      </button>
      <div className="flex-1 min-w-0">
        <p className="text-[11px] font-mono text-stone-600 dark:text-stone-300 truncate" title={item.key}>{item.key}</p>
        <p className="text-[10px] text-stone-500 dark:text-stone-400 mt-0.5">{fmtBytes(item.size)} · {fmtDate(item.last_modified)}</p>
      </div>
      <button
        onClick={onDelete}
        disabled={deleting}
        title="Delete from R2"
        className="p-2 rounded-lg text-destructive hover:bg-[hsl(var(--destructive)/0.08)] dark:hover:bg-[hsl(var(--destructive)/0.1)] transition-colors disabled:opacity-40 flex-shrink-0"
      >
        {deleting
          ? <RefreshCw size={14} className="animate-spin" />
          : <Trash2 size={14} />}
      </button>
    </div>
  );
}

// ── main page ─────────────────────────────────────────────────────────────────

export default function R2ImageManager() {
  const navigate = useNavigate();
  const { isAdmin } = useAuth();
  const { currentFirmId, isSecondFirmMode } = useSecondFirm();

  const [tab, setTab] = useState('invoices');
  const [pages, setPages] = useState({ invoices: 1, entries: 1 });

  // Paginated gallery tabs (invoices, entries)
  const [galleryData, setGalleryData] = useState([]);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);

  // Vouchers tab
  const [voucherData, setVoucherData] = useState(null);
  const [voucherLoading, setVoucherLoading] = useState(false);

  // Linked tab (stats)
  const [stats, setStats] = useState(null);
  const [statsLoading, setStatsLoading] = useState(false);

  // Orphaned tab
  const [orphaned, setOrphaned] = useState(null);   // null = scan not run yet
  const [orphanedLoading, setOrphanedLoading] = useState(false);
  const [deletingKeys, setDeletingKeys] = useState(new Set());

  // Duplicates tab
  const [duplicates, setDuplicates] = useState(null); // null = not loaded
  const [duplicatesLoading, setDuplicatesLoading] = useState(false);
  const [dupCheckUrl, setDupCheckUrl] = useState('');
  const [dupCheckBusy, setDupCheckBusy] = useState(false);
  const [dupCheckResult, setDupCheckResult] = useState(null);

  // Supplier filter (applies to entries + vouchers tabs)
  const [suppliers, setSuppliers] = useState([]);
  const [supplierFilter, setSupplierFilter] = useState(''); // '' = all suppliers

  // Entry-image archive controls
  const [selectedEntryImages, setSelectedEntryImages] = useState({});
  const [downloadState, setDownloadState] = useState('');

  // Modal
  const [modalImage, setModalImage] = useState(null);

  // Access guard
  useEffect(() => {
    if (!isAdmin()) { toast.error('Admin access required.'); navigate('/dashboard'); }
  }, []); // eslint-disable-line

  const setTabPage = (t, p) => setPages(prev => ({ ...prev, [t]: p }));
  const page = pages[tab] || 1;

  // ── fetchers ────────────────────────────────────────────────────────────────

  const fetchGallery = useCallback(async () => {
    if (tab !== 'invoices' && tab !== 'entries') return;
    setLoading(true);
    setGalleryData([]);                                  // ❶ wipe stale data immediately
    try {
      const endpoint = tab === 'invoices' ? '/r2/invoice-images' : '/r2/entry-images';
      const params = { page, page_size: 20 };
      // Supplier filter only applies to entries (invoices don't carry supplier_id at item level)
      if (tab === 'entries' && supplierFilter) params.supplier_id = supplierFilter;
      // ❷ DEBUG — remove these console.logs once the pagination bug is confirmed fixed
      console.log('[R2Gallery] fetch', { endpoint, params });
      const res = await get(endpoint, { params });
      const d = res.data;
      console.log('[R2Gallery] response', {
        endpoint, page: d.page, total: d.total, total_pages: d.total_pages,
        item_count: (d.items || []).length,
        first_ids: (d.items || []).slice(0, 3).map(i => i.entry_id || i.invoice_id),
      });
      setGalleryData(d.items || []);
      setTotalPages(d.total_pages || 1);
      setTotal(d.total || 0);
    } catch (err) {
      console.error('[R2Gallery] fetch error', err);
      toast.error('Failed to load images');
      setGalleryData([]);
    } finally {
      setLoading(false);
    }
  }, [tab, page, currentFirmId, supplierFilter]); // eslint-disable-line

  const fetchVouchers = useCallback(async () => {
    if (tab !== 'vouchers') return;
    setVoucherLoading(true);
    try {
      const params = {};
      if (supplierFilter) params.supplier_id = supplierFilter;
      const res = await get('/r2/voucher-images', { params });
      setVoucherData(res.data);
    } catch {
      toast.error('Failed to load voucher images');
    } finally {
      setVoucherLoading(false);
    }
  }, [tab, supplierFilter]);

  const fetchSuppliers = useCallback(async () => {
    try {
      const res = await get('/r2/suppliers');
      setSuppliers(res.data.suppliers || []);
    } catch {
      // non-fatal — supplier filter just stays empty
    }
  }, []);

  const fetchDuplicates = useCallback(async () => {
    if (tab !== 'duplicates') return;
    setDuplicatesLoading(true);
    try {
      const res = await get('/r2/duplicates');
      setDuplicates(res.data);
    } catch {
      toast.error('Failed to load duplicate report');
    } finally {
      setDuplicatesLoading(false);
    }
  }, [tab]);

  const fetchStats = useCallback(async () => {
    if (tab !== 'linked') return;
    setStatsLoading(true);
    try {
      const res = await get('/r2/stats');
      setStats(res.data);
    } catch {
      toast.error('Failed to load stats');
    } finally {
      setStatsLoading(false);
    }
  }, [tab, currentFirmId]); // eslint-disable-line

  const runDuplicateCheck = async (e) => {
    e?.preventDefault?.();
    const url = dupCheckUrl.trim();
    if (!url || dupCheckBusy) return;
    setDupCheckBusy(true);
    setDupCheckResult(null);
    try {
      const res = await get('/r2/duplicate-check', { params: { image_url: url } });
      setDupCheckResult(res.data || res);
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Duplicate check failed — paste an image URL or R2 key');
    } finally {
      setDupCheckBusy(false);
    }
  };

  const runOrphanedScan = async () => {
    setOrphanedLoading(true);
    setOrphaned(null);
    try {
      const res = await get('/r2/orphaned-images');
      setOrphaned(res.data);
    } catch {
      toast.error('Scan failed — check R2 credentials.');
    } finally {
      setOrphanedLoading(false);
    }
  };

  const deleteOrphaned = async (key) => {
    setDeletingKeys(prev => new Set([...prev, key]));
    try {
      await del(`/r2/orphaned-images/${key}`);
      toast.success('Deleted from R2');
      setOrphaned(prev => prev ? {
        ...prev,
        orphaned: prev.orphaned.filter(o => o.key !== key),
        total_orphaned: prev.total_orphaned - 1,
        total_size_mb: +(prev.total_size_mb - (prev.orphaned.find(o => o.key === key)?.size_mb || 0)).toFixed(2),
      } : null);
    } catch {
      toast.error('Delete failed');
    } finally {
      setDeletingKeys(prev => { const s = new Set(prev); s.delete(key); return s; });
    }
  };

  // ── effects ─────────────────────────────────────────────────────────────────

  useEffect(() => {
    if (tab === 'invoices' || tab === 'entries') fetchGallery();
  }, [fetchGallery]);

  useEffect(() => {
    if (tab === 'vouchers') fetchVouchers();
  }, [fetchVouchers]);

  useEffect(() => {
    if (tab === 'linked') fetchStats();
  }, [fetchStats]);

  useEffect(() => {
    if (tab === 'duplicates') fetchDuplicates();
  }, [fetchDuplicates]);

  // Load supplier list once on mount (for the filter dropdown on entries + vouchers tabs)
  useEffect(() => { fetchSuppliers(); }, [fetchSuppliers]);

  // Reset page counters when firm switches OR supplier filter changes (so user goes back to page 1)
  useEffect(() => { setPages({ invoices: 1, entries: 1 }); }, [currentFirmId, supplierFilter]);

  const entryImageKey = (image) => `${image.entry_id}:${image.item_index}:${image.image_index}`;

  const openModal = (url, title, image = null) => {
    setModalImage({
      url,
      title,
      image: image && image.entry_id ? image : null,
    });
  };
  const closeModal = () => setModalImage(null);

  const updateEntryImage = (imageKey, updater) => {
    setGalleryData((groups) => groups.map((group) => ({
      ...group,
      images: (group.images || []).map((image) => (
        entryImageKey(image) === imageKey ? updater(image) : image
      )),
    })));
  };

  const saveEntryImageRotation = async (image, rotation) => {
    if (!image?.entry_id) return true;
    try {
      await put('/r2/entry-image-rotations', {
        entry_id: image.entry_id,
        item_index: image.item_index,
        image_index: image.image_index,
        rotation,
      });
      const key = entryImageKey(image);
      updateEntryImage(key, (current) => ({ ...current, rotation }));
      setModalImage((current) => current?.image && entryImageKey(current.image) === key
        ? { ...current, image: { ...current.image, rotation } }
        : current);
      return true;
    } catch (error) {
      toast.error(error?.response?.data?.detail || 'Could not save image rotation');
      return false;
    }
  };

  const toggleEntryImage = (image) => {
    const key = entryImageKey(image);
    setSelectedEntryImages((current) => {
      const next = { ...current };
      if (next[key]) delete next[key];
      else next[key] = image;
      return next;
    });
  };

  const triggerBlobDownload = (data, filename, type) => {
    const url = window.URL.createObjectURL(new Blob([data], { type }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  };

  const downloadOneEntryImage = async (image) => {
    setDownloadState(entryImageKey(image));
    try {
      const response = await post('/r2/entry-images/download', {
        entry_id: image.entry_id,
        item_index: image.item_index,
        image_index: image.image_index,
      }, { responseType: 'blob', timeout: 120000 });
      const extension = image.image_url?.split('?')[0].split('.').pop()?.match(/^[a-z0-9]+$/i)?.[0] || 'jpg';
      const name = `${(image.item_description || 'jewellery').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'jewellery'}-item-${image.item_index + 1}-photo-${image.image_index + 1}.${extension}`;
      triggerBlobDownload(response.data, name, response.headers?.['content-type'] || 'image/jpeg');
      toast.success('Image downloaded');
    } catch (error) {
      toast.error(error?.response?.data?.detail || 'Could not download image');
    } finally {
      setDownloadState('');
    }
  };

  const downloadSelectedEntryImages = async () => {
    const images = Object.values(selectedEntryImages);
    if (!images.length) {
      toast.info('Select at least one jewellery image');
      return;
    }
    setDownloadState('zip');
    try {
      const response = await post('/r2/entry-images/download-zip', {
        images: images.map((image) => ({
          entry_id: image.entry_id,
          item_index: image.item_index,
          image_index: image.image_index,
        })),
      }, { responseType: 'blob', timeout: 180000 });
      triggerBlobDownload(response.data, `jewellery-entry-images-${new Date().toISOString().slice(0, 10)}.zip`, 'application/zip');
      toast.success(`${images.length} image${images.length === 1 ? '' : 's'} downloaded as ZIP`);
    } catch (error) {
      toast.error(error?.response?.data?.detail || 'Could not create image ZIP');
    } finally {
      setDownloadState('');
    }
  };

  const refreshCurrent = () => {
    if (tab === 'invoices' || tab === 'entries') fetchGallery();
    else if (tab === 'vouchers') fetchVouchers();
    else if (tab === 'linked') fetchStats();
    else if (tab === 'orphaned') runOrphanedScan();
    else if (tab === 'duplicates') fetchDuplicates();
  };

  const isAnyLoading = loading || voucherLoading || statsLoading || orphanedLoading || duplicatesLoading;

  const headerSub = () => {
    if (tab === 'invoices' || tab === 'entries') {
      return loading ? 'Loading…' : `${total} record${total !== 1 ? 's' : ''} with images`;
    }
    if (tab === 'orphaned' && orphaned) {
      return `${orphaned.total_orphaned} orphaned · ${orphaned.total_size_mb} MB`;
    }
    return 'Cloudflare R2 storage';
  };

  // ── render ───────────────────────────────────────────────────────────────────

  return (
    <AppLayout>
      <div className="min-h-screen bg-[#FBF8F1] dark:bg-[#1F1612]" style={{ fontFamily: "'Space Grotesk', system-ui, sans-serif" }}>

        {/* Header */}
        <div className="bg-white dark:bg-[#1F1612] border-b border-stone-200 dark:border-white/10 px-4 sm:px-6 py-4 sticky top-0 z-40">
          <div className="max-w-5xl mx-auto flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#F1ECE3] dark:bg-[#2A231D] grid place-items-center flex-shrink-0">
                <HardDrive className="w-5 h-5 text-white" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="font-display text-base font-bold text-stone-900 dark:text-white leading-tight">R2 Image Manager</h1>
                  {isSecondFirmMode ? (
                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-[#E9D9B4]/40 dark:bg-[#B58A3A]/15 text-[#7A591D] dark:text-[#C89B4B] border border-[#D9C9A8] dark:border-[#B58A3A]/30">IE1</span>
                  ) : (
                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-stone-100 dark:bg-white/10 text-stone-600 dark:text-stone-400">NJ</span>
                  )}
                </div>
                <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">{headerSub()}</p>
              </div>
            </div>
            <button
              onClick={refreshCurrent}
              disabled={isAnyLoading}
              title="Refresh"
              className="p-2 rounded-lg hover:bg-stone-100 dark:hover:bg-white/5 transition-colors disabled:opacity-40"
            >
              <RefreshCw size={16} className={`text-stone-500 dark:text-stone-400 ${isAnyLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Tab bar — horizontally scrollable on mobile */}
        <div className="bg-white dark:bg-[#1F1612] border-b border-stone-100 dark:border-white/10 px-4 sm:px-6 overflow-x-auto">
          <div className="max-w-5xl mx-auto flex gap-0 min-w-max">
            {TABS.map(({ id, label, Icon }) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`flex items-center gap-2 px-4 py-3 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap ${
                  tab === id
                    ? 'border-[hsl(var(--success)/0.3)] text-[hsl(var(--success))] dark:text-[hsl(var(--success))]'
                    : 'border-transparent text-stone-500 dark:text-stone-400 hover:text-stone-700 dark:hover:text-stone-300 dark:hover:text-stone-300'
                }`}
              >
                <Icon size={14} />
                {label}
                {/* Red badge on Orphaned tab when scan shows orphans */}
                {id === 'orphaned' && orphaned?.total_orphaned > 0 && (
                  <span className="ml-1 text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-[hsl(var(--destructive)/0.08)] dark:bg-[hsl(var(--destructive)/0.1)] text-destructive">
                    {orphaned.total_orphaned}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>

        {/* Supplier filter — only on entries + vouchers tabs */}
        {(tab === 'entries' || tab === 'vouchers') && suppliers.length > 0 && (
          <div className="bg-white dark:bg-[#1F1612] border-b border-stone-100 dark:border-white/10 px-4 sm:px-6 py-3">
            <div className="max-w-5xl mx-auto flex items-center gap-3">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 flex-shrink-0">
                Supplier
              </label>
              <select
                value={supplierFilter}
                onChange={(e) => setSupplierFilter(e.target.value)}
                className="flex-1 max-w-xs px-3 py-1.5 border border-stone-200 dark:border-white/10 rounded-lg text-sm bg-white dark:bg-white/[0.03] text-stone-700 dark:text-stone-200 focus:outline-none focus:ring-2 focus:ring-ring focus:border-[hsl(var(--success)/0.3)]"
              >
                <option value="">All suppliers</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
              {supplierFilter && (
                <button
                  onClick={() => setSupplierFilter('')}
                  className="text-[11px] text-stone-500 dark:text-stone-400 hover:text-stone-700 dark:hover:text-stone-300 underline underline-offset-2"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        )}

        {tab === 'entries' && (
          <div className="bg-stone-900 text-white px-4 sm:px-6 py-3">
            <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm">
                <Sparkles size={15} className="text-[hsl(var(--success))]" />
                <span className="font-semibold">Jewellery image archive</span>
                <span className="text-stone-500 dark:text-stone-400">{Object.keys(selectedEntryImages).length} selected</span>
              </div>
              <div className="flex items-center gap-2">
                {Object.keys(selectedEntryImages).length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedEntryImages({})}
                    className="px-3 py-1.5 text-xs font-semibold text-stone-300 hover:text-white"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={downloadSelectedEntryImages}
                  disabled={downloadState === 'zip' || Object.keys(selectedEntryImages).length === 0}
                  className="flex items-center gap-2 rounded-lg bg-[hsl(var(--success))] px-3 py-1.5 text-xs font-bold text-white hover:bg-green-400 disabled:cursor-not-allowed disabled:opacity-40"
                  title="Download selected jewellery images as ZIP"
                >
                  <Download size={14} />
                  {downloadState === 'zip' ? 'Preparing ZIP…' : 'Download ZIP'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Content */}
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-5 pb-24 sm:pb-8 space-y-4">

          {/* ── Invoice Images ── */}
          {tab === 'invoices' && (
            <>
              {loading && <Spinner />}
              {!loading && galleryData.length === 0 && (
                <Empty label="invoice images" hint="Images are attached to invoice line items" firmId={currentFirmId} />
              )}
              {!loading && galleryData.length > 0 && (
                <>
                  {galleryData.map((g) => <InvoiceGroup key={`inv-p${page}-${g.invoice_id}`} group={g} onImageClick={openModal} />)}
                  <Pagination
                    page={page} totalPages={totalPages}
                    onPrev={() => setTabPage('invoices', page - 1)}
                    onNext={() => setTabPage('invoices', page + 1)}
                  />
                </>
              )}
            </>
          )}

          {/* ── Entry Images ── */}
          {tab === 'entries' && (
            <>
              <p className="text-[11px] text-stone-500 dark:text-stone-400 px-1">
                Jewellery entries are shared across firms — showing all suppliers.
              </p>
              {loading && <Spinner />}
              {!loading && galleryData.length === 0 && (
                <Empty label="entry images" hint="Images are attached to jewellery entry items" />
              )}
              {!loading && galleryData.length > 0 && (
                <>
                  {galleryData.map((g) => (
                    <EntryGroup
                      key={`ent-p${page}-${g.entry_id}`}
                      group={g}
                      onImageClick={openModal}
                      selectable
                      selected={(image) => !!selectedEntryImages[entryImageKey(image)]}
                      onToggleSelect={(image) => toggleEntryImage(image)}
                      onRotate={(image) => saveEntryImageRotation(image, ((image.rotation || 0) + 90) % 360)}
                      onDownload={(image) => downloadOneEntryImage(image)}
                      rotation={(image) => image.rotation || 0}
                    />
                  ))}
                  <Pagination
                    page={page} totalPages={totalPages}
                    onPrev={() => setTabPage('entries', page - 1)}
                    onNext={() => setTabPage('entries', page + 1)}
                  />
                </>
              )}
            </>
          )}

          {/* ── Voucher Images ── */}
          {tab === 'vouchers' && (
            <>
              <p className="text-[11px] text-stone-500 dark:text-stone-400 px-1">
                Settlement vouchers and supplier return photos — shared across firms. Showing recent 50 of each.
              </p>
              {voucherLoading && <Spinner />}
              {!voucherLoading && voucherData && (
                <div className="space-y-8">
                  <VoucherSection
                    title="Settlement Vouchers"
                    Icon={Package}
                    items={voucherData.settlements}
                    nameKey="supplier_name"
                    dateKey="settlement_date"
                    onImageClick={openModal}
                  />
                  <VoucherSection
                    title="Supplier Returns"
                    Icon={RotateCcw}
                    items={voucherData.supplier_returns}
                    nameKey="supplier_name"
                    dateKey="return_date"
                    onImageClick={openModal}
                  />
                </div>
              )}
              {!voucherLoading && !voucherData && (
                <Empty label="voucher images" hint="Settlement vouchers and return images appear here" />
              )}
            </>
          )}

          {/* ── Duplicates ── */}
          {tab === 'duplicates' && (
            <div className="space-y-4">
              <p className="text-[12px] text-stone-500 dark:text-stone-400 px-1">
                Files with identical content (same bytes, possibly different filenames). Only counts uploads made
                after the hash was enabled — older uploads have no hash and will not appear here.
              </p>

              {/* Single-image check (GET /r2/duplicate-check) */}
              <form onSubmit={runDuplicateCheck} className="flex flex-col sm:flex-row gap-2 rounded-card border border-[#E7DCC6] dark:border-[#3A2F26] bg-card p-3 shadow-card">
                <input
                  value={dupCheckUrl}
                  onChange={(e) => setDupCheckUrl(e.target.value)}
                  placeholder="Check one image: paste its URL, /api/images/… path, or R2 key"
                  className="flex-1 rounded-xl border border-[#E7DCC6] dark:border-[#3A2F26] bg-white dark:bg-[#241C18] px-3 py-2 text-sm outline-none focus:border-[#B58A3A] dark:text-stone-100"
                  aria-label="Image URL or key to check"
                />
                <button
                  type="submit"
                  disabled={dupCheckBusy || !dupCheckUrl.trim()}
                  className="rounded-xl bg-[#5C0E1B] px-4 py-2 text-sm font-semibold text-[#F7F0E2] hover:bg-[#7A1F2E] disabled:opacity-40"
                >
                  {dupCheckBusy ? 'Checking…' : 'Check duplicates'}
                </button>
              </form>
              {dupCheckResult && (
                <div className="rounded-card border border-[#E7DCC6] dark:border-[#3A2F26] bg-card p-3 shadow-card">
                  {dupCheckResult.md5 === null ? (
                    <p className="text-xs text-[#7A591D] dark:text-[#C89B4B]">{dupCheckResult.note || 'This file predates MD5 hashing — re-upload it to enable dedup.'}</p>
                  ) : dupCheckResult.count === 0 ? (
                    <p className="text-xs font-semibold text-[hsl(var(--success))] flex items-center gap-1.5"><CheckCircle size={14} /> Unique — no other upload shares this file's bytes.</p>
                  ) : (
                    <>
                      <p className="text-xs font-semibold text-destructive mb-2">{dupCheckResult.count} identical cop{dupCheckResult.count !== 1 ? 'ies' : 'y'} found · MD5 <span className="font-mono">{dupCheckResult.md5}</span></p>
                      <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2">
                        {(dupCheckResult.duplicates || []).map((f) => (
                          <Thumbnail
                            key={f.key}
                            presignedUrl={`/api/images/${f.key}`}
                            description={`${f.key} · ${fmtBytes(f.size_bytes)}`}
                            onClick={() => openModal(`/api/images/${f.key}`, f.key)}
                          />
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}
              {duplicatesLoading && <Spinner label="Scanning for duplicates…" />}
              {!duplicatesLoading && duplicates && duplicates.groups?.length === 0 && (
                <div className="flex flex-col items-center py-12 gap-3 text-[hsl(var(--success))]">
                  <CheckCircle size={36} />
                  <p className="text-sm font-semibold">No duplicates found.</p>
                </div>
              )}
              {!duplicatesLoading && duplicates && duplicates.groups?.length > 0 && (
                <>
                  <div className="bg-[#E9D9B4]/40 dark:bg-[#B58A3A]/15 border border-[#D9C9A8] dark:border-[#B58A3A]/30 rounded-xl p-3 text-xs text-[#7A591D] dark:text-[#C89B4B]">
                    <span className="font-semibold">{duplicates.total_groups}</span> duplicate group{duplicates.total_groups !== 1 ? 's' : ''} found.
                  </div>
                  <div className="space-y-3">
                    {duplicates.groups.map((g) => (
                      <div
                        key={g.md5}
                        className="bg-white dark:bg-white/[0.03] border border-stone-200 dark:border-white/10 rounded-card overflow-hidden shadow-card"
                      >
                        <div className="px-4 py-3 border-b border-stone-100 dark:border-white/[0.06] flex items-center justify-between">
                          <div className="min-w-0">
                            <span className="text-[10px] font-mono text-stone-500 dark:text-stone-400">MD5</span>
                            <span className="ml-2 font-mono text-[11px] text-stone-700 dark:text-stone-300 break-all">{g.md5}</span>
                          </div>
                          <span className="text-[11px] font-bold text-destructive bg-[hsl(var(--destructive)/0.08)] dark:bg-[hsl(var(--destructive)/0.1)] px-2 py-0.5 rounded">
                            {g.count} copies
                          </span>
                        </div>
                        <div className="p-3 grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2">
                          {g.files.map((f) => (
                            <Thumbnail
                              key={f.key}
                              presignedUrl={`/api/images/${f.key}`}
                              description={`${f.key} · ${fmtBytes(f.size_bytes)}`}
                              onClick={() => openModal(`/api/images/${f.key}`, f.key)}
                            />
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
              {!duplicatesLoading && !duplicates && (
                <Empty label="duplicate scan results" hint="Open the Duplicates tab to scan" />
              )}
            </div>
          )}

          {/* ── Linked (Stats Overview) ── */}
          {tab === 'linked' && (
            <>
              {statsLoading && <Spinner label="Loading stats…" />}
              {!statsLoading && stats && (
                <div className="space-y-4">
                  <p className="text-[12px] text-stone-500 dark:text-stone-400 px-1">
                    Images linked to database records for <span className="font-semibold">{currentFirmId}</span>.
                    Invoice count is firm-scoped; voucher and entry counts are shared.
                  </p>

                  {/* Stat cards — click to jump to the relevant tab */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <StatCard icon={Image}     label="Invoice Images"       count={stats.invoice_images}    colorClass="bg-[hsl(var(--success))]" onClick={() => setTab('invoices')} />
                    <StatCard icon={Sparkles}  label="Entry Images"         count={stats.entry_images}      colorClass="bg-[#F1ECE3] dark:bg-[#2A231D]"    onClick={() => setTab('entries')} />
                    <StatCard icon={Package}   label="Settlement Vouchers"  count={stats.settlement_images} colorClass="bg-[#F1ECE3] dark:bg-[#2A231D]"  onClick={() => setTab('vouchers')} />
                    <StatCard icon={RotateCcw} label="Return Photos"        count={stats.return_images}     colorClass="bg-[#B58A3A]"  onClick={() => setTab('vouchers')} />
                  </div>

                  {/* Total */}
                  <div className="bg-white dark:bg-white/[0.03] border border-stone-200 dark:border-white/10 rounded-card p-5 flex items-center gap-4 shadow-card">
                    <Database size={20} className="text-stone-500 dark:text-stone-400 flex-shrink-0" />
                    <div>
                      <p className="text-2xl font-bold text-stone-900 dark:text-white tabular-nums">{stats.total}</p>
                      <p className="text-xs text-stone-500 dark:text-stone-400">Total images linked in the database</p>
                    </div>
                  </div>

                  {/* Orphaned callout */}
                  <div className="bg-[#E9D9B4]/40 dark:bg-[#B58A3A]/15 border border-[#D9C9A8] dark:border-[#B58A3A]/30 rounded-xl p-4 flex items-start gap-3">
                    <AlertTriangle size={16} className="text-[#7A591D] dark:text-[#C89B4B] flex-shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-semibold text-[#7A591D] dark:text-[#C89B4B]">Check for orphaned files</p>
                      <p className="text-xs text-[#7A591D] dark:text-[#C89B4B] mt-0.5">
                        Files in R2 not linked to any record waste storage space. Run an orphaned scan to find and remove them.
                      </p>
                      <button
                        onClick={() => setTab('orphaned')}
                        className="mt-2 text-xs font-semibold text-[#7A591D] dark:text-[#C89B4B] underline underline-offset-2"
                      >
                        Go to Orphaned tab →
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}

          {/* ── Orphaned Images ── */}
          {tab === 'orphaned' && (
            <div className="space-y-4">

              {/* Not scanned yet */}
              {orphaned === null && !orphanedLoading && (
                <div className="flex flex-col items-center justify-center py-20 gap-4 text-stone-500 dark:text-stone-400">
                  <HardDrive size={40} className="opacity-40" />
                  <p className="text-sm font-medium">No scan run yet</p>
                  <p className="text-xs text-center max-w-xs">
                    Lists every file in the R2 bucket and compares it against all database references.
                    Fresh uploads are held for one hour and database backups are always protected.
                  </p>
                  <button
                    onClick={runOrphanedScan}
                    className="mt-2 px-5 py-2.5 bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] text-sm font-semibold rounded-xl transition-colors"
                  >
                    Run Orphaned Scan
                  </button>
                </div>
              )}

              {/* Scanning */}
              {orphanedLoading && (
                <div className="flex flex-col items-center justify-center py-20 gap-3 text-stone-500 dark:text-stone-400">
                  <RefreshCw size={28} className="animate-spin" />
                  <span className="text-sm">Scanning R2 bucket…</span>
                  <span className="text-xs text-center max-w-xs text-stone-500 dark:text-stone-400">
                    Listing all bucket files and comparing against every database reference.
                  </span>
                </div>
              )}

              {/* Results */}
              {!orphanedLoading && orphaned && (
                <>
                  {/* Summary row */}
                  <div className="grid grid-cols-3 gap-3">
                    <div className="bg-white dark:bg-white/[0.03] border border-stone-200 dark:border-white/10 rounded-xl p-4 text-center">
                      <p className="text-xl font-bold text-stone-900 dark:text-white tabular-nums">{orphaned.total_r2_files}</p>
                      <p className="text-[10px] text-stone-500 dark:text-stone-400 mt-0.5">Total in R2</p>
                    </div>
                    <div className="bg-white dark:bg-white/[0.03] border border-stone-200 dark:border-white/10 rounded-xl p-4 text-center">
                      <p className="text-xl font-bold text-[hsl(var(--success))] tabular-nums">{orphaned.total_referenced}</p>
                      <p className="text-[10px] text-stone-500 dark:text-stone-400 mt-0.5">Linked in DB</p>
                    </div>
                    <div className={`border rounded-xl p-4 text-center ${orphaned.total_orphaned > 0 ? 'bg-[hsl(var(--destructive)/0.08)] dark:bg-[hsl(var(--destructive)/0.1)] border-[hsl(var(--destructive)/0.3)] dark:border-[hsl(var(--destructive)/0.3)]' : 'bg-white dark:bg-white/[0.03] border-stone-200 dark:border-white/10'}`}>
                      <p className={`text-xl font-bold tabular-nums ${orphaned.total_orphaned > 0 ? 'text-destructive' : 'text-stone-900 dark:text-white'}`}>
                        {orphaned.total_orphaned}
                      </p>
                      <p className="text-[10px] text-stone-500 dark:text-stone-400 mt-0.5">Orphaned · {orphaned.total_size_mb} MB</p>
                    </div>
                  </div>

                  {(orphaned.protected_recent > 0 || orphaned.protected_system > 0) && (
                    <p className="px-1 text-xs text-stone-500 dark:text-stone-400">
                      Protected: {orphaned.protected_recent || 0} fresh upload{orphaned.protected_recent === 1 ? '' : 's'} and {orphaned.protected_system || 0} system file{orphaned.protected_system === 1 ? '' : 's'}.
                    </p>
                  )}

                  {/* All clean */}
                  {orphaned.total_orphaned === 0 && (
                    <div className="flex flex-col items-center py-12 gap-3 text-[hsl(var(--success))]">
                      <CheckCircle size={36} />
                      <p className="text-sm font-semibold">All R2 files are linked — no orphans found!</p>
                      <button onClick={runOrphanedScan} className="text-xs text-stone-500 dark:text-stone-400 hover:text-stone-600 dark:hover:text-stone-300 flex items-center gap-1 mt-1">
                        <RefreshCw size={10} /> Re-scan
                      </button>
                    </div>
                  )}

                  {/* Orphaned file list */}
                  {orphaned.total_orphaned > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between px-1">
                        <p className="text-xs font-semibold text-stone-500 dark:text-stone-400 uppercase tracking-wider">
                          {orphaned.orphaned.length} orphaned file{orphaned.orphaned.length !== 1 ? 's' : ''}
                        </p>
                        <button onClick={runOrphanedScan} className="text-xs text-stone-500 dark:text-stone-400 hover:text-stone-600 dark:hover:text-stone-300 flex items-center gap-1">
                          <RefreshCw size={10} /> Re-scan
                        </button>
                      </div>
                      {orphaned.orphaned.map((item) => (
                        <OrphanedRow
                          key={item.key}
                          item={item}
                          deleting={deletingKeys.has(item.key)}
                          onDelete={() => deleteOrphaned(item.key)}
                          onView={() => openModal(convertToApiUrl(item.image_url), item.key)}
                        />
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

        </div>
      </div>

      {modalImage && (
        <ImageModal
          imageUrl={modalImage.url}
          title={modalImage.title}
          initialRotation={modalImage.image?.rotation || 0}
          onRotationChange={modalImage.image ? (rotation) => saveEntryImageRotation(modalImage.image, rotation) : undefined}
          onClose={closeModal}
        />
      )}
    </AppLayout>
  );
}
