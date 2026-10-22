import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  Gem, ImageOff, KeyRound, Loader2, Search, ShieldCheck, Sparkles, X,
} from 'lucide-react';

import StockImageViewer from '../components/StockImageViewer';
import { get, post } from '../utils/api';
import { getStockImageEntries } from '../utils/stockImages';


function formatWeight(value) {
  if (value === null || value === undefined) return '-';
  return `${Number(value).toFixed(3)} g`;
}

function formatINR(value) {
  if (value === null || value === undefined) return '-';
  return `₹${Number(value).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

function categoryLabel(value) {
  return String(value || 'Jewellery').toLowerCase().replace(/(^|\s)\S/g, (letter) => letter.toUpperCase());
}

function PublicGallerySkeleton() {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {Array.from({ length: 8 }).map((_, index) => (
        <div key={index} className="overflow-hidden rounded-lg border border-[#E5DED4] bg-white">
          <div className="aspect-square animate-pulse bg-[#EEEAE4]" />
          <div className="space-y-2 p-3"><div className="h-3 w-3/4 animate-pulse rounded bg-[#EEEAE4]" /><div className="h-3 w-1/2 animate-pulse rounded bg-[#F4F1ED]" /></div>
        </div>
      ))}
    </div>
  );
}

function PriceBreakdown({ breakdown }) {
  if (!breakdown) return null;
  return (
    <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 border-t border-[#EEE7DD] pt-2 text-[10px] text-[#75685E]">
      <span>Gold {formatINR(breakdown.gold_value)}</span><span>Making {formatINR(breakdown.making)}</span>
      <span>Add-ons {formatINR(breakdown.addons)}</span><span>GST {formatINR(breakdown.gst)}</span>
    </div>
  );
}

function ProductImage({ src, alt, rotation = 0 }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return <span className="grid h-full place-items-center text-[#A89C93]"><ImageOff size={28} /></span>;
  }
  return <img src={src} alt={alt} loading="lazy" onError={() => setFailed(true)} className="h-full w-full object-cover transition duration-300 hover:scale-[1.03]" style={{ transform: `rotate(${rotation}deg)` }} />;
}

// Round bands let a buyer self-select by budget instead of scrolling 500 pieces.
const PRICE_BANDS = {
  u25: [0, 25000],
  '25-50': [25000, 50000],
  '50-100': [50000, 100000],
  '100+': [100000, Infinity],
};

export default function PublicStockGallery() {
  const { token } = useParams();
  const [gallery, setGallery] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pin, setPin] = useState('');
  const [pinRequired, setPinRequired] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [preview, setPreview] = useState(null);
  const [openedOnce, setOpenedOnce] = useState(false);
  const [purity, setPurity] = useState('');
  const [priceBand, setPriceBand] = useState('');
  const [sort, setSort] = useState('');
  const [selected, setSelected] = useState(() => new Set());
  const [sent, setSent] = useState('');
  const unlockedPin = useRef('');

  useEffect(() => {
    const existing = document.querySelector('meta[name="robots"]');
    const previous = existing?.content;
    const meta = existing || document.createElement('meta');
    meta.name = 'robots'; meta.content = 'noindex,nofollow,noarchive,nosnippet';
    if (!existing) document.head.appendChild(meta);
    return () => { if (!existing) meta.remove(); else meta.content = previous || ''; };
  }, []);

  const loadGallery = useCallback(async ({ refresh = false, pinValue = '' } = {}) => {
    const response = pinValue
      ? await post(`/stock-gallery/public/${encodeURIComponent(token)}/unlock`, { pin: pinValue, refresh })
      : await get(`/stock-gallery/public/${encodeURIComponent(token)}${refresh ? '?refresh=true' : ''}`);
    const data = response.data || response;
    if (data.pin_required) {
      setGallery(data); setPinRequired(true);
    } else {
      setGallery(data); setPinRequired(false); setError('');
    }
  }, [token]);

  useEffect(() => {
    let active = true;
    setLoading(true); setError('');
    loadGallery().catch((requestError) => {
      if (active) setError(requestError?.response?.data?.detail || 'This gallery is unavailable.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadGallery]);

  useEffect(() => {
    if (!gallery || pinRequired || !gallery.items) return undefined;
    const interval = gallery.pricing?.mode === 'live' ? 5 * 60 * 1000 : 10 * 60 * 1000;
    const timer = setInterval(() => {
      loadGallery({ refresh: true, pinValue: unlockedPin.current }).catch((requestError) => {
        // A dropped signal is not a dead link: only a 404/410 replaces the page.
        const status = requestError?.response?.status;
        if (status === 404 || status === 410) {
          setError(requestError?.response?.data?.detail || 'This gallery is no longer available.');
          setGallery(null);
        }
      });
    }, interval);
    return () => clearInterval(timer);
  }, [gallery, loadGallery, pinRequired]);

  async function unlock() {
    if (!/^\d{4,6}$/.test(pin)) { setError('Enter the 4 to 6 digit PIN shared with you.'); return; }
    setUnlocking(true); setError('');
    try { await loadGallery({ pinValue: pin }); unlockedPin.current = pin; }
    catch (requestError) { setError(requestError?.response?.data?.detail || 'Incorrect gallery PIN.'); }
    finally { setUnlocking(false); }
  }

  const categories = useMemo(() => Array.from(new Set((gallery?.items || []).map((item) => item.category).filter(Boolean))).sort(), [gallery]);
  const purities = useMemo(() => Array.from(new Set((gallery?.items || []).map((item) => item.purity).filter(Boolean))).sort(), [gallery]);
  const priceOf = (item) => Number(item?.estimate?.estimated_total || 0);
  const filteredItems = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const rows = (gallery?.items || []).filter((item) => {
      if (category && String(item.category).toLowerCase() !== category.toLowerCase()) return false;
      if (purity && String(item.purity || '') !== purity) return false;
      if (priceBand) {
        const [low, high] = PRICE_BANDS[priceBand] || [0, Infinity];
        const price = Number(item?.estimate?.estimated_total || 0);
        if (price < low || price >= high) return false;
      }
      if (!needle) return true;
      return [item.item_name, item.category, item.purity, item.tag_number, item.size]
        .some((value) => String(value || '').toLowerCase().includes(needle));
    });
    if (sort === 'price-low') rows.sort((a, b) => priceOf(a) - priceOf(b));
    if (sort === 'price-high') rows.sort((a, b) => priceOf(b) - priceOf(a));
    if (sort === 'weight') rows.sort((a, b) => Number(a.net_weight_grams || 0) - Number(b.net_weight_grams || 0));
    if (sort === 'weight-high') rows.sort((a, b) => Number(b.net_weight_grams || 0) - Number(a.net_weight_grams || 0));
    if (sort === 'category') rows.sort((a, b) => String(a.category || '').localeCompare(String(b.category || '')) || priceOf(a) - priceOf(b));
    return rows;
  }, [category, gallery, priceBand, purity, search, sort]);

  function toggleSelect(tag) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(tag)) next.delete(tag); else next.add(tag);
      return next;
    });
  }

  async function sendSelection() {
    if (!selected.size) return;
    try {
      await post(`/stock-gallery/public/${token}/selection`, {
        tag_numbers: Array.from(selected),
        ...(unlockedPin.current ? { pin: unlockedPin.current } : {}),
      });
      setSent(`Sent - the shop can see your ${selected.size} selected pieces.`);
    } catch (requestError) {
      setSent(requestError?.response?.data?.detail || 'Could not send your selection. Try again.');
    }
  }

  if (loading) {
    return <main className="min-h-[100dvh] bg-[#F6F4F1] px-3 py-6"><div className="mx-auto max-w-6xl"><div className="mb-6 h-16 w-64 animate-pulse rounded bg-[#E9E4DE]" /><PublicGallerySkeleton /></div></main>;
  }

  if ((error && !pinRequired) || !gallery) {
    return (
      <main className="grid min-h-[100dvh] place-items-center bg-[#F6F4F1] px-5 text-center">
        <div className="max-w-md"><div className="mx-auto grid h-14 w-14 place-items-center rounded-lg bg-[#5C0E1B] text-[#F0DFC2]"><Gem size={26} /></div><h1 className="mt-5 text-2xl font-semibold text-[#201712]">Gallery unavailable</h1><p className="mt-2 text-sm leading-6 text-[#6F6259]">{error || 'This link may have expired. Please ask Navrang Jewellers for a new gallery link.'}</p></div>
      </main>
    );
  }

  if (pinRequired) {
    return (
      <main className="grid min-h-[100dvh] place-items-center bg-[#F6F4F1] px-5">
        <div className="w-full max-w-sm rounded-lg border border-[#E2D7C7] bg-white p-6 text-center shadow-lg">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-lg bg-[#5C0E1B] text-[#F0DFC2]"><KeyRound size={25} /></div>
          <p className="mt-4 text-xs font-semibold text-[#8A6E37]">NAVRANG JEWELLERS</p>
          <h1 className="mt-1 text-xl font-semibold text-[#201712]">{gallery.title}</h1>
          {gallery.customer_label && <p className="mt-1 text-sm text-[#6F6259]">Prepared for {gallery.customer_label}</p>}
          <p className="mt-4 text-sm text-[#6F6259]">Enter the PIN sent with this private collection.</p>
          <input value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 6))} onKeyDown={(event) => event.key === 'Enter' && unlock()} inputMode="numeric" autoFocus placeholder="4–6 digit PIN" className="mt-4 h-12 w-full rounded-lg border border-[#D9D0C6] px-3 text-center font-mono text-lg tracking-[0.3em] outline-none focus:border-[#9C7530]" />
          {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
          <button onClick={unlock} disabled={unlocking} className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#5C0E1B] text-sm font-semibold text-white disabled:opacity-50">{unlocking ? <Loader2 size={17} className="animate-spin" /> : <ShieldCheck size={17} />} View collection</button>
        </div>
      </main>
    );
  }

  const pricing = gallery.pricing || { mode: 'hidden' };
  const rateEntries = Object.entries(pricing.rates || {});

  return (
    <main className="min-h-[100dvh] bg-[#F6F4F1] text-[#201712]">
      <header className="border-b border-[#E4DDD4] bg-white">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-4">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-[#5C0E1B] text-[#EBDCB6]"><Gem size={22} /></div>
          <div className="min-w-0 flex-1"><p className="text-xs font-semibold text-[#8A6E37]">NAVRANG JEWELLERS</p><h1 className="truncate text-lg font-semibold">{gallery.title}</h1>{gallery.customer_label && <p className="truncate text-xs text-[#74675E]">Prepared for {gallery.customer_label}</p>}</div>
          <div className="hidden items-center gap-1.5 text-xs text-[#6F6259] sm:flex"><ShieldCheck size={15} className="text-[#28704A]" /> Live availability</div>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-3 pb-12 pt-5 sm:px-4">
        <section className="mb-4"><div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-2xl font-semibold">Available collection</p><p className="mt-1 text-sm text-[#74675E]">{gallery.item_count} {gallery.item_count === 1 ? 'piece' : 'pieces'} currently in stock. Use the tag number when asking about an item.</p></div>{gallery.original_item_count > gallery.item_count && <p className="text-xs text-[#8A6E37]">Some shared pieces are no longer available.</p>}</div></section>

        {pricing.mode !== 'hidden' && (
          <section className={`mb-4 rounded-lg border p-4 ${pricing.available ? 'border-[#D8E8DD] bg-[#F1F8F3]' : 'border-[#EAD9B7] bg-[#FFF8EA]'}`}>
            <div className="flex flex-wrap items-start justify-between gap-3"><div><div className="flex items-center gap-2 text-sm font-semibold text-[#245C39]"><Sparkles size={16} /> {pricing.mode === 'locked' ? 'Estimate locked to shared rate' : 'Estimate using today’s gold rate'}</div><p className="mt-1 text-xs text-[#607064]">{pricing.available ? `Includes estimated making charges, add-ons and GST · Rate date ${pricing.rate_date}` : 'Today’s valid gold rate is unavailable, so estimates are temporarily hidden.'}</p></div>{pricing.last_updated && <p className="text-[11px] text-[#718078]">Updated {new Date(pricing.last_updated).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</p>}</div>
            {rateEntries.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{rateEntries.map(([purity, value]) => <span key={purity} className="rounded-md border border-[#CFE0D3] bg-white px-3 py-1.5 text-xs text-[#365C43]"><b>{purity}</b> {formatINR(value)}/g</span>)}</div>}
          </section>
        )}

        <div className="sticky top-0 z-20 -mx-3 border-y border-[#E4DDD4] bg-[#F6F4F1]/95 px-3 py-3 backdrop-blur sm:-mx-4 sm:px-4"><div className="flex gap-2"><label className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-lg border border-[#D9D0C6] bg-white px-3 focus-within:border-[#9C7530]"><Search size={17} className="shrink-0 text-[#93857B]" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search this collection" className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-[#A89C93]" />{search && <button type="button" onClick={() => setSearch('')} className="rounded p-1 text-[#93857B]" aria-label="Clear search"><X size={15} /></button>}</label><select value={category} onChange={(event) => setCategory(event.target.value)} className="h-10 max-w-[45%] rounded-lg border border-[#D9D0C6] bg-white px-3 text-sm outline-none focus:border-[#9C7530]"><option value="">All types</option>{categories.map((value) => <option key={value} value={value}>{categoryLabel(value)}</option>)}</select></div></div>

        <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
          <select value={purity} onChange={(event) => setPurity(event.target.value)} className="h-9 shrink-0 rounded-full border border-[#D9D0C6] bg-white px-3 text-xs font-semibold text-[#5C4A3F] outline-none focus:border-[#9C7530]" aria-label="Filter by karat">
            <option value="">All karats</option>
            {purities.map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
          <select value={priceBand} onChange={(event) => setPriceBand(event.target.value)} className="h-9 shrink-0 rounded-full border border-[#D9D0C6] bg-white px-3 text-xs font-semibold text-[#5C4A3F] outline-none focus:border-[#9C7530]" aria-label="Filter by budget">
            <option value="">Any budget</option>
            <option value="u25">Under 25,000</option>
            <option value="25-50">25,000 to 50,000</option>
            <option value="50-100">50,000 to 1,00,000</option>
            <option value="100+">Above 1,00,000</option>
          </select>
          <select value={sort} onChange={(event) => setSort(event.target.value)} className="h-9 shrink-0 rounded-full border border-[#D9D0C6] bg-white px-3 text-xs font-semibold text-[#5C4A3F] outline-none focus:border-[#9C7530]" aria-label="Sort pieces">
            <option value="">Recommended</option>
            <option value="price-low">Price: low to high</option>
            <option value="price-high">Price: high to low</option>
            <option value="category">Group by type</option>
            <option value="weight">Lightest first</option>
            <option value="weight-high">Heaviest first</option>
          </select>
        </div>
        <p className="mt-2 text-[11px] text-[#8E7E72]">
          Showing {filteredItems.length} of {gallery.items.length} pieces
          {gallery.expires_at ? ` \u00b7 your selection is held until ${new Date(gallery.expires_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : ''}
        </p>
        {!openedOnce && filteredItems.length > 0 && (
          <p className="mb-3 animate-pulse text-center text-xs font-semibold text-[#7A1A2C]">Tap a photo to see it larger</p>
        )}
        {filteredItems.length === 0 ? <div className="flex min-h-[40vh] flex-col items-center justify-center text-center text-[#766A61]"><ImageOff size={36} className="mb-3 text-[#B2A69D]" /><p className="font-semibold text-[#453930]">No items match</p><button type="button" onClick={() => { setSearch(''); setCategory(''); setPurity(''); setPriceBand(''); setSort(''); }} className="mt-2 text-sm font-semibold text-[#7A1A2C] hover:underline">Show all pieces</button></div> : (
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{filteredItems.map((item) => { const imageEntries = getStockImageEntries(item).map((entry) => ({ url: entry.reference, rotation: entry.rotation })); const imageUrl = imageEntries[0]?.url; return (
            <article key={item.tag_number} className="overflow-hidden rounded-lg border border-[#E2DBD2] bg-white"><button type="button" onClick={() => { if (!imageUrl) return; setOpenedOnce(true); setPreview({ item, imageEntries }); }} className="relative block aspect-square w-full overflow-hidden bg-[#EEEAE5]" aria-label={`View ${item.item_name}`}><ProductImage src={imageUrl} alt={item.item_name} rotation={imageEntries[0]?.rotation || 0} /><span className="absolute right-2 top-2 rounded-md bg-black/65 px-2 py-1 font-mono text-[10px] font-semibold text-white">#{item.tag_number}</span>{imageEntries.length > 1 && <span className="absolute bottom-2 right-2 rounded-md bg-black/65 px-2 py-1 text-[10px] text-white">{imageEntries.length} photos</span>}{gallery.watermark_customer && gallery.customer_label && <span className="absolute bottom-2 left-2 max-w-[70%] truncate rounded bg-white/75 px-2 py-1 text-[9px] font-semibold uppercase text-[#5C0E1B] backdrop-blur">For {gallery.customer_label}</span>}</button><div className="p-3"><h2 className="truncate text-sm font-semibold" title={item.item_name}>{item.item_name}</h2><p className="mt-1 truncate text-xs text-[#71645B]">{categoryLabel(item.category)} · {item.purity}{item.size ? ` · Size ${item.size}` : ''}</p><div className="mt-2 flex flex-wrap items-end justify-between gap-1"><p className="text-sm font-semibold text-[#5C0E1B]">{formatWeight(item.net_weight_grams)}</p><button type="button" onClick={() => toggleSelect(item.tag_number)} className={`rounded-md border px-2 py-1 text-[10px] font-bold ${selected.has(item.tag_number) ? 'border-[#5C0E1B] bg-[#5C0E1B] text-white' : 'border-[#D9D0C6] text-[#5C4A3F]'}`}>{selected.has(item.tag_number) ? 'Selected' : 'Select'}</button>{item.estimate && <p className="text-right text-sm font-bold text-[#245C39]">{formatINR(item.estimate.estimated_total)}<span className="block text-[9px] font-medium text-[#718078]">estimated incl. GST</span></p>}</div><PriceBreakdown breakdown={item.estimate?.breakdown} /></div></article>
          ); })}</div>
        )}

        <footer className="mt-10 border-t border-[#DED6CC] pt-5 text-center text-xs leading-5 text-[#7B6F66]">{pricing.mode === 'hidden' ? 'Availability can change after this gallery is shared. Please contact the shop for pricing.' : pricing.disclaimer}</footer>
      </div>

      {sent && <p className="mt-4 rounded-lg bg-[#243B2E] px-3 py-2 text-center text-xs font-semibold text-white">{sent}</p>}

      {selected.size > 0 && !preview && (
        <div className="fixed bottom-0 left-0 right-0 z-30 border-t border-[#E4DDD4] bg-white/95 px-3 py-3 backdrop-blur">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
            <p className="text-xs font-semibold text-[#5C4A3F]">{selected.size} selected</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => setSelected(new Set())} className="rounded-lg border border-[#D9D0C6] px-3 py-2 text-xs font-semibold text-[#5C4A3F]">Clear</button>
              <button type="button" onClick={sendSelection} className="rounded-lg bg-[#5C0E1B] px-4 py-2 text-xs font-bold text-white">Send to shop</button>
            </div>
          </div>
        </div>
      )}

      {preview && (
        <StockImageViewer
          images={preview.imageEntries}
          title={preview.item.item_name}
          subtitle={`Tag #${preview.item.tag_number}${preview.item.estimate ? ` · ${formatINR(preview.item.estimate.estimated_total)}` : ''}`}
          onClose={() => setPreview(null)}
          imageOverlay={gallery.watermark_customer && gallery.customer_label ? (
            <span className="absolute bottom-3 left-3 rounded bg-white/75 px-3 py-1.5 text-xs font-semibold uppercase text-[#5C0E1B] backdrop-blur">For {gallery.customer_label}</span>
          ) : null}
          footer={`${categoryLabel(preview.item.category)} · ${preview.item.purity || ''} · ${formatWeight(preview.item.net_weight_grams)}`}
        />
      )}
    </main>
  );
}
