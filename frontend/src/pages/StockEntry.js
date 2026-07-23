import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, ChevronLeft, History, MapPin, PackageCheck, Printer, ScanLine, Tag } from 'lucide-react';
import { get, post, patch } from '../utils/api';
import { toast } from 'sonner';
import AppLayout from '../components/AppLayout';
import StockBatchEntry from '../features/stock/StockBatchEntry';
import StockImageField from '../features/stock/StockImageField';
import { useAuth } from '../contexts/AuthContext';
import { supplierWastageFor, loadCatalogSuggestions, saveCatalogEntry } from '../features/stock/stockBatchUtils';
import { ADDON_TYPES, COMMON_ADDONS, makeAddon, recalcAddon, rollUpAddonCharges } from '../features/stock/posAddons';
import { X } from 'lucide-react';

const STATUS_OPTIONS = [
  'pending_hallmark', 'sent_for_hallmarking', 'in_stock', 'reserved',
  'on_approval', 'sold', 'returned', 'damaged', 'melted',
];
const LOCATION_OPTIONS = ['showroom', 'vault', 'karigar', 'other'];

// Net weight = gross - less - packaging - melting_ghat (mirrors backend auto-calc).
function computeNet(f) {
  const n = (x) => Number(x) || 0;
  const net = n(f.gross_weight_grams) - n(f.less_weight_grams) - n(f.packaging_weight_grams) - n(f.melting_ghat_grams);
  return net > 0 ? Number(net.toFixed(3)) : 0;
}

const BLANK = {
  item_name: '', category: '', subcategory: '', purity: '22K', touch: '916',
  gross_weight_grams: '', less_weight_grams: '', packaging_weight_grams: '', melting_ghat_grams: '',
  making_code: '', making_charges: '', diamond_charges: '', rhodium_charges: '',
  making_charge_type: 'Fixed', making_charge_rate: '', wastage_percent: '',
  hallmark_charges: '', other_charges: '', other_charges_desc: '',
  huid: '', has_bis_hallmark: false, size: '',
  status: 'pending_hallmark', location: 'showroom', shelf: '',
  supplier_id: '', supplier_name: '', supplier_purity: '92', supplier_batch: '', po_number: '', notes: '',
  image_urls: [], supplier_tag_image_url: '', addons: [],
};

const Field = ({ label, children }) => (
  <label className="block">
    <span className="text-xs text-gray-500">{label}</span>
    {children}
  </label>
);
const inputCls = 'mt-0.5 w-full border rounded-lg px-2 py-2 text-sm';

const WORKFLOW_COPY = {
  product_added: { label: 'Product added', detail: 'Tag not printed yet', tone: 'text-amber-800 bg-amber-50 border-amber-200' },
  print_queued: { label: 'Print queued', detail: 'Waiting for the tag printer', tone: 'text-blue-800 bg-blue-50 border-blue-200' },
  printing: { label: 'Printing tag', detail: 'Printer is writing the RFID chip', tone: 'text-blue-800 bg-blue-50 border-blue-200' },
  tag_printed: { label: 'Tag printed', detail: 'Attach it to the product, then scan it', tone: 'text-amber-800 bg-amber-50 border-amber-200' },
  print_failed: { label: 'Print failed', detail: 'Product is saved. Print the tag again.', tone: 'text-red-800 bg-red-50 border-red-200' },
  print_unknown: { label: 'Print uncertain', detail: 'Inspect the printer before reprinting', tone: 'text-red-800 bg-red-50 border-red-200' },
  attached_tallied: { label: 'Tag attached and tallied', detail: 'Product and RFID chip are linked', tone: 'text-green-800 bg-green-50 border-green-200' },
};

function workflowState(item) {
  if (item.tag_workflow_state) return item.tag_workflow_state;
  if (item.rfid_epc && item.rfid_tid) return 'attached_tallied';
  return 'product_added';
}

export default function StockEntry() {
  const { tagNumber } = useParams();
  if (!tagNumber) return <StockEntryLanding />;
  return <SingleStockEntry tagNumber={tagNumber} />;
}

function StockEntryLanding() {
  const [searchParams, setSearchParams] = useSearchParams();
  const mode = searchParams.get('mode') === 'batch' ? 'batch' : 'single';
  const setMode = (next) => {
    if (next === 'batch') setSearchParams({ mode: 'batch' });
    else setSearchParams({});
  };
  if (mode === 'batch') return <StockBatchEntry onSwitchToSingle={() => setMode('single')} />;
  return <SingleStockAdd onSwitchToBatch={() => setMode('batch')} />;
}

