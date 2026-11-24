import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Barcode, Boxes, Calendar, CheckCircle2, ChevronLeft, ChevronRight, ClipboardCheck, Combine, Filter, ImageOff, Library, Link2, MapPin, Package, Pencil, Plus, Printer, RefreshCw, ScanLine, Search, Send, ShieldCheck, Tag, Tags, Trash2, Unlink, Weight, X } from 'lucide-react';
import { get, post, del } from '../utils/api';
import { toast } from 'sonner';
import AppLayout from '../components/AppLayout';
import StockImageViewer from '../components/StockImageViewer';
import StockBisVerifyModal from '../components/huid/StockBisVerifyModal';
import { getBatchList } from '../features/stock/stockBatchUtils';
import { useSecondFirm } from '../contexts/SecondFirmContext';
import { useAuth } from '../contexts/AuthContext';
import { getStockImageDisplayEntries } from '../utils/stockImages';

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
const EMPTY_STOCK_OPTIONS = {
  products: [], categories: [], subcategories: [], purities: [], metals: [], locations: [],
  batches: [], storage_locations: [], suppliers: [],
};

const STATUS_COLORS = {
  in_stock: 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))]',
  pending_hallmark: 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B]',
  sent_for_hallmarking: 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B]',
  reserved: 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9]',
  on_approval: 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9]',
  sold: 'bg-stone-200 text-stone-600 dark:text-stone-300',
  returned: 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B]',
  damaged: 'bg-[hsl(var(--destructive)/0.08)] text-destructive',
  melted: 'bg-stone-300 text-stone-700 dark:text-stone-300',
};

function fmtWeight(g) {
  if (g === null || g === undefined || g === '') return '-';
  return `${Number(g).toFixed(3)}g`;
}

