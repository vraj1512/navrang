import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CalendarClock, Check, ChevronLeft, Copy, ExternalLink, KeyRound, Link2,
  Loader2, Plus, RefreshCw, RotateCcw, Save, Share2, Trash2, XCircle,
} from 'lucide-react';
import { toast } from 'sonner';

import AppLayout from '../components/AppLayout';
import { del, get, patch, post, put } from '../utils/api';


const EMPTY_PROFILE = {
  id: null, name: 'Today’s Gallery Rate Card', effective_date: new Date().toISOString().slice(0, 10),
  charge_type: '/g', rate: '', is_default: true, rules: [],
};

function fmtDate(value) {
  return value ? new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
}

function stateClass(state) {
  return {
    active: 'bg-emerald-50 text-emerald-700', expiring: 'bg-amber-50 text-amber-700',
    expired: 'bg-slate-100 text-slate-600', revoked: 'bg-red-50 text-red-700',
  }[state] || 'bg-slate-100 text-slate-600';
}

export default function StockGalleryManager() {
  const navigate = useNavigate();
  const [tab, setTab] = useState('links');
  const [shares, setShares] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [profile, setProfile] = useState(EMPTY_PROFILE);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [shareRes, profileRes, galleryRes] = await Promise.all([
        get('/stock-gallery/shares'), get('/stock-gallery/pricing-profiles'), get('/stock-gallery?page=1&page_size=1'),
      ]);
      setShares((shareRes.data || shareRes).shares || []);
      setProfiles((profileRes.data || profileRes).profiles || []);
      setCategories(((galleryRes.data || galleryRes).facets?.categories || []).map((row) => row.value));
    } catch (error) {
      toast.error(error?.response?.data?.detail || 'Could not load gallery management');
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  async function copyLink(url) {
    if (!url) { toast.error('This legacy link cannot be recovered. Duplicate it to create a new link.'); return; }
    await navigator.clipboard.writeText(url);
    toast.success('Gallery link copied');
  }

  async function updateShare(id, body, success) {
    try { await patch(`/stock-gallery/shares/${id}`, body); toast.success(success); load(); }
    catch (error) { toast.error(error?.response?.data?.detail || 'Could not update gallery link'); }
  }

  async function duplicateShare(id) {
    try {
      const response = await post(`/stock-gallery/shares/${id}/duplicate`, {});
      const data = response.data || response;
      await navigator.clipboard.writeText(data.share_url);
      toast.success('Fresh 7-day link created and copied');
      load();
    } catch (error) { toast.error(error?.response?.data?.detail || 'Could not duplicate gallery'); }
  }

  function editProfile(item) {
    setProfile({
      id: item.id, name: item.name, effective_date: item.effective_date,
      charge_type: item.default_rule?.charge_type || 'item', rate: item.default_rule?.rate || '',
      is_default: !!item.is_default, rules: item.rules || [],
    });
    setTab('pricing');
  }

  function addCategoryRule() {
    setProfile((current) => ({ ...current, rules: [...current.rules, { category: categories[0] || '', purity: null, charge_type: '/g', rate: 0 }] }));
  }

  function updateRule(index, key, value) {
    setProfile((current) => ({ ...current, rules: current.rules.map((rule, currentIndex) => currentIndex === index ? { ...rule, [key]: value } : rule) }));
  }

  async function saveProfile() {
    if (!profile.name.trim()) { toast.error('Rate card name is required'); return; }
    if (profile.charge_type !== 'item' && Number(profile.rate) <= 0) { toast.error('Enter the default making rate'); return; }
    setSaving(true);
    const payload = {
      name: profile.name.trim(), effective_date: profile.effective_date,
      default_rule: { charge_type: profile.charge_type, rate: Number(profile.rate) || 0 },
      rules: profile.rules.filter((rule) => rule.category || rule.purity).map((rule) => ({ ...rule, rate: Number(rule.rate) || 0 })),
      is_default: profile.is_default,
    };
    try {
      if (profile.id) await put(`/stock-gallery/pricing-profiles/${profile.id}`, payload);
      else await post('/stock-gallery/pricing-profiles', payload);
      toast.success(profile.id ? 'Rate card updated' : 'Rate card created');
      setProfile(EMPTY_PROFILE); load();
    } catch (error) { toast.error(error?.response?.data?.detail || 'Could not save rate card'); }
    finally { setSaving(false); }
  }

  async function deleteProfile(id) {
    if (!window.confirm('Delete this gallery rate card? Existing shared links keep their saved snapshot.')) return;
    try { await del(`/stock-gallery/pricing-profiles/${id}`); toast.success('Rate card deleted'); setProfile(EMPTY_PROFILE); load(); }
    catch (error) { toast.error(error?.response?.data?.detail || 'Could not delete rate card'); }
  }

  const activeCount = useMemo(() => shares.filter((share) => ['active', 'expiring'].includes(share.state)).length, [shares]);

  return (
    <AppLayout>
      <div className="mx-auto max-w-6xl px-3 pb-28 md:px-5 md:pb-8">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E7D9BE] py-4">
          <div className="flex items-center gap-2"><button onClick={() => navigate('/stock/gallery')} className="rounded-md p-2 text-[#5C4A3F] hover:bg-white"><ChevronLeft size={20} /></button><div><h1 className="text-xl font-semibold text-[#1F1612]">Gallery Management</h1><p className="text-xs text-[#7A685C]">{activeCount} active links · {profiles.length} making rate cards</p></div></div>
          <button onClick={load} className="rounded-lg border border-[#D9CEBE] bg-white p-2.5 text-[#5C4A3F]"><RefreshCw size={17} className={loading ? 'animate-spin' : ''} /></button>
        </header>
        <div className="my-4 inline-flex rounded-lg border border-[#D9CEBE] bg-white p-1">
          <button onClick={() => setTab('links')} className={`rounded-md px-4 py-2 text-sm font-semibold ${tab === 'links' ? 'bg-[#5C0E1B] text-white' : 'text-[#6E5A4E]'}`}>Shared links</button>
          <button onClick={() => setTab('pricing')} className={`rounded-md px-4 py-2 text-sm font-semibold ${tab === 'pricing' ? 'bg-[#5C0E1B] text-white' : 'text-[#6E5A4E]'}`}>Making rate cards</button>
        </div>

        {tab === 'links' ? (
          loading ? <div className="py-16 text-center text-[#8E7E72]"><Loader2 className="mx-auto animate-spin" /></div> : shares.length === 0 ? <div className="py-16 text-center text-[#7A685C]">No customer galleries have been shared yet.</div> :
          <div className="space-y-2">{shares.map((share) => <article key={share.id} className="rounded-lg border border-[#E7D9BE] bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold text-[#241813]">{share.title}</h2><span className={`rounded-md px-2 py-1 text-[10px] font-bold uppercase ${stateClass(share.state)}`}>{share.state}</span>{share.pin_protected && <KeyRound size={14} className="text-[#8A6E37]" />}</div><p className="mt-1 text-xs text-[#7A685C]">{share.customer_label || 'General customer gallery'} · {share.available_count}/{share.item_count} available · {share.view_count} views</p><p className="mt-1 text-[11px] text-[#9A8674]">Expires {fmtDate(share.expires_at)} · {share.price_mode === 'hidden' ? 'Prices hidden' : `${share.price_mode} prices · ${share.pricing_profile_name || 'item making'}`}</p></div>
              <div className="flex flex-wrap gap-1.5"><button onClick={() => copyLink(share.share_url)} className="rounded-md border border-[#D9CEBE] p-2 text-[#5C0E1B]" title="Copy link"><Copy size={16} /></button>{share.share_url && <button onClick={() => window.open(share.share_url, '_blank', 'noopener,noreferrer')} className="rounded-md border border-[#D9CEBE] p-2 text-[#5C4A3F]" title="Open"><ExternalLink size={16} /></button>}<button onClick={() => duplicateShare(share.id)} className="rounded-md border border-[#D9CEBE] p-2 text-[#5C4A3F]" title="Duplicate"><RotateCcw size={16} /></button>{share.state === 'revoked' || share.state === 'expired' ? <button onClick={() => updateShare(share.id, { reactivate: true, expires_in_days: 7 }, 'Link reactivated for 7 days')} className="rounded-md border border-emerald-200 p-2 text-emerald-700" title="Reactivate"><Check size={16} /></button> : <><button onClick={() => updateShare(share.id, { expires_in_days: 7 }, 'Expiry extended by 7 days')} className="rounded-md border border-[#D9CEBE] p-2 text-[#8A6E37]" title="Extend 7 days"><CalendarClock size={16} /></button><button onClick={() => updateShare(share.id, { revoke: true }, 'Link revoked')} className="rounded-md border border-red-200 p-2 text-red-600" title="Revoke"><XCircle size={16} /></button></>}</div>
            </div>
          </article>)}</div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-[1fr_1.15fr]">
            <section><div className="mb-2 flex items-center justify-between"><h2 className="font-semibold text-[#241813]">Saved rate cards</h2><button onClick={() => setProfile(EMPTY_PROFILE)} className="flex items-center gap-1 text-xs font-semibold text-[#5C0E1B]"><Plus size={14} /> New</button></div><div className="space-y-2">{profiles.map((item) => <button key={item.id} onClick={() => editProfile(item)} className="w-full rounded-lg border border-[#E7D9BE] bg-white p-4 text-left hover:border-[#B58A3A]"><div className="flex items-center justify-between"><span className="font-semibold text-[#241813]">{item.name}</span>{item.is_default && <span className="rounded bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-700">DEFAULT</span>}</div><p className="mt-1 text-xs text-[#7A685C]">Effective {item.effective_date} · {item.default_rule?.charge_type === 'item' ? 'Item making charges' : `${item.default_rule?.charge_type} ${item.default_rule?.rate}`}</p><p className="mt-1 text-[11px] text-[#9A8674]">{item.rules?.length || 0} category/purity overrides</p></button>)}</div></section>
            <section className="rounded-lg border border-[#E7D9BE] bg-white p-4"><div className="flex items-center justify-between"><h2 className="font-semibold text-[#241813]">{profile.id ? 'Edit rate card' : 'New rate card'}</h2>{profile.id && <button onClick={() => deleteProfile(profile.id)} className="rounded-md p-2 text-red-600"><Trash2 size={16} /></button>}</div><div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="sm:col-span-2"><span className="mb-1 block text-xs font-semibold text-[#5C4A3F]">Name</span><input value={profile.name} onChange={(event) => setProfile((current) => ({ ...current, name: event.target.value }))} className="h-10 w-full rounded-lg border border-[#D9CEBE] px-3 text-sm" /></label><label><span className="mb-1 block text-xs font-semibold text-[#5C4A3F]">Effective date</span><input type="date" value={profile.effective_date} onChange={(event) => setProfile((current) => ({ ...current, effective_date: event.target.value }))} className="h-10 w-full rounded-lg border border-[#D9CEBE] px-3 text-sm" /></label><label className="flex items-end gap-2 pb-2 text-sm text-[#5C4A3F]"><input type="checkbox" checked={profile.is_default} onChange={(event) => setProfile((current) => ({ ...current, is_default: event.target.checked }))} /> Use as default gallery card</label><label><span className="mb-1 block text-xs font-semibold text-[#5C4A3F]">Default charge type</span><select value={profile.charge_type} onChange={(event) => setProfile((current) => ({ ...current, charge_type: event.target.value }))} className="h-10 w-full rounded-lg border border-[#D9CEBE] bg-white px-3 text-sm"><option value="item">Use item making</option><option value="/g">Per gram</option><option value="Fixed">Fixed amount</option><option value="%">Percentage</option></select></label><label><span className="mb-1 block text-xs font-semibold text-[#5C4A3F]">Default rate</span><input type="number" min="0" value={profile.rate} disabled={profile.charge_type === 'item'} onChange={(event) => setProfile((current) => ({ ...current, rate: event.target.value }))} className="h-10 w-full rounded-lg border border-[#D9CEBE] px-3 text-sm disabled:bg-[#F4F1EC]" /></label></div>
              <div className="mt-5 flex items-center justify-between"><h3 className="text-sm font-semibold text-[#5C4A3F]">Category overrides</h3><button onClick={addCategoryRule} className="flex items-center gap-1 text-xs font-semibold text-[#5C0E1B]"><Plus size={14} /> Add rule</button></div><div className="mt-2 space-y-2">{profile.rules.map((rule, index) => <div key={index} className="grid grid-cols-[1fr_0.8fr_0.7fr_auto] gap-2"><select value={rule.category || ''} onChange={(event) => updateRule(index, 'category', event.target.value)} className="h-9 rounded-md border border-[#D9CEBE] bg-white px-2 text-xs">{categories.map((category) => <option key={category}>{category}</option>)}</select><select value={rule.charge_type} onChange={(event) => updateRule(index, 'charge_type', event.target.value)} className="h-9 rounded-md border border-[#D9CEBE] bg-white px-2 text-xs"><option value="item">Item</option><option value="/g">/g</option><option value="Fixed">Fixed</option><option value="%">%</option></select><input type="number" min="0" value={rule.rate} disabled={rule.charge_type === 'item'} onChange={(event) => updateRule(index, 'rate', event.target.value)} className="h-9 rounded-md border border-[#D9CEBE] px-2 text-xs disabled:bg-[#F4F1EC]" /><button onClick={() => setProfile((current) => ({ ...current, rules: current.rules.filter((_, currentIndex) => currentIndex !== index) }))} className="rounded-md p-2 text-red-500"><Trash2 size={14} /></button></div>)}</div>
              <button onClick={saveProfile} disabled={saving} className="mt-5 flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#5C0E1B] text-sm font-semibold text-white disabled:opacity-50">{saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />} Save rate card</button>
            </section>
          </div>
        )}
      </div>
    </AppLayout>
  );
}
