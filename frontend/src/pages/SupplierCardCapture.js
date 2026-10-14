import React, { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import AppLayout from '../components/AppLayout';
import { post, postFormData } from '../utils/api';
import { Card } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Camera, Loader2, RefreshCw, Save, Trash2, AlertTriangle, CheckCircle2, FlipHorizontal } from 'lucide-react';

/**
 * Exhibition card capture (Option A).
 *
 * Visiting cards have TWO sides and the information is split across them: the
 * firm and the person are usually on the front, the address, GSTIN and bank
 * details on the back. Both sides are photographed, OCR'd on our own server
 * (free) and merged. Nothing is saved until the human confirms.
 *
 * Any text the OCR read that fitted no field is not thrown away: it is listed
 * so it can be labelled, and the full raw text is always stored with the
 * supplier.
 */
const CATEGORIES = [
  'RING', 'TOPS', 'PENDANT SET', 'CHAIN', 'BRACELET', 'HALFSET',
  'BANGLES', 'MANGALSUTRA', 'KANSER', 'PENDANT', 'RAJWADI', 'POCHO',
];

/** What a leftover line of OCR text can be labelled as. */
const EXTRA_LABELS = [
  { value: 'notes', label: 'Keep as note' },
  { value: 'bank', label: 'Bank / UPI details' },
  { value: 'gstin', label: 'It is the GSTIN' },
  { value: 'phone', label: 'It is a phone number' },
  { value: 'address', label: 'Part of the address' },
  { value: 'ignore', label: 'Ignore it' },
];

const emptySide = () => ({ preview: null, file: null });

/**
 * Below this the server could not really read the photo, and returns empty
 * fields plus a retake request. Mirrors MIN_USABLE_TEXT_QUALITY on the server.
 */
const MIN_OCR_QUALITY = 0.35;

const emptyCard = () => ({
  key: Math.random().toString(36).slice(2),
  front: emptySide(),
  back: emptySide(),
  fields: {
    name: '', firm_name: '', contact: '', alternate_contact: '', gst_number: '',
    address: '', city: '', state: 'Gujarat', pin_code: '',
  },
  specialities: [],
  booth: '',
  event: '',
  making_charge: '',
  wastage_percent: '',
  notes: '',
  warnings: [],
  // Text OCR read that fitted no field, with the label the user chose for it.
  extra: [],
  rawText: '',
  rawTextBack: '',
  status: 'idle', // idle | reading | ready | error
  errorText: '',
});

