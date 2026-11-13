import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CalendarClock, Check, ChevronLeft, Copy, ExternalLink, KeyRound, Loader2,
  Pencil, Plus, RefreshCw, RotateCcw, Save, Search, Trash2, XCircle,
} from 'lucide-react';
import { toast } from 'sonner';

import AppLayout from '../components/AppLayout';
import ResponsiveFormSheet, { SheetField, SheetSection } from '../components/ResponsiveFormSheet';
import { del, get, patch, post, put } from '../utils/api';


function istDate() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
}

const newProfile = () => ({
  id: null, name: 'Today’s Gallery Rate Card', effective_date: istDate(),
  charge_type: '/g', rate: '', is_default: true, rules: [],
});

function fmtDate(value) {
  return value ? new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '-';
}

function fmtINR(value) {
  if (value === null || value === undefined) return '-';
  return `₹${Number(value).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

function toLocalInput(value) {
  const date = new Date(value);
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function parseTags(value) {
  return Array.from(new Set(String(value || '').split(/[\s,]+/).map(Number).filter(Number.isInteger)));
}

function stateClass(state) {
  return {
    active: 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))]', expiring: 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B]',
    expired: 'bg-stone-100 text-stone-600 dark:text-stone-300', revoked: 'bg-[hsl(var(--destructive)/0.08)] text-destructive',
    sold_out: 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9]',
  }[state] || 'bg-stone-100 text-stone-600 dark:text-stone-300';
}

function EditShareDialog({ share, profiles, saving, onClose, onSave }) {
  const expired = new Date(share.expires_at) <= new Date();
  const initialExpiry = expired
    ? toLocalInput(new Date(Date.now() + 7 * 86400000).toISOString())
    : toLocalInput(share.expires_at);
  const [form, setForm] = useState({
    title: share.title || 'Navrang Jewellers Collection',
    recipientName: share.recipient_name || '', recipientPhone: share.recipient_phone || '',
    recipientNotes: share.recipient_notes || '', personalize: !!share.customer_label,
    tags: (share.tag_numbers || []).join(', '), expiresAt: initialExpiry,
    priceMode: share.price_mode || 'hidden', profileId: share.pricing_profile_id || '',
    showRate: share.show_rate !== false, showBreakdown: !!share.show_breakdown,
    roundTo: String(share.round_to || 100), watermark: !!share.watermark_customer,
    pinAction: 'keep', pin: '',
  });
  const set = (key) => (event) => setForm((current) => ({
    ...current, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value,
  }));
  const extend = (days) => setForm((current) => ({
    ...current, expiresAt: toLocalInput(new Date(Date.now() + days * 86400000).toISOString()),
  }));

  function submit() {
    const tags = parseTags(form.tags);
    if (!tags.length) { toast.error('Enter at least one stock tag'); return; }
    if (form.pinAction === 'replace' && !/^\d{4,6}$/.test(form.pin)) { toast.error('PIN must contain 4 to 6 digits'); return; }
    const body = {
      title: form.title, recipient_name: form.recipientName || null,
      recipient_phone: form.recipientPhone || null, recipient_notes: form.recipientNotes || null,
      customer_label: form.personalize || form.watermark ? form.recipientName || null : null,
      // Resending an unchanged list makes the backend re-validate it, which drops
      // pieces sold since and can 422 a title-only rename.
      ...(tags.join(',') === (share.tag_numbers || []).join(',') ? {} : { tag_numbers: tags }),
      expires_at: new Date(form.expiresAt).toISOString(),
      show_rate: form.showRate, show_breakdown: form.showBreakdown,
      round_to: Number(form.roundTo), watermark_customer: form.watermark,
      ...(form.pinAction === 'replace' ? { pin: form.pin } : {}),
      ...(form.pinAction === 'remove' ? { clear_pin: true } : {}),
    };
    if (form.priceMode !== share.price_mode || (form.profileId || '') !== (share.pricing_profile_id || '')) {
      body.price_mode = form.priceMode;
      body.pricing_profile_id = form.profileId || null;
    }
    onSave(body);
  }

  const fieldClass = 'h-11 w-full rounded-lg border border-[#D9CEBE] bg-white px-3 text-base text-[#35251E] outline-none focus:border-[#B58A3A] sm:text-sm';

  return (
    <ResponsiveFormSheet
      title="Edit shared gallery"
      subtitle="Update the recipient, products, access and public display settings."
      onClose={onClose}
      footer={(
        <button onClick={submit} disabled={saving} className="flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#5C0E1B] text-sm font-semibold text-white active:scale-[0.99] disabled:opacity-50">
          {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />} Save gallery
        </button>
      )}
    >
      <div className="space-y-5">
        <SheetSection title="Recipient" description="These details are visible only to staff unless personalization is enabled.">
          <div className="grid gap-3 sm:grid-cols-2">
            <SheetField label="Gallery title" className="sm:col-span-2"><input value={form.title} onChange={set('title')} className={fieldClass} /></SheetField>
            <SheetField label="Recipient name"><input value={form.recipientName} onChange={set('recipientName')} className={fieldClass} /></SheetField>
            <SheetField label="Mobile / WhatsApp"><input value={form.recipientPhone} onChange={set('recipientPhone')} inputMode="tel" className={fieldClass} /></SheetField>
            <SheetField label="Reference / notes" className="sm:col-span-2"><textarea value={form.recipientNotes} onChange={set('recipientNotes')} rows="2" className="min-h-20 w-full resize-none rounded-lg border border-[#D9CEBE] bg-white px-3 py-2.5 text-base text-[#35251E] outline-none focus:border-[#B58A3A] sm:text-sm" /></SheetField>
          </div>
        </SheetSection>

        <SheetSection title="Products" description="Add or remove stock tags included in this customer collection.">
          <SheetField label="Stock tags" hint="Separate tag numbers with commas or spaces. Unavailable pieces are rejected automatically.">
            <textarea value={form.tags} onChange={set('tags')} rows="3" placeholder="14176, 14177, 14178" className="min-h-24 w-full resize-none rounded-lg border border-[#D9CEBE] bg-white px-3 py-2.5 font-mono text-base text-[#35251E] outline-none focus:border-[#B58A3A] sm:text-sm" />
          </SheetField>
        </SheetSection>

        <SheetSection title="Link access" description="Change expiry and PIN protection without creating a new URL.">
          <div className="grid gap-3 sm:grid-cols-2">
            <SheetField label="Custom expiry"><input type="datetime-local" value={form.expiresAt} onChange={set('expiresAt')} className={fieldClass} /></SheetField>
            <div>
              <span className="mb-1.5 block text-xs font-semibold text-[#5C4A3F]">Quick expiry</span>
              <div className="grid grid-cols-4 gap-1.5">{[1, 3, 7, 30].map((days) => <button key={days} type="button" onClick={() => extend(days)} className="h-11 rounded-lg border border-[#D9CEBE] text-xs font-semibold text-[#5C4A3F] active:bg-[#F7F4EF]">{days}d</button>)}</div>
            </div>
            <SheetField label="PIN protection"><select value={form.pinAction} onChange={set('pinAction')} className={fieldClass}><option value="keep">Keep current setting</option><option value="replace">Set a new PIN</option><option value="remove">Remove PIN</option></select></SheetField>
            {form.pinAction === 'replace' && <SheetField label="New PIN" hint="Enter 4 to 6 digits."><input value={form.pin} onChange={(event) => setForm((current) => ({ ...current, pin: event.target.value.replace(/\D/g, '').slice(0, 6) }))} inputMode="numeric" className={`${fieldClass} font-mono`} /></SheetField>}
          </div>
        </SheetSection>

        <SheetSection title="Pricing" description="Gallery-only estimates; stock and POS pricing remain unchanged.">
          <div className="grid gap-3 sm:grid-cols-2">
            <SheetField label="Price mode"><select value={form.priceMode} onChange={set('priceMode')} className={fieldClass}><option value="live">Live estimate</option><option value="locked">Locked estimate</option><option value="hidden">Hide prices</option></select></SheetField>
            {form.priceMode !== 'hidden' && <SheetField label="Making rate card"><select value={form.profileId} onChange={set('profileId')} className={fieldClass}><option value="">Use item making charges</option>{profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name}</option>)}</select></SheetField>}
            {form.priceMode !== 'hidden' && <SheetField label="Public rounding"><select value={form.roundTo} onChange={set('roundTo')} className={fieldClass}>{[1, 10, 100, 500, 1000].map((value) => <option key={value} value={value}>Nearest ₹{value.toLocaleString('en-IN')}</option>)}</select></SheetField>}
          </div>
        </SheetSection>

        <SheetSection title="Customer view" description="Choose which details appear after the recipient unlocks the gallery.">
          <div className="divide-y divide-[#EEE5D8] rounded-lg border border-[#E7D9BE] bg-[#FBF9F5] px-3">
            <label className="flex min-h-12 items-center gap-3 py-2 text-sm text-[#5C4A3F]"><input type="checkbox" className="h-5 w-5" checked={form.personalize} onChange={set('personalize')} disabled={!form.recipientName.trim()} /><span>Show recipient name publicly</span></label>
            <label className="flex min-h-12 items-center gap-3 py-2 text-sm text-[#5C4A3F]"><input type="checkbox" className="h-5 w-5" checked={form.watermark} onChange={set('watermark')} disabled={!form.recipientName.trim()} /><span>Watermark product photos</span></label>
            {form.priceMode !== 'hidden' && <label className="flex min-h-12 items-center gap-3 py-2 text-sm text-[#5C4A3F]"><input type="checkbox" className="h-5 w-5" checked={form.showRate} onChange={set('showRate')} /><span>Show current gold rate</span></label>}
            {form.priceMode !== 'hidden' && <label className="flex min-h-12 items-center gap-3 py-2 text-sm text-[#5C4A3F]"><input type="checkbox" className="h-5 w-5" checked={form.showBreakdown} onChange={set('showBreakdown')} /><span>Show estimate breakdown</span></label>}
          </div>
        </SheetSection>
      </div>
    </ResponsiveFormSheet>
  );
}

export default function StockGalleryManager() {
  const navigate = useNavigate();
  const [tab, setTab] = useState('links');
  const [shares, setShares] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [categories, setCategories] = useState([]);
  const [purities, setPurities] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [profile, setProfile] = useState(newProfile);
  const [preview, setPreview] = useState(null);
  const [editingShare, setEditingShare] = useState(null);
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const [shareResult, profileResult, galleryResult] = await Promise.allSettled([
      get('/stock-gallery/shares'), get('/stock-gallery/pricing-profiles'), get('/stock-gallery?page=1&page_size=1'),
    ]);

    if (shareResult.status === 'fulfilled') {
      const shareData = shareResult.value.data || shareResult.value;
      setShares(shareData.shares || []);
    } else {
      toast.error(shareResult.reason?.response?.data?.detail || 'Could not load shared gallery links');
    }

    if (profileResult.status === 'fulfilled') {
      const profileData = profileResult.value.data || profileResult.value;
      setProfiles(profileData.profiles || []);
    } else {
      toast.error(profileResult.reason?.response?.data?.detail || 'Could not load making rate cards');
    }

    if (galleryResult.status === 'fulfilled') {
      const galleryData = galleryResult.value.data || galleryResult.value;
      const facets = galleryData.facets || {};
      setCategories((facets.categories || []).map((row) => row.value));
      setPurities((facets.purities || []).map((row) => row.value));
    } else {
      toast.error(galleryResult.reason?.response?.data?.detail || 'Could not load stock categories and purities');
    }

    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  async function copyLink(url) {
    if (!url) { toast.error('This legacy link cannot be recovered. Duplicate it to create a new link.'); return; }
    try { await navigator.clipboard.writeText(url); toast.success('Gallery link copied'); }
    catch { toast.error('Could not copy gallery link'); }
  }

  async function updateShare(id, body, success) {
    setSaving(true);
    try { await patch(`/stock-gallery/shares/${id}`, body); toast.success(success); setEditingShare(null); await load(); }
    catch (error) { toast.error(error?.response?.data?.detail || 'Could not update gallery link'); }
    finally { setSaving(false); }
  }

  async function duplicateShare(share) {
    let pin = null;
    if (share.pin_protected) {
      pin = window.prompt('Enter a new 4–6 digit PIN for the duplicated link:');
      if (pin === null) return;
      if (!/^\d{4,6}$/.test(pin)) { toast.error('PIN must contain 4 to 6 digits'); return; }
    }
    try {
      const response = await post(`/stock-gallery/shares/${share.id}/duplicate`, { pin });
      const data = response.data || response;
      await navigator.clipboard.writeText(data.share_url);
      toast.success('Fresh 7-day link created and copied');
      load();
    } catch (error) { toast.error(error?.response?.data?.detail || 'Could not duplicate gallery'); }
  }

  async function deleteShare(share) {
    const ok = window.confirm('Delete this link permanently?\n\nThe link dies immediately and the history entry is erased. This cannot be undone.');
    if (!ok) return;
    try {
      await del(`/stock-gallery/shares/${share.id}`);
      toast.success('Link deleted permanently');
      load();
    } catch (error) { toast.error(error?.response?.data?.detail || 'Could not delete link'); }
  }

  function editProfile(item) {
    setProfile({
      id: item.id, name: item.name, effective_date: item.effective_date,
      charge_type: item.default_rule?.charge_type || 'item', rate: item.default_rule?.rate ?? '',
      is_default: !!item.is_default,
      rules: (item.rules || []).map((rule) => ({ ...rule, tags: (rule.tag_numbers || []).join(', ') })),
    });
    setPreview(null);
    setTab('pricing');
  }

  function addRule() {
    setProfile((current) => ({ ...current, rules: [...current.rules, { category: '', purity: '', tags: '', charge_type: '/g', rate: 0 }] }));
  }

  function updateRule(index, key, value) {
    setProfile((current) => ({ ...current, rules: current.rules.map((rule, currentIndex) => currentIndex === index ? { ...rule, [key]: value } : rule) }));
  }

  function profilePayload() {
    return {
      name: profile.name.trim(), effective_date: profile.effective_date,
      default_rule: { charge_type: profile.charge_type, rate: Number(profile.rate) || 0 },
      rules: profile.rules.filter((rule) => rule.category || rule.purity || rule.tags).map((rule) => ({
        category: rule.category || null, purity: rule.purity || null, tag_numbers: parseTags(rule.tags),
        charge_type: rule.charge_type, rate: Number(rule.rate) || 0,
      })),
      is_default: profile.is_default,
    };
  }

  async function previewProfile() {
    if (!profile.name.trim()) { toast.error('Rate card name is required'); return; }
    setSaving(true);
    try { const response = await post('/stock-gallery/pricing-profiles/preview', profilePayload()); setPreview(response.data || response); }
    catch (error) { toast.error(error?.response?.data?.detail || 'Could not preview rate card'); }
    finally { setSaving(false); }
  }

  async function saveProfile() {
    if (!profile.name.trim()) { toast.error('Rate card name is required'); return; }
    setSaving(true);
    try {
      if (profile.id) await put(`/stock-gallery/pricing-profiles/${profile.id}`, profilePayload());
      else await post('/stock-gallery/pricing-profiles', profilePayload());
      toast.success(profile.id ? 'Rate card updated' : 'Rate card created');
      setProfile(newProfile()); setPreview(null); await load();
    } catch (error) { toast.error(error?.response?.data?.detail || 'Could not save rate card'); }
    finally { setSaving(false); }
  }

  async function deleteProfile(id) {
    if (!window.confirm('Delete this gallery rate card? Existing links keep their saved pricing snapshot.')) return;
    try { await del(`/stock-gallery/pricing-profiles/${id}`); toast.success('Rate card deleted'); setProfile(newProfile()); setPreview(null); load(); }
    catch (error) { toast.error(error?.response?.data?.detail || 'Could not delete rate card'); }
  }

  const filteredShares = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return shares;
    return shares.filter((share) => [share.title, share.recipient_name, share.recipient_phone, share.recipient_notes]
      .some((value) => String(value || '').toLowerCase().includes(needle)));
  }, [search, shares]);
  const activeCount = useMemo(() => shares.filter((share) => ['active', 'expiring'].includes(share.state)).length, [shares]);

  return (
    <AppLayout>
      <div className="mx-auto max-w-6xl px-3 pb-28 md:px-5 md:pb-8">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E7D9BE] py-4">
          <div className="flex items-center gap-2"><button onClick={() => navigate('/stock/gallery')} className="rounded-md p-2 text-[#5C4A3F] hover:bg-white" aria-label="Back to gallery"><ChevronLeft size={20} /></button><div><h1 className="text-xl font-semibold text-[#1F1612]">Gallery Management</h1><p className="text-xs text-[#7A685C]">{activeCount} active links · {profiles.length} making rate cards</p></div></div>
          <button onClick={load} className="rounded-lg border border-[#D9CEBE] bg-white p-2.5 text-[#5C4A3F]" title="Refresh"><RefreshCw size={17} className={loading ? 'animate-spin' : ''} /></button>
        </header>
        <div className="my-4 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-lg border border-[#D9CEBE] bg-white p-1"><button onClick={() => setTab('links')} className={`rounded-md px-4 py-2 text-sm font-semibold ${tab === 'links' ? 'bg-[#5C0E1B] text-white' : 'text-[#6E5A4E]'}`}>Shared links</button><button onClick={() => setTab('pricing')} className={`rounded-md px-4 py-2 text-sm font-semibold ${tab === 'pricing' ? 'bg-[#5C0E1B] text-white' : 'text-[#6E5A4E]'}`}>Making rate cards</button></div>
          {tab === 'links' && <label className="flex h-10 min-w-64 items-center gap-2 rounded-lg border border-[#D9CEBE] bg-white px-3"><Search size={16} className="text-[#9A8674]" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search recipient or notes" className="min-w-0 flex-1 bg-transparent text-sm outline-none" /></label>}
        </div>

        {tab === 'links' ? (
          loading ? <div className="py-16 text-center text-[#8E7E72]"><Loader2 className="mx-auto animate-spin" /></div> : filteredShares.length === 0 ? <div className="py-16 text-center text-[#7A685C]">No matching customer galleries.</div> :
          <div className="space-y-2">{filteredShares.map((share) => <article key={share.id} className="rounded-lg border border-[#E7D9BE] bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold text-[#241813]">{share.title}</h2><span className={`rounded-md px-2 py-1 text-[10px] font-bold uppercase ${stateClass(share.state)}`}>{share.state.replace('_', ' ')}</span>{share.pin_protected && <KeyRound size={14} className="text-[#8A6E37]" />}</div><p className="mt-1 text-sm font-medium text-[#5C4A3F]">{share.recipient_name || 'General customer gallery'}{share.recipient_phone ? ` · ${share.recipient_phone}` : ''}</p>{share.recipient_notes && <p className="mt-1 text-xs text-[#7A685C]">{share.recipient_notes}</p>}<p className="mt-1 text-[11px] text-[#9A8674]">{share.available_count}/{share.item_count} available · {share.view_count} views · Last viewed {fmtDate(share.last_viewed_at)}</p>{share.customer_selection?.length > 0 && <p className="mt-1 text-[11px] font-bold text-[#245C39]">Customer picked {share.customer_selection.length}: {share.customer_selection.map((tag) => `#${tag}`).join(', ')}</p>}<p className="mt-1 text-[11px] text-[#9A8674]">Expires {fmtDate(share.expires_at)} · {share.price_mode === 'hidden' ? 'Prices hidden' : `${share.price_mode} prices · ${share.pricing_profile_name || 'item making'}`}</p></div>
              <div className="flex flex-wrap gap-1.5"><button onClick={() => copyLink(share.share_url)} className="rounded-md border border-[#D9CEBE] p-2 text-[#5C0E1B]" title="Copy link"><Copy size={16} /></button>{share.share_url && <button onClick={() => window.open(share.share_url, '_blank', 'noopener,noreferrer')} className="rounded-md border border-[#D9CEBE] p-2 text-[#5C4A3F]" title="Open"><ExternalLink size={16} /></button>}<button onClick={() => setEditingShare(share)} className="rounded-md border border-[#D9CEBE] p-2 text-[#5C4A3F]" title="Edit"><Pencil size={16} /></button><button onClick={() => duplicateShare(share)} className="rounded-md border border-[#D9CEBE] p-2 text-[#5C4A3F]" title="Duplicate"><RotateCcw size={16} /></button>{['revoked', 'expired'].includes(share.state) ? <button onClick={() => updateShare(share.id, { reactivate: true, expires_in_days: 7 }, 'Link reactivated for 7 days')} className="rounded-md border border-[hsl(var(--success)/0.3)] p-2 text-[hsl(var(--success))]" title="Reactivate"><Check size={16} /></button> : <button onClick={() => updateShare(share.id, { revoke: true }, 'Link expired immediately')} className="rounded-md border border-[hsl(var(--destructive)/0.3)] p-2 text-destructive" title="Expire now"><XCircle size={16} /></button>}<button onClick={() => deleteShare(share)} className="rounded-md border border-[hsl(var(--destructive)/0.3)] p-2 text-destructive" title="Delete permanently"><Trash2 size={16} /></button></div>
            </div>
          </article>)}</div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-[0.8fr_1.2fr]">
            <section><div className="mb-2 flex items-center justify-between"><h2 className="font-semibold text-[#241813]">Saved rate cards</h2><button onClick={() => { setProfile(newProfile()); setPreview(null); }} className="flex items-center gap-1 text-xs font-semibold text-[#5C0E1B]"><Plus size={14} /> New</button></div><div className="space-y-2">{profiles.map((item) => <button key={item.id} onClick={() => editProfile(item)} className="w-full rounded-lg border border-[#E7D9BE] bg-white p-4 text-left hover:border-[#B58A3A]"><div className="flex items-center justify-between"><span className="font-semibold text-[#241813]">{item.name}</span>{item.is_default && <span className="rounded bg-[hsl(var(--success)/0.08)] px-2 py-1 text-[10px] font-bold text-[hsl(var(--success))]">DEFAULT</span>}</div><p className="mt-1 text-xs text-[#7A685C]">Effective {item.effective_date} · {item.default_rule?.charge_type === 'item' ? 'Item making charges' : `${item.default_rule?.charge_type} ${item.default_rule?.rate}`}</p><p className="mt-1 text-[11px] text-[#9A8674]">{item.rules?.length || 0} overrides</p></button>)}</div></section>
            <section className="rounded-lg border border-[#E7D9BE] bg-white p-4"><div className="flex items-center justify-between"><h2 className="font-semibold text-[#241813]">{profile.id ? 'Edit rate card' : 'New rate card'}</h2>{profile.id && <button onClick={() => deleteProfile(profile.id)} className="rounded-md p-2 text-destructive" title="Delete"><Trash2 size={16} /></button>}</div><div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="sm:col-span-2"><span className="mb-1 block text-xs font-semibold text-[#5C4A3F]">Name</span><input value={profile.name} onChange={(event) => setProfile((current) => ({ ...current, name: event.target.value }))} className="h-10 w-full rounded-lg border border-[#D9CEBE] px-3 text-sm" /></label><label><span className="mb-1 block text-xs font-semibold text-[#5C4A3F]">Effective date</span><input type="date" value={profile.effective_date} onChange={(event) => setProfile((current) => ({ ...current, effective_date: event.target.value }))} className="h-10 w-full rounded-lg border border-[#D9CEBE] px-3 text-sm" /></label><label className="flex items-end gap-2 pb-2 text-sm text-[#5C4A3F]"><input type="checkbox" checked={profile.is_default} onChange={(event) => setProfile((current) => ({ ...current, is_default: event.target.checked }))} /> Default for new shares</label><label><span className="mb-1 block text-xs font-semibold text-[#5C4A3F]">Default charge type</span><select value={profile.charge_type} onChange={(event) => setProfile((current) => ({ ...current, charge_type: event.target.value }))} className="h-10 w-full rounded-lg border border-[#D9CEBE] bg-white px-3 text-sm"><option value="item">Use item making</option><option value="/g">Per gram</option><option value="Fixed">Fixed amount</option><option value="%">Percentage</option></select></label><label><span className="mb-1 block text-xs font-semibold text-[#5C4A3F]">Default rate</span><input type="number" min="0" value={profile.rate} disabled={profile.charge_type === 'item'} onChange={(event) => setProfile((current) => ({ ...current, rate: event.target.value }))} className="h-10 w-full rounded-lg border border-[#D9CEBE] px-3 text-sm disabled:bg-[#F4F1EC]" /></label></div>
              <div className="mt-5 flex items-center justify-between"><div><h3 className="text-sm font-semibold text-[#5C4A3F]">Overrides</h3><p className="text-[11px] text-[#9A8674]">Tag rules win over category and purity rules.</p></div><button onClick={addRule} className="flex items-center gap-1 text-xs font-semibold text-[#5C0E1B]"><Plus size={14} /> Add rule</button></div><div className="mt-2 space-y-2">{profile.rules.map((rule, index) => <div key={index} className="grid gap-2 rounded-lg border border-[#EEE5D8] p-2 sm:grid-cols-[1fr_0.7fr_1fr_0.65fr_0.65fr_auto]"><select value={rule.category || ''} onChange={(event) => updateRule(index, 'category', event.target.value)} className="h-9 rounded-md border border-[#D9CEBE] bg-white px-2 text-xs"><option value="">Any category</option>{categories.map((value) => <option key={value}>{value}</option>)}</select><select value={rule.purity || ''} onChange={(event) => updateRule(index, 'purity', event.target.value)} className="h-9 rounded-md border border-[#D9CEBE] bg-white px-2 text-xs"><option value="">Any purity</option>{purities.map((value) => <option key={value}>{value}</option>)}</select><input value={rule.tags || ''} onChange={(event) => updateRule(index, 'tags', event.target.value)} placeholder="Tags: 14176, 14177" className="h-9 rounded-md border border-[#D9CEBE] px-2 font-mono text-xs" /><select value={rule.charge_type} onChange={(event) => updateRule(index, 'charge_type', event.target.value)} className="h-9 rounded-md border border-[#D9CEBE] bg-white px-2 text-xs"><option value="item">Item</option><option value="/g">/g</option><option value="Fixed">Fixed</option><option value="%">%</option></select><input type="number" min="0" value={rule.rate} disabled={rule.charge_type === 'item'} onChange={(event) => updateRule(index, 'rate', event.target.value)} className="h-9 rounded-md border border-[#D9CEBE] px-2 text-xs disabled:bg-[#F4F1EC]" /><button onClick={() => setProfile((current) => ({ ...current, rules: current.rules.filter((_, currentIndex) => currentIndex !== index) }))} className="rounded-md p-2 text-destructive" title="Remove rule"><Trash2 size={14} /></button></div>)}</div>
              {preview && <div className="mt-4 rounded-lg border border-[#D8E8DD] bg-[#F1F8F3] p-3"><div className="flex items-center gap-2 text-sm font-semibold text-[#245C39]"><CalendarClock size={16} /> Preview using rate dated {preview.rate_date}</div><div className="mt-2 grid grid-cols-2 gap-2 text-xs text-[#456452] sm:grid-cols-4"><span>{preview.affected_count}/{preview.item_count} prices change</span><span>Low {fmtINR(preview.minimum_estimate)}</span><span>High {fmtINR(preview.maximum_estimate)}</span><span>Average {fmtINR(preview.average_estimate)}</span></div></div>}
              <div className="mt-5 grid grid-cols-2 gap-2"><button onClick={previewProfile} disabled={saving} className="flex h-11 items-center justify-center gap-2 rounded-lg border border-[#B58A3A] text-sm font-semibold text-[#7B5A20] disabled:opacity-50"><RefreshCw size={16} /> Preview impact</button><button onClick={saveProfile} disabled={saving} className="flex h-11 items-center justify-center gap-2 rounded-lg bg-[#5C0E1B] text-sm font-semibold text-white disabled:opacity-50">{saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />} Save rate card</button></div>
            </section>
          </div>
        )}
      </div>
      {editingShare && <EditShareDialog share={editingShare} profiles={profiles} saving={saving} onClose={() => setEditingShare(null)} onSave={(body) => updateShare(editingShare.id, body, 'Gallery updated')} />}
    </AppLayout>
  );
}