function fmtDate(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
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

/**
 * True when the admin no-tag-sale override is the only way this piece can reach POS.
 * The backend blocks every tag_workflow_required item that is not attached_tallied,
 * so the override must be offered from all of those states - including product_added,
 * where no tag has been printed at all. attached_tallied and allow_no_tag_sale do not
 * need it: one is already verified, the other is already allowed.
 */
function needsNoTagSaleOverride(item) {
  if (item.deleted_at || item.invoice_id) return false;
  if (item.status !== 'in_stock') return false;
  if (!item.tag_workflow_required) return false;
  return !['attached_tallied', 'allow_no_tag_sale'].includes(tagWorkflowState(item));
}

const TAG_WORKFLOW = {
  product_added: { label: 'Product added. Tag not printed.', className: 'text-[#7A591D] dark:text-[#C89B4B]', Icon: Tag },
  print_queued: { label: 'Tag queued for printing', className: 'text-[#5C4A3F] dark:text-[#CBBBA9]', Icon: Printer },
  printing: { label: 'Printer is writing the tag', className: 'text-[#5C4A3F] dark:text-[#CBBBA9]', Icon: Printer },
  tag_printed: { label: 'Tag printed. Attach and scan it.', className: 'text-[#7A591D] dark:text-[#C89B4B]', Icon: ScanLine },
  allow_no_tag_sale: { label: 'Selling in POS without tag (admin allowed)', className: 'text-[hsl(var(--success))]', Icon: Tags },
  print_failed: { label: 'Tag print failed', className: 'text-destructive', Icon: AlertTriangle },
  print_unknown: { label: 'Printer result uncertain', className: 'text-destructive', Icon: AlertTriangle },
  attached_tallied: { label: 'Tag attached and tallied', className: 'text-[hsl(var(--success))]', Icon: CheckCircle2 },
};

function StockImagePreview({ item, onOpen }) {
  const imageEntries = getStockImageDisplayEntries(item);
  // A sold tag can carry a photo reference whose object was replaced or purged.
  // The list also receives the selling bill's photos, so walk the candidates and
  // paint the first one that actually loads instead of showing a dead tile.
  const [attempt, setAttempt] = useState(0);
  const signature = imageEntries.map((entry) => entry.url).join('|');

  useEffect(() => {
    setAttempt(0);
  }, [signature]);

  const imageUrl = imageEntries[attempt]?.url;
  const imageFailed = !imageUrl;

  return (
    <button
      type="button"
      onClick={() => imageUrl && !imageFailed && onOpen({ item, imageEntries: imageEntries.slice(attempt) })}
      disabled={!imageUrl || imageFailed}
      className="group relative h-20 w-20 shrink-0 overflow-hidden rounded-lg border border-[#E7D9BE] bg-[#F7F4EF] text-[#A99889] transition hover:border-[#B58A3A] disabled:cursor-default disabled:opacity-80 md:h-24 md:w-24"
      aria-label={imageUrl && !imageFailed ? `View jewellery photo for tag ${item.tag_number}` : `No jewellery photo for tag ${item.tag_number}`}
      title={imageUrl && !imageFailed ? 'View jewellery photo' : 'No jewellery photo available'}
    >
      {imageUrl && !imageFailed ? (
        <>
          <img
            src={imageUrl}
            alt={`${item.item_name || 'Jewellery'} · tag ${item.tag_number}`}
            loading="lazy"
            decoding="async"
            onError={() => setAttempt((current) => current + 1)}
            className="h-full w-full object-cover transition duration-200"
            style={{ transform: `rotate(${imageEntries[attempt]?.rotation || 0}deg)` }}
          />
          {imageEntries.length > 1 && (
            <span className="absolute bottom-1 right-1 rounded bg-black/70 px-1.5 py-0.5 text-[9px] font-semibold text-white">
              {imageEntries.length} photos
            </span>
          )}
        </>
      ) : (
        <span className="flex h-full flex-col items-center justify-center gap-1 px-1 text-center text-[10px] leading-tight">
          <ImageOff size={20} />
          No photo
        </span>
      )}
    </button>
  );
}

export default function StockList() {
  const navigate = useNavigate();
  const { user, hasModuleAccess } = useAuth();
  const { currentFirmId, isSecondFirmMode, ie1Aware } = useSecondFirm();
  // L10 (isolation audit): IE1 naming only for sessions that unlocked it.
  // The link/search APIs already verify the firm token; the UI must not
  // advertise the second firm to a plain NJ session.
  const canUseIE1 = isSecondFirmMode || ie1Aware;
  const isAdmin = user?.role === 'admin';
  const canEditStock = isAdmin || hasModuleAccess('stock.edit');
  const canChangeStatus = isAdmin || hasModuleAccess('stock.status');
  const canPrintStock = isAdmin || hasModuleAccess('stock.print');
  const canDeleteStock = isAdmin || hasModuleAccess('stock.delete');
  const canMeltStock = isAdmin || hasModuleAccess('stock.melt');
  const [items, setItems] = useState([]);
  const [stats, setStats] = useState(null);
  const [locationStats, setLocationStats] = useState([]);
  const [zplBusy, setZplBusy] = useState(() => new Set());
  const [managerBusy, setManagerBusy] = useState(() => new Set());
  const [bisVerifyTag, setBisVerifyTag] = useState(null); // { tag_number, item_name }
  const [loading, setLoading] = useState(true);
  const [accessDenied, setAccessDenied] = useState(false);
  const [printingTags, setPrintingTags] = useState(() => new Set());
  const [tagProfiles, setTagProfiles] = useState([]);
  const [printProfile, setPrintProfile] = useState('');
  const [recentBatches, setRecentBatches] = useState([]);
  const [imagePreview, setImagePreview] = useState(null);
  const [noTagBusy, setNoTagBusy] = useState(() => new Set());
  // Set / combination modal state
  const [setModal, setSetModal] = useState(null); // { item } when open
  const [setTagInput, setSetTagInput] = useState('');
  const [setNote, setSetNote] = useState('');
  const [setSaving, setSetSaving] = useState(false);
  const [setBusy, setSetBusy] = useState(() => new Set());
  // Admin invoice-link modal state
  const [linkModal, setLinkModal] = useState(null); // { item } when open
  const [linkInvoiceNumber, setLinkInvoiceNumber] = useState('');
  const [linkFirmId, setLinkFirmId] = useState('NJ');
  const [linkItemIndex, setLinkItemIndex] = useState('');
  const [linkReason, setLinkReason] = useState('');
  const [linkSaving, setLinkSaving] = useState(false);
  // Invoice finder dialog state
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [findResults, setFindResults] = useState([]);
  const [findLoading, setFindLoading] = useState(false);
  const [findError, setFindError] = useState('');
  const [previewNumber, setPreviewNumber] = useState(null);

  // filters
  const [search, setSearch] = useState('');
  const [productFilter, setProductFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [subcategoryFilter, setSubcategoryFilter] = useState('');
  const [sizeFilter, setSizeFilter] = useState('');
  const [purityFilter, setPurityFilter] = useState('');
  const [metalFilter, setMetalFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [locationFilter, setLocationFilter] = useState('');
  const [batchFilter, setBatchFilter] = useState('');
  const [storageFilter, setStorageFilter] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [supplierFilter, setSupplierFilter] = useState('');
  const [imageFilter, setImageFilter] = useState('');
  const [huidFilter, setHuidFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [minNetWeight, setMinNetWeight] = useState('');
  const [maxNetWeight, setMaxNetWeight] = useState('');
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [stockOptions, setStockOptions] = useState(EMPTY_STOCK_OPTIONS);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('page', String(page));
      params.set('page_size', '20');
      params.set('firm_id', currentFirmId || 'NJ');
      if (productFilter) params.set('product', productFilter);
      if (categoryFilter) params.set('category', categoryFilter);
      if (subcategoryFilter) params.set('subcategory', subcategoryFilter);
      if (sizeFilter.trim()) params.set('size', sizeFilter.trim());
      if (purityFilter) params.set('purity', purityFilter);
      if (metalFilter) params.set('metal', metalFilter);
      if (statusFilter) params.set('status', statusFilter);
      if (locationFilter) params.set('location', locationFilter);
      if (batchFilter) params.set('batch_id', batchFilter);
      if (storageFilter) params.set('storage_location_name', storageFilter);
      if (tagFilter) params.set('tag_workflow', tagFilter);
      if (supplierFilter) params.set('supplier_id', supplierFilter);
      if (imageFilter) params.set('has_images', imageFilter);
      if (huidFilter) params.set('has_huid', huidFilter);
      if (dateFrom) params.set('date_from', dateFrom);
      if (dateTo) params.set('date_to', dateTo);
      if (minNetWeight !== '') params.set('min_net_weight', minNetWeight);
      if (maxNetWeight !== '') params.set('max_net_weight', maxNetWeight);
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
  }, [page, productFilter, categoryFilter, subcategoryFilter, sizeFilter, purityFilter, metalFilter, statusFilter, locationFilter, batchFilter, storageFilter, tagFilter, supplierFilter, imageFilter, huidFilter, dateFrom, dateTo, minNetWeight, maxNetWeight, search, currentFirmId]);

  useEffect(() => { load(); }, [load]);

  // Stats are cheap and independent of filters, so load them once.
  useEffect(() => {
    get('/stock/stats/summary')
      .then((res) => setStats(res.data || res))
      .catch(() => { /* stats are optional; ignore */ });
    get('/stock/stats/by-location')
      .then((res) => setLocationStats(Array.isArray(res.data) ? res.data : []))
      .catch(() => { /* location chips are optional */ });
  }, []);

  useEffect(() => {
    get('/stock/filter-options')
      .then((res) => setStockOptions({ ...EMPTY_STOCK_OPTIONS, ...(res.data || res) }))
      .catch(() => { /* filter options are optional; the free-text search still works */ });
  }, []);

  useEffect(() => {
    get('/stock/batches/recent?limit=6')
      .then((res) => setRecentBatches(getBatchList(res.data || res).slice(0, 6)))
      .catch(() => { /* stock list remains usable if batch history is unavailable */ });
  }, []);

  // Load tag/label profiles so the print button targets the tag roll you loaded.
  useEffect(() => {
    get('/stock/label-profiles')
      .then((res) => {
        const profiles = res.data?.profiles || [];
        setTagProfiles(profiles);
        const active = profiles.find((p) => p.is_active) || profiles[0];
        if (active) setPrintProfile(active.profile);
      })
      .catch(() => { /* printing still uses the server's active profile */ });
  }, []);

  async function changeStatus(tagNumber, newStatus) {
    try {
      // The backend reads new_status from the query string, not the JSON body.
      // Posting it in the body 422'd every quick status change ("Field required").
      await post(`/stock/${tagNumber}/status?new_status=${encodeURIComponent(newStatus)}`, {});
      toast.success(`Tag ${tagNumber} → ${STATUS_LABELS[newStatus] || newStatus}`);
      load();
    } catch (err) {
      toast.error(err?.response?.data?.detail || err?.sanitizedMessage || 'Status change failed');
      load();
    }
  }

  async function printLabel(tagNumber) {
    setPrintingTags((current) => new Set(current).add(tagNumber));
    try {
      const res = await post('/stock/print-queue', {
        tag_number: Number(tagNumber),
        ...(printProfile ? { profile: printProfile } : {}),
      });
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

  async function downloadZpl(tagNumber) {
    setZplBusy((current) => new Set(current).add(tagNumber));
    try {
      const res = await get(`/stock/${tagNumber}/zpl`);
      const zpl = (res.data || res)?.zpl;
      if (!zpl) throw new Error('No ZPL returned');
      const blob = new Blob([zpl], { type: 'text/plain;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `tag-${tagNumber}-label.zpl`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success(`Barcode label for tag ${tagNumber} downloaded (Zebra ZD220, 81×12mm)`);
    } catch (e) {
      toast.error(e?.response?.data?.detail || e?.message || 'Could not generate label');
    } finally {
      setZplBusy((current) => {
        const next = new Set(current);
        next.delete(tagNumber);
        return next;
      });
    }
  }

  async function pushHuidsToManager(tagNumber) {
    if (!window.confirm(`Copy tag ${tagNumber}'s piece HUIDs into the HUID Manager library? Existing library entries are left untouched.`)) return;
    setManagerBusy((current) => new Set(current).add(tagNumber));
    try {
      const res = await post(`/stock/${tagNumber}/huids/to-manager`);
      const data = res.data || res;
      const pushed = (data?.pushed || []).length;
      const already = (data?.already_in_manager || []).length;
      const skipped = (data?.skipped_bis_july2026 || []).length;
      const parts = [`${pushed} added to HUID Manager`];
      if (already) parts.push(`${already} already there`);
      if (skipped) parts.push(`${skipped} skipped (BIS July-2026 review)`);
      toast.success(parts.join(' · '));
      if (data?.also_on_other_tags && Object.keys(data.also_on_other_tags).length) {
        toast.warning('Some HUIDs also appear on other tags — check the audit log');
      }
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Could not push HUIDs');
    } finally {
      setManagerBusy((current) => {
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

  async function allowNoTagSale(tagNumber) {
    if (!window.confirm(`Allow tag ${tagNumber} to be sold in POS without its RFID tag? Staff can bill it in ${canUseIE1 ? 'NJ or IE1' : 'NJ'} until the tag is attached.`)) return;
    setNoTagBusy((current) => new Set(current).add(tagNumber));
    try {
      await post(`/stock/${tagNumber}/no-tag-sale`);
      toast.success(`Tag ${tagNumber} can now be sold in POS without its tag`);
      load();
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Could not allow no-tag sale');
    } finally {
      setNoTagBusy((current) => {
        const next = new Set(current);
        next.delete(tagNumber);
        return next;
      });
    }
  }

  function openSetModal(item) {
    setSetModal({ item });
    setSetTagInput('');
    setSetNote(item.set_note || '');
  }

  async function submitSetLink(e) {
    e.preventDefault();
    if (!setModal) return;
    const anchorTag = setModal.item.tag_number;
    const extraTags = setTagInput
      .split(/[\s,]+/)
      .map((t) => parseInt(t, 10))
      .filter((t) => Number.isInteger(t) && t > 0);
    const unique = [...new Set([anchorTag, ...extraTags])];
    if (unique.length < 2) {
      toast.error('Enter at least one more tag number to combine');
      return;
    }
    setSetSaving(true);
    try {
      const res = await post(`/stock/${anchorTag}/set-link`, { tag_numbers: unique, note: setNote.trim() || null });
      const data = res.data || res;
      toast.success(data?.message || `Combined ${unique.length} tags into one set`);
      setSetModal(null);
      load();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Could not combine tags');
    } finally {
      setSetSaving(false);
    }
  }

  async function unlinkSet(item) {
    const members = (item.set_member_tags || []).filter((t) => t !== item.tag_number);
    const message = members.length >= 2
      ? `Remove tag ${item.tag_number} from the set? Tags ${members.join(', ')} stay combined.`
      : `Break the set? Tags ${(item.set_member_tags || [item.tag_number]).join(', ')} become standalone again.`;
    if (!window.confirm(message)) return;
    setSetBusy((current) => new Set(current).add(item.tag_number));
    try {
      const body = members.length >= 2 ? { tag_number: item.tag_number } : {};
      const res = await post(`/stock/${item.tag_number}/set-unlink`, body);
      const data = res.data || res;
      toast.success(data?.message || 'Set updated');
      load();
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Could not update the set');
    } finally {
      setSetBusy((current) => {
        const next = new Set(current);
        next.delete(item.tag_number);
        return next;
      });
    }
  }

  function openLinkModal(item) {
    setLinkModal({ item });
    setLinkInvoiceNumber('');
    setLinkFirmId(currentFirmId || 'NJ');
    setLinkItemIndex('');
    setLinkReason('');
  }

  async function submitLinkInvoice(e) {
    e.preventDefault();
    if (!linkModal) return;
    const tagNumber = linkModal.item.tag_number;
    if (!linkInvoiceNumber.trim()) {
      toast.error(`Enter the invoice number (e.g. ${canUseIE1 ? 'IE1/0251' : 'NJ/1/INV/0251'})`);
      return;
    }
    setLinkSaving(true);
    try {
      const body = { invoice_number: linkInvoiceNumber.trim() };
      if (linkItemIndex !== '') body.item_index = Number(linkItemIndex);
      if (linkReason.trim()) body.reason = linkReason.trim();
      const res = await post(`/stock/${tagNumber}/link-invoice?firm_id=${encodeURIComponent(linkFirmId)}`, body);
      const data = res.data || res;
      toast.success(data?.message || `Tag ${tagNumber} linked to ${data?.invoice_number || linkInvoiceNumber}`);
      setLinkModal(null);
      load();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Linking failed');
    } finally {
      setLinkSaving(false);
    }
  }

  async function searchLinkInvoices(term, firm) {
    setFindLoading(true);
    setFindError('');
    try {
      const params = new URLSearchParams();
      params.set('firm_id', firm || linkFirmId);
      if (term && term.trim()) params.set('q', term.trim());
      const res = await get(`/stock/link-invoice/invoices?${params.toString()}`);
      const data = res.data || res;
      setFindResults(data.items || []);
    } catch (e) {
      setFindError(e?.response?.data?.detail || 'Could not search bills');
      setFindResults([]);
    } finally {
      setFindLoading(false);
    }
  }

  function openFindDialog() {
    setFindOpen(true);
    setFindQuery('');
    setPreviewNumber(null);
    setFindResults([]);
  }

  function togglePreview(invoiceNumber) {
    setPreviewNumber((prev) => (prev === invoiceNumber ? null : invoiceNumber));
  }

  function applyInvoice(inv) {
    setLinkInvoiceNumber(inv.invoice_number || '');
    // Prefill the line index when exactly one manual (unstock) line matches this stock item
    if (linkModal?.item) {
      const stock = linkModal.item;
      const norm = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace('KT', 'K');
      const stockTokens = new Set(`${stock.category || ''} ${stock.item_name || ''}`.toLowerCase().match(/[a-z0-9]+/g) || []);
      const significant = ['mangalsutra', 'dokiyu', 'ms', 'chain', 'ring', 'tops', 'butti', 'bali', 'necklace', 'pendant', 'kada', 'payal', 'bangle'];
      const matches = [];
      (inv.items || []).forEach((line, idx) => {
        if (!line.is_unstock) return;
        if (norm(line.purity) !== norm(stock.purity)) return;
        const lineTokens = new Set(String(line.description || '').toLowerCase().match(/[a-z0-9]+/g) || []);
        const shared = [...stockTokens].filter((t) => lineTokens.has(t));
        if (shared.some((t) => significant.includes(t)) || shared.length >= 2) matches.push(idx);
      });
      setLinkItemIndex(matches.length === 1 ? String(matches[0]) : '');
    }
    setFindOpen(false);
  }

  // Debounced invoice search while the finder dialog is open
  useEffect(() => {
    if (!findOpen) return undefined;
    const t = setTimeout(() => searchLinkInvoices(findQuery, linkFirmId), 300);
    return () => clearTimeout(t);
  }, [findQuery, findOpen, linkFirmId]);

  const activeFilterCount = [
    productFilter, categoryFilter, subcategoryFilter, sizeFilter, purityFilter, metalFilter, statusFilter,
    locationFilter, batchFilter, storageFilter, tagFilter, supplierFilter, imageFilter, huidFilter, dateFrom, dateTo,
    minNetWeight, maxNetWeight,
  ].filter(Boolean).length;

  function clearFilters() {
    setPage(1);
    setSearch('');
    setProductFilter('');
    setCategoryFilter('');
    setSubcategoryFilter('');
    setSizeFilter('');
    setPurityFilter('');
    setMetalFilter('');
    setStatusFilter('');
    setLocationFilter('');
    setBatchFilter('');
    setStorageFilter('');
    setTagFilter('');
    setSupplierFilter('');
    setImageFilter('');
    setHuidFilter('');
    setDateFrom('');
    setDateTo('');
    setMinNetWeight('');
    setMaxNetWeight('');
  }

  if (accessDenied) {
    return (
      <AppLayout>
        <div className="p-6 text-center text-stone-600 dark:text-stone-300">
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
            <button onClick={() => navigate(-1)} className="p-1.5 rounded-lg hover:bg-stone-100">
              <ChevronLeft size={20} />
            </button>
            <h1 className="font-display text-lg font-semibold flex items-center gap-2">
              <Package size={18} /> Stock Items
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={load} className="p-2 rounded-lg hover:bg-stone-100" title="Refresh">
              <RefreshCw size={16} />
            </button>
            <button
              type="button"
              onClick={() => navigate('/stock/tally')}
              className="grid h-9 w-9 place-items-center rounded-lg border border-[#D9C9A8] dark:border-[#4A3D2A] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B] hover:bg-[#E9D9B4]/40 dark:hover:bg-[#3A2F1D]"
              title="Stock tally (count stock by scanning)"
              aria-label="Open stock tally"
            >
              <ClipboardCheck size={16} />
            </button>
            {canEditStock && (
              <button
                type="button"
                onClick={() => navigate('/stock/hallmark-dispatches')}
                className="grid h-9 w-9 place-items-center rounded-lg border border-[#D9C9A8] dark:border-[#4A3D2A] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B] hover:bg-[#E9D9B4]/40 dark:hover:bg-[#3A2F1D]"
                title="Hallmark dispatch"
                aria-label="Open hallmark dispatch"
              >
                <Send size={16} />
              </button>
            )}
            <button
              onClick={() => navigate('/stock/new')}
              className="flex items-center gap-1 bg-[#B58A3A] text-white text-sm px-3 py-2 rounded-lg hover:bg-[#9C7530]"
            >
              <Plus size={16} /> Add item
            </button>
          </div>
        </div>

        {/* Stats */}
        {stats && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-3">
            <div className="bg-card border rounded-lg p-3">
              <div className="text-xs text-stone-500 dark:text-stone-400">Ready for sale</div>
              <div className="text-xl font-semibold text-[hsl(var(--success))]">{stats.ready_items_in_stock ?? stats.total_items_in_stock ?? '-'}</div>
            </div>
            <div className="bg-card border rounded-lg p-3">
              <div className="text-xs text-stone-500 dark:text-stone-400">Tag work pending</div>
              <div className="text-xl font-semibold text-[#7A591D] dark:text-[#C89B4B]">{stats.tag_pending_items ?? '-'}</div>
            </div>
            <div className="bg-card border rounded-lg p-3">
              <div className="text-xs text-stone-500 dark:text-stone-400">All in-stock records</div>
              <div className="text-xl font-semibold">{stats.total_items_in_stock ?? '-'}</div>
            </div>
            <div className="bg-card border rounded-lg p-3">
              <div className="text-xs text-stone-500 dark:text-stone-400">Showing</div>
              <div className="text-xl font-semibold">{total} matches</div>
            </div>
          </div>
        )}

        {locationStats.length > 0 && (
          <div className="mb-3 flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-stone-500 dark:text-stone-400"><MapPin size={12} /> By location:</span>
            {locationStats
              .filter((l) => l._id)
              .sort((a, b) => (b.count || 0) - (a.count || 0))
              .map((l) => (
                <button
                  key={l._id}
                  type="button"
                  onClick={() => { setPage(1); setLocationFilter(locationFilter === l._id ? '' : l._id); }}
                  className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${locationFilter === l._id ? 'border-[#B58A3A] bg-[#F7EEDB] text-[#5C0E1B] dark:bg-[#3A2F1D] dark:text-[#C89B4B]' : 'border-[#E7DCC6] bg-card text-stone-600 hover:border-[#B58A3A] dark:border-[#3A2F26] dark:text-stone-300'}`}
                  title={`${Number(l.total_weight || 0).toFixed(3)}g gross`}
                >
                  {l._id} · {l.count}
                </button>
              ))}
            {locationStats.filter((l) => !l._id).map((l) => (
              <span key="unassigned" className="rounded-full border border-dashed border-[#E7DCC6] px-2.5 py-1 text-xs text-stone-400 dark:border-[#3A2F26]" title="Items without a location">
                Unassigned · {l.count}
              </span>
            ))}
          </div>
        )}

        {recentBatches.length > 0 && (
          <section className="mb-4 rounded-card border border-[#E7D9BE] bg-[#F7EEDB] p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#4A2F1E]"><Boxes size={16} /> Recent stock batches</div>
              <button type="button" onClick={() => navigate('/stock/new?mode=batch')} className="text-xs font-semibold text-[#7A1A2C] hover:underline">Add mixed items</button>
            </div>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {recentBatches.map((batch) => {
                const id = batch.batch_id || batch.id;
                const count = batch.item_count ?? batch.total_items ?? batch.count ?? batch.items?.length ?? 0;
                return (
                  <button key={id} type="button" onClick={() => navigate(`/stock/batches/${encodeURIComponent(id)}`)} className="min-w-[14rem] rounded-xl border border-[#E7D9BE] bg-card p-3 text-left transition hover:border-[#B58A3A]">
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
        <div className="mb-3 rounded-xl border border-stone-200 bg-stone-50 p-2">
          <div className="flex flex-wrap gap-2">
          <div className="flex items-center gap-1 bg-card border rounded-lg px-2 flex-1 min-w-[180px]">
            <Search size={16} className="text-stone-500 dark:text-stone-400" />
            <input
              value={search}
              onChange={(e) => { setPage(1); setSearch(e.target.value); }}
              placeholder="Search product / category / HUID / tag…"
              className="py-2 text-sm outline-none w-full"
            />
          </div>
          <select value={productFilter} onChange={(e) => { setPage(1); setProductFilter(e.target.value); }} className="bg-card border rounded-lg px-2 py-2 text-sm min-w-[150px]">
            <option value="">All products</option>
            {stockOptions.products.map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
          <select value={categoryFilter} onChange={(e) => { setPage(1); setCategoryFilter(e.target.value); }} className="bg-card border rounded-lg px-2 py-2 text-sm">
            <option value="">All categories</option>
            {stockOptions.categories.map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => { setPage(1); setStatusFilter(e.target.value); }}
            className="bg-card border rounded-lg px-2 py-2 text-sm"
          >
            <option value="">All statuses</option>
            {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
          </select>
          {canPrintStock && tagProfiles.length > 0 && (
            <label className="inline-flex items-center gap-1 bg-card border rounded-lg px-2 py-2 text-sm" title="Which tag roll is loaded in the printer">
              <Printer size={15} className="text-stone-500 dark:text-stone-400" />
              <select value={printProfile} onChange={(e) => setPrintProfile(e.target.value)} className="outline-none bg-transparent text-sm">
                {tagProfiles.map((p) => (
                  <option key={p.profile} value={p.profile}>
                    {p.display_name || p.profile}{p.is_active ? ' (current)' : ''}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button type="button" onClick={() => setShowMoreFilters((value) => !value)} className={`inline-flex items-center gap-1 rounded-lg border px-3 py-2 text-sm ${showMoreFilters || activeFilterCount ? 'border-[#D9C9A8] dark:border-[#4A3D2A] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B]' : 'border-stone-200 bg-white text-stone-600 dark:text-stone-300'}`}>
            <Filter size={15} /> More filters{activeFilterCount ? ` (${activeFilterCount})` : ''}
          </button>
          {activeFilterCount > 0 && <button type="button" onClick={clearFilters} className="inline-flex items-center gap-1 rounded-lg px-2 py-2 text-sm text-destructive hover:bg-[hsl(var(--destructive)/0.08)]" title="Clear all filters"><X size={15} /> Clear</button>}
          </div>
          {showMoreFilters && <div className="mt-2 grid gap-2 border-t border-stone-200 pt-2 sm:grid-cols-2 lg:grid-cols-4">
          <select value={subcategoryFilter} onChange={(e) => { setPage(1); setSubcategoryFilter(e.target.value); }} className="bg-card border rounded-lg px-2 py-2 text-sm"><option value="">All subcategories</option>{stockOptions.subcategories.map((value) => <option key={value} value={value}>{value}</option>)}</select>
          <label className="rounded-lg border border-stone-200 bg-card px-2 py-1.5 text-xs text-stone-500 dark:text-stone-400">Size<input type="text" value={sizeFilter} onChange={(e) => { setPage(1); setSizeFilter(e.target.value); }} placeholder="e.g. 14" className="mt-0.5 w-full text-sm text-stone-700 dark:text-stone-300 outline-none" /></label>
          <select value={purityFilter} onChange={(e) => { setPage(1); setPurityFilter(e.target.value); }} className="bg-card border rounded-lg px-2 py-2 text-sm"><option value="">All purities</option>{stockOptions.purities.map((value) => <option key={value} value={value}>{value}</option>)}</select>
          <select value={metalFilter} onChange={(e) => { setPage(1); setMetalFilter(e.target.value); }} className="bg-card border rounded-lg px-2 py-2 text-sm"><option value="">All metals</option>{stockOptions.metals.map((value) => <option key={value} value={value}>{value}</option>)}</select>
          <select
            value={tagFilter}
            onChange={(e) => { setPage(1); setTagFilter(e.target.value); }}
            className="bg-card border rounded-lg px-2 py-2 text-sm"
          >
            <option value="">All tag stages</option>
            <option value="pending">Needs tag work</option>
            <option value="complete">Attached and tallied</option>
          </select>
          <select value={supplierFilter} onChange={(e) => { setPage(1); setSupplierFilter(e.target.value); }} className="bg-card border rounded-lg px-2 py-2 text-sm"><option value="">All suppliers</option>{stockOptions.suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select>
          <select value={imageFilter} onChange={(e) => { setPage(1); setImageFilter(e.target.value); }} className="bg-card border rounded-lg px-2 py-2 text-sm"><option value="">Any photo state</option><option value="true">With product photo</option><option value="false">Without product photo</option></select>
          <select value={huidFilter} onChange={(e) => { setPage(1); setHuidFilter(e.target.value); }} className="bg-card border rounded-lg px-2 py-2 text-sm"><option value="">Any HUID state</option><option value="true">With HUID</option><option value="false">Without HUID</option></select>
          <select value={locationFilter} onChange={(e) => { setPage(1); setLocationFilter(e.target.value); }} className="bg-card border rounded-lg px-2 py-2 text-sm"><option value="">All locations</option>{(stockOptions.locations.length ? stockOptions.locations : LOCATION_OPTIONS).map((value) => <option key={value} value={value}>{value}</option>)}</select>
          <select value={batchFilter} onChange={(e) => { setPage(1); setBatchFilter(e.target.value); }} className="bg-card border rounded-lg px-2 py-2 text-sm"><option value="">All batches</option>{stockOptions.batches.map((value) => <option key={value} value={value}>{value}</option>)}</select>
          <select value={storageFilter} onChange={(e) => { setPage(1); setStorageFilter(e.target.value); }} className="bg-card border rounded-lg px-2 py-2 text-sm"><option value="">All trays / boxes</option>{stockOptions.storage_locations.map((value) => <option key={value} value={value}>{value}</option>)}</select>
          <label className="flex items-center gap-2 rounded-lg border border-stone-200 bg-card px-2 py-1.5 text-xs text-stone-500 dark:text-stone-400"><Calendar size={14} /><span>From</span><input type="date" value={dateFrom} onChange={(e) => { setPage(1); setDateFrom(e.target.value); }} className="min-w-0 flex-1 text-sm text-stone-700 dark:text-stone-300 outline-none" /></label>
          <label className="flex items-center gap-2 rounded-lg border border-stone-200 bg-card px-2 py-1.5 text-xs text-stone-500 dark:text-stone-400"><Calendar size={14} /><span>To</span><input type="date" value={dateTo} onChange={(e) => { setPage(1); setDateTo(e.target.value); }} className="min-w-0 flex-1 text-sm text-stone-700 dark:text-stone-300 outline-none" /></label>
          <label className="rounded-lg border border-stone-200 bg-card px-2 py-1.5 text-xs text-stone-500 dark:text-stone-400">Min net g<input type="number" min="0" step="0.001" value={minNetWeight} onChange={(e) => { setPage(1); setMinNetWeight(e.target.value); }} className="mt-0.5 w-full text-sm text-stone-700 dark:text-stone-300 outline-none" /></label>
          <label className="rounded-lg border border-stone-200 bg-card px-2 py-1.5 text-xs text-stone-500 dark:text-stone-400">Max net g<input type="number" min="0" step="0.001" value={maxNetWeight} onChange={(e) => { setPage(1); setMaxNetWeight(e.target.value); }} className="mt-0.5 w-full text-sm text-stone-700 dark:text-stone-300 outline-none" /></label>
          </div>}
        </div>

        {/* List */}
        {loading ? (
          <div className="text-center text-stone-500 dark:text-stone-400 py-10">Loading…</div>
        ) : items.length === 0 ? (
          <div className="text-center text-stone-500 dark:text-stone-400 py-10">No items found.</div>
        ) : (
          <div className="space-y-2">
            {items.map((it) => {
              const tagState = tagWorkflowState(it);
              const tagWorkflow = TAG_WORKFLOW[tagState] || TAG_WORKFLOW.product_added;
              const TagIcon = tagWorkflow.Icon;
              return (
              <div key={it.id} className="bg-card border rounded-lg p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-sm font-semibold">#{it.tag_number}</span>
                      <span className="font-medium truncate">{it.item_name}</span>
                      <span className={`text-[11px] px-1.5 py-0.5 rounded ${STATUS_COLORS[it.status] || 'bg-stone-100 text-stone-600 dark:text-stone-300'}`}>
                        {STATUS_LABELS[it.status] || it.status}
                      </span>
                    </div>
                    <div className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                      {it.category} · {it.purity} · net {fmtWeight(it.net_weight_grams)}
                      {Number(it.og_net_weight_grams) > 0 && (
                        <span className="ml-1.5 inline-flex items-center rounded bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] px-1.5 py-0.5 font-semibold text-[#7A591D] dark:text-[#C89B4B]" title="OG weight: actual metal weight without bed/stones (internal only)">
                          OG {fmtWeight(it.og_net_weight_grams)}
                        </span>
                      )}
                      {Number(it.original_net_weight_grams) > 0 && (
                        <span
                          className="ml-1.5 inline-flex items-center gap-1 rounded bg-[#F1ECE3] dark:bg-[#2A231D] px-1.5 py-0.5 font-semibold text-[#5C0E1B] dark:text-[#C89B4B]"
                          title={it.weight_link_reason || 'Approved weight change: the tag now carries the billed weight'}
                        >
                          <Weight size={11} /> was {fmtWeight(it.original_net_weight_grams)}
                        </span>
                      )}
                      {it.huid ? ` · HUID ${it.huid}` : ''}
                      {it.location ? ` · ${it.location}` : ''}
                      {it.shelf ? ` (${it.shelf})` : ''}
                    </div>
                    {(it.supplier_name || it.wastage_percent !== undefined) && (
                      <div className="mt-1 text-[11px] text-[#7A685C]">
                        {it.supplier_name || 'No supplier'} · supplier wastage {Number(it.wastage_percent || 0)}%
                      </div>
                    )}
                    {Number(it.original_net_weight_grams) > 0 && it.weight_link_reason && (
                      <div className="mt-1 text-[11px] text-[#5C0E1B] dark:text-[#C89B4B]">
                        Weight approved: net {fmtWeight(it.original_net_weight_grams)} → {fmtWeight(it.net_weight_grams)} · {it.weight_link_reason}
                      </div>
                    )}
                    {it.set_group_id && (it.set_member_tags || []).length > 0 && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 rounded-md bg-[#F1ECE3] dark:bg-[#2A231D] px-2 py-1 text-[11px] font-semibold text-[#5C4A3F] dark:text-[#CBBBA9]">
                          <Combine size={12} /> Set · {(it.set_member_tags || []).map((t) => `#${t}`).join(' + ')}
                        </span>
                        {it.set_note && <span className="text-[11px] text-[#5C4A3F] dark:text-[#CBBBA9]">{it.set_note}</span>}
                        {canEditStock && !it.invoice_id && it.status !== 'sold' && (
                          <button
                            type="button"
                            onClick={() => unlinkSet(it)}
                            disabled={setBusy.has(it.tag_number)}
                            className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] text-[#5C4A3F] dark:text-[#CBBBA9] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] disabled:opacity-40"
                            title="Remove from set"
                          >
                            <Unlink size={12} /> Unlink
                          </button>
                        )}
                      </div>
                    )}
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[#7A685C]">
                      {it.batch_id && <button type="button" onClick={() => navigate(`/stock/batches/${encodeURIComponent(it.batch_id)}`)} className="inline-flex items-center gap-1 rounded-md bg-[#F7EEDB] px-2 py-1 font-mono text-[#7A5A24] hover:bg-[#EEDDB9]"><Boxes size={12} /> {it.batch_id}</button>}
                      {it.storage_location_name ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-[hsl(var(--success)/0.08)] px-2 py-1 font-semibold text-[hsl(var(--success))]"><MapPin size={12} /> {it.storage_location_name}</span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md bg-stone-100 px-2 py-1 font-semibold text-stone-600 dark:text-stone-300"><MapPin size={12} /> Location not assigned</span>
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
                          className="h-10 w-10 inline-flex items-center justify-center rounded hover:bg-stone-100 disabled:opacity-40"
                          title={it.rfid_epc ? 'Use Edit to reprint this RFID tag' : 'Print RFID tag'}
                          aria-label={it.rfid_epc ? `RFID tag ${it.tag_number} is already encoded` : `Print RFID tag ${it.tag_number}`}
                        >
                          <Printer size={15} />
                        </button>
                      )}
                      {canPrintStock && (
                        <button
                          onClick={() => downloadZpl(it.tag_number)}
                          disabled={zplBusy.has(it.tag_number)}
                          className="h-10 w-10 inline-flex items-center justify-center rounded hover:bg-stone-100 disabled:opacity-40"
                          title="Download barcode label (ZPL for Zebra)"
                          aria-label={`Download barcode label for tag ${it.tag_number}`}
                        >
                          <Barcode size={15} />
                        </button>
                      )}
                      {Array.isArray(it.huids) && it.huids.some(h => h && h.huid) && (
                        <button
                          onClick={() => setBisVerifyTag({ tag_number: it.tag_number, item_name: it.item_name })}
                          className="h-10 w-10 inline-flex items-center justify-center rounded hover:bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))]"
                          title="Verify this tag's HUIDs with BIS"
                          aria-label={`Verify tag ${it.tag_number} HUIDs with BIS`}
                        >
                          <ShieldCheck size={15} />
                        </button>
                      )}
                      {isAdmin && Array.isArray(it.huids) && it.huids.length > 0 && (
                        <button
                          onClick={() => pushHuidsToManager(it.tag_number)}
                          disabled={managerBusy.has(it.tag_number)}
                          className="h-10 w-10 inline-flex items-center justify-center rounded hover:bg-[#E9D9B4]/40 dark:hover:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B] disabled:opacity-40"
                          title="Copy piece HUIDs into HUID Manager (admin)"
                          aria-label={`Send tag ${it.tag_number} HUIDs to HUID Manager`}
                        >
                          <Library size={15} />
                        </button>
                      )}
                      {canEditStock && tagState === 'tag_printed' && (
                        <button onClick={() => navigate(`/stock/${it.tag_number}/edit`)} className="h-10 w-10 inline-flex items-center justify-center rounded hover:bg-[#E9D9B4]/40 dark:hover:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B]" title="Attach and tally tag" aria-label={`Attach and tally tag ${it.tag_number}`}>
                          <ScanLine size={16} />
                        </button>
                      )}
                      {isAdmin && needsNoTagSaleOverride(it) && (
                        <button
                          onClick={() => allowNoTagSale(it.tag_number)}
                          disabled={noTagBusy.has(it.tag_number)}
                          className="h-10 w-10 inline-flex items-center justify-center rounded hover:bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))] disabled:opacity-40"
                          title="Sell in POS without tag (admin)"
                          aria-label={`Allow selling tag ${it.tag_number} in POS without its RFID tag`}
                        >
                          <Tags size={16} />
                        </button>
                      )}
                      {canEditStock && !it.invoice_id && it.status !== 'sold' && (
                        <button
                          onClick={() => openSetModal(it)}
                          className="h-10 w-10 inline-flex items-center justify-center rounded hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9]"
                          title={it.set_group_id ? 'Edit set combination' : 'Combine into set'}
                          aria-label={`${it.set_group_id ? 'Edit set combination for' : 'Combine'} tag ${it.tag_number}`}
                        >
                          <Combine size={16} />
                        </button>
                      )}
                      {canEditStock && (
                        <button onClick={() => navigate(`/stock/${it.tag_number}/edit`)} className="h-10 w-10 inline-flex items-center justify-center rounded hover:bg-stone-100" title="Edit" aria-label={`Edit tag ${it.tag_number}`}>
                          <Pencil size={15} />
                        </button>
                      )}
                      {isAdmin && it.status === 'in_stock' && !it.invoice_id && (
                        <button onClick={() => openLinkModal(it)} className="h-10 w-10 inline-flex items-center justify-center rounded hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9]" title="Link invoice (mark sold)" aria-label={`Link invoice to tag ${it.tag_number}`}>
                          <Link2 size={15} />
                        </button>
                      )}
                      {canDeleteStock && (
                        <button onClick={() => removeItem(it.tag_number)} className="h-10 w-10 inline-flex items-center justify-center rounded hover:bg-stone-100 text-destructive" title="Delete" aria-label={`Delete tag ${it.tag_number}`}>
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
                {/* quick status change */}
                {canChangeStatus && (canMeltStock || it.status !== 'melted') && <div className="mt-2 flex items-center gap-2">
                  <span className="text-[11px] text-stone-500 dark:text-stone-400">Set status:</span>
                  <select
                    value={it.status}
                    onChange={(e) => changeStatus(it.tag_number, e.target.value)}
                    className="text-xs border rounded px-1 py-0.5 bg-stone-50"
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
            <span className="text-sm text-stone-500 dark:text-stone-400">Page {page} / {totalPages}</span>
            <button
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-3 py-1.5 text-sm border rounded-lg disabled:opacity-40"
            >Next</button>
          </div>
        )}
      </div>
      {linkModal && linkModal.item && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 p-0 md:items-center md:p-4" onClick={() => !linkSaving && setLinkModal(null)}>
          <div className="w-full max-w-md rounded-t-2xl bg-card p-4 shadow-card-lg md:rounded-card" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-base font-semibold"><Link2 size={18} className="text-[#5C4A3F] dark:text-[#CBBBA9]" /> Link invoice · tag #{linkModal.item.tag_number}</h2>
              <button type="button" onClick={() => setLinkModal(null)} disabled={linkSaving} className="rounded p-1 hover:bg-stone-100 disabled:opacity-40" aria-label="Close"><X size={18} /></button>
            </div>
            <div className="mb-3 rounded-lg bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] border border-[#D9C9A8] dark:border-[#4A3D2A] p-2.5 text-xs text-[#7A591D] dark:text-[#C89B4B]">
              <div className="font-semibold">{linkModal.item.item_name} · {linkModal.item.purity}{linkModal.item.huid ? ` · HUID ${linkModal.item.huid}` : ''}</div>
              <div className="mt-1">Stock weight: GW {fmtWeight(linkModal.item.gross_weight_grams)} · NW {fmtWeight(linkModal.item.net_weight_grams)}</div>
              <div className="mt-1">After linking, the item becomes <b>Sold</b> and keeps both weights — stock weight and the billed weight from the invoice line item.</div>
            </div>
            <form onSubmit={submitLinkInvoice} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-600 dark:text-stone-300">Firm</label>
                <select value={linkFirmId} onChange={(e) => setLinkFirmId(e.target.value)} className="w-full rounded-lg border border-stone-300 px-2 py-2 text-sm">
                  <option value="NJ">NJ — Navrang Jewellers</option>
                  {canUseIE1 && <option value="IE1">IE1</option>}
                </select>
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-xs font-medium text-stone-600 dark:text-stone-300">Invoice number *</label>
                  <button
                    type="button"
                    onClick={openFindDialog}
                    className="inline-flex items-center gap-1 rounded-md border border-border bg-[#F1ECE3] dark:bg-[#2A231D] px-2 py-0.5 text-[11px] font-semibold text-[#5C4A3F] dark:text-[#CBBBA9] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D]"
                  >
                    <Search size={12} /> Find bills
                  </button>
                </div>
                <input
                  value={linkInvoiceNumber}
                  onChange={(e) => setLinkInvoiceNumber(e.target.value)}
                  placeholder={canUseIE1 ? 'e.g. IE1/0251 — or tap Find bills' : 'e.g. NJ/1/INV/0251 — or tap Find bills'}
                  className="w-full rounded-lg border border-stone-300 px-2 py-2 text-sm font-mono"
                  autoFocus
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-600 dark:text-stone-300">Line item (optional)</label>
                <input
                  type="number"
                  min="0"
                  value={linkItemIndex}
                  onChange={(e) => setLinkItemIndex(e.target.value)}
                  placeholder="Auto-match — enter 0, 1, 2… to force a line"
                  className="w-full rounded-lg border border-stone-300 px-2 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-600 dark:text-stone-300">Reason</label>
                <input
                  value={linkReason}
                  onChange={(e) => setLinkReason(e.target.value)}
                  placeholder="e.g. Gold hook removed, weight changed"
                  maxLength={500}
                  className="w-full rounded-lg border border-stone-300 px-2 py-2 text-sm"
                />
              </div>
              <div className="flex gap-2 pt-1">
                <button type="button" onClick={() => setLinkModal(null)} disabled={linkSaving} className="flex-1 rounded-lg border border-stone-300 py-2 text-sm hover:bg-stone-50 disabled:opacity-40">Cancel</button>
                <button type="submit" disabled={linkSaving || !linkInvoiceNumber.trim()} className="flex-1 rounded-lg bg-[#F1ECE3] dark:bg-[#2A231D] py-2 text-sm font-semibold text-[#1F1612] dark:text-[#F1EAE0] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] disabled:opacity-40">
                  {linkSaving ? 'Linking…' : 'Link & mark sold'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {setModal && setModal.item && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 p-0 md:items-center md:p-4" onClick={() => !setSaving && setSetModal(null)}>
          <div className="w-full max-w-md rounded-t-2xl bg-card p-4 shadow-card-lg md:rounded-card" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-base font-semibold"><Combine size={18} className="text-[#5C4A3F] dark:text-[#CBBBA9]" /> Combine into set · tag #{setModal.item.tag_number}</h2>
              <button type="button" onClick={() => setSetModal(null)} disabled={setSaving} className="rounded p-1 hover:bg-stone-100 disabled:opacity-40" aria-label="Close"><X size={18} /></button>
            </div>
            <div className="mb-3 rounded-lg bg-[#F1ECE3] dark:bg-[#2A231D] border border-border p-2.5 text-xs text-[#5C4A3F] dark:text-[#CBBBA9]">
              <div className="font-semibold">{setModal.item.item_name} · {setModal.item.purity}</div>
              <div className="mt-1">Link these tags as one sellable set (e.g. half set + tops). Each piece still sells separately at its own price. Selling one member removes it from the set.</div>
              {setModal.item.set_group_id && (
                <div className="mt-1">Current set: <b>{(setModal.item.set_member_tags || []).map((t) => `#${t}`).join(' + ')}</b>. Entering new tags re-creates the set with them.</div>
              )}
            </div>
            <form onSubmit={submitSetLink} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-600 dark:text-stone-300">Other tag numbers * <span className="text-stone-500 dark:text-stone-400">(comma or space separated, excluding #{setModal.item.tag_number})</span></label>
                <input
                  value={setTagInput}
                  onChange={(e) => setSetTagInput(e.target.value)}
                  placeholder={`e.g. ${setModal.item.tag_number + 1}, ${setModal.item.tag_number + 2}`}
                  className="w-full rounded-lg border border-stone-300 px-2 py-2 text-sm font-mono"
                  autoFocus
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-600 dark:text-stone-300">Set label (optional)</label>
                <input
                  value={setNote}
                  onChange={(e) => setSetNote(e.target.value)}
                  placeholder="e.g. Half set + tops"
                  maxLength={100}
                  className="w-full rounded-lg border border-stone-300 px-2 py-2 text-sm"
                />
              </div>
              <div className="flex gap-2 pt-1">
                <button type="button" onClick={() => setSetModal(null)} disabled={setSaving} className="flex-1 rounded-lg border border-stone-300 py-2 text-sm hover:bg-stone-50 disabled:opacity-40">Cancel</button>
                <button type="submit" disabled={setSaving || !setTagInput.trim()} className="flex-1 rounded-lg bg-[#F1ECE3] dark:bg-[#2A231D] py-2 text-sm font-semibold text-[#1F1612] dark:text-[#F1EAE0] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] disabled:opacity-40">
                  {setSaving ? 'Combining…' : 'Combine tags'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {findOpen && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 p-0 md:items-center md:p-4" onClick={() => setFindOpen(false)}>
          <div className="flex max-h-[85vh] w-full max-w-lg flex-col rounded-t-2xl bg-card shadow-card-lg md:rounded-card" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-stone-100 p-4">
              <h3 className="text-base font-semibold">Find finalized bill</h3>
              <button type="button" onClick={() => setFindOpen(false)} className="rounded p-1 hover:bg-stone-100" aria-label="Close"><X size={18} /></button>
            </div>
            <div className="border-b border-stone-100 p-3">
              <div className="flex items-center gap-1 rounded-lg border border-stone-300 px-2">
                <Search size={16} className="text-stone-500 dark:text-stone-400" />
                <input
                  value={findQuery}
                  onChange={(e) => setFindQuery(e.target.value)}
                  placeholder="Search bill number or customer name…"
                  className="w-full py-2 text-sm outline-none"
                  autoFocus
                />
              </div>
              <p className="mt-1.5 text-[11px] text-stone-500 dark:text-stone-400">Finalized bills for {linkFirmId === 'IE1' ? 'IE1' : 'NJ'} · newest first</p>
            </div>
            <div className="flex-1 overflow-y-auto p-2">
              {findLoading ? (
                <div className="py-8 text-center text-sm text-stone-500 dark:text-stone-400">Searching…</div>
              ) : findError ? (
                <div className="py-8 text-center text-sm text-destructive">{findError}</div>
              ) : findResults.length === 0 ? (
                <div className="py-8 text-center text-sm text-stone-500 dark:text-stone-400">No finalized bills found.</div>
              ) : (
                <div className="space-y-2">
                  {findResults.map((inv) => (
                    <div key={inv.invoice_number} className="rounded-lg border border-stone-200 p-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-sm font-semibold">{inv.invoice_number}</span>
                            <span className="rounded bg-stone-100 px-1.5 py-0.5 text-[10px] font-semibold text-stone-600 dark:text-stone-300">{inv.firm_id}</span>
                          </div>
                          <div className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">
                            {inv.customer_name || 'Walk-in'} · {fmtDate(inv.created_at)} · ₹{Number(inv.grand_total || 0).toLocaleString('en-IN')} · {inv.item_count} item{inv.item_count === 1 ? '' : 's'}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => togglePreview(inv.invoice_number)}
                            className="rounded-md border border-stone-300 px-2 py-1 text-xs hover:bg-stone-50"
                          >
                            {previewNumber === inv.invoice_number ? 'Hide' : 'Preview'}
                          </button>
                          <button
                            type="button"
                            onClick={() => applyInvoice(inv)}
                            className="rounded-md bg-[#F1ECE3] dark:bg-[#2A231D] px-2 py-1 text-xs font-semibold text-[#1F1612] dark:text-[#F1EAE0] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D]"
                          >
                            Use
                          </button>
                        </div>
                      </div>
                      {previewNumber === inv.invoice_number && (
                        <div className="mt-2 overflow-x-auto rounded-md bg-stone-50 p-2">
                          <table className="w-full text-left text-[11px]">
                            <thead>
                              <tr className="text-stone-500 dark:text-stone-400">
                                <th className="py-1 pr-2 font-medium">Item</th>
                                <th className="py-1 pr-2 font-medium">Purity</th>
                                <th className="py-1 pr-2 font-medium">GW</th>
                                <th className="py-1 pr-2 font-medium">NW</th>
                                <th className="py-1 font-medium">Type</th>
                              </tr>
                            </thead>
                            <tbody>
                              {(inv.items || []).map((line, i) => (
                                <tr key={i} className="border-t border-stone-200">
                                  <td className="py-1 pr-2">{line.description || '-'}{line.qty > 1 ? ` ×${line.qty}` : ''}</td>
                                  <td className="py-1 pr-2">{line.purity || '-'}</td>
                                  <td className="py-1 pr-2">{fmtWeight(line.gross_weight)}</td>
                                  <td className="py-1 pr-2">{fmtWeight(line.net_weight)}</td>
                                  <td className="py-1">
                                    {line.is_unstock
                                      ? <span className="rounded bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] px-1 py-0.5 font-semibold text-[#7A591D] dark:text-[#C89B4B]">Manual</span>
                                      : <span className="text-stone-500 dark:text-stone-400">Stock</span>}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {imagePreview && (
        <StockImageViewer
          images={imagePreview.imageEntries}
          title={imagePreview.item.item_name || 'Jewellery photos'}
          subtitle={`Tag #${imagePreview.item.tag_number}${imagePreview.item.huid ? ` · HUID ${imagePreview.item.huid}` : ''}`}
          onClose={() => setImagePreview(null)}
          footer={(
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {imagePreview.item.category && <span>{imagePreview.item.category}</span>}
              {imagePreview.item.purity && <span>{imagePreview.item.purity}</span>}
              {imagePreview.item.net_weight_grams !== undefined && <span>Net {fmtWeight(imagePreview.item.net_weight_grams)}</span>}
              {imagePreview.item.location && <span>{imagePreview.item.location}</span>}
            </div>
          )}
        />
      )}

      {bisVerifyTag && (
        <StockBisVerifyModal
          tagNumber={bisVerifyTag.tag_number}
          itemName={bisVerifyTag.item_name}
          onClose={() => setBisVerifyTag(null)}
        />
      )}
    </AppLayout>
  );
}
