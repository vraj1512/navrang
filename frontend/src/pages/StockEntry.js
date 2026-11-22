import React, { useCallback, useState, useEffect, useMemo, useRef } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, Calculator, CheckCircle2, ChevronLeft, ChevronRight, Gem, History, MapPin, PackageCheck, Plus, Printer, ScanLine, Tag, Tags, X } from 'lucide-react';
import { get, getApiErrorMessage, post, patch } from '../utils/api';
import { compute21KRate } from '../utils/goldRates';
import { toast } from 'sonner';
import AppLayout from '../components/AppLayout';
import StockBatchEntry from '../features/stock/StockBatchEntry';
import StockImageField from '../features/stock/StockImageField';
import PiecesHuidSection from '../features/stock/PiecesHuidSection';
import HallmarkStatusSection from '../features/stock/HallmarkStatusSection';
import SilverCodeCalculator from '../components/SilverCodeCalculator';
import { useAuth } from '../contexts/AuthContext';
import {
  DEFAULT_SILVER_SELLING_PERCENT, PURITY_PRESETS, calculateOldStockChargeAllocation, cleanHuidsForPayload,
  hasCanonicalPurityPreset, huidManagerEntryIds, huidPurityForStockTouch, inferPhysicalPieceCount, isSilverRow,
  normalizePurityPreset, prepareImportedHuidSlots, supplierTagFieldsFromUrls, supplierTagUrlsFromItem, supplierWastageFor, syncHuidSlots, validateStockRow,
  isCopperCoreRow, copperCoreWeight, purityPatchFromBisTouch,
} from '../features/stock/stockBatchUtils';
import { ADDON_TYPES, COMMON_ADDONS, HALLMARK_RATE_PER_PIECE, MORE_ADDON_TYPES, addonsTotal, makeAddon, recalcAddon, rollUpAddonCharges } from '../features/stock/posAddons';
import useHuidCategories from '../features/stock/useHuidCategories';
import useAutoDraft from '../hooks/useAutoDraft';

const STATUS_OPTIONS = [
  'pending_hallmark', 'sent_for_hallmarking', 'in_stock', 'reserved',
  'on_approval', 'sold', 'returned', 'damaged', 'melted',
];
const LOCATION_OPTIONS = ['showroom', 'vault', 'karigar', 'other'];

// Net weight = gross - less - packaging - melting_ghat (mirrors backend auto-calc).
function computeNet(f) {
  const n = (x) => Number(x) || 0;
  const net = n(f.gross_weight_grams) - n(f.less_weight_grams) - n(f.packaging_weight_grams) - n(f.melting_ghat_grams) - copperCoreWeight(f);
  return net > 0 ? Number(net.toFixed(3)) : 0;
}

const BLANK = {
  item_name: '', category: '', subcategory: '', metal: 'Gold', purity: '22K', touch: '916', melting: '',
  gross_weight_grams: '', less_weight_grams: '', packaging_weight_grams: '', melting_ghat_grams: '',
  use_og_weight: false, og_net_weight_grams: '',
  making_code: '', making_charges: '', diamond_charges: '', rhodium_charges: '',
  making_charge_type: '/g', making_charge_rate: '', wastage_percent: '', wastage_auto_filled: false,
  hallmark_charges: '', other_charges: '', other_charges_desc: '',
  huid: '', huids: [], piece_count: 1, hallmark_state: 'stamped_no_huid', has_bis_hallmark: false, size: '',
  status: 'pending_hallmark', location: 'showroom', shelf: '',
  supplier_id: '', supplier_name: '', supplier_purity: '92', supplier_batch: '', po_number: '', notes: '',
  image_urls: [], image_rotations: [], supplier_tag_image_url: '', supplier_tag_image_urls: [], supplier_tag_image_rotations: [], addons: [],
};

const Field = ({ label, children, className = '' }) => (
  <label className={`block ${className}`}>
    <span className="text-xs text-stone-500 dark:text-stone-400">{label}</span>
    {children}
  </label>
);
const inputCls = 'mt-1 h-11 w-full rounded-xl border border-[#E7D9BE] bg-[#FFFDF8] px-3 text-sm text-[#1F1612] outline-none transition focus:border-[#B58A3A] focus:ring-2 focus:ring-[#B58A3A]/15';

function normalizeAddonsForForm(item = {}) {
  if (Array.isArray(item.addons) && item.addons.length) {
    return item.addons.filter((addon, index, addons) => (
      addon.addon_type !== 'Hallmark' || addons.findIndex((entry) => entry.addon_type === 'Hallmark') === index
    )).map((addon) => ({
      addon_type: addon.addon_type || 'Other',
      label: addon.label || addon.addon_type || 'Other',
      quantity: addon.addon_type === 'Hallmark' ? Math.max(1, Number(item.piece_count) || 1) : (Number.parseInt(addon.quantity, 10) || 1),
      weight: Number(addon.weight) || 0,
      rate: addon.addon_type === 'Hallmark' ? HALLMARK_RATE_PER_PIECE : (Number(addon.rate) || 0),
      amount: addon.addon_type === 'Hallmark' ? Math.max(1, Number(item.piece_count) || 1) * HALLMARK_RATE_PER_PIECE : (Number(addon.amount) || 0),
    }));
  }

  // Older records only have summary amounts. Keep them visible and safe when edited.
  return [
    ['Diamond', 'Diamond', item.diamond_charges],
    ['Rhodium', 'Rhodium', item.rhodium_charges],
    ['Hallmark', 'Hallmark', item.hallmark_charges],
    ['Other', item.other_charges_desc || 'Other charges', item.other_charges],
  ].filter(([, , amount]) => Number(amount) > 0).map(([addon_type, label, amount]) => ({
    addon_type,
    label,
    quantity: addon_type === 'Hallmark' ? Math.max(1, Number(item.piece_count) || 1) : 1,
    weight: 0,
    rate: addon_type === 'Hallmark' ? HALLMARK_RATE_PER_PIECE : (Number(amount) || 0),
    amount: addon_type === 'Hallmark' ? Math.max(1, Number(item.piece_count) || 1) * HALLMARK_RATE_PER_PIECE : (Number(amount) || 0),
  }));
}

