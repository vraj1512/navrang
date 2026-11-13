import React, { useEffect, useState } from 'react';
import { get, post, put, del } from '../utils/api';
import { toast } from 'sonner';
import { AlertTriangle, CheckCircle2, RefreshCw, Ruler, Tags } from 'lucide-react';

/**
 * TagProfileSettings (ELI5 edition)
 *
 * Pick the tag you are loading, then change its SIZE and where things sit
 * (X = from the left edge, Y = from the top edge) using plain-language fields
 * and a live preview. The printer, EPC scheme, density and speed stay the same
 * between tags - only size + X/Y normally change.
 *
 * Backed by /api/stock/label-profiles.
 */
const clone = (value) => (value === undefined || value === null ? value : JSON.parse(JSON.stringify(value)));

function setDeep(obj, path, value) {
  const next = clone(obj);
  let cursor = next;
  for (let i = 0; i < path.length - 1; i += 1) {
    const key = path[i];
    if (cursor[key] === undefined || cursor[key] === null) cursor[key] = {};
    cursor = cursor[key];
  }
  cursor[path[path.length - 1]] = value;
  return next;
}

function NumField({ label, value, onChange, step = 0.1, min = 0, max = 300, hint }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[11px] font-semibold text-stone-700 dark:text-stone-300">{label}</span>
      <input
        type="number"
        value={value ?? ''}
        step={step}
        min={min}
        max={max}
        onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
        className="w-full px-2 py-1.5 border border-stone-200 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-ring"
      />
      {hint && <span className="text-[10px] leading-snug text-stone-500 dark:text-stone-400">{hint}</span>}
    </label>
  );
}

function TextField({ label, value, onChange, hint, placeholder }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[11px] font-semibold text-stone-700 dark:text-stone-300">{label}</span>
      <input
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full px-2 py-1.5 border border-stone-200 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-ring"
      />
      {hint && <span className="text-[10px] leading-snug text-stone-500 dark:text-stone-400">{hint}</span>}
    </label>
  );
}

function FontSelect({ label, value, onChange }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[11px] font-semibold text-stone-700 dark:text-stone-300">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className="px-2 py-1.5 border border-stone-200 rounded-md text-sm">
        {['1', '2', '3', '4', '5'].map((f) => <option key={f} value={f}>{f}</option>)}
      </select>
    </label>
  );
}