export default function SupplierCardCapture() {
  const navigate = useNavigate();
  const [cards, setCards] = useState([]);
  const [saving, setSaving] = useState(false);
  const frontRefs = useRef({});
  const backRefs = useRef({});

  const updateCard = (key, patch) =>
    setCards(prev => prev.map(c => (c.key === key ? { ...c, ...patch } : c)));

  const updateField = (key, name, value) =>
    setCards(prev => prev.map(c =>
      c.key === key ? { ...c, fields: { ...c.fields, [name]: value } } : c
    ));

  const toggleSpeciality = (key, cat) =>
    setCards(prev => prev.map(c => {
      if (c.key !== key) return c;
      const has = c.specialities.includes(cat);
      return {
        ...c,
        specialities: has ? c.specialities.filter(s => s !== cat) : [...c.specialities, cat],
      };
    }));

  const setExtraLabel = (key, index, label) =>
    setCards(prev => prev.map(c => {
      if (c.key !== key) return c;
      const extra = c.extra.map((item, i) => (i === index ? { ...item, label } : item));
      return { ...c, extra };
    }));

  const readFile = (file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

  /**
   * Photograph one side, then re-run OCR across BOTH sides so the server can
   * merge them. Re-sending the front alongside a new back keeps this stateless.
   */
  const capture = async (key, file, side) => {
    if (!file) return;

    let preview;
    try {
      preview = await readFile(file);
    } catch {
      toast.error('Could not open that photo');
      return;
    }

    updateCard(key, side === 'back'
      ? { back: { preview, file } }
      : { front: { preview, file } });

    await runOcr(key, side === 'back' ? { back: { preview, file } } : { front: { preview, file } });
  };

  const runOcr = async (key, override) => {
    const card = cards.find(c => c.key === key);
    if (!card) return;
    const next = { ...card, ...(override || {}) };
    const frontFile = next.front?.file;
    const backFile = next.back?.file;
    // At least one side must be present. If the user only took the back, send it
    // as the primary image rather than refusing to read the card.
    const primary = frontFile || backFile;
    if (!primary) return;

    updateCard(key, { status: 'reading', errorText: '' });

    try {
      const fd = new FormData();
      fd.append('image', primary, primary.name || 'card-front.jpg');
      if (frontFile && backFile) {
        fd.append('image_back', backFile, backFile.name || 'card-back.jpg');
      }

      // postFormData compresses the photos before upload, so this is fast on
      // shop Wi-Fi and stays under any proxy body limit.
      const data = await postFormData('/suppliers/card-capture', fd);
      const incoming = data.fields || {};
      const warnings = data.warnings || [];
      const quality = typeof data.quality === 'number' ? data.quality : 1;
      // An unreadable photo comes back with empty fields. Showing that as
      // "read — review below" would hide the fact that nothing was recognised.
      const unreadable = quality < MIN_OCR_QUALITY;

      updateCard(key, {
        status: unreadable ? 'error' : 'ready',
        errorText: unreadable ? (warnings[0] || 'Could not read this card') : '',
        fields: {
          name: incoming.name || '',
          firm_name: incoming.firm_name || '',
          contact: incoming.contact || '',
          alternate_contact: incoming.alternate_contact || '',
          gst_number: incoming.gst_number || '',
          address: incoming.address || '',
          city: incoming.city || '',
          state: incoming.state || '',
          pin_code: incoming.pin_code || '',
        },
        warnings,
        // Default every leftover line to "keep as note" — nothing is dropped
        // unless the human explicitly ignores it.
        extra: unreadable
          ? []
          : (data.unmatched_lines || []).map(text => ({ text, label: 'notes' })),
        rawText: data.raw_text || '',
        rawTextBack: data.raw_text_back || '',
      });
    } catch (error) {
      const detail = error?.response?.data?.detail || error?.sanitizedMessage || 'Could not read this card';
      updateCard(key, { status: 'error', errorText: detail });
      toast.error(detail);
    }
  };

  const removeCard = (key) => setCards(prev => prev.filter(c => c.key !== key));

  const addCard = () => setCards(prev => [...prev, emptyCard()]);

  const refreshImage = (key, side) => {
    const input = (side === 'back' ? backRefs : frontRefs).current[key];
    if (input) { input.value = ''; input.click(); }
  };

  /**
   * Fold the labelled leftover text into the supplier record.
   *
   * Labelled lines are appended to notes as "Label: text" so they stay human
   * readable and editable; a line labelled as a GSTIN or phone also fills that
   * field when it is still empty.
   */
  const applyExtra = (card) => {
    const fields = { ...card.fields };
    const notes = [];
    (card.extra || []).forEach(item => {
      const text = (item.text || '').trim();
      if (!text || item.label === 'ignore') return;
      if (item.label === 'gstin') {
        if (!fields.gst_number) { fields.gst_number = text.toUpperCase(); return; }
      } else if (item.label === 'phone') {
        if (!fields.contact) { fields.contact = text; return; }
        if (!fields.alternate_contact) { fields.alternate_contact = text; return; }
      } else if (item.label === 'address') {
        fields.address = fields.address ? `${fields.address}, ${text}` : text;
        return;
      }
      const name = EXTRA_LABELS.find(l => l.value === item.label)?.label || 'Note';
      notes.push(`${name}: ${text}`);
    });
    const combined = [card.notes || '', ...notes].filter(Boolean).join('\n').trim();
    return { fields, notes: combined };
  };

  const uploadCardImage = async (file) => {
    if (!file) return null;
    try {
      const fd = new FormData();
      fd.append('file', file, file.name || 'card.jpg');
      const data = await postFormData('/upload', fd);
      return data.url || data.filename || null;
    } catch {
      // A missing card photo must never block saving a supplier we just met.
      return null;
    }
  };

  const saveAll = async () => {
    const ready = cards.filter(c => c.status === 'ready' || c.status === 'error');
    if (!ready.length) { toast.error('Add at least one card photo first'); return; }

    const invalid = ready.filter(c => !(c.fields.firm_name || c.fields.name || '').trim());
    if (invalid.length) {
      toast.error(`${invalid.length} card(s) need a firm or person name before saving`);
      return;
    }

    setSaving(true);
    try {
      const cardsPayload = [];
      for (const c of ready) {
        const { fields, notes } = applyExtra(c);
        // Best effort: store the card photos so the record is auditable later.
        const images = [];
        const frontUrl = await uploadCardImage(c.front?.file);
        const backUrl = await uploadCardImage(c.back?.file);
        if (frontUrl) images.push(frontUrl);
        if (backUrl) images.push(backUrl);

        cardsPayload.push({
          name: (fields.firm_name || fields.name).trim(),
          contact: (fields.contact || '').trim() || null,
          alternate_contact: (fields.alternate_contact || '').trim() || null,
          gst_number: (fields.gst_number || '').trim().toUpperCase() || null,
          address: fields.address || null,
          city: fields.city || null,
          state: fields.state || null,
          pin_code: fields.pin_code || null,
          specialities: c.specialities,
          booth: c.booth.trim() || null,
          event: c.event.trim() || null,
          making_charge: c.making_charge ? Number(c.making_charge) : null,
          wastage_percent: c.wastage_percent ? Number(c.wastage_percent) : null,
          notes: notes || null,
          card_images: images,
          card_raw_text: [c.rawText, c.rawTextBack].filter(Boolean).join('\n--- back ---\n').slice(0, 12000) || null,
        });
      }

      const data = await post('/suppliers/card-capture/bulk', { cards: cardsPayload });
      const result = data.data || data;
      const skipped = result.skipped || [];

      if (skipped.length) {
        toast.warning(result.message || 'Saved with some skips', {
          description: `${skipped.length} skipped: ${skipped.slice(0, 3).map(s => s.name).join(', ')}`,
          duration: 9000,
        });
      } else {
        toast.success(result.message || 'Suppliers saved');
      }
      navigate('/suppliers');
    } catch (error) {
      toast.error(error?.response?.data?.detail || 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  const renderSide = (card, side) => {
    const refs = side === 'back' ? backRefs : frontRefs;
    const current = card[side];
    const title = side === 'back' ? 'Back' : 'Front';
    return (
      <div className="flex flex-col items-center gap-1">
        <button
          type="button"
          onClick={() => refs.current[card.key]?.click()}
          className="w-24 h-32 rounded-xl border-2 border-dashed border-gray-300 overflow-hidden bg-gray-50 flex items-center justify-center"
          title={`Photograph the ${title.toLowerCase()} of the card`}
        >
          {current.preview
            ? <img src={current.preview} alt={title} className="w-full h-full object-cover" />
            : <Camera className="w-6 h-6 text-gray-400" />}
        </button>
        <span className="text-[10px] font-semibold text-gray-500 uppercase tracking-wide">{title}</span>
        <input
          ref={el => (refs.current[card.key] = el)}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={e => { capture(card.key, e.target.files?.[0], side); e.target.value = ''; }}
        />
      </div>
    );
  };

  return (
    <AppLayout>
      <div className="px-4 md:px-8 py-4 pb-28 bg-[#FAFBFC] min-h-screen">
        <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
          <div>
            <h1 className="text-xl font-bold text-gray-900">Card Capture</h1>
            <p className="text-sm text-gray-500">
              Photograph the <strong>front and back</strong> of each card. OCR runs on our own
              server — free, nothing saved until you review.
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={addCard}>Add blank</Button>
            <Button onClick={saveAll} disabled={saving || !cards.length}>
              {saving ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Save className="w-4 h-4 mr-2" />}
              Save all
            </Button>
          </div>
        </div>

        {!cards.length && (
          <Card className="p-10 text-center">
            <Camera className="w-10 h-10 mx-auto text-gray-300 mb-3" />
            <p className="text-sm text-gray-500 mb-4">No cards yet.</p>
            <Button onClick={addCard}>Photograph first card</Button>
          </Card>
        )}

        <div className="grid gap-4 md:grid-cols-2">
          {cards.map(card => (
            <Card key={card.key} className="p-4 space-y-3">
              {/* Front + back photos */}
              <div className="flex gap-3">
                <div className="flex gap-2 shrink-0">
                  {renderSide(card, 'front')}
                  {renderSide(card, 'back')}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 text-xs">
                    {card.status === 'reading' && <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Reading card…</>}
                    {card.status === 'ready' && <><CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Read — review below</>}
                    {card.status === 'error' && <><AlertTriangle className="w-3.5 h-3.5 text-amber-600" /> {card.errorText}</>}
                    {card.status === 'idle' && <span className="text-gray-400">Photograph the card to fill the form</span>}
                  </div>
                  <div className="flex gap-2 mt-2 flex-wrap">
                    <Button variant="outline" size="sm" onClick={() => refreshImage(card.key, 'front')}>
                      <RefreshCw className="w-3.5 h-3.5 mr-1" /> {card.front.preview ? 'Redo front' : 'Take front'}
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => refreshImage(card.key, 'back')}>
                      <FlipHorizontal className="w-3.5 h-3.5 mr-1" /> {card.back.preview ? 'Redo back' : 'Take back'}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => removeCard(card.key)}>
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                  {/* Booth + event */}
                  <div className="grid grid-cols-2 gap-2 mt-2">
                    <Input placeholder="Booth e.g. A-27" value={card.booth}
                      onChange={e => updateCard(card.key, { booth: e.target.value })} className="h-9 text-xs" />
                    <Input placeholder="Event e.g. GGJS" value={card.event}
                      onChange={e => updateCard(card.key, { event: e.target.value })} className="h-9 text-xs" />
                  </div>
                </div>
              </div>

              {/* Warnings */}
              {card.warnings.length > 0 && (
                <div className="rounded-lg bg-amber-50 border border-amber-200 p-2.5 text-xs text-amber-800 space-y-1">
                  {card.warnings.map((w, i) => (
                    <div key={i} className="flex gap-1.5"><AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />{w}</div>
                  ))}
                </div>
              )}

              {/* OCR fields */}
              <div className="grid grid-cols-2 gap-2">
                <div className="col-span-2">
                  <Label className="text-xs">Firm name</Label>
                  <Input value={card.fields.firm_name} onChange={e => updateField(card.key, 'firm_name', e.target.value)} className="h-9 text-sm" />
                </div>
                <div>
                  <Label className="text-xs">Person</Label>
                  <Input value={card.fields.name} onChange={e => updateField(card.key, 'name', e.target.value)} className="h-9 text-sm" />
                </div>
                <div>
                  <Label className="text-xs">Phone</Label>
                  <Input value={card.fields.contact} onChange={e => updateField(card.key, 'contact', e.target.value)} className="h-9 text-sm" />
                </div>
                <div>
                  <Label className="text-xs">Other number</Label>
                  <Input value={card.fields.alternate_contact} onChange={e => updateField(card.key, 'alternate_contact', e.target.value)} className="h-9 text-sm" />
                </div>
                <div>
                  <Label className="text-xs">GSTIN</Label>
                  <Input value={card.fields.gst_number} onChange={e => updateField(card.key, 'gst_number', e.target.value.toUpperCase())} className="h-9 text-sm font-mono" />
                </div>
                <div>
                  <Label className="text-xs">PIN</Label>
                  <Input value={card.fields.pin_code} onChange={e => updateField(card.key, 'pin_code', e.target.value)} className="h-9 text-sm" />
                </div>
                <div>
                  <Label className="text-xs">City</Label>
                  <Input value={card.fields.city} onChange={e => updateField(card.key, 'city', e.target.value)} className="h-9 text-sm" />
                </div>
                <div className="col-span-2">
                  <Label className="text-xs">Address</Label>
                  <Input value={card.fields.address} onChange={e => updateField(card.key, 'address', e.target.value)} className="h-9 text-sm" />
                </div>
                <div>
                  <Label className="text-xs">State</Label>
                  <Input value={card.fields.state} onChange={e => updateField(card.key, 'state', e.target.value)} className="h-9 text-sm" />
                </div>
              </div>

              {/* Text the OCR read that fitted no field — keep it or label it */}
              {card.extra.length > 0 && (
                <div className="rounded-lg bg-sky-50 border border-sky-200 p-2.5 space-y-1.5">
                  <div className="text-xs font-semibold text-sky-900">
                    Other text found on the card — what should we do with it?
                  </div>
                  {card.extra.map((item, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <span className="flex-1 min-w-0 text-xs text-sky-900 truncate font-mono" title={item.text}>
                        {item.text}
                      </span>
                      <select
                        value={item.label}
                        onChange={e => setExtraLabel(card.key, i, e.target.value)}
                        className="h-8 text-xs rounded-md border border-sky-300 bg-white px-1.5 shrink-0 max-w-[46%]"
                      >
                        {EXTRA_LABELS.map(opt => (
                          <option key={opt.value} value={opt.value}>{opt.label}</option>
                        ))}
                      </select>
                    </div>
                  ))}
                  <div className="text-[11px] text-sky-700">
                    Kept lines are saved into Notes. The full card text is always stored.
                  </div>
                </div>
              )}

              {/* What they make */}
              <div>
                <Label className="text-xs">What do they make?</Label>
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {CATEGORIES.map(cat => {
                    const on = card.specialities.includes(cat);
                    return (
                      <button
                        key={cat} type="button"
                        onClick={() => toggleSpeciality(card.key, cat)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                          on ? 'bg-wine text-white border-wine' : 'bg-white text-gray-600 border-gray-200 hover:border-gray-400'
                        }`}
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Quote + notes */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label className="text-xs">Making (₹/g)</Label>
                  <Input type="number" value={card.making_charge} onChange={e => updateCard(card.key, { making_charge: e.target.value })} className="h-9 text-sm" />
                </div>
                <div>
                  <Label className="text-xs">Wastage %</Label>
                  <Input type="number" step="0.1" value={card.wastage_percent} onChange={e => updateCard(card.key, { wastage_percent: e.target.value })} className="h-9 text-sm" />
                </div>
              </div>
              <Input
                placeholder="Notes — e.g. 'antique jadau, call Thursday'"
                value={card.notes}
                onChange={e => updateCard(card.key, { notes: e.target.value })}
                className="h-9 text-sm"
              />
            </Card>
          ))}
        </div>

        {cards.length > 0 && (
          <button
            type="button"
            onClick={addCard}
            className="mt-4 w-full py-3 rounded-xl border-2 border-dashed border-gray-300 text-sm font-semibold text-gray-500 hover:border-gray-400 hover:text-gray-700"
          >
            + Photograph next card
          </button>
        )}
      </div>
    </AppLayout>
  );
}