function ExtraCharges({ addons, lockAllocation, onAddAddon, onUpdateAddon, onRemoveAddon, onCalculateDiamond }) {
  const [moreOpen, setMoreOpen] = useState(false);
  const total = addonsTotal(addons);

  return (
    <section className="mt-5 border-t border-[#EFE5D2] pt-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="text-xs font-semibold text-stone-500 dark:text-stone-400">EXTRA CHARGES</div>
          <p className="mt-1 text-xs text-[#7A685C]">Add every stone, hallmark, plating or special labour charge that belongs to this piece.</p>
        </div>
        {total > 0 && <span className="font-mono text-sm font-semibold text-[#5C0E1B]">Total: ₹{total.toLocaleString('en-IN')}</span>}
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {COMMON_ADDONS.map((type) => (
          <button
            key={type}
            type="button"
            onClick={() => onAddAddon(type)}
            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[#E7D9BE] bg-[#FFFDF8] px-3 text-sm font-semibold text-[#5C0E1B] transition hover:border-[#B58A3A] hover:bg-[#B58A3A]/10"
          >
            <Plus size={15} strokeWidth={2.4} /> {type}
          </button>
        ))}
        <div className="relative">
          <button
            type="button"
            onClick={() => setMoreOpen((open) => !open)}
            aria-expanded={moreOpen}
            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[#E7D9BE] bg-[#FFFDF8] px-3 text-sm font-semibold text-[#4A392F] transition hover:border-[#B58A3A] hover:bg-[#B58A3A]/10"
          >
            More <ChevronRight size={15} strokeWidth={2.4} className={moreOpen ? 'rotate-90 transition-transform' : 'transition-transform'} />
          </button>
          {moreOpen && (
            <div className="absolute left-0 z-20 mt-1.5 w-48 overflow-hidden rounded-xl border border-[#E7D9BE] bg-[#FFFDF8] py-1 shadow-[0_18px_45px_-25px_rgba(74,10,21,.4)]">
              {MORE_ADDON_TYPES.map(({ type }) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => { onAddAddon(type); setMoreOpen(false); }}
                  className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm text-[#1F1612] transition hover:bg-[#B58A3A]/10"
                >
                  <Plus size={14} strokeWidth={2.2} className="text-[#B58A3A]" /> {type}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {addons.length > 0 && (
        <div className="mt-3 space-y-2">
          {addons.map((addon, index) => {
            const allocationLocked = lockAllocation && ['Diamond', 'Rhodium'].includes(addon.addon_type);
            const meta = ADDON_TYPES.find(({ type }) => type === addon.addon_type) || ADDON_TYPES[ADDON_TYPES.length - 1];
            return (
              <div key={`${addon.addon_type}-${index}`} className="flex flex-wrap items-end gap-2 rounded-xl border border-[#E7D9BE] bg-[#FFFDF8]/70 p-2.5">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-[#B58A3A]/12 text-[#B58A3A]" aria-hidden="true"><Gem size={17} /></span>
                <Field label="Charge" className="min-w-[10rem] flex-1">
                  <input className={inputCls} value={addon.label ?? addon.addon_type} onChange={(event) => onUpdateAddon(index, 'label', event.target.value)} />
                </Field>
                {meta.hasQty && <Field label="Qty" className="w-16"><input type="number" min="1" disabled={addon.addon_type === 'Hallmark' || allocationLocked} className={inputCls + ' px-2 font-mono disabled:bg-stone-100 disabled:text-stone-500 dark:disabled:text-stone-400'} value={addon.quantity} onChange={(event) => onUpdateAddon(index, 'quantity', event.target.value)} /></Field>}
                {meta.hasWeight && <Field label="Wt (g)" className="w-20"><input type="number" step="0.001" disabled={allocationLocked} className={inputCls + ' px-2 font-mono disabled:bg-stone-100 disabled:text-stone-500 dark:disabled:text-stone-400'} value={addon.weight} onChange={(event) => onUpdateAddon(index, 'weight', event.target.value)} /></Field>}
                {(meta.hasQty || meta.hasWeight) && <Field label="Rate" className="w-24"><input type="number" step="0.01" disabled={addon.addon_type === 'Hallmark' || allocationLocked} className={inputCls + ' px-2 font-mono disabled:bg-stone-100 disabled:text-stone-500 dark:disabled:text-stone-400'} value={addon.rate} onChange={(event) => onUpdateAddon(index, 'rate', event.target.value)} /></Field>}
                <Field label="Amount (₹)" className="w-28"><input type="number" step="0.01" disabled={addon.addon_type === 'Hallmark'} className={inputCls + ' px-2 font-mono font-semibold disabled:bg-stone-100 disabled:text-stone-500 dark:disabled:text-stone-400'} value={addon.amount} onChange={(event) => onUpdateAddon(index, 'amount', event.target.value)} /></Field>
                {addon.addon_type === 'Diamond' && <button type="button" onClick={onCalculateDiamond} className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-[#B58A3A] px-3 text-xs font-semibold text-[#5C0E1B] transition hover:bg-[#B58A3A]/10" title={`Split value 70% Diamond and 30% Rhodium; add Hallmark at ₹${HALLMARK_RATE_PER_PIECE} per piece`}><Calculator size={15} /> Calculate</button>}
                <button type="button" onClick={() => onRemoveAddon(index)} aria-label={`Remove ${addon.label || addon.addon_type} charge`} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-[#9A8674] transition hover:bg-[#9B2C3D]/10 hover:text-[#9B2C3D]"><X size={17} strokeWidth={2.2} /></button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

const WORKFLOW_COPY = {
  product_added: { label: 'Product added', detail: 'Tag not printed yet', tone: 'text-[#7A591D] dark:text-[#C89B4B] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] border-[#D9C9A8] dark:border-[#4A3D2A]' },
  print_queued: { label: 'Print queued', detail: 'Waiting for the tag printer', tone: 'text-[#5C4A3F] dark:text-[#CBBBA9] bg-[#F1ECE3] dark:bg-[#2A231D] border-border' },
  printing: { label: 'Printing tag', detail: 'Printer is writing the RFID chip', tone: 'text-[#5C4A3F] dark:text-[#CBBBA9] bg-[#F1ECE3] dark:bg-[#2A231D] border-border' },
  tag_printed: { label: 'Tag printed', detail: 'Attach it to the product, then scan it', tone: 'text-[#7A591D] dark:text-[#C89B4B] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] border-[#D9C9A8] dark:border-[#4A3D2A]' },
  allow_no_tag_sale: { label: 'Selling without tag (admin allowed)', detail: 'Admin allowed POS sales while the tag is pending. Attach the tag when you find it.', tone: 'text-[hsl(var(--success))] bg-[hsl(var(--success)/0.08)] border-[hsl(var(--success)/0.3)]' },
  print_failed: { label: 'Print failed', detail: 'Product is saved. Print the tag again.', tone: 'text-destructive bg-[hsl(var(--destructive)/0.08)] border-[hsl(var(--destructive)/0.3)]' },
  print_unknown: { label: 'Print uncertain', detail: 'Inspect the printer before reprinting', tone: 'text-destructive bg-[hsl(var(--destructive)/0.08)] border-[hsl(var(--destructive)/0.3)]' },
  attached_tallied: { label: 'Tag attached and tallied', detail: 'Product and RFID chip are linked', tone: 'text-[hsl(var(--success))] bg-[hsl(var(--success)/0.08)] border-[hsl(var(--success)/0.3)]' },
};

function workflowState(item) {
  if (item.tag_workflow_state) return item.tag_workflow_state;
  if (item.rfid_epc && item.rfid_tid) return 'attached_tallied';
  return 'product_added';
}

export default function StockEntry() {
  const { tagNumber } = useParams();
  const location = useLocation();
  const mode = new URLSearchParams(location.search).get('mode');
  if (!tagNumber && mode === 'batch') return <StockBatchEntry />;
  return <SingleStockEntry tagNumber={tagNumber} />;
}

function SingleStockEntry({ tagNumber }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, hasModuleAccess } = useAuth();
  const isAdmin = user?.role === 'admin';
  const canMeltStock = isAdmin || hasModuleAccess('stock.melt');
  const routeMunimRef = useMemo(
    () => new URLSearchParams(location.search).get('munim_ref'),
    [location.search],
  );
  const initialMunimPrefill = location.state?.munimPrefill || null;
  const [munimRef] = useState(() => location.state?.munimRef || routeMunimRef || null);
  const isEdit = Boolean(tagNumber);
  const isMunimImport = Boolean(!isEdit && munimRef);
  const imagesRequired = !isAdmin && !isMunimImport;

  const [f, setF] = useState(BLANK);
  const [purityImportIssue, setPurityImportIssue] = useState('');
  const [loading, setLoading] = useState(isEdit || isMunimImport);
  const [saving, setSaving] = useState(false);
  const [nextTag, setNextTag] = useState(null);
  const [printing, setPrinting] = useState(false);
  const [scannedEpc, setScannedEpc] = useState('');
  const [scannedTid, setScannedTid] = useState('');
  const [existingRfidTag, setExistingRfidTag] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState('');
  const [suppliers, setSuppliers] = useState([]);
  const [goldRates, setGoldRates] = useState(null);
  const { categories: huidCategories, loading: huidCategoriesLoading, error: huidCategoriesError, rememberCategories } = useHuidCategories();
  const createKeyRef = useRef(crypto.randomUUID());

  const set = (k) => (e) => {
    let v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    if (['item_name', 'category'].includes(k)) v = v.toUpperCase();
    setF((prev) => {
      if (k === 'metal') {
        const next = {
          ...BLANK,
          metal: v,
          item_name: prev.item_name,
          category: prev.category,
          subcategory: prev.subcategory,
          size: prev.size,
          gross_weight_grams: prev.gross_weight_grams,
          less_weight_grams: prev.less_weight_grams,
          packaging_weight_grams: prev.packaging_weight_grams,
          melting_ghat_grams: prev.melting_ghat_grams,
          use_og_weight: prev.use_og_weight || Number(prev.og_net_weight_grams) > 0,
          og_net_weight_grams: prev.og_net_weight_grams,
          image_urls: prev.image_urls,
          image_rotations: prev.image_rotations,
          supplier_tag_image_url: prev.supplier_tag_image_url,
          supplier_tag_image_urls: prev.supplier_tag_image_urls,
          supplier_tag_image_rotations: prev.supplier_tag_image_rotations,
          notes: prev.notes,
        };
        if (isSilverRow(next)) {
          next.purity = DEFAULT_SILVER_SELLING_PERCENT;
          next.touch = DEFAULT_SILVER_SELLING_PERCENT;
          next.supplier_purity = '';
          next.huids = [];
          next.hallmark_state = 'not_hallmarked';
          next.has_bis_hallmark = false;
          next.status = 'in_stock';
          next.making_charges = '0';
          next.making_charge_rate = '0';
          next.making_charge_type = 'Fixed';
        }
        next.piece_count = inferPhysicalPieceCount(next);
        return next;
      }
      const next = {
        ...prev,
        [k]: v,
        ...(k === 'wastage_percent' ? { wastage_auto_filled: false } : {}),
      };
      if (['item_name', 'category'].includes(k)) {
        next.piece_count = inferPhysicalPieceCount(next);
      }
      if (['item_name', 'category', 'gross_weight_grams'].includes(k) && !isSilverRow(next)) {
        next.huids = syncHuidSlots(next.huids, next.piece_count, {
          grossWeightGrams: next.gross_weight_grams,
          category: next.category,
        });
      }
      return next;
    });
  };

  const changeMetal = (value) => set('metal')({ target: { value } });

  const setPieceCount = (piece_count) => setF((current) => ({
    ...current,
    piece_count,
    huids: isSilverRow(current) ? [] : syncHuidSlots(current.huids, piece_count, {
      grossWeightGrams: current.gross_weight_grams,
      category: current.category,
    }),
  }));

  async function applyCategoryDefaults() {
    const metal = f.metal || 'Gold';
    const category = String(f.category || '').trim();
    if (!category) return;
    try {
      const res = await get('/stock/category-defaults', { params: { metal, category } });
      const def = res?.data?.default || res?.default || null;
      if (!def) return;
      setF((current) => {
        if (String(current.category || '').trim() !== category || (current.metal || 'Gold') !== metal) return current;
        const next = { ...current };
        if (def.melting_ghat_grams != null && !String(next.melting_ghat_grams || '').trim()) {
          next.melting_ghat_grams = def.melting_ghat_grams;
        }
        if (def.wastage_percent != null && !String(next.wastage_percent || '').trim()) {
          next.wastage_percent = def.wastage_percent;
          next.wastage_auto_filled = false;
        }
        if (isSilverRow(next) && def.purity != null && def.purity !== '') {
          next.purity = def.purity;
          next.touch = def.purity;
        }
        return next;
      });
    } catch { /* no default or network issue — keep current values */ }
  }

  function applyPrefill(prefill) {
    const pieceCount = inferPhysicalPieceCount(prefill);
    const silver = isSilverRow(prefill);
    const purityPreset = silver ? null : normalizePurityPreset(prefill);
    const importedAddons = normalizeAddonsForForm(prefill);
    const importedCopperWeight = copperCoreWeight({ addons: importedAddons });
    setPurityImportIssue(silver || purityPreset ? '' : (
      prefill?.purity_import_issue
      || 'This old purity is not available in POS. Choose the correct POS purity before saving.'
    ));
    setF({
      ...BLANK,
      ...prefill,
      metal: silver ? 'Silver' : (prefill?.metal || 'Gold'),
      addons: importedAddons.map((addon) => (
        isCopperCoreRow({ addons: [addon] }) ? { ...addon, weight: 0 } : addon
      )),
      less_weight_grams: Number(prefill?.less_weight_grams || 0) + importedCopperWeight || '',
      batch_id: undefined,
      supplier_id: '',
      supplier_name: '',
      image_urls: [],
      supplier_tag_image_url: '',
      supplier_tag_image_urls: [],
      supplier_tag_image_rotations: [],
      making_charge_type: prefill?.making_charge_type || 'Fixed',
      making_charge_rate: prefill?.making_charge_rate ?? prefill?.making_charges ?? '',
      supplier_purity: silver ? '' : (purityPreset?.supplierPurity || ''),
      purity: silver ? (prefill?.purity || DEFAULT_SILVER_SELLING_PERCENT) : (purityPreset?.purity || ''),
      touch: silver ? (prefill?.touch || DEFAULT_SILVER_SELLING_PERCENT) : (purityPreset?.touch || ''),
      hallmark_state: silver ? 'not_hallmarked' : prefill?.hallmark_state,
      has_bis_hallmark: silver ? false : !!prefill?.has_bis_hallmark,
      status: silver ? 'in_stock' : prefill?.status,
      piece_count: pieceCount,
      huids: silver ? [] : (isMunimImport ? prepareImportedHuidSlots : syncHuidSlots)(prefill?.huids, pieceCount, {
        grossWeightGrams: prefill?.gross_weight_grams,
        category: prefill?.category,
      }),
    });
  }

  const draftPageKey = useMemo(
    () => `stock_import_review_${encodeURIComponent(munimRef || 'new')}`,
    [munimRef],
  );
  const restoreDraft = useCallback((draft) => {
    if (draft?.form) {
      const pieceCount = inferPhysicalPieceCount(draft.form);
      setF({
        ...draft.form,
        piece_count: pieceCount,
        huids: syncHuidSlots(draft.form.huids, pieceCount, { grossWeightGrams: draft.form.gross_weight_grams, category: draft.form.category }),
        addons: normalizeAddonsForForm({ ...draft.form, piece_count: pieceCount }),
      });
    }
    if (draft?.createKey) createKeyRef.current = draft.createKey;
    setLoading(false);
    if (draft?.purityImportIssue !== undefined) setPurityImportIssue(draft.purityImportIssue);
  }, []);
  const { clearDraft, saveDraft, restoreStatus } = useAutoDraft(
    draftPageKey,
    user?.id,
    { form: f, purityImportIssue, createKey: createKeyRef.current },
    restoreDraft,
    {
      enabled: isMunimImport && Boolean(user?.id),
      ttlHours: 24 * 7,
      intervalMs: 5000,
      restoreMode: 'auto',
      saveOnChange: true,
      changeDelayMs: 350,
    },
  );

  useEffect(() => {
    if (isEdit) {
      get(`/stock/${tagNumber}`)
        .then((res) => {
          const item = res.data || res;
          const pieceCount = Math.max(1, Number(item.piece_count) || 1);
          setF({
            ...BLANK,
            ...item,
            addons: normalizeAddonsForForm(item),
            piece_count: pieceCount,
            use_og_weight: Number(item.og_net_weight_grams) > 0,
            og_net_weight_grams: item.og_net_weight_grams ?? '',
            huids: syncHuidSlots(item.huids, pieceCount, {
              grossWeightGrams: item.gross_weight_grams,
              category: item.category,
            }),
          });
        })
        .catch(() => toast.error('Could not load item'))
        .finally(() => setLoading(false));
      return undefined;
    }

    if (initialMunimPrefill) {
      if (restoreStatus === 'restored' || !['empty', 'expired', 'error', 'discarded'].includes(restoreStatus)) return undefined;
      applyPrefill(initialMunimPrefill);
      setLoading(false);
      return undefined;
    }

    if (munimRef) {
      if (restoreStatus === 'restored' || !['empty', 'expired', 'error', 'discarded'].includes(restoreStatus)) return undefined;
      let active = true;
      get(`/stock-import/${encodeURIComponent(munimRef)}`)
        .then((res) => {
          if (!active) return;
          const data = res.data || res;
          if (data.import_status !== 'pending') {
            toast.error('This old-stock product is no longer pending import');
            navigate('/stock/import', { replace: true });
            return;
          }
          applyPrefill(data.prefill || data);
        })
        .catch((error) => {
          toast.error(getApiErrorMessage(error, 'Could not load old-stock product'));
          navigate('/stock/import', { replace: true });
        })
        .finally(() => { if (active) setLoading(false); });
      return () => { active = false; };
    }

    get('/stock/tag/next')
      .then((res) => setNextTag((res.data || res).tag_number))
      .catch(() => {})
      .finally(() => setLoading(false));
    return undefined;
  }, [isEdit, tagNumber, initialMunimPrefill, munimRef, navigate, restoreStatus]);

  useEffect(() => {
    get('/gold-rates/today')
      .then((res) => setGoldRates(res.data || res))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const pieceCount = Math.max(1, Number(f.piece_count) || 1);
    setF((current) => {
      const hallmark = (current.addons || []).find((addon) => addon.addon_type === 'Hallmark');
      if (!hallmark || (hallmark.quantity === pieceCount && hallmark.rate === HALLMARK_RATE_PER_PIECE && hallmark.amount === pieceCount * HALLMARK_RATE_PER_PIECE)) return current;
      return {
        ...current,
        addons: current.addons.map((addon) => addon.addon_type === 'Hallmark'
          ? { ...addon, quantity: pieceCount, rate: HALLMARK_RATE_PER_PIECE, amount: pieceCount * HALLMARK_RATE_PER_PIECE }
          : addon),
      };
    });
  }, [f.piece_count]);

  useEffect(() => {
    get('/suppliers?page=1&page_size=100')
      .then((res) => {
        const data = res.data || res;
        setSuppliers(data.items || (Array.isArray(data) ? data : []));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!isEdit || !['print_queued', 'printing'].includes(f.tag_workflow_state)) return undefined;
    const timer = window.setInterval(() => {
      get(`/stock/${tagNumber}`)
        .then((res) => {
          const item = res.data || res;
          setF((current) => ({
            ...current,
            tag_workflow_required: item.tag_workflow_required,
            tag_workflow_state: item.tag_workflow_state,
            tag_print_job_id: item.tag_print_job_id,
            tag_printed_at: item.tag_printed_at,
            tag_verified_at: item.tag_verified_at,
            rfid_epc: item.rfid_epc,
            rfid_tid: item.rfid_tid,
            rfid_encoded_at: item.rfid_encoded_at,
          }));
        })
        .catch(() => {});
    }, 2000);
    return () => window.clearInterval(timer);
  }, [isEdit, tagNumber, f.tag_workflow_state]);

  // numeric fields converted to numbers; empty → omit/0
  function buildPayload() {
    const numKeys = [
      'gross_weight_grams', 'less_weight_grams', 'packaging_weight_grams', 'melting_ghat_grams',
      'net_weight_grams', 'making_charges', 'making_charge_rate', 'wastage_percent',
    ];
    const pieceCount = Math.max(1, Number(f.piece_count) || 1);
    const addons = (f.addons || []).map((addon) => {
      const addonType = addon.addon_type || 'Other';
      const quantity = addonType === 'Hallmark' ? pieceCount : (Number.parseInt(addon.quantity, 10) || 0);
      return {
        addon_type: addonType,
        label: (addon.label || addonType).trim(),
        quantity,
        weight: Number(addon.weight) || 0,
        rate: addonType === 'Hallmark' ? HALLMARK_RATE_PER_PIECE : (Number(addon.rate) || 0),
        amount: addonType === 'Hallmark' ? quantity * HALLMARK_RATE_PER_PIECE : (Number(addon.amount) || 0),
      };
    });
    const normalizedForWeight = { ...f, addons };
    const p = { ...f, ...rollUpAddonCharges(addons), addons, net_weight_grams: computeNet(normalizedForWeight) };
    // OG weight is informational only: send it when toggled on and filled, otherwise clear it.
    p.og_net_weight_grams = f.use_og_weight && String(f.og_net_weight_grams ?? '').trim() !== ''
      ? Number(f.og_net_weight_grams)
      : null;
    delete p.use_og_weight;
    delete p.rfid_epc;
    delete p.rfid_tid;
    delete p.rfid_encoded_at;
    delete p.storage_location_name;
    delete p.wastage_auto_filled;
    p.piece_count = pieceCount;
    if (isSilverRow(f)) {
      p.huids = [];
      p.huid_manager_entry_ids = [];
      p.hallmark_state = 'not_hallmarked';
      p.has_bis_hallmark = false;
      p.status = 'in_stock';
      p.supplier_purity = null;
      p.melting = Number(f.melting) || 0;
    } else {
      p.huids = isCopperCoreRow(f) ? [] : cleanHuidsForPayload(f.huids, f.category);
      // Keep Manager record IDs separate from the public HUID slot payload so the
      // backend can atomically consume exactly the entries selected for this item.
      p.huid_manager_entry_ids = isCopperCoreRow(f) ? [] : huidManagerEntryIds(f.huids);
      if (isCopperCoreRow(f)) {
        p.hallmark_state = 'stamped_no_huid';
        p.has_bis_hallmark = false;
      }
      if (p.huids.some((slot) => slot.huid)) {
        p.hallmark_state = 'huid_done';
        p.has_bis_hallmark = true;
      } else if (p.hallmark_state === 'stamped_no_huid' || p.hallmark_state === 'huid_done') {
        p.hallmark_state = 'stamped_no_huid';
        p.has_bis_hallmark = Boolean(f.has_bis_hallmark);
      } else {
        p.has_bis_hallmark = false;
      }
      p.supplier_purity = p.supplier_purity === '' || p.supplier_purity === null
        ? null
        : Number(p.supplier_purity);
      p.melting = null;
    }
    p.batch_id = null;
    Object.assign(p, supplierTagFieldsFromUrls(supplierTagUrlsFromItem(f)));
    p.supplier_tag_image_rotations = (f.supplier_tag_image_rotations || []).slice(0, supplierTagUrlsFromItem(f).length);
    if (!isEdit && existingRfidTag) p.tag_print_intent = 'existing_tag';
    if (isMunimImport) p.migration_source = { type: 'munim_import', munim_ref: munimRef };
    numKeys.forEach((k) => { p[k] = Number(p[k]) || 0; });
    const makingRate = Number(p.making_charge_rate || p.making_charges) || 0;
    p.making_charge_rate = makingRate;
    p.making_charges = makingRate;
    return p;
  }

  function addAddon(type) {
    setF((current) => {
      if (type === 'Hallmark' && (current.addons || []).some((addon) => addon.addon_type === 'Hallmark')) return current;
      const addons = [...(current.addons || []), makeAddon(type, current.piece_count)];
      return {
        ...current,
        addons,
        ...(isCopperCoreRow({ addons }) ? { huids: [], huid: '', hallmark_state: 'stamped_no_huid', has_bis_hallmark: false } : {}),
      };
    });
  }

  function updateAddon(index, field, value) {
    setF((current) => {
      const addons = (current.addons || []).map((addon, addonIndex) => (
        addonIndex === index ? recalcAddon(addon, field, value) : addon
      ));
      const copperCore = isCopperCoreRow({ addons });
      return {
        ...current,
        addons,
        ...(copperCore ? { huids: [], huid: '', hallmark_state: 'stamped_no_huid', has_bis_hallmark: false } : {}),
      };
    });
  }

  function removeAddon(index) {
    setF((current) => ({ ...current, addons: (current.addons || []).filter((_, addonIndex) => addonIndex !== index) }));
  }

  function calculateDiamondAllocation() {
    const weight = Number(f.less_weight_grams) || 0;
    const purityKey = String(f.purity || '22K').toLowerCase().replace(/[^0-9]/g, '');
    const rate = purityKey === '21'
      ? compute21KRate(goldRates?.rate_24k)
      : Number(goldRates?.[`rate_${purityKey}k`]) || Number(goldRates?.rate_22k) || 0;
    if (!(weight > 0) || !(rate > 0)) {
      toast.error('Enter less weight and make sure today’s gold rate is available');
      return;
    }
    const allocation = calculateOldStockChargeAllocation(weight, rate, f.piece_count);
    const { metalValue, pieceCount } = allocation;
    const amounts = { Diamond: allocation.Diamond, Rhodium: allocation.Rhodium, Hallmark: allocation.Hallmark };
    setF((current) => {
      const next = [...(current.addons || [])];
      Object.entries(amounts).forEach(([type, amount]) => {
        const index = next.findIndex((addon) => addon.addon_type === type);
        const patch = { addon_type: type, label: type, quantity: type === 'Hallmark' ? pieceCount : 1, weight: type === 'Diamond' ? weight : 0, rate: type === 'Hallmark' ? HALLMARK_RATE_PER_PIECE : (type === 'Diamond' ? amount / weight : amount), amount };
        if (index >= 0) next[index] = { ...next[index], ...patch };
        else next.push({ ...makeAddon(type), ...patch });
      });
      return { ...current, addons: next };
    });
    toast.success(`₹${metalValue.toLocaleString('en-IN')} split 70/30; Hallmark ₹${allocation.Hallmark} at ₹${HALLMARK_RATE_PER_PIECE} per piece`);
  }

  function validate() {
    if (!f.item_name.trim()) return 'Item name is required';
    if (!f.category.trim()) return 'Category is required';
    if (isMunimImport && !hasCanonicalPurityPreset(f)) return 'Choose a purity that is available in POS';
    if (!isMunimImport && isSilverRow(f)) {
      const sellingPercent = Number(f.purity);
      if (!Number.isFinite(sellingPercent) || sellingPercent <= 0 || sellingPercent > 100) {
        return 'Selling purity % must be between 1 and 100';
      }
      const touchPercent = Number(f.touch);
      if (!Number.isFinite(touchPercent) || touchPercent <= 0 || touchPercent > 100) {
        return 'Touch % must be between 1 and 100';
      }
      const meltingPercent = Number(f.melting);
      if (!Number.isFinite(meltingPercent) || meltingPercent <= 0 || meltingPercent > 100) {
        return 'Melting % must be between 1 and 100';
      }
    } else if (!isMunimImport) {
      if (!f.purity.trim()) return 'Purity is required';
      if (!f.touch.trim()) return 'Touch is required';
    }
    if (!(Number(f.gross_weight_grams) > 0)) return 'Gross weight must be greater than 0';
    const stockError = validateStockRow(f, { imagesRequired });
    if (stockError) return stockError;
    return null;
  }

  function chooseSupplier(event) {
    const supplierId = event.target.value;
    const supplier = suppliers.find((entry) => String(entry.id) === String(supplierId));
    setF((current) => {
      const defaultWastage = supplierWastageFor(supplier, current.supplier_purity);
      const hasManualWastage = String(current.wastage_percent ?? '').trim() !== '' && !current.wastage_auto_filled;
      return {
        ...current,
        supplier_id: supplierId,
        supplier_name: supplier?.name || '',
        ...(hasManualWastage ? {} : !defaultWastage && current.wastage_auto_filled ? {
          wastage_percent: '',
          wastage_auto_filled: false,
        } : !defaultWastage ? {} : {
          wastage_percent: defaultWastage,
          wastage_auto_filled: true,
        }),
      };
    });
  }

  // BIS live check auto-fill: adopt the certificate purity when it maps to a
  // canonical POS preset and differs from what the form currently carries.
  const fRef = useRef(f);
  fRef.current = f;
  const applyBisPurity = useCallback((bis) => {
    if (!bis?.touch) return;
    const patch = purityPatchFromBisTouch(fRef.current, bis.touch);
    if (!patch) return;
    setF((current) => ({ ...current, ...patch }));
    toast.info(`Purity set to ${patch.purity} (${patch.touch}) from the BIS certificate`);
    if (isMunimImport) setPurityImportIssue('');
  }, [isMunimImport]);

  function chooseSupplierPurity(event) {
    const supplierPurity = event.target.value;
    const supplier = suppliers.find((entry) => String(entry.id) === String(f.supplier_id));
    const preset = PURITY_PRESETS.find((option) => option.supplierPurity === supplierPurity);
    setPurityImportIssue('');
    setF((current) => {
      const defaultWastage = supplierWastageFor(supplier, supplierPurity);
      const hasManualWastage = String(current.wastage_percent ?? '').trim() !== '' && !current.wastage_auto_filled;
      return {
        ...current,
        supplier_purity: supplierPurity,
        purity: preset?.purity || '',
        touch: preset?.touch || '',
        ...(hasManualWastage ? {} : !defaultWastage && current.wastage_auto_filled ? {
          wastage_percent: '',
          wastage_auto_filled: false,
        } : !defaultWastage ? {} : {
          wastage_percent: defaultWastage,
          wastage_auto_filled: true,
        }),
      };
    });
  }

  async function save() {
    const err = validate();
    if (err) { toast.error(err); return; }
    setSaving(true);
    if (isMunimImport) saveDraft();
    try {
      const payload = buildPayload();
      if (isEdit) {
        await patch(`/stock/${tagNumber}`, payload);
        rememberCategories(payload.huids.map((slot) => slot.category));
        toast.success(`Tag ${tagNumber} updated`);
        navigate('/stock');
      } else {
        const res = await post('/stock', payload, {
          headers: { 'Idempotency-Key': createKeyRef.current },
        });
        const created = res.data || res;
        rememberCategories(payload.huids.map((slot) => slot.category));
        if (isMunimImport) {
          try {
            await post(`/stock-import/${encodeURIComponent(munimRef)}/imported`, { tag_number: Number(created.tag_number) });
          } catch {
            toast.error(`Tag #${created.tag_number} was saved, but the import list was not updated.`);
            return;
          }
        }
        if (isMunimImport) clearDraft({ suspend: true });
        if (existingRfidTag) {
          toast.success(`Imported as tag #${created.tag_number}. Scan the existing RFID tag to attach it.`);
          navigate(`/stock/${created.tag_number}/edit`);
          return;
        }
        try {
          await post('/stock/print-queue', { tag_number: Number(created.tag_number) });
          toast.success(isMunimImport
            ? `Imported as tag #${created.tag_number}. Tag sent to printer.`
            : `Product added. Tag #${created.tag_number} sent to the printer.`);
        } catch (printError) {
          toast.error(`Tag #${created.tag_number} was saved, but printing was not queued.`);
        }
        navigate(isMunimImport ? '/stock/import' : `/stock/${created.tag_number}/edit`);
      }
    } catch (e) {
      toast.error(getApiErrorMessage(e, 'Save failed'));
    } finally {
      setSaving(false);
    }
  }

  async function queuePrint() {
    const payload = { tag_number: Number(tagNumber) };
    if (f.rfid_epc) {
      const reason = window.prompt('This item already has RFID saved. Enter the reprint reason:');
      if (!reason?.trim()) return;
      payload.force_reprint = true;
      payload.reason = reason.trim();
    }
    setPrinting(true);
    try {
      const res = await post('/stock/print-queue', payload);
      const data = res.data || res;
      if (!data?.job?.id && !data?.job_id && !data?.id) throw new Error('Print queue did not return a job');
      setF((current) => ({ ...current, tag_workflow_required: true, tag_workflow_state: 'print_queued' }));
      toast.success('RFID tag queued for printer. Scan after printing to verify.');
    } catch (e) {
      const detail = getApiErrorMessage(e, '');
      const needsReasonedReprint = e?.response?.status === 409
        && (detail.includes('printer delivery is uncertain') || detail.includes('label was already printed'));
      if (needsReasonedReprint) {
        const reason = window.prompt('Inspect the printer and existing tag, then enter a reason to print again:');
        if (reason?.trim()) {
          try {
            await post('/stock/print-queue', {
              tag_number: Number(tagNumber),
              force_reprint: true,
              reason: reason.trim(),
            });
            setF((current) => ({ ...current, tag_workflow_required: true, tag_workflow_state: 'print_queued' }));
            toast.success('RFID reprint queued. Scan after printing to verify.');
          } catch (retryError) {
            toast.error(getApiErrorMessage(retryError, 'Could not queue RFID reprint'));
          }
        }
      } else {
        toast.error(detail || 'Could not queue RFID tag');
      }
    } finally {
      setPrinting(false);
    }
  }

  async function verifyRfid() {
    const epc = scannedEpc.replace(/\s/g, '').toUpperCase();
    const tid = scannedTid.trim();
    setVerifyError('');

    if (!/^[0-9A-F]{24}$/.test(epc)) {
      setVerifyError('Scanned EPC must be exactly 24 hexadecimal characters.');
      return;
    }

    setVerifying(true);
    try {
      const scanRes = await post('/stock/rfid/scan', {
        epcs: [epc],
        expected_tag_numbers: [Number(tagNumber)],
        tid_by_epc: tid ? { [epc]: tid } : {},
      });
      const scan = scanRes.data || scanRes;
      const exactItem = (scan.present || []).find((item) => Number(item.tag_number) === Number(tagNumber));
      const mismatch = (scan.missing || []).length > 0
        || (scan.unexpected || []).length > 0
        || (scan.invalid || []).length > 0;

      if (!exactItem || mismatch) {
        setVerifyError('This scan does not exactly match this stock tag. RFID was not saved.');
        return;
      }
      const verificationToken = scan.verification_tokens?.[String(tagNumber)];
      if (!verificationToken) {
        setVerifyError('The scan could not be certified. RFID was not saved.');
        return;
      }

      const verifyRes = await patch(`/stock/${tagNumber}/rfid`, {
        rfid_epc: epc,
        verification_token: verificationToken,
        rfid_tid: tid || null,
        source: 'manual',
      });
      const verifiedItem = verifyRes.data || verifyRes;
      setF((current) => ({ ...current, ...verifiedItem }));
      setScannedEpc('');
      setScannedTid('');
      toast.success(`RFID verified and saved for tag ${tagNumber}`);
    } catch (e) {
      setVerifyError(getApiErrorMessage(e, 'RFID verification failed. Nothing was saved.'));
    } finally {
      setVerifying(false);
    }
  }

  if (loading) {
    return <AppLayout hideBottomNavigation><div className="p-6 text-center text-stone-500 dark:text-stone-400">Loading...</div></AppLayout>;
  }

  const tagState = workflowState(f);
  const workflow = WORKFLOW_COPY[tagState] || WORKFLOW_COPY.product_added;
  const canVerifyAttachedTag = tagState === 'tag_printed'
    || tagState === 'allow_no_tag_sale'
    || (!f.tag_workflow_required && !f.rfid_epc);

  return (
    <>
      <AppLayout hideBottomNavigation>
      <div className="min-h-screen bg-[#FBF8F1] pb-28 md:pb-8">
        <div className="mx-auto max-w-2xl px-3 sm:px-5">
        <div className="sticky top-0 z-30 -mx-3 flex items-center gap-2 border-b border-[#E7D9BE] bg-[#5C0E1B] px-3 py-3 text-white sm:-mx-5 sm:px-5 md:static md:mt-5 md:rounded-card-lg md:border">
          <button onClick={() => navigate(isMunimImport ? '/stock/import' : '/stock')} className="grid h-10 w-10 place-items-center rounded-full hover:bg-white/10" aria-label={isMunimImport ? 'Back to old-stock import' : 'Back to stock'}>
            <ChevronLeft size={20} />
          </button>
          <h1 className="font-display text-lg font-semibold">
            {isEdit ? `Edit Tag #${tagNumber}` : (isMunimImport ? 'Review old-stock product' : 'Add Stock Item')}
            {!isEdit && nextTag ? <span className="text-sm text-stone-500 dark:text-stone-400 font-normal"> → next tag #{nextTag}</span> : null}
          </h1>
        </div>

        {isEdit && (
          <section className={`mb-3 border rounded-lg p-3 ${workflow.tone}`} aria-label="RFID tag workflow">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-semibold text-sm">{workflow.label}</div>
                <div className="text-xs mt-0.5">{workflow.detail}</div>
              </div>
              {tagState === 'attached_tallied' ? <CheckCircle2 size={20} /> : (tagState.includes('failed') || tagState.includes('unknown')) ? <AlertTriangle size={20} /> : tagState === 'allow_no_tag_sale' ? <Tags size={20} /> : <Tag size={20} />}
            </div>
            <div className="grid grid-cols-3 gap-2 mt-3 text-xs">
              <div className="flex items-center gap-1.5 font-medium"><PackageCheck size={15} /> Product added</div>
              <div className={`flex items-center gap-1.5 ${['tag_printed', 'attached_tallied'].includes(tagState) ? 'font-medium' : 'opacity-55'}`}><Printer size={15} /> Tag printed</div>
              <div className={`flex items-center gap-1.5 ${tagState === 'attached_tallied' ? 'font-medium' : 'opacity-55'}`}><ScanLine size={15} /> Attached and tallied</div>
            </div>
          </section>
        )}

        <div className="mt-4 space-y-4 rounded-card border border-[#E7D9BE] bg-card p-4 shadow-[0_12px_30px_rgba(73,43,18,.06)] sm:p-5">
          <section>
          <div className="mb-3 text-xs font-semibold text-stone-500 dark:text-stone-400">WHAT IS THIS ITEM?</div>
          <Field label="Metal *">
            <div className="grid grid-cols-2 gap-1 rounded-xl border border-[#E7D9BE] bg-[#FBF8F1] p-1">
              <button type="button" onClick={() => changeMetal('Gold')}
                className={`rounded-lg py-2 text-sm font-semibold transition ${!isSilverRow(f) ? 'bg-[#B58A3A] text-white shadow-sm' : 'text-[#9A8674] hover:text-[#1F1612]'}`}>
                Gold
              </button>
              <button type="button" onClick={() => changeMetal('Silver')}
                className={`rounded-lg py-2 text-sm font-semibold transition ${isSilverRow(f) ? 'bg-[#9A8674] text-white shadow-sm' : 'text-[#9A8674] hover:text-[#1F1612]'}`}>
                Silver
              </button>
            </div>
          </Field>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-3">
            <Field label="Item name *"><input className={inputCls} value={f.item_name} onChange={set('item_name')} placeholder="22K Necklace Set" /></Field>
            <Field label="Category *"><input className={inputCls} value={f.category} onChange={set('category')} placeholder="Necklace Set" onBlur={applyCategoryDefaults} /></Field>
            <Field label="Subcategory"><input className={inputCls} value={f.subcategory || ''} onChange={set('subcategory')} /></Field>
            {isMunimImport ? (
              <Field label="Purity for POS *" className="md:col-span-2">
                <select className={inputCls} value={String(f.supplier_purity ?? '')} onChange={chooseSupplierPurity}>
                  <option value="">Choose purity</option>
                  {PURITY_PRESETS.map((preset) => (
                    <option key={preset.supplierPurity} value={preset.supplierPurity}>{preset.label}</option>
                  ))}
                </select>
                {purityImportIssue && <span className="mt-1.5 block text-xs font-medium text-[#9B2C3D]">{purityImportIssue}</span>}
              </Field>
            ) : isSilverRow(f) ? (
              <>
                <Field label="Selling purity % *" hint="e.g. 90 = 90% of chorsa rate">
                  <input type="number" min="1" max="100" step="0.01" className={inputCls} value={f.purity} onChange={set('purity')} placeholder="90" />
                </Field>
                <Field label="Touch % *" hint="e.g. 70, 71, 80, 82">
                  <input type="number" min="1" max="100" step="1" className={inputCls} value={f.touch} onChange={set('touch')} placeholder="70" />
                </Field>
                <Field label="Melting % *" hint="Purchase price basis (e.g. 60, 65, 70)">
                  <input type="number" min="1" max="100" step="1" className={inputCls} value={f.melting} onChange={set('melting')} placeholder="60" />
                </Field>
              </>
            ) : (
              <>
                <Field label="Purity *"><input className={inputCls} value={f.purity} onChange={set('purity')} placeholder="22K" /></Field>
                <Field label="Touch *"><input className={inputCls} value={f.touch} onChange={set('touch')} placeholder="916" /></Field>
              </>
            )}
            <Field label="Size"><input className={inputCls} value={f.size || ''} onChange={set('size')} placeholder="16 / S / M / L" /></Field>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-[#9A8674]">QUANTITY</span>
            {[['BANGLE', 1], ['BANGLES', 2], ['4 BANGLES', 4]].map(([label, count]) => (
              <button
                key={label}
                type="button"
                onClick={() => setPieceCount(count)}
                className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${Number(f.piece_count) === count ? 'border-[#5C0E1B] bg-[#5C0E1B] text-white' : 'border-[#E7D9BE] bg-[#FFFDF8] text-[#5C0E1B] hover:border-[#B58A3A]'}`}
              >
                {label} ({count})
              </button>
            ))}
          </div>
          </section>

          <section>
          <div className="text-xs font-semibold text-stone-500 dark:text-stone-400 pt-1">WEIGHT, MAKING &amp; EXTRA CHARGES</div>
          <div className="mt-3 text-[11px] font-semibold text-[#9A8674]">WEIGHTS (grams)</div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Field label="Gross *"><input type="number" step="0.001" className={inputCls} value={f.gross_weight_grams} onChange={set('gross_weight_grams')} /></Field>
            <Field label="Less (stones)"><input type="number" step="0.001" className={inputCls} value={f.less_weight_grams} onChange={set('less_weight_grams')} /></Field>
            <Field label="Packaging"><input type="number" step="0.001" className={inputCls} value={f.packaging_weight_grams} onChange={set('packaging_weight_grams')} /></Field>
            <Field label="Melting ghat"><input type="number" step="0.001" className={inputCls} value={f.melting_ghat_grams} onChange={set('melting_ghat_grams')} /></Field>
          </div>
          <div className="text-sm text-stone-600 dark:text-stone-300">Net weight (auto): <b>{computeNet(f).toFixed(3)}g</b></div>

          <label className="mt-3 flex cursor-pointer items-center gap-2 text-sm text-[#5C4A3F]">
            <input
              type="checkbox"
              checked={!!f.use_og_weight}
              onChange={(e) => set('use_og_weight')({ target: { type: 'checkbox', checked: e.target.checked } })}
              className="h-4 w-4 accent-[#5C0E1B]"
            />
            <span className="font-medium">Save OG weight</span>
            <span className="text-xs text-stone-500 dark:text-stone-400">(actual metal weight without bed — for your hisab, not used on tags or bills)</span>
          </label>
          {f.use_og_weight && (
            <div className="mt-2 max-w-xs">
              <Field label="OG Net weight (g)" hint="True weight without bed/stones, e.g. 16.410">
                <input type="number" min="0" step="0.001" className={inputCls} value={f.og_net_weight_grams || ''} onChange={set('og_net_weight_grams')} />
              </Field>
            </div>
          )}

          {!isSilverRow(f) && (
            <>
              <div className="mt-4 text-[11px] font-semibold text-[#9A8674]">MAKING &amp; CHARGES (₹)</div>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                <Field label="Making code"><input className={inputCls} value={f.making_code || ''} onChange={set('making_code')} placeholder="AJ9.5" /></Field>
                <Field label={f.making_charge_type === '/g' ? 'Making (Rs./g)' : f.making_charge_type === '%' ? 'Making (% of metal)' : 'Making (Rs. total)'}>
                  <input type="number" min="0" step="0.01" className={inputCls} value={f.making_charge_rate || f.making_charges} onChange={(event) => setF((current) => ({ ...current, making_charge_rate: event.target.value, making_charges: event.target.value }))} />
                </Field>
                {isAdmin && <Field label="Making method"><select className={inputCls} value={f.making_charge_type} onChange={set('making_charge_type')}><option value="/g">Per gram</option><option value="Fixed">Fixed total</option><option value="%">% of metal value</option></select></Field>}
                <Field label="Supplier wastage %"><input type="number" step="0.1" className={inputCls} value={f.wastage_percent ?? ''} onChange={set('wastage_percent')} /></Field>
              </div>
              <ExtraCharges addons={f.addons || []} lockAllocation={isMunimImport} onAddAddon={addAddon} onUpdateAddon={updateAddon} onRemoveAddon={removeAddon} onCalculateDiamond={calculateDiamondAllocation} />
            </>
          )}
          </section>

          {!isSilverRow(f) && !isCopperCoreRow(f) && (
            <PiecesHuidSection
              pieceCount={f.piece_count}
              huids={f.huids}
              category={f.category}
              itemName={f.item_name}
              autoApplied={false}
              enableHuidManagerImport={!isEdit}
              grossWeightGrams={f.gross_weight_grams}
              purity={huidPurityForStockTouch(f.touch)}
              huidCategories={huidCategories}
              categoriesLoading={huidCategoriesLoading}
              categoriesError={huidCategoriesError}
              huidManagerEntryIdsInUse={huidManagerEntryIds(f.huids)}
              onBisVerified={(_index, bis) => applyBisPurity(bis)}
              onChange={(patch) => setF((current) => ({ ...current, ...patch }))}
            />
          )}
          {!isSilverRow(f) && (
            <>
              <HallmarkStatusSection
                hallmarkState={f.hallmark_state || 'not_hallmarked'}
                hasBisHallmark={!!f.has_bis_hallmark}
                huids={f.huids}
                onChange={(patch) => setF((current) => ({ ...current, ...patch }))}
              />
            </>
          )}
          {!isSilverRow(f) && isCopperCoreRow(f) && (
            <div className="rounded-xl border border-[#D9C9A8] dark:border-[#4A3D2A] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] px-4 py-3 text-sm text-[#7A591D] dark:text-[#C89B4B]">
              Copper Core Pipe bangles do not use HUID in this stock workflow. Copper weight is excluded from gold net weight.
            </div>
          )}

          <section>
          <div className="text-xs font-semibold text-stone-500 dark:text-stone-400 pt-1">SUPPLIER</div>
          <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3">
            <Field label="Supplier">
              <select className={inputCls} value={f.supplier_id || ''} onChange={chooseSupplier}>
                <option value="">Choose supplier</option>
                {suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
              </select>
            </Field>
            {!isMunimImport && !isSilverRow(f) && (
              <Field label="Supplier purity">
                <select className={inputCls} value={String(f.supplier_purity ?? '')} onChange={chooseSupplierPurity}>
                  <option value="">Choose purity</option>
                  {PURITY_PRESETS.map((preset) => (
                    <option key={preset.supplierPurity} value={preset.supplierPurity}>{preset.label}</option>
                  ))}
                </select>
              </Field>
            )}
          </div>
          </section>

          <section>
          <div className="text-xs font-semibold text-stone-500 dark:text-stone-400 pt-1">JEWELLERY &amp; TAG IMAGES</div>
          {isMunimImport && <p className="mt-2 text-xs text-[#7A685C]">You can save and print this imported product first, then add both photos later from the phone using its new tag number.</p>}
          <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-4">
            <StockImageField
              label="Jewellery photo"
              required={imagesRequired}
              multiple
              value={f.image_urls || []}
              rotations={f.image_rotations || []}
              onChange={(value) => setF((current) => ({ ...current, image_urls: value, thumbnail_url: value[0] || null }))}
              onRotationsChange={(value) => setF((current) => ({ ...current, image_rotations: value }))}
            />
            <StockImageField
              label="Supplier tag photo"
              showOptional
              multiple
              max={2}
              value={supplierTagUrlsFromItem(f)}
              rotations={f.supplier_tag_image_rotations || []}
              onChange={(urls) => setF((current) => ({ ...current, ...supplierTagFieldsFromUrls(urls) }))}
              onRotationsChange={(value) => setF((current) => ({ ...current, supplier_tag_image_rotations: value }))}
            />
          </div>
          </section>

          {!isEdit && isMunimImport && (
            <section className="rounded-xl border border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.1)] p-3">
              <label className="flex cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  checked={existingRfidTag}
                  onChange={(event) => setExistingRfidTag(event.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-green-700"
                />
                <span>
                  <span className="block text-sm font-semibold text-[hsl(var(--success))]">Existing RFID tag already attached and printed</span>
                  <span className="mt-0.5 block text-xs text-[hsl(var(--success))]">Use this for recovered stock. The system will not print again; scan the physical tag after saving.</span>
                </span>
              </label>
            </section>
          )}

          <div className="text-xs font-semibold text-stone-500 dark:text-stone-400 pt-1">STATUS &amp; LOCATION</div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Field label="Status">
              <select className={inputCls} value={f.status} onChange={set('status')}>
                {STATUS_OPTIONS.filter((s) => canMeltStock || s !== 'melted').map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </Field>
            <Field label="Location">
              <select className={inputCls} value={f.location} onChange={set('location')}>
                {LOCATION_OPTIONS.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
            </Field>
            <Field label="Shelf"><input className={inputCls} value={f.shelf || ''} onChange={set('shelf')} placeholder="A-15" /></Field>
            <Field label="Supplier batch"><input className={inputCls} value={f.supplier_batch || ''} onChange={set('supplier_batch')} /></Field>
          </div>

          <Field label="Notes"><textarea className={inputCls} rows={2} value={f.notes || ''} onChange={set('notes')} /></Field>

          {isEdit && (
            <section className="rounded-lg border border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.08)] p-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-[hsl(var(--success))]"><MapPin size={16} /> Tray or box</div>
              <div className="mt-1 text-sm text-[hsl(var(--success))]">{f.storage_location_name || 'Location not assigned'}</div>
              {isAdmin && (f.storage_location_history || []).length > 0 && (
                <div className="mt-3 border-t border-[hsl(var(--success)/0.3)] pt-3">
                  <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase text-[hsl(var(--success))]"><History size={14} /> Location history</div>
                  <div className="space-y-2">
                    {[...(f.storage_location_history || [])].reverse().map((entry, index) => (
                      <div key={`${entry.changed_at || 'change'}-${index}`} className="text-xs text-[hsl(var(--success))]">
                        <b>{entry.from || 'Unassigned'}</b> → <b>{entry.to || 'Unassigned'}</b>
                        <span className="ml-2 text-[hsl(var(--success))]">{entry.changed_by || 'Unknown'}{entry.changed_at ? ` · ${new Date(entry.changed_at).toLocaleString('en-IN')}` : ''}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          {isSilverRow(f) && (
            <section className="pt-4">
              <SilverCodeCalculator />
            </section>
          )}

          <div className="hidden items-center gap-2 pt-2 md:flex">
            <button
              onClick={save}
              disabled={saving}
              className="flex items-center gap-1 bg-[#B58A3A] text-white px-4 py-2.5 rounded-lg hover:bg-[#9C7530] disabled:opacity-50"
            >
              <PackageCheck size={16} /> {saving ? 'Saving…' : (isEdit ? 'Save changes' : (existingRfidTag ? 'Save & attach existing tag' : 'Save & print tag'))}
            </button>
            {isEdit && (
              <button
                onClick={queuePrint}
                disabled={printing || ['sold', 'melted'].includes(f.status) || !!f.invoice_id || !!f.deleted_at}
                className="flex items-center gap-1 border px-4 py-2.5 rounded-lg hover:bg-stone-50 disabled:opacity-50"
              >
                <Printer size={16} /> {printing ? 'Queueing…' : (['tag_printed', 'attached_tallied'].includes(tagState) || f.rfid_epc ? 'Reprint RFID tag' : 'Print RFID tag')}
              </button>
            )}
          </div>

          {isEdit && (
            <div className="border-t pt-4 mt-4 space-y-3">
              <div>
                <div className="text-sm font-semibold">Attach and tally RFID tag</div>
                <div className={`text-xs mt-0.5 ${f.rfid_epc ? 'text-[hsl(var(--success))]' : 'text-[#7A591D] dark:text-[#C89B4B]'}`}>
                  {tagState === 'attached_tallied'
                    ? `Attached tag verified: ${f.rfid_epc}`
                    : tagState === 'tag_printed'
                      ? 'Stick the printed tag on this product, then scan the attached tag.'
                      : 'Waiting for the printer to confirm the tag before attachment.'}
                </div>
                {isAdmin && isEdit && tagState !== 'attached_tallied' && (
                  <button
                    type="button"
                    onClick={() => setF((current) => ({ ...current, tag_print_intent: 'existing_tag', tag_workflow_required: true, tag_workflow_state: 'tag_printed' }))}
                    className="mt-2 rounded-lg border border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.08)] px-3 py-2 text-xs font-semibold text-[hsl(var(--success))] hover:bg-[hsl(var(--success)/0.08)]"
                  >
                    Mark existing physical RFID as printed
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <Field label="Scanned EPC *">
                  <input
                    className={`${inputCls} font-mono uppercase`}
                    value={scannedEpc}
                    onChange={(e) => { setScannedEpc(e.target.value); setVerifyError(''); }}
                    placeholder="24-character EPC"
                    autoComplete="off"
                  />
                </Field>
                <Field label={f.tag_workflow_required ? 'Scanned TID *' : 'Scanned TID'}>
                  <input
                    className={`${inputCls} font-mono`}
                    value={scannedTid}
                    onChange={(e) => { setScannedTid(e.target.value); setVerifyError(''); }}
                    placeholder="Reader TID"
                    autoComplete="off"
                  />
                </Field>
              </div>
              {verifyError && <div className="text-sm text-destructive">{verifyError}</div>}
              <button
                onClick={verifyRfid}
                disabled={verifying || !canVerifyAttachedTag || !scannedEpc.trim() || (f.tag_workflow_required && !scannedTid.trim())}
                className="bg-[hsl(var(--success))] text-white px-4 py-2.5 rounded-lg hover:bg-green-800 disabled:opacity-50"
              >
                {verifying ? 'Verifying…' : 'Confirm attached tag'}
              </button>
            </div>
          )}
        </div>
        </div>
      </div>
      </AppLayout>

      <div className="fixed bottom-0 left-0 right-0 z-[55] border-t border-[#E7D9BE] bg-[#FFFDF8]/95 px-3 pt-3 backdrop-blur-md md:hidden" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 12px)' }}>
        <div className="mx-auto flex max-w-2xl gap-2">
          <button
            onClick={save}
            disabled={saving}
            className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-[#5C0E1B] px-4 py-3 text-sm font-semibold text-white disabled:opacity-50"
          >
            <PackageCheck size={17} /> {saving ? 'Saving...' : (isEdit ? 'Save changes' : (existingRfidTag ? 'Save & attach existing tag' : 'Save & print tag'))}
          </button>
          {isEdit && (
            <button
              onClick={queuePrint}
              aria-label="Print RFID tag"
              disabled={printing || ['sold', 'melted'].includes(f.status) || !!f.invoice_id || !!f.deleted_at}
              className="grid min-h-12 w-14 place-items-center rounded-xl border border-[#E7D9BE] bg-card text-[#5C0E1B] disabled:opacity-50"
            >
              <Printer size={19} />
            </button>
          )}
        </div>
      </div>
    </>
  );
}