/** A simple to-scale drawing of the label with each element where it will land. */
function TagPreview({ profile, form }) {
  const sizeW = form?.tspl?.size_mm?.[0] || 103;
  const sizeH = form?.tspl?.size_mm?.[1] || 36;
  const layout = form?.layout || {};
  const front = layout.front || {};
  const back = layout.back || {};
  const charges = back.charges || {};
  const logo = layout.logo || {};

  const textX = layout.text_x_mm ?? 0;
  const startY = front.start_y_mm ?? 0;
  const step = front.line_step_mm ?? 3;

  const marks = [
    { kind: 'text', x: textX, y: startY, label: 'Item name', color: '#2563eb' },
    { kind: 'text', x: textX, y: startY + step, label: 'Gross wt', color: '#2563eb' },
    { kind: 'text', x: textX, y: startY + step * 2, label: 'Net wt', color: '#2563eb' },
    { kind: 'text', x: textX, y: startY + step * 3, label: 'Karat+tag', color: '#2563eb' },
    { kind: 'logo', x: logo.x_mm ?? 0, y: logo.y_mm ?? 0, w: logo.width_mm ?? 7, label: 'Logo', color: '#0f172a' },
    { kind: 'text', x: back.huid?.x_mm ?? textX, y: back.huid?.y_mm ?? 0, label: 'HUID', color: '#059669' },
    { kind: 'barcode', x: back.barcode?.x_mm ?? textX, y: back.barcode?.y_mm ?? 0, w: 30, h: 3.5, label: 'Barcode', color: '#059669' },
    { kind: 'text', x: back.size_text?.x_mm ?? 0, y: back.size_text?.y_mm ?? 0, label: 'Size', color: '#059669' },
    { kind: 'text', x: charges.col1_x_mm ?? textX, y: charges.row1_y_mm ?? 0, label: 'Rs', color: '#7c3aed' },
    { kind: 'text', x: charges.col2_x_mm ?? 0, y: charges.row1_y_mm ?? 0, label: 'Rs', color: '#7c3aed' },
    { kind: 'text', x: charges.col1_x_mm ?? textX, y: charges.row2_y_mm ?? 0, label: 'Rs', color: '#7c3aed' },
    { kind: 'text', x: charges.col2_x_mm ?? 0, y: charges.row2_y_mm ?? 0, label: 'Rs', color: '#7c3aed' },
  ];

  return (
    <div className="rounded-lg border border-stone-200 bg-stone-50 p-3">
      <div className="text-[11px] font-semibold text-stone-600 dark:text-stone-300 mb-2">
        Live preview (to scale) — {sizeW} × {sizeH} mm
      </div>
      <svg
        viewBox={`0 0 ${sizeW} ${sizeH}`}
        className="w-full"
        style={{ maxHeight: 220 }}
        preserveAspectRatio="xMidYMid meet"
      >
        {/* the label itself */}
        <rect x="0" y="0" width={sizeW} height={sizeH} fill="#fff" stroke="#cbd5e1" strokeWidth="0.4" vectorEffect="non-scaling-stroke" />
        {/* middle fold guide */}
        <line x1="0" y1={sizeH / 2} x2={sizeW} y2={sizeH / 2} stroke="#e2e8f0" strokeWidth="0.3" strokeDasharray="1.5 1.5" vectorEffect="non-scaling-stroke" />
        {/* the RFID pad (26mm square on the left, per current tag) */}
        <rect x="1" y="1" width={Math.min(26, sizeW)} height={sizeH - 2} fill="none" stroke="#fbbf24" strokeWidth="0.3" strokeDasharray="1 1" vectorEffect="non-scaling-stroke" />

        {marks.map((m, i) => {
          const cx = Math.max(0, Math.min(m.x, sizeW - 0.5));
          const cy = Math.max(0, Math.min(m.y, sizeH - 0.5));
          if (m.kind === 'barcode') {
            return (
              <g key={i}>
                <rect x={cx} y={cy} width={m.w} height={m.h} fill="#ecfdf5" stroke={m.color} strokeWidth="0.3" vectorEffect="non-scaling-stroke" />
                {[0, 1, 2, 3, 4, 5].map((b) => (
                  <line key={b} x1={cx + 1 + b * 4} y1={cy + 0.4} x2={cx + 1 + b * 4} y2={cy + m.h - 0.4} stroke={m.color} strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
                ))}
                <text x={cx} y={cy - 0.4} fontSize="1.6" fill="#059669">Barcode</text>
              </g>
            );
          }
          if (m.kind === 'logo') {
            return (
              <g key={i}>
                <rect x={cx} y={cy} width={m.w} height={6} fill="#f1f5f9" stroke={m.color} strokeWidth="0.3" vectorEffect="non-scaling-stroke" />
                <text x={cx} y={cy + 3.6} fontSize="1.6" fill="#0f172a" textAnchor="middle">{'LOGO'.slice(0, Math.max(1, Math.floor(m.w / 1.2)))}</text>
              </g>
            );
          }
          return (
            <g key={i}>
              <circle cx={cx} cy={cy + 0.8} r="0.5" fill={m.color} />
              <text x={cx + 1} y={cy + 1.3} fontSize="1.6" fill={m.color}>{m.label}</text>
            </g>
          );
        })}
      </svg>
      <div className="text-[10px] text-stone-500 dark:text-stone-400 mt-1 leading-snug">
        Blue = front flap · Green = back flap · Purple = money boxes · Yellow dashed = RFID chip area.
        This is a guide, not a perfect mock-up — always print one tag to confirm.
      </div>
    </div>
  );
}

