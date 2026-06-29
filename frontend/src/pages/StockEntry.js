import React, { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ChevronLeft, Save, Printer } from 'lucide-react';
import { get, post, patch } from '../utils/api';
import { toast } from 'sonner';
import AppLayout from '../components/AppLayout';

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
  hallmark_charges: '', other_charges: '', other_charges_desc: '',
  huid: '', has_bis_hallmark: false, size: '',
  status: 'pending_hallmark', location: 'showroom', shelf: '',
  supplier_id: '', supplier_batch: '', po_number: '', notes: '',
};

const Field = ({ label, children }) => (
  <label className="block">
    <span className="text-xs text-gray-500">{label}</span>
    {children}
  </label>
);
const inputCls = 'mt-0.5 w-full border rounded-lg px-2 py-2 text-sm';

export default function StockEntry() {
  const navigate = useNavigate();
  const { tagNumber } = useParams();
  const isEdit = !!tagNumber;

  const [f, setF] = useState(BLANK);
  const [loading, setLoading] = useState(isEdit);
  const [saving, setSaving] = useState(false);
  const [nextTag, setNextTag] = useState(null);

  const set = (k) => (e) => {
    const v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setF((prev) => ({ ...prev, [k]: v }));
  };

  useEffect(() => {
    if (isEdit) {
      get(`/stock/${tagNumber}`)
        .then((it) => setF({ ...BLANK, ...it }))
        .catch(() => toast.error('Could not load item'))
        .finally(() => setLoading(false));
    } else {
      get('/stock/tag/next').then((r) => setNextTag(r.tag_number)).catch(() => {});
    }
  }, [isEdit, tagNumber]);

  // numeric fields converted to numbers; empty → omit/0
  function buildPayload() {
    const numKeys = [
      'gross_weight_grams', 'less_weight_grams', 'packaging_weight_grams', 'melting_ghat_grams',
      'net_weight_grams', 'making_charges', 'diamond_charges', 'rhodium_charges',
      'hallmark_charges', 'other_charges',
    ];
    const p = { ...f, net_weight_grams: computeNet(f) };
    numKeys.forEach((k) => { p[k] = Number(p[k]) || 0; });
    return p;
  }

  function validate() {
    if (!f.item_name.trim()) return 'Item name is required';
    if (!f.category.trim()) return 'Category is required';
    if (!f.purity.trim()) return 'Purity is required';
    if (!f.touch.trim()) return 'Touch is required';
    if (!(Number(f.gross_weight_grams) > 0)) return 'Gross weight must be greater than 0';
    return null;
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
        const created = await post('/stock', buildPayload());
        toast.success(`Created tag #${created.tag_number}`);
        navigate('/stock');
      }
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <AppLayout><div className="p-6 text-center text-gray-400">Loading…</div></AppLayout>;
  }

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
                {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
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

          <div className="flex items-center gap-2 pt-2">
            <button
              onClick={save}
              disabled={saving}
              className="flex items-center gap-1 bg-amber-600 text-white px-4 py-2.5 rounded-lg hover:bg-amber-700 disabled:opacity-50"
            >
              <Save size={16} /> {saving ? 'Saving…' : (isEdit ? 'Save changes' : 'Create item')}
            </button>
            {isEdit && (
              <button
                onClick={async () => {
                  try {
                    const r = await get(`/stock/${tagNumber}/zpl`);
                    const blob = new Blob([r.zpl || ''], { type: 'text/plain' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a'); a.href = url; a.download = `tag-${tagNumber}.zpl`;
                    document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
                    toast.success('Label downloaded — send to Zebra ZD220');
                  } catch { toast.error('Could not generate label'); }
                }}
                className="flex items-center gap-1 border px-4 py-2.5 rounded-lg hover:bg-gray-50"
              >
                <Printer size={16} /> Print label
              </button>
            )}
          </div>
        </div>
      </div>
    </AppLayout>
  );
}