function SingleStockAdd({ onSwitchToBatch }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const imagesRequired = !isAdmin;
  const [f, setF] = useState(BLANK);
  const [saving, setSaving] = useState(false);
  const [nextTag, setNextTag] = useState(null);
  const [suppliers, setSuppliers] = useState([]);
  const [itemNameSuggestions, setItemNameSuggestions] = useState([]);
  const [categorySuggestions, setCategorySuggestions] = useState([]);
  const createKeyRef = useRef(crypto.randomUUID());

  const setField = (k) => (e) => {
    const v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setF((prev) => ({ ...prev, [k]: v }));
  };

  const addAddon = (type) => setF((p) => ({ ...p, addons: [...(p.addons || []), makeAddon(type)] }));
  const updateAddon = (i, field, value) => setF((p) => ({
    ...p,
    addons: (p.addons || []).map((a, j) => (j === i ? recalcAddon(a, field, value) : a)),
  }));
  const rmAddon = (i) => setF((p) => ({ ...p, addons: (p.addons || []).filter((_, j) => j !== i) }));

  useEffect(() => {
    get('/stock/tag/next').then((res) => setNextTag((res.data || res).tag_number)).catch(() => {});
    get('/suppliers?page=1&page_size=100')
      .then((res) => {
        const data = res.data || res;
        setSuppliers(data.items || (Array.isArray(data) ? data : []));
      })
      .catch(() => {});
    setItemNameSuggestions(loadCatalogSuggestions('item_name'));
    setCategorySuggestions(loadCatalogSuggestions('category'));
  }, []);

  function chooseSupplierSingle(event) {
    const supplierId = event.target.value;
    const supplier = suppliers.find((entry) => String(entry.id) === String(supplierId));
    setF((current) => ({
      ...current,
      supplier_id: supplierId,
      supplier_name: supplier?.name || '',
      wastage_percent: supplierWastageFor(supplier, current.supplier_purity) || current.wastage_percent,
    }));
  }

  function chooseSupplierPuritySingle(event) {
    const supplierPurity = event.target.value;
    const supplier = suppliers.find((entry) => String(entry.id) === String(f.supplier_id));
    const preset = {
      '92': { purity: '22K', touch: '916' },
      '84': { purity: '20K', touch: '833' },
      '75': { purity: '18K', touch: '750' },
      '58.5': { purity: '14K', touch: '585' },
    }[supplierPurity];
    setF((current) => ({
      ...current,
      supplier_purity: supplierPurity,
      ...(preset || {}),
      wastage_percent: supplierWastageFor(supplier, supplierPurity) || current.wastage_percent,
    }));
  }

  function validateSingle() {
    if (!f.item_name.trim()) return 'Item name is required';
    if (!f.category.trim()) return 'Category is required';
    if (!f.purity.trim()) return 'Purity is required';
    if (!f.touch.trim()) return 'Touch is required';
    if (!(Number(f.gross_weight_grams) > 0)) return 'Gross weight must be greater than 0';
    if (!f.making_code.trim()) return 'Making code is required';
    if (f.wastage_percent === '' || Number(f.wastage_percent) < 0) return 'Supplier wastage is required';
    if (imagesRequired && !f.supplier_id) return 'Supplier is required';
    if (imagesRequired && !f.image_urls?.length) return 'Jewellery photo is required';
    if (imagesRequired && !f.supplier_tag_image_url) return 'Supplier tag photo is required';
    return null;
  }

  async function saveSingle() {
    const err = validateSingle();
    if (err) { toast.error(err); return; }
    setSaving(true);
    try {
      const numKeys = [
        'gross_weight_grams', 'less_weight_grams', 'packaging_weight_grams', 'melting_ghat_grams',
        'making_charges', 'diamond_charges', 'rhodium_charges',
        'hallmark_charges', 'other_charges', 'making_charge_rate', 'wastage_percent',
      ];
      const addons = (f.addons || []).map((a) => ({
        addon_type: a.addon_type,
        label: a.label || a.addon_type,
        quantity: parseInt(a.quantity, 10) || 0,
        weight: Number(a.weight) || 0,
        rate: Number(a.rate) || 0,
        amount: Number(a.amount) || 0,
      }));
      const rollup = rollUpAddonCharges(addons);
      const p = { ...f, ...rollup, addons, net_weight_grams: computeNet(f) };
      p.supplier_purity = p.supplier_purity === '' || p.supplier_purity === null ? null : Number(p.supplier_purity);
      numKeys.forEach((k) => { p[k] = Number(p[k]) || 0; });
      const res = await post('/stock', p, { headers: { 'Idempotency-Key': createKeyRef.current } });
      const created = res.data || res;
      saveCatalogEntry('item_name', f.item_name);
      saveCatalogEntry('category', f.category);
      try {
        await post('/stock/print-queue', { tag_number: Number(created.tag_number) });
        toast.success(`Product added. Tag #${created.tag_number} sent to the printer.`);
      } catch {
        toast.error(`Product added as tag #${created.tag_number}, but printing was not queued.`);
      }
      navigate(`/stock/${created.tag_number}/edit`);
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppLayout>
      <div className="max-w-2xl mx-auto px-3 pb-24">
        <div className="flex items-center justify-between gap-2 py-3">
          <div className="flex items-center gap-2">
            <button onClick={() => navigate('/stock')} className="p-1.5 rounded-lg hover:bg-gray-100"><ChevronLeft size={20} /></button>
            <h1 className="text-lg font-semibold">
              Add single item
              {nextTag ? <span className="text-sm text-gray-400 font-normal"> → tag #{nextTag}</span> : null}
            </h1>
          </div>
          <button onClick={onSwitchToBatch} className="text-xs border rounded-lg px-3 py-2 hover:bg-gray-50 text-gray-600">Switch to batch add</button>
        </div>

        <div className="bg-white border rounded-xl p-4 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Field label="Item name *"><input list="sa-item-names" className={inputCls} value={f.item_name} onChange={setField('item_name')} placeholder="Ladies Ring" /></Field>
            <Field label="Category *"><input list="sa-categories" className={inputCls} value={f.category} onChange={setField('category')} placeholder="Ring" /></Field>
            <Field label="Subcategory"><input className={inputCls} value={f.subcategory || ''} onChange={setField('subcategory')} /></Field>
            <Field label="Size"><input className={inputCls} value={f.size || ''} onChange={setField('size')} placeholder="12 / S / M / L" /></Field>
          </div>

          <div className="text-xs font-semibold text-gray-400 pt-1">SUPPLIER &amp; PURITY</div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Field label={`Supplier${imagesRequired ? ' *' : ''}`}>
              <select className={inputCls} value={f.supplier_id || ''} onChange={chooseSupplierSingle}>
                <option value="">Choose supplier</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
            <Field label="Supplier purity">
              <select className={inputCls} value={String(f.supplier_purity ?? '')} onChange={chooseSupplierPuritySingle}>
                <option value="">Choose purity</option>
                <option value="92">92 → 916 (22K)</option>
                <option value="84">84 → 833 (20K)</option>
                <option value="75">75 → 750 (18K)</option>
                <option value="58.5">58.5 → 585 (14K)</option>
              </select>
            </Field>
            <Field label="Purity *"><input className={inputCls} value={f.purity} onChange={setField('purity')} placeholder="22K" /></Field>
            <Field label="Touch *"><input className={inputCls} value={f.touch} onChange={setField('touch')} placeholder="916" /></Field>
            <Field label="Supplier wastage %"><input type="number" step="0.1" className={inputCls} value={f.wastage_percent ?? ''} onChange={setField('wastage_percent')} /></Field>
          </div>

          <div className="text-xs font-semibold text-gray-400 pt-1">WEIGHTS (grams)</div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Field label="Gross *"><input type="number" step="0.001" className={inputCls} value={f.gross_weight_grams} onChange={setField('gross_weight_grams')} /></Field>
            <Field label="Less (stones)"><input type="number" step="0.001" className={inputCls} value={f.less_weight_grams} onChange={setField('less_weight_grams')} /></Field>
            <Field label="Packaging"><input type="number" step="0.001" className={inputCls} value={f.packaging_weight_grams} onChange={setField('packaging_weight_grams')} /></Field>
            <Field label="Melting ghat"><input type="number" step="0.001" className={inputCls} value={f.melting_ghat_grams} onChange={setField('melting_ghat_grams')} /></Field>
          </div>
          <div className="text-sm text-gray-600">Net weight (auto): <b>{computeNet(f).toFixed(3)}g</b></div>

          <div className="text-xs font-semibold text-gray-400 pt-1">MAKING</div>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            <Field label="Making code *"><input className={inputCls} value={f.making_code || ''} onChange={setField('making_code')} placeholder="AJ9.5" /></Field>
            <Field label="Making"><input type="number" step="0.01" className={inputCls} value={f.making_charges} onChange={setField('making_charges')} /></Field>
          </div>

          <div className="text-xs font-semibold text-gray-400 pt-1">ADDITIONAL CHARGES</div>
          <div className="space-y-2">
            {(f.addons || []).map((a, i) => {
              const c = ADDON_TYPES.find((t) => t.type === a.addon_type) || ADDON_TYPES[ADDON_TYPES.length - 1];
              return (
                <div key={i} className="flex items-center gap-2 p-2 bg-gray-50 rounded-lg flex-wrap">
                  <input value={a.label ?? a.addon_type} onChange={(e) => updateAddon(i, 'label', e.target.value)} className={`border rounded px-2 py-1 text-[11px] font-bold ${c.color}`} style={{ width: `${Math.max(7, (a.label ?? a.addon_type).length + 1)}ch` }} title="Rename (prints on tag)" />
                  {c.hasQty && <input value={a.quantity} onChange={(e) => updateAddon(i, 'quantity', e.target.value)} type="number" min="1" className="w-12 border border-gray-200 rounded px-1 py-1 text-[11px] text-center" placeholder="qty" />}
                  {c.hasWeight && <input value={a.weight} onChange={(e) => updateAddon(i, 'weight', e.target.value)} type="number" step="0.001" className="w-16 border border-gray-200 rounded px-1 py-1 text-[11px]" placeholder="wt(g)" />}
                  {(c.hasWeight || c.hasQty) && <input value={a.rate} onChange={(e) => updateAddon(i, 'rate', e.target.value)} type="number" className="w-16 border border-gray-200 rounded px-1 py-1 text-[11px]" placeholder="rate" />}
                  <span className="text-[11px] text-gray-400 ml-auto">₹</span>
                  <input value={a.amount} onChange={(e) => updateAddon(i, 'amount', parseFloat(e.target.value) || 0)} type="number" className="w-20 border border-gray-200 rounded px-1 py-1 text-[11px] font-semibold" />
                  <button type="button" aria-label="Remove charge" onClick={() => rmAddon(i)}><X size={13} className="text-gray-400" /></button>
                </div>
              );
            })}
            <div className="flex flex-wrap gap-1.5">
              {COMMON_ADDONS.map((name) => (
                <button key={name} type="button" onClick={() => addAddon(name)} className="text-[11px] font-semibold px-3 py-1.5 rounded-md border border-gray-200 text-gray-700 hover:border-amber-400 hover:text-amber-600 hover:bg-amber-50 transition-all min-h-[32px]">+ {name}</button>
              ))}
              <details className="inline-block">
                <summary className="cursor-pointer list-none text-[11px] font-semibold px-3 py-1.5 rounded-md border border-dashed border-gray-300 text-gray-500 hover:border-amber-400 hover:text-amber-600 hover:bg-amber-50 transition-all min-h-[32px] inline-flex items-center">More charges ▾</summary>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {ADDON_TYPES.filter((a) => !COMMON_ADDONS.includes(a.type)).map((a) => (
                    <button key={a.type} type="button" onClick={() => addAddon(a.type)} className="text-[11px] font-semibold px-3 py-1.5 rounded-md border border-gray-200 text-gray-600 hover:border-amber-400 hover:text-amber-600 hover:bg-amber-50 transition-all min-h-[32px]">+ {a.type}</button>
                  ))}
                </div>
              </details>
            </div>
          </div>

          <div className="text-xs font-semibold text-gray-400 pt-1">PHOTOS</div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <StockImageField label="Jewellery photo" required={imagesRequired} multiple value={f.image_urls || []} onChange={(value) => setF((c) => ({ ...c, image_urls: value, thumbnail_url: value[0] || null }))} />
            <StockImageField label="Supplier tag photo" required={imagesRequired} value={f.supplier_tag_image_url || ''} onChange={(value) => setF((c) => ({ ...c, supplier_tag_image_url: value }))} />
          </div>

          <div className="text-xs font-semibold text-gray-400 pt-1">HALLMARK &amp; LOCATION</div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Field label="HUID (6 chars)"><input maxLength={10} className={inputCls} value={f.huid || ''} onChange={setField('huid')} /></Field>
            <label className="flex items-center gap-2 mt-5"><input type="checkbox" checked={!!f.has_bis_hallmark} onChange={setField('has_bis_hallmark')} /><span className="text-sm">Has BIS hallmark</span></label>
            <Field label="Status">
              <select className={inputCls} value={f.status} onChange={setField('status')}>
                {STATUS_OPTIONS.filter((s) => isAdmin || s !== 'melted').map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </Field>
            <Field label="Location">
              <select className={inputCls} value={f.location} onChange={setField('location')}>
                {LOCATION_OPTIONS.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
            </Field>
            <Field label="Shelf"><input className={inputCls} value={f.shelf || ''} onChange={setField('shelf')} placeholder="A-15" /></Field>
            <Field label="Supplier batch"><input className={inputCls} value={f.supplier_batch || ''} onChange={setField('supplier_batch')} /></Field>
          </div>

          <Field label="Notes"><textarea className={inputCls} rows={2} value={f.notes || ''} onChange={setField('notes')} /></Field>

          <div className="flex items-center gap-2 pt-2">
            <button onClick={saveSingle} disabled={saving} className="flex items-center gap-1 bg-amber-600 text-white px-4 py-2.5 rounded-lg hover:bg-amber-700 disabled:opacity-50">
              <PackageCheck size={16} /> {saving ? 'Saving…' : 'Create and print tag'}
            </button>
          </div>
        </div>
      </div>
      <datalist id="sa-item-names">{itemNameSuggestions.map((n) => <option key={n} value={n} />)}</datalist>
      <datalist id="sa-categories">{categorySuggestions.map((c) => <option key={c} value={c} />)}</datalist>
    </AppLayout>
  );
}

function SingleStockEntry({ tagNumber }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const isEdit = true;
  const imagesRequired = !isAdmin;

  const [f, setF] = useState(BLANK);
  const [loading, setLoading] = useState(isEdit);
  const [saving, setSaving] = useState(false);
  const [nextTag, setNextTag] = useState(null);
  const [printing, setPrinting] = useState(false);
  const [scannedEpc, setScannedEpc] = useState('');
  const [scannedTid, setScannedTid] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState('');
  const [suppliers, setSuppliers] = useState([]);
  const createKeyRef = useRef(crypto.randomUUID());

  const set = (k) => (e) => {
    const v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setF((prev) => ({ ...prev, [k]: v }));
  };

  useEffect(() => {
    if (isEdit) {
      get(`/stock/${tagNumber}`)
        .then((res) => setF({ ...BLANK, ...(res.data || res) }))
        .catch(() => toast.error('Could not load item'))
        .finally(() => setLoading(false));
    } else {
      get('/stock/tag/next').then((res) => setNextTag((res.data || res).tag_number)).catch(() => {});
    }
  }, [isEdit, tagNumber]);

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
      'net_weight_grams', 'making_charges', 'diamond_charges', 'rhodium_charges',
      'hallmark_charges', 'other_charges', 'making_charge_rate', 'wastage_percent',
    ];
    const p = { ...f, net_weight_grams: computeNet(f) };
    delete p.rfid_epc;
    delete p.rfid_tid;
    delete p.rfid_encoded_at;
    delete p.storage_location_name;
    p.supplier_purity = p.supplier_purity === '' || p.supplier_purity === null
      ? null
      : Number(p.supplier_purity);
    numKeys.forEach((k) => { p[k] = Number(p[k]) || 0; });
    return p;
  }

  function validate() {
    if (!f.item_name.trim()) return 'Item name is required';
    if (!f.category.trim()) return 'Category is required';
    if (!f.purity.trim()) return 'Purity is required';
    if (!f.touch.trim()) return 'Touch is required';
    if (!(Number(f.gross_weight_grams) > 0)) return 'Gross weight must be greater than 0';
    if (!f.making_code.trim()) return 'Making code is required';
    if (f.wastage_percent === '' || Number(f.wastage_percent) < 0) return 'Supplier wastage is required';
    if (imagesRequired && !f.supplier_id) return 'Supplier is required';
    if (imagesRequired && !f.image_urls?.length) return 'Jewellery photo is required';
    if (imagesRequired && !f.supplier_tag_image_url) return 'Supplier tag photo is required';
    return null;
  }

  function chooseSupplier(event) {
    const supplierId = event.target.value;
    const supplier = suppliers.find((entry) => String(entry.id) === String(supplierId));
    setF((current) => ({
      ...current,
      supplier_id: supplierId,
      supplier_name: supplier?.name || '',
      wastage_percent: supplierWastageFor(supplier, current.supplier_purity) || current.wastage_percent,
    }));
  }

  function chooseSupplierPurity(event) {
    const supplierPurity = event.target.value;
    const supplier = suppliers.find((entry) => String(entry.id) === String(f.supplier_id));
    const preset = {
      '92': { purity: '22K', touch: '916' },
      '84': { purity: '20K', touch: '833' },
      '75': { purity: '18K', touch: '750' },
      '58.5': { purity: '14K', touch: '585' },
    }[supplierPurity];
    setF((current) => ({
      ...current,
      supplier_purity: supplierPurity,
      ...(preset || {}),
      wastage_percent: supplierWastageFor(supplier, supplierPurity) || current.wastage_percent,
    }));
  }

  async function save() {
    const err = validate();
    if (err) { toast.error(err); return; }
    setSaving(true);
    try {
      if (isEdit) {
        await patch(`/stock/${tagNumber}`, buildPayload());
        toast.success(`Tag ${tagNumber} updated`);
        navigate('/stock');
      } else {
        const res = await post('/stock', buildPayload(), {
          headers: { 'Idempotency-Key': createKeyRef.current },
        });
        const created = res.data || res;
        try {
          await post('/stock/print-queue', { tag_number: Number(created.tag_number) });
          toast.success(`Product added. Tag #${created.tag_number} sent to the printer.`);
        } catch (printError) {
          toast.error(`Product added as tag #${created.tag_number}, but printing was not queued.`);
        }
        navigate(`/stock/${created.tag_number}/edit`);
      }
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Save failed');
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
      const detail = e?.response?.data?.detail || '';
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
            toast.error(retryError?.response?.data?.detail || 'Could not queue RFID reprint');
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
      setVerifyError(e?.response?.data?.detail || 'RFID verification failed. Nothing was saved.');
    } finally {
      setVerifying(false);
    }
  }

  if (loading) {
    return <AppLayout><div className="p-6 text-center text-gray-400">Loading…</div></AppLayout>;
  }

  const tagState = workflowState(f);
  const workflow = WORKFLOW_COPY[tagState] || WORKFLOW_COPY.product_added;
  const canVerifyAttachedTag = tagState === 'tag_printed'
    || (!f.tag_workflow_required && !f.rfid_epc);

  return (
    <AppLayout>
      <div className="max-w-2xl mx-auto px-3 pb-24">
        <div className="flex items-center gap-2 py-3">
          <button onClick={() => navigate('/stock')} className="p-1.5 rounded-lg hover:bg-gray-100">
            <ChevronLeft size={20} />
          </button>
          <h1 className="text-lg font-semibold">
            {isEdit ? `Edit Tag #${tagNumber}` : 'Add Stock Item'}
            {!isEdit && nextTag ? <span className="text-sm text-gray-400 font-normal"> → next tag #{nextTag}</span> : null}
          </h1>
        </div>

        {isEdit && (
          <section className={`mb-3 border rounded-lg p-3 ${workflow.tone}`} aria-label="RFID tag workflow">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-semibold text-sm">{workflow.label}</div>
                <div className="text-xs mt-0.5">{workflow.detail}</div>
              </div>
              {tagState === 'attached_tallied' ? <CheckCircle2 size={20} /> : (tagState.includes('failed') || tagState.includes('unknown')) ? <AlertTriangle size={20} /> : <Tag size={20} />}
            </div>
            <div className="grid grid-cols-3 gap-2 mt-3 text-xs">
              <div className="flex items-center gap-1.5 font-medium"><PackageCheck size={15} /> Product added</div>
              <div className={`flex items-center gap-1.5 ${['tag_printed', 'attached_tallied'].includes(tagState) ? 'font-medium' : 'opacity-55'}`}><Printer size={15} /> Tag printed</div>
              <div className={`flex items-center gap-1.5 ${tagState === 'attached_tallied' ? 'font-medium' : 'opacity-55'}`}><ScanLine size={15} /> Attached and tallied</div>
            </div>
          </section>
        )}

        <div className="bg-white border rounded-xl p-4 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Field label="Item name *"><input className={inputCls} value={f.item_name} onChange={set('item_name')} placeholder="22K Necklace Set" /></Field>
            <Field label="Category *"><input className={inputCls} value={f.category} onChange={set('category')} placeholder="Necklace Set" /></Field>
            <Field label="Subcategory"><input className={inputCls} value={f.subcategory || ''} onChange={set('subcategory')} /></Field>
            <Field label="Purity *"><input className={inputCls} value={f.purity} onChange={set('purity')} placeholder="22K" /></Field>
            <Field label="Touch *"><input className={inputCls} value={f.touch} onChange={set('touch')} placeholder="916" /></Field>
            <Field label="Size"><input className={inputCls} value={f.size || ''} onChange={set('size')} placeholder="16 / S / M / L" /></Field>
          </div>

          <div className="text-xs font-semibold text-gray-400 pt-1">WEIGHTS (grams)</div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Field label="Gross *"><input type="number" step="0.001" className={inputCls} value={f.gross_weight_grams} onChange={set('gross_weight_grams')} /></Field>
            <Field label="Less (stones)"><input type="number" step="0.001" className={inputCls} value={f.less_weight_grams} onChange={set('less_weight_grams')} /></Field>
            <Field label="Packaging"><input type="number" step="0.001" className={inputCls} value={f.packaging_weight_grams} onChange={set('packaging_weight_grams')} /></Field>
            <Field label="Melting ghat"><input type="number" step="0.001" className={inputCls} value={f.melting_ghat_grams} onChange={set('melting_ghat_grams')} /></Field>
          </div>
          <div className="text-sm text-gray-600">Net weight (auto): <b>{computeNet(f).toFixed(3)}g</b></div>

          <div className="text-xs font-semibold text-gray-400 pt-1">CHARGES (₹)</div>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            <Field label="Making code"><input className={inputCls} value={f.making_code || ''} onChange={set('making_code')} placeholder="AJ9.5" /></Field>
            <Field label="Making"><input type="number" step="0.01" className={inputCls} value={f.making_charges} onChange={set('making_charges')} /></Field>
            <Field label="Diamond"><input type="number" step="0.01" className={inputCls} value={f.diamond_charges} onChange={set('diamond_charges')} /></Field>
            <Field label="Rhodium"><input type="number" step="0.01" className={inputCls} value={f.rhodium_charges} onChange={set('rhodium_charges')} /></Field>
            <Field label="Hallmark"><input type="number" step="0.01" className={inputCls} value={f.hallmark_charges} onChange={set('hallmark_charges')} /></Field>
            <Field label="Other"><input type="number" step="0.01" className={inputCls} value={f.other_charges} onChange={set('other_charges')} /></Field>
            <Field label="Supplier wastage %"><input type="number" step="0.1" className={inputCls} value={f.wastage_percent ?? ''} onChange={set('wastage_percent')} /></Field>
            <div className="col-span-2 md:col-span-3">
              <Field label="Other charges description"><input className={inputCls} value={f.other_charges_desc || ''} onChange={set('other_charges_desc')} placeholder="e.g. Enamel, Kundan, Meenakari" /></Field>
            </div>
          </div>

          <div className="text-xs font-semibold text-gray-400 pt-1">SUPPLIER & PHOTOS</div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Field label={`Supplier${imagesRequired ? ' *' : ''}`}>
              <select className={inputCls} value={f.supplier_id || ''} onChange={chooseSupplier}>
                <option value="">Choose supplier</option>
                {suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
              </select>
            </Field>
            <Field label="Supplier purity">
              <select className={inputCls} value={String(f.supplier_purity ?? '')} onChange={chooseSupplierPurity}>
                <option value="">Choose purity</option>
                <option value="92">92 → 916 (22K)</option>
                <option value="84">84 → 833 (20K)</option>
                <option value="75">75 → 750 (18K)</option>
                <option value="58.5">58.5 → 585 (14K)</option>
              </select>
            </Field>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <StockImageField label="Jewellery photo" required={imagesRequired} multiple value={f.image_urls || []} onChange={(value) => setF((current) => ({ ...current, image_urls: value, thumbnail_url: value[0] || null }))} />
            <StockImageField label="Supplier tag photo" required={imagesRequired} value={f.supplier_tag_image_url || ''} onChange={(value) => setF((current) => ({ ...current, supplier_tag_image_url: value }))} />
          </div>

          <div className="text-xs font-semibold text-gray-400 pt-1">HALLMARK & LOCATION</div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Field label="HUID (6 chars)"><input maxLength={10} className={inputCls} value={f.huid || ''} onChange={set('huid')} /></Field>
            <label className="flex items-center gap-2 mt-5">
              <input type="checkbox" checked={!!f.has_bis_hallmark} onChange={set('has_bis_hallmark')} />
              <span className="text-sm">Has BIS hallmark</span>
            </label>
            <Field label="Status">
              <select className={inputCls} value={f.status} onChange={set('status')}>
                {STATUS_OPTIONS.filter((s) => isAdmin || s !== 'melted').map((s) => <option key={s} value={s}>{s}</option>)}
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
            <section className="rounded-lg border border-emerald-200 bg-emerald-50 p-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-emerald-900"><MapPin size={16} /> Tray or box</div>
              <div className="mt-1 text-sm text-emerald-800">{f.storage_location_name || 'Location not assigned'}</div>
              {isAdmin && (f.storage_location_history || []).length > 0 && (
                <div className="mt-3 border-t border-emerald-200 pt-3">
                  <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase text-emerald-900"><History size={14} /> Location history</div>
                  <div className="space-y-2">
                    {[...(f.storage_location_history || [])].reverse().map((entry, index) => (
                      <div key={`${entry.changed_at || 'change'}-${index}`} className="text-xs text-emerald-900">
                        <b>{entry.from || 'Unassigned'}</b> → <b>{entry.to || 'Unassigned'}</b>
                        <span className="ml-2 text-emerald-700">{entry.changed_by || 'Unknown'}{entry.changed_at ? ` · ${new Date(entry.changed_at).toLocaleString('en-IN')}` : ''}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          <div className="flex items-center gap-2 pt-2">
            <button
              onClick={save}
              disabled={saving}
              className="flex items-center gap-1 bg-amber-600 text-white px-4 py-2.5 rounded-lg hover:bg-amber-700 disabled:opacity-50"
            >
              <PackageCheck size={16} /> {saving ? 'Saving…' : (isEdit ? 'Save changes' : 'Create and print tag')}
            </button>
            {isEdit && (
              <button
                onClick={queuePrint}
                disabled={printing || ['sold', 'melted'].includes(f.status) || !!f.invoice_id || !!f.deleted_at}
                className="flex items-center gap-1 border px-4 py-2.5 rounded-lg hover:bg-gray-50 disabled:opacity-50"
              >
                <Printer size={16} /> {printing ? 'Queueing…' : (['tag_printed', 'attached_tallied'].includes(tagState) || f.rfid_epc ? 'Reprint RFID tag' : 'Print RFID tag')}
              </button>
            )}
          </div>

          {isEdit && (
            <div className="border-t pt-4 mt-4 space-y-3">
              <div>
                <div className="text-sm font-semibold">Attach and tally RFID tag</div>
                <div className={`text-xs mt-0.5 ${f.rfid_epc ? 'text-green-700' : 'text-amber-700'}`}>
                  {tagState === 'attached_tallied'
                    ? `Attached tag verified: ${f.rfid_epc}`
                    : tagState === 'tag_printed'
                      ? 'Stick the printed tag on this product, then scan the attached tag.'
                      : 'Waiting for the printer to confirm the tag before attachment.'}
                </div>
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
              {verifyError && <div className="text-sm text-red-700">{verifyError}</div>}
              <button
                onClick={verifyRfid}
                disabled={verifying || !canVerifyAttachedTag || !scannedEpc.trim() || (f.tag_workflow_required && !scannedTid.trim())}
                className="bg-green-700 text-white px-4 py-2.5 rounded-lg hover:bg-green-800 disabled:opacity-50"
              >
                {verifying ? 'Verifying…' : 'Confirm attached tag'}
              </button>
            </div>
          )}
        </div>
      </div>
    </AppLayout>
  );
}