export default function TagProfileSettings() {
  const [list, setList] = useState(null);
  const [profile, setProfile] = useState(null);
  const [form, setForm] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [srkReference, setSrkReference] = useState(null);
  const [busy, setBusy] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(true);
  const [showAddTag, setShowAddTag] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  const [newTagCopyFrom, setNewTagCopyFrom] = useState('');
  const [adding, setAdding] = useState(false);
  const [showData, setShowData] = useState(false);
  const [printerData, setPrinterData] = useState(null);
  const [dataLoading, setDataLoading] = useState(false);

  const loadList = async (selectName) => {
    const res = await get('/stock/label-profiles');
    setList(res.data);
    const want = selectName
      || res.data.profiles.find((p) => p.is_active)?.profile
      || res.data.profiles[0]?.profile;
    if (want) await openProfile(want);
  };

  const openProfile = async (name) => {
    const requests = [get(`/stock/label-profiles/${name}`)];
    if (name !== 'srk_tags' && !srkReference) requests.push(get('/stock/label-profiles/srk_tags'));
    const [res, reference] = await Promise.all(requests);
    if (reference) setSrkReference(reference.data);
    const nextProfile = res.data;
    setProfile(nextProfile);
    setForm(clone(nextProfile));
    setDirty(false);
    setShowData(false);
    setPrinterData(null);
  };

  useEffect(() => {
    loadList().catch(() => toast.error('Failed to load tag profiles'));
  }, []);

  const patch = (path, value) => {
    setDirty(true);
    setForm((prev) => setDeep(prev, path, value));
  };

  const copySrkLayout = () => {
    if (!srkReference || !form) return;
    const next = clone(form);
    next.tspl = clone(srkReference.tspl);
    next.epc_encoding = clone(srkReference.epc_encoding);
    next.layout = clone(srkReference.layout);
    next.logo = clone(srkReference.logo);
    toast.success('SRK working layout copied. Change only what Tagway needs.');
    setDirty(true);
    setForm(next);
  };

  const useThisTag = async (name) => {
    setBusy(true);
    try {
      await put('/stock/label-profiles/active', { name });
      toast.success(`Printing will now use "${name}"`);
      await loadList(name);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Could not switch tag');
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setBusy(true);
    try {
      const payload = {
        display_name: form.display_name,
        verified: !!form.verified,
        tspl: {
          size_mm: form.tspl?.size_mm,
          gap_inch: form.tspl?.gap_inch,
          direction: form.tspl?.direction,
          density: form.tspl?.density,
          speed: form.tspl?.speed,
          reference_mm: form.tspl?.reference_mm,
          print_sets: form.tspl?.print_sets,
          clear_buffer: form.tspl?.clear_buffer,
        },
        epc_encoding: { prefix_hex: form.epc_encoding?.prefix_hex },
        layout: form.layout,
        tag: {
          chip: form.tag?.chip,
          protocol: form.tag?.protocol,
          tid_bits: form.tag?.tid_bits,
          epc_memory_bits: form.tag?.epc_memory_bits,
          frequency_mhz: form.tag?.frequency_mhz,
        },
        notes: form.notes,
      };
      const res = await put(`/stock/label-profiles/${form.profile}`, payload);
      setProfile(res.data);
      setForm(clone(res.data));
      setDirty(false);
      toast.success('Tag settings saved');
      await loadList(form.profile);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Could not save tag settings');
    } finally {
      setBusy(false);
    }
  };

  const reset = async () => {
    setBusy(true);
    try {
      const res = await post(`/stock/label-profiles/${form.profile}/reset`, {});
      setProfile(res.data);
      setForm(clone(res.data));
      setDirty(false);
      toast.success('Reverted to shipped defaults');
      await loadList(form.profile);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Could not reset');
    } finally {
      setBusy(false);
    }
  };

  const addTag = async () => {
    setAdding(true);
    try {
      const res = await post('/stock/label-profiles', {
        name: newTagName,
        display_name: newTagName,
        copy_from: newTagCopyFrom || undefined,
      });
      toast.success(`Tag "${res.data.profile}" created`);
      setShowAddTag(false);
      setNewTagName('');
      await loadList(res.data.profile);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Could not create tag');
    } finally {
      setAdding(false);
    }
  };

  const deleteTag = async () => {
    if (!window.confirm(`Delete tag "${form.profile}"? This cannot be undone.`)) return;
    setBusy(true);
    try {
      await del(`/stock/label-profiles/${form.profile}`);
      toast.success('Tag deleted');
      await loadList();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Could not delete tag');
    } finally {
      setBusy(false);
    }
  };

  const loadData = async () => {
    if (showData) {
      setShowData(false);
      return;
    }
    setDataLoading(true);
    try {
      const res = await post(`/stock/label-profiles/${form.profile}/preview`, {});
      setPrinterData(res.data);
      setShowData(true);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Could not build printer data');
    } finally {
      setDataLoading(false);
    }
  };

  if (!list || !list.profiles?.length) return null;

  const back = form?.layout?.back || {};
  const front = form?.layout?.front || {};
  const charges = back.charges || {};
  const barcode = back.barcode || {};
  const logo = form?.layout?.logo || {};
  const currentList = list.profiles.find((p) => p.profile === form?.profile);
  const isCustom = !!currentList?.custom;
  const todoTune = profile?.TODO_TUNE || profile?.todo_tune || [];
  const phys = form?.tag?.physical || {};
  const hasUnsavedChanges = dirty;
  const isLearningTag = !!form && form.profile !== 'srk_tags' && !!srkReference;

  return (
    <section className="bg-white border border-stone-200 rounded-xl p-4" data-testid="tag-profile-settings">
      <div className="flex items-start gap-3 mb-3">
        <div className="w-10 h-10 rounded-lg bg-[#F1ECE3] dark:bg-[#2A231D] flex items-center justify-center flex-shrink-0">
          <Ruler size={20} className="text-[#5C4A3F] dark:text-[#CBBBA9]" />
        </div>
        <div className="flex-1">
          <h2 className="text-sm font-bold text-stone-900 dark:text-stone-100">Tag &amp; Label Size</h2>
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
            Start with the green <strong>SRK current tag</strong>. It is the shop-tested example.
            Select <strong>Tagway</strong> to copy its working layout, then change only the values that
            are different on the Tagway roll. The drawing updates immediately; printing uses the saved profile.
          </p>
        </div>
      </div>

      {/* STEP 1: pick the tag */}
      <div className="text-[11px] font-bold text-stone-700 dark:text-stone-300 mb-2">STEP 1 — Select the roll you loaded</div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-4">
        {list.profiles.map((p) => (
          <button
            key={p.profile}
            onClick={() => openProfile(p.profile)}
            type="button"
            className={`text-left p-3 rounded-lg border transition-colors ${
              profile?.profile === p.profile
                ? 'border-border bg-[#F1ECE3] dark:bg-[#2A231D]'
                : 'border-stone-200 hover:bg-stone-50'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-stone-800 dark:text-stone-100">{p.display_name || p.profile}</span>
              {p.is_active ? (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))] font-semibold">
                  PRINTING NOW
                </span>
              ) : <span className="text-[10px] font-semibold text-stone-500 dark:text-stone-400">EDIT</span>}
            </div>
            <div className="text-[11px] text-stone-500 dark:text-stone-400 mt-1">
              {p.size_mm ? `${p.size_mm[0]} × ${p.size_mm[1]} mm` : 'size not set'} · {p.chip || 'chip unknown'}
            </div>
            {(p.protocol || p.epc_memory_bits) && (
              <div className="text-[10px] text-stone-500 dark:text-stone-400 mt-1">
                {p.protocol || 'RFID protocol unknown'} · EPC {p.epc_memory_bits || '?'} bits
              </div>
            )}
            <div className="flex items-center gap-2 mt-1">
              {p.verified ? (
                <span className="text-[10px] text-[hsl(var(--success))] flex items-center gap-1">
                  <CheckCircle2 size={11} /> tested
                </span>
              ) : (
                <span className="text-[10px] text-[#7A591D] dark:text-[#C89B4B] flex items-center gap-1">
                  <AlertTriangle size={11} /> not tested yet
                </span>
              )}
              {p.has_override && <span className="text-[10px] text-stone-500 dark:text-stone-400">edited</span>}
            </div>
          </button>
        ))}
      </div>

      <div className="mb-4 rounded-lg border border-border bg-[#F1ECE3] dark:bg-[#2A231D] px-3 py-2 text-[11px] leading-relaxed text-[#5C4A3F] dark:text-[#CBBBA9]">
        <strong>How this works:</strong> choosing a card opens that tag's settings only.
        After saving, choose <strong>Use this tag for printing</strong>. The Stock list selector then
        sends that exact profile with the print request, so Tagway cannot silently use SRK settings.
      </div>

      <div className="mb-4">
        {!showAddTag ? (
          <button
            onClick={() => {
              setShowAddTag(true);
              setNewTagCopyFrom(form?.profile || list.profiles[0]?.profile || '');
            }}
            className="text-xs font-semibold text-[#5C4A3F] dark:text-[#CBBBA9] hover:text-[#5C4A3F] dark:hover:text-[#CBBBA9]"
          >
            + Add a new tag (copies an existing one)
          </button>
        ) : (
          <div className="p-3 rounded-lg border border-border bg-muted">
            <div className="text-[11px] font-bold text-[#5C4A3F] dark:text-[#CBBBA9] mb-2">New tag</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-semibold text-stone-700 dark:text-stone-300">Name</span>
                <input
                  value={newTagName}
                  onChange={(e) => setNewTagName(e.target.value)}
                  placeholder="e.g. Tagway 68x26"
                  className="px-2 py-1.5 border border-stone-200 rounded-md text-sm"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-semibold text-stone-700 dark:text-stone-300">Copy settings from</span>
                <select
                  value={newTagCopyFrom}
                  onChange={(e) => setNewTagCopyFrom(e.target.value)}
                  className="px-2 py-1.5 border border-stone-200 rounded-md text-sm"
                >
                  {list.profiles.map((p) => (
                    <option key={p.profile} value={p.profile}>{p.display_name || p.profile}</option>
                  ))}
                </select>
              </label>
              <div className="flex items-end gap-2">
                <button
                  onClick={addTag}
                  disabled={adding || !newTagName.trim()}
                  className="px-3 py-2 rounded-lg text-sm font-semibold bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] disabled:opacity-50"
                >
                  {adding ? 'Creating…' : 'Create'}
                </button>
                <button
                  onClick={() => setShowAddTag(false)}
                  className="px-3 py-2 rounded-lg text-sm font-semibold border border-stone-200 text-stone-600 dark:text-stone-300"
                >
                  Cancel
                </button>
              </div>
            </div>
            <div className="text-[10px] text-stone-500 dark:text-stone-400 mt-1">
              Name it after the tag (e.g. “Tagway 68x26”). You then set its size and X/Y on the next screen.
            </div>
          </div>
        )}
      </div>

      {form && (
        <div className="border-t border-stone-100 pt-3">
          <div className="flex items-center justify-between mb-3">
            <div className="text-sm font-semibold text-stone-800 dark:text-stone-100">
              STEP 2 — Adjust “{form.display_name || form.profile}”
            </div>
            <div className="flex items-center gap-2">
              {isCustom && !profile?.is_active && (
                <button
                  onClick={deleteTag}
                  disabled={busy}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-[hsl(var(--destructive)/0.3)] text-destructive hover:bg-[hsl(var(--destructive)/0.08)] disabled:opacity-50"
                >
                  Delete tag
                </button>
              )}
              {!profile?.is_active && (
                <button
                  onClick={() => useThisTag(form.profile)}
                  disabled={busy}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] disabled:opacity-50"
                >
                  Use this tag for printing
                </button>
              )}
            </div>
          </div>

          {isLearningTag && (
            <div className="mb-3 rounded-lg border border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.08)] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-[hsl(var(--success))]">Learn from the working SRK tag</div>
                  <div className="mt-1 text-[11px] text-[hsl(var(--success))]">
                    SRK is the known-good reference. Copy its layout into {form.display_name || 'this tag'},
                    then edit the Tagway size, gap, and positions below.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={copySrkLayout}
                  className="rounded-lg border border-[hsl(var(--success)/0.3)] bg-white px-3 py-1.5 text-xs font-semibold text-[hsl(var(--success))] hover:bg-[hsl(var(--success)/0.08)]"
                >
                  Copy SRK layout
                </button>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 text-[10px] text-[hsl(var(--success))] sm:grid-cols-4">
                <span>SRK printer: {srkReference.tspl?.size_mm?.join(' × ')} mm</span>
                <span>SRK gap: {srkReference.tspl?.gap_inch?.[0]} in</span>
                <span>SRK direction: {srkReference.tspl?.direction}</span>
                <span>SRK speed/density: {srkReference.tspl?.speed}/{srkReference.tspl?.density}</span>
              </div>
            </div>
          )}

          {!profile?.verified && todoTune.length > 0 && (
            <div className="mb-3 p-3 bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] border border-[#D9C9A8] dark:border-[#4A3D2A] rounded-lg">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#7A591D] dark:text-[#C89B4B] mb-1">
                <AlertTriangle size={13} /> This tag is not tested yet. Please check:
              </div>
              <ul className="list-disc ml-5 text-[11px] text-[#7A591D] dark:text-[#C89B4B] space-y-0.5">
                {todoTune.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          <TagPreview profile={profile} form={form} />
          <div className="mt-2 rounded-md bg-stone-50 px-3 py-2 text-[11px] text-stone-600 dark:text-stone-300" role="status">
            {hasUnsavedChanges
              ? 'Live preview is showing unsaved edits. Save before printing.'
              : 'Live preview matches the saved profile.'}
          </div>

          <div className="mt-2">
            <button
              onClick={loadData}
              disabled={dataLoading}
              className="text-xs font-semibold text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-stone-100"
            >
              {dataLoading
                ? 'Loading…'
                : showData
                  ? 'Hide printer data'
                  : 'Show saved printer commands'}
            </button>
            {showData && printerData && (
              <div>
                <div className="text-[10px] text-stone-500 dark:text-stone-400 mt-1">
                  RFID code to write: <span className="font-mono text-stone-700 dark:text-stone-300">{printerData.rfid_epc}</span>
                </div>
                <pre className="mt-1 max-h-64 overflow-auto rounded-lg bg-stone-900 text-stone-100 text-[10px] p-3">{printerData.tspl}</pre>
              </div>
            )}
          </div>

          {/* Size + printer basics */}
          <div className="mt-4">
            <div className="text-[11px] font-bold text-stone-700 dark:text-stone-300 mb-2">STEP 2 — Change the physical roll settings</div>
            <div className="text-[10px] text-stone-500 dark:text-stone-400 mb-2">
              {(phys.label_width_mm || phys.label_length_mm) && (
                <>
                  Supplier sticker: {phys.label_width_mm ?? '?'} × {phys.label_length_mm ?? '?'} mm
                  {phys.liner_width_mm ? ` on a ${phys.liner_width_mm} mm liner` : ''}.{' '}
                </>
              )}
              This must match the media loaded in the printer. It is not always the sticker's own width.
              For Tagway, measure the roll first. Do not guess, and keep <strong>verified</strong> off until a real print and scan passes.
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <NumField
                label="Printer width (mm)"
                value={form.tspl?.size_mm?.[0]}
                hint="The SIZE value the printer expects for this roll. 103 on your current tags."
                onChange={(v) => patch(['tspl', 'size_mm', 0], v)}
              />
              <NumField
                label="Printer height (mm)"
                value={form.tspl?.size_mm?.[1]}
                hint="The SIZE height, in the feed direction. 36 on your current tags."
                onChange={(v) => patch(['tspl', 'size_mm', 1], v)}
              />
              <NumField
                label="Gap between stickers (inch)"
                value={form.tspl?.gap_inch?.[0]}
                step={0.01}
                max={1}
                hint="Clear space on the roll. 0.18 inch ≈ 4.5 mm. Leave unless it misfeeds."
                onChange={(v) => patch(['tspl', 'gap_inch', 0], v)}
              />
              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-semibold text-stone-700 dark:text-stone-300">Feed direction</span>
                <select
                  value={form.tspl?.direction ?? 1}
                  onChange={(e) => patch(['tspl', 'direction'], Number(e.target.value))}
                  className="w-full px-2 py-1.5 border border-stone-200 rounded-md text-sm"
                >
                  <option value={0}>0</option>
                  <option value={1}>1 (your current tags)</option>
                </select>
                <span className="text-[10px] leading-snug text-stone-500 dark:text-stone-400">Which way the tag is fed. Leave at 1 unless the tag prints upside-down.</span>
              </label>
              <NumField
                label="Ink darkness (density)"
                value={form.tspl?.density}
                step={1}
                min={1}
                max={15}
                hint="Higher = darker print. 12 is what you use."
                onChange={(v) => patch(['tspl', 'density'], v)}
              />
              <NumField
                label="Print speed"
                value={form.tspl?.speed}
                step={1}
                min={1}
                max={12}
                hint="Lower = cleaner but slower. 3 is what you use."
                onChange={(v) => patch(['tspl', 'speed'], v)}
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="mt-4 text-xs font-semibold text-[#5C4A3F] dark:text-[#CBBBA9] hover:text-[#5C4A3F] dark:hover:text-[#CBBBA9]"
          >
            {showAdvanced ? 'Hide X/Y positions' : 'Show X/Y positions (where things sit)'}
          </button>

          {showAdvanced && (
            <div className="mt-3 space-y-4">
              <div className="p-3 rounded-lg bg-muted border border-border">
                <div className="text-[11px] font-bold text-[#5C4A3F] dark:text-[#CBBBA9] mb-2">FRONT (top half) — the words and the logo</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <NumField label="Text X (mm)" value={form.layout?.text_x_mm} hint="How far the words start from the LEFT." onChange={(v) => patch(['layout', 'text_x_mm'], v)} />
                  <NumField label="First line Y (mm)" value={front.start_y_mm} hint="How far the first word starts from the TOP." onChange={(v) => patch(['layout', 'front', 'start_y_mm'], v)} />
                  <NumField label="Space between lines (mm)" value={front.line_step_mm} step={0.1} min={0.1} hint="Bigger = lines further apart going down." onChange={(v) => patch(['layout', 'front', 'line_step_mm'], v)} />
                </div>
              </div>

              <div className="p-3 rounded-lg bg-[hsl(var(--success)/0.1)] border border-[hsl(var(--success)/0.3)]">
                <div className="text-[11px] font-bold text-[hsl(var(--success))] mb-2">BACK (bottom half) — HUID, barcode, size, money boxes</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <NumField label="HUID X (mm)" value={back.huid?.x_mm} onChange={(v) => patch(['layout', 'back', 'huid', 'x_mm'], v)} />
                  <NumField label="HUID Y (mm)" value={back.huid?.y_mm} onChange={(v) => patch(['layout', 'back', 'huid', 'y_mm'], v)} />
                  <NumField label="Barcode X (mm)" value={back.barcode?.x_mm} hint="LEFT position of the barcode." onChange={(v) => patch(['layout', 'back', 'barcode', 'x_mm'], v)} />
                  <NumField label="Barcode Y (mm)" value={back.barcode?.y_mm} hint="TOP position of the barcode." onChange={(v) => patch(['layout', 'back', 'barcode', 'y_mm'], v)} />
                  <NumField label="Size text X (mm)" value={back.size_text?.x_mm} onChange={(v) => patch(['layout', 'back', 'size_text', 'x_mm'], v)} />
                  <NumField label="Size text Y (mm)" value={back.size_text?.y_mm} onChange={(v) => patch(['layout', 'back', 'size_text', 'y_mm'], v)} />
                  <NumField label="Barcode bar height" value={barcode.height} step={1} min={10} max={200} hint="Taller bars = easier to scan. 34 is current." onChange={(v) => patch(['layout', 'back', 'barcode', 'height'], v)} />
                  <NumField label="Barcode thin bar" value={barcode.narrow} step={1} min={1} max={4} hint="Thin bar width. 2 is current." onChange={(v) => patch(['layout', 'back', 'barcode', 'narrow'], v)} />
                  <NumField label="Barcode thick bar" value={barcode.wide} step={1} min={1} max={4} hint="Thick bar width. 2 is current." onChange={(v) => patch(['layout', 'back', 'barcode', 'wide'], v)} />
                  <NumField label="Money box left X (mm)" value={charges.col1_x_mm} onChange={(v) => patch(['layout', 'back', 'charges', 'col1_x_mm'], v)} />
                  <NumField label="Money box right X (mm)" value={charges.col2_x_mm} onChange={(v) => patch(['layout', 'back', 'charges', 'col2_x_mm'], v)} />
                  <NumField label="Money box top row Y (mm)" value={charges.row1_y_mm} onChange={(v) => patch(['layout', 'back', 'charges', 'row1_y_mm'], v)} />
                  <NumField label="Money box bottom row Y (mm)" value={charges.row2_y_mm} onChange={(v) => patch(['layout', 'back', 'charges', 'row2_y_mm'], v)} />
                  <NumField label="Max money boxes" value={charges.max_items} step={1} min={0} max={8} hint="How many Rs amounts can print. 4 is current." onChange={(v) => patch(['layout', 'back', 'charges', 'max_items'], v)} />
                </div>
              </div>

              <div className="p-3 rounded-lg bg-stone-50 border border-stone-200">
                <div className="text-[11px] font-bold text-stone-700 dark:text-stone-300 mb-2">LOGO (NJ mark)</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <NumField label="Logo X (mm)" value={logo.x_mm} hint="LEFT position of the logo." onChange={(v) => patch(['layout', 'logo', 'x_mm'], v)} />
                  <NumField label="Logo Y (mm)" value={logo.y_mm} hint="TOP position of the logo." onChange={(v) => patch(['layout', 'logo', 'y_mm'], v)} />
                  <NumField label="Logo width (mm)" value={logo.width_mm} min={0.1} hint="How wide the logo prints. Height follows automatically." onChange={(v) => patch(['layout', 'logo', 'width_mm'], v)} />
                  <NumField label="Logo max height (mm)" value={logo.max_height_mm} min={0.5} hint="Safety cap so a tall logo cannot overflow the tag." onChange={(v) => patch(['layout', 'logo', 'max_height_mm'], v)} />
                </div>
              </div>

              <div className="p-3 rounded-lg bg-amber-50/50 border border-amber-100">
                <div className="text-[11px] font-bold text-[#7A591D] dark:text-[#C89B4B] mb-2">FONTS (the size of the printed words)</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <FontSelect label="Front lines" value={front.font ?? '3'} onChange={(v) => patch(['layout', 'front', 'font'], v)} />
                  <FontSelect label="HUID" value={back.huid?.font ?? '3'} onChange={(v) => patch(['layout', 'back', 'huid', 'font'], v)} />
                  <FontSelect label="Size text" value={back.size_text?.font ?? '3'} onChange={(v) => patch(['layout', 'back', 'size_text', 'font'], v)} />
                  <FontSelect label="Money boxes" value={charges.font ?? '2'} onChange={(v) => patch(['layout', 'back', 'charges', 'font'], v)} />
                </div>
                <div className="text-[10px] text-stone-500 dark:text-stone-400 mt-1">
                  1 = smallest, 5 = biggest. Your current tags use 3 for the words and 2 for the money boxes.
                </div>
              </div>

              <div className="p-3 rounded-lg bg-stone-50 border border-stone-200">
                <div className="text-[11px] font-bold text-stone-700 dark:text-stone-300 mb-2">PRINTER EXTRAS (rarely changed)</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <NumField label="Reference X (mm)" value={form.tspl?.reference_mm?.[0]} hint="Start-of-print offset. Leave 0." onChange={(v) => patch(['tspl', 'reference_mm', 0], v)} />
                  <NumField label="Reference Y (mm)" value={form.tspl?.reference_mm?.[1]} hint="Leave 0 unless the whole layout is shifted." onChange={(v) => patch(['tspl', 'reference_mm', 1], v)} />
                  <NumField label="Copies per tag" value={form.tspl?.print_sets?.[0]} step={1} min={1} max={99} hint="Normally 1." onChange={(v) => patch(['tspl', 'print_sets', 0], v)} />
                </div>
                <label className="flex items-center gap-2 mt-2 text-xs text-stone-600 dark:text-stone-300">
                  <input
                    type="checkbox"
                    checked={form.tspl?.clear_buffer !== false}
                    onChange={(e) => patch(['tspl', 'clear_buffer'], e.target.checked)}
                    className="rounded border-stone-300"
                  />
                  Clear printer memory before each tag (leave on)
                </label>
              </div>

              <div className="p-3 rounded-lg bg-muted border border-border">
                <div className="text-[11px] font-bold text-[#5C4A3F] dark:text-[#CBBBA9] mb-2">TAG FACTS (for your reference — does not change printing)</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <TextField label="Inlay / protocol" value={form.tag?.protocol} placeholder="ISO/IEC 18000-6C · EPCglobal Class 1 Gen 2" hint="The RFID air-interface standard printed by the supplier." onChange={(v) => patch(['tag', 'protocol'], v)} />
                  <TextField label="Chip" value={form.tag?.chip} placeholder="e.g. Alien Higgs 10" hint="What the supplier says the chip is." onChange={(v) => patch(['tag', 'chip'], v)} />
                  <NumField label="TID bits (blank = unsure)" value={form.tag?.tid_bits} step={1} min={0} max={4096} hint="The scanner needs a TID to verify. Type 96 if present, 0 if the chip has none." onChange={(v) => patch(['tag', 'tid_bits'], v)} />
                  <NumField label="EPC memory (bits)" value={form.tag?.epc_memory_bits} step={1} min={0} max={4096} hint="96 or 128 for these tags." onChange={(v) => patch(['tag', 'epc_memory_bits'], v)} />
                  <TextField label="Frequency (MHz)" value={form.tag?.frequency_mhz} placeholder="860-960" onChange={(v) => patch(['tag', 'frequency_mhz'], v)} />
                </div>
                <label className="flex flex-col gap-1 mt-3">
                  <span className="text-[11px] font-semibold text-stone-700 dark:text-stone-300">Notes</span>
                  <textarea
                    value={form.notes ?? ''}
                    onChange={(e) => patch(['notes'], e.target.value)}
                    rows={2}
                    placeholder="Anything the supplier told you about this tag."
                    className="w-full px-2 py-1.5 border border-stone-200 rounded-md text-sm resize-none"
                  />
                </label>
              </div>
            </div>
          )}

          <label className="flex items-center gap-2 mt-4 text-xs text-stone-600 dark:text-stone-300">
            <input
              type="checkbox"
              checked={!!form.verified}
              onChange={(e) => patch(['verified'], e.target.checked)}
              className="rounded border-stone-300"
            />
            I printed one tag with these settings and the scanner read it back correctly.
          </label>

          <div className="flex items-center gap-2 mt-3">
            <button
              onClick={save}
              disabled={busy}
              className="flex-1 px-4 py-2.5 bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] rounded-lg text-sm font-semibold disabled:opacity-50"
            >
              {busy ? 'Saving…' : hasUnsavedChanges ? 'Save changes' : 'Saved'}
            </button>
            <button
              onClick={reset}
              disabled={busy}
              className="px-4 py-2.5 border border-stone-200 hover:bg-stone-50 rounded-lg text-sm font-semibold text-stone-600 dark:text-stone-300 disabled:opacity-50"
            >
              <RefreshCw size={14} className="inline mr-1" /> Undo edits
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
