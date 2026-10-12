import React, { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import AppLayout from '../components/AppLayout';
import { get, post, postFormData } from '../utils/api';
import { Card } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Camera, Loader2, RefreshCw, Save, Trash2, AlertTriangle, CheckCircle2 } from 'lucide-react';

/**
 * Exhibition card capture (Option A).
 *
 * Snap many cards in a row; each is OCR'd locally on the server (free) into
 * editable supplier fields. Nothing saves until the human confirms. Categories
 * mirror the shop's canonical stock categories so future filters line up.
 */
const CATEGORIES = [
  'RING', 'TOPS', 'PENDANT SET', 'CHAIN', 'BRACELET', 'HALFSET',
  'BANGLES', 'MANGALSUTRA', 'KANSER', 'PENDANT', 'RAJWADI', 'POCHO',
];

const emptyCard = () => ({
  key: Math.random().toString(36).slice(2),
  imagePreview: null,
  imageFile: null,
  fields: {
    name: '', firm_name: '', contact: '', gst_number: '',
    address: '', city: '', state: 'Gujarat', pin_code: '',
  },
  specialities: [],
  booth: '',
  event: 'GGJS',
  making_charge: '',
  wastage_percent: '',
  notes: '',
  warnings: [],
  status: 'idle', // idle | reading | ready | error
  errorText: '',
});

export default function SupplierCardCapture() {
  const navigate = useNavigate();
  const [cards, setCards] = useState([]);
  const [saving, setSaving] = useState(false);
  const fileRefs = useRef({});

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

  const readFile = (file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

  const capture = async (key, file) => {
    if (!file) return;
    const preview = await readFile(file);
    updateCard(key, { imagePreview: preview, imageFile: file, status: 'reading', errorText: '' });

    try {
      const fd = new FormData();
      fd.append('image', file, file.name || 'card.jpg');
      const response = await postFormData('/suppliers/card-capture', fd);
      const data = response.data || response;
      const incoming = data.fields || {};
      updateCard(key, {
        status: 'ready',
        fields: {
          name: incoming.name || '',
          firm_name: incoming.firm_name || '',
          contact: incoming.contact || '',
          gst_number: incoming.gst_number || '',
          address: incoming.address || '',
          city: incoming.city || '',
          state: incoming.state || 'Gujarat',
          pin_code: incoming.pin_code || '',
        },
        warnings: data.warnings || [],
      });
    } catch (error) {
      const detail = error?.response?.data?.detail || error?.sanitizedMessage || 'Could not read this card';
      updateCard(key, { status: 'error', errorText: detail });
      toast.error(detail);
    }
  };

  const removeCard = (key) => setCards(prev => prev.filter(c => c.key !== key));

  const addCard = () => setCards(prev => [...prev, emptyCard()]);

  const refreshImage = (key) => {
    const input = fileRefs.current[key];
    if (input) { input.value = ''; input.click(); }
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
      const payload = {
        cards: ready.map(c => ({
          name: (c.fields.firm_name || c.fields.name).trim(),
          contact: (c.fields.contact || '').trim() || null,
          gst_number: (c.fields.gst_number || '').trim().toUpperCase() || null,
          address: c.fields.address || null,
          city: c.fields.city || null,
          state: c.fields.state || null,
          pin_code: c.fields.pin_code || null,
          specialities: c.specialities,
          booth: c.booth.trim() || null,
          event: c.event.trim() || null,
          making_charge: c.making_charge ? Number(c.making_charge) : null,
          wastage_percent: c.wastage_percent ? Number(c.wastage_percent) : null,
          notes: c.notes || null,
        })),
      };
      const response = await post('/suppliers/card-capture/bulk', payload);
      const data = response.data || response;
      toast.success(data.message || 'Suppliers saved');
      navigate('/suppliers');
    } catch (error) {
      toast.error(error?.response?.data?.detail || 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppLayout>
      <div className="px-4 md:px-8 py-4 pb-28 bg-[#FAFBFC] min-h-screen">
        <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
          <div>
            <h1 className="text-xl font-bold text-gray-900">Card Capture</h1>
            <p className="text-sm text-gray-500">
              Photograph cards at the counter. OCR runs on our own server — free, nothing saved until you review.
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
              {/* Photo + retake */}
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => fileRefs.current[card.key]?.click()}
                  className="w-28 h-36 rounded-xl border-2 border-dashed border-gray-300 overflow-hidden bg-gray-50 flex items-center justify-center shrink-0"
                >
                  {card.imagePreview
                    ? <img src={card.imagePreview} alt="card" className="w-full h-full object-cover" />
                    : <Camera className="w-7 h-7 text-gray-400" />}
                </button>
                <input
                  ref={el => (fileRefs.current[card.key] = el)}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={e => { capture(card.key, e.target.files?.[0]); e.target.value = ''; }}
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 text-xs">
                    {card.status === 'reading' && <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Reading card…</>}
                    {card.status === 'ready' && <><CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Read — review below</>}
                    {card.status === 'error' && <><AlertTriangle className="w-3.5 h-3.5 text-amber-600" /> {card.errorText}</>}
                    {card.status === 'idle' && <span className="text-gray-400">Take a photo to fill the form</span>}
                  </div>
                  <div className="flex gap-2 mt-2">
                    <Button variant="outline" size="sm" onClick={() => refreshImage(card.key)}>
                      <RefreshCw className="w-3.5 h-3.5 mr-1" /> {card.imagePreview ? 'Refresh image' : 'Take photo'}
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
                  <Label className="text-xs">GSTIN</Label>
                  <Input value={card.fields.gst_number} onChange={e => updateField(card.key, 'gst_number', e.target.value.toUpperCase())} className="h-9 text-sm font-mono" />
                </div>
                <div>
                  <Label className="text-xs">PIN</Label>
                  <Input value={card.fields.pin_code} onChange={e => updateField(card.key, 'pin_code', e.target.value)} className="h-9 text-sm" />
                </div>
                <div className="col-span-2">
                  <Label className="text-xs">Address</Label>
                  <Input value={card.fields.address} onChange={e => updateField(card.key, 'address', e.target.value)} className="h-9 text-sm" />
                </div>
                <div>
                  <Label className="text-xs">City</Label>
                  <Input value={card.fields.city} onChange={e => updateField(card.key, 'city', e.target.value)} className="h-9 text-sm" />
                </div>
                <div>
                  <Label className="text-xs">State</Label>
                  <Input value={card.fields.state} onChange={e => updateField(card.key, 'state', e.target.value)} className="h-9 text-sm" />
                </div>
              </div>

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
                placeholder="Notes / voice note text — e.g. 'antique jadau, call Thursday'"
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