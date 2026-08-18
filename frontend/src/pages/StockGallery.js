import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Filter,
  ImageOff,
  Loader2,
  MessageCircle,
  PackageOpen,
  RefreshCw,
  Search,
  Share2,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { toast } from 'sonner';

import AppLayout from '../components/AppLayout';
import ResponsiveFormSheet, { SheetField, SheetSection } from '../components/ResponsiveFormSheet';
import StockImageViewer from '../components/StockImageViewer';
import { get, post } from '../utils/api';
import { getStockImageDisplayEntries } from '../utils/stockImages';


const DEFAULT_FILTERS = {
  category: '',
  purity: '',
  minWeight: '',
  maxWeight: '',
  sort: 'newest',
};

function formatWeight(value) {
  if (value === null || value === undefined) return '-';
  return `${Number(value).toFixed(3)} g`;
}

function categoryLabel(value) {
  return String(value || 'Other')
    .toLowerCase()
    .replace(/(^|\s)\S/g, (letter) => letter.toUpperCase());
}

function GallerySkeleton() {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      {Array.from({ length: 10 }).map((_, index) => (
        <div key={index} className="overflow-hidden rounded-lg border border-[#E7D9BE] bg-white">
          <div className="aspect-square animate-pulse bg-[#EEE8DE]" />
          <div className="space-y-2 p-3">
            <div className="h-3 w-3/4 animate-pulse rounded bg-[#EEE8DE]" />
            <div className="h-3 w-1/2 animate-pulse rounded bg-[#F3EFE8]" />
          </div>
        </div>
      ))}
    </div>
  );
}

function ShareDialog({ share, onClose }) {
  if (!share) return null;
  const message = `Navrang Jewellers has shared ${share.item_count} available jewellery item${share.item_count === 1 ? '' : 's'} with you. View: ${share.share_url}`;

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(share.share_url);
      toast.success('Gallery link copied');
    } catch {
      toast.error('Could not copy the link');
    }
  }

  async function nativeShare() {
    if (!navigator.share) {
      await copyLink();
      return;
    }
    try {
      await navigator.share({ title: 'Navrang Jewellers Collection', text: message, url: share.share_url });
    } catch (error) {
      if (error?.name !== 'AbortError') toast.error('Could not open sharing');
    }
  }

  return (
    <ResponsiveFormSheet
      title="Customer gallery ready"
      subtitle={`${share.item_count} available item${share.item_count === 1 ? '' : 's'}${share.recipient_name ? ` for ${share.recipient_name}` : ''}. Expires ${new Date(share.expires_at).toLocaleDateString('en-IN')}.`}
      onClose={onClose}
      maxWidth="sm:max-w-lg"
      footer={(
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={nativeShare} className="flex h-12 items-center justify-center gap-2 rounded-lg bg-[#5C0E1B] px-3 text-sm font-semibold text-white active:scale-[0.98]">
            <Share2 size={17} /> Share
          </button>
          <button
            type="button"
            onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer')}
            className="flex h-12 items-center justify-center gap-2 rounded-lg border border-[#218C57] px-3 text-sm font-semibold text-[#176C42] active:bg-[#EDF8F1]"
          >
            <MessageCircle size={17} /> WhatsApp
          </button>
        </div>
      )}
    >
      <div className="flex min-h-full flex-col justify-center py-4 sm:min-h-0 sm:py-0">
        <p className="mb-2 text-xs font-semibold text-[#5C4A3F]">Secure gallery link</p>
        <div className="flex items-center gap-2 rounded-lg border border-[#D9CEBE] bg-[#FBF9F5] p-2">
          <input readOnly value={share.share_url} className="min-w-0 flex-1 bg-transparent px-2 text-xs text-[#5C4A3F] outline-none" />
          <button type="button" onClick={copyLink} className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-[#D9CEBE] bg-white text-[#5C0E1B] active:bg-[#F7F4EF]" title="Copy link">
            <Copy size={16} />
          </button>
        </div>
      </div>
    </ResponsiveFormSheet>
  );
}

function ShareSetupDialog({ count, profiles, sharing, onClose, onCreate }) {
  const [form, setForm] = useState({
    title: 'Navrang Jewellers Collection', recipientName: '', recipientPhone: '', recipientNotes: '',
    personalize: false, pin: '', expires: '3',
    priceMode: 'live', profileId: profiles.find((p) => p.is_default)?.id || '',
    watermark: false, showRate: true, showBreakdown: false, roundTo: '100',
  });
  const set = (key) => (event) => setForm((current) => ({
    ...current,
    [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value,
  }));
  const fieldClass = 'h-11 w-full rounded-lg border border-[#D9CEBE] bg-white px-3 text-base text-[#35251E] outline-none focus:border-[#B58A3A] sm:text-sm';
  const pinIsIncomplete = form.pin && form.pin.length < 4;
  return (
    <ResponsiveFormSheet
      title="Share customer gallery"
      subtitle={`${count} item${count === 1 ? '' : 's'} will be included. Recipient details stay private unless personalization is enabled.`}
      onClose={onClose}
      footer={(
        <button
          type="button"
          disabled={sharing || pinIsIncomplete}
          onClick={() => onCreate(form)}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#5C0E1B] px-4 text-sm font-semibold text-white active:scale-[0.99] disabled:opacity-50"
        >
          {sharing ? <Loader2 size={17} className="animate-spin" /> : <Share2 size={17} />}
          Create secure link
        </button>
      )}
    >
      <div className="space-y-5">
        <SheetSection title="Recipient" description="Used by staff to identify who received this link.">
          <div className="grid gap-3 sm:grid-cols-2">
            <SheetField label="Gallery title" className="sm:col-span-2"><input value={form.title} onChange={set('title')} className={fieldClass} /></SheetField>
            <SheetField label="Recipient name"><input value={form.recipientName} onChange={set('recipientName')} placeholder="Customer name" className={fieldClass} /></SheetField>
            <SheetField label="Mobile / WhatsApp"><input value={form.recipientPhone} onChange={set('recipientPhone')} inputMode="tel" placeholder="Internal tracking only" className={fieldClass} /></SheetField>
            <SheetField label="Reference / notes" className="sm:col-span-2"><textarea value={form.recipientNotes} onChange={set('recipientNotes')} rows="2" placeholder="Wedding rings, visited Sunday…" className="min-h-20 w-full resize-none rounded-lg border border-[#D9CEBE] bg-white px-3 py-2.5 text-base text-[#35251E] outline-none focus:border-[#B58A3A] sm:text-sm" /></SheetField>
          </div>
        </SheetSection>

        <SheetSection title="Link access" description="Choose how long the link works and optionally protect it with a PIN.">
          <div className="grid gap-3 sm:grid-cols-2">
            <SheetField label="Expiry"><select value={form.expires} onChange={set('expires')} className={fieldClass}><option value="1">1 day</option><option value="3">3 days</option><option value="7">7 days</option><option value="14">14 days</option><option value="30">30 days</option></select></SheetField>
            <SheetField label="Optional PIN" hint={pinIsIncomplete ? 'Enter at least 4 digits or leave it empty.' : 'Use 4 to 6 digits.'}><input value={form.pin} onChange={(event) => setForm((current) => ({ ...current, pin: event.target.value.replace(/\D/g, '').slice(0, 6) }))} inputMode="numeric" placeholder="4–6 digits" className={`${fieldClass} font-mono`} /></SheetField>
          </div>
        </SheetSection>

        <SheetSection title="Pricing" description="These settings affect this gallery only. Stock and POS pricing are unchanged.">
          <div className="grid gap-3 sm:grid-cols-2">
            <SheetField label="Price mode"><select value={form.priceMode} onChange={set('priceMode')} className={fieldClass}><option value="live">Live estimate</option><option value="locked">Lock today’s estimate</option><option value="hidden">Hide prices</option></select></SheetField>
            {form.priceMode !== 'hidden' && <SheetField label="Making rate card"><select value={form.profileId} onChange={set('profileId')} className={fieldClass}><option value="">Use item making charges</option>{profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name}{profile.is_default ? ' (default)' : ''}</option>)}</select></SheetField>}
            {form.priceMode !== 'hidden' && <SheetField label="Public rounding"><select value={form.roundTo} onChange={set('roundTo')} className={fieldClass}><option value="1">Exact rupee</option><option value="10">Nearest ₹10</option><option value="100">Nearest ₹100</option><option value="500">Nearest ₹500</option><option value="1000">Nearest ₹1,000</option></select></SheetField>}
          </div>
        </SheetSection>

        <SheetSection title="Customer view" description="Control what the recipient sees after opening the link.">
          <div className="divide-y divide-[#EEE5D8] rounded-lg border border-[#E7D9BE] bg-[#FBF9F5] px-3">
            <label className="flex min-h-12 items-center gap-3 py-2 text-sm text-[#5C4A3F]"><input type="checkbox" className="h-5 w-5" checked={form.personalize} onChange={set('personalize')} disabled={!form.recipientName.trim()} /><span>Show “Prepared for {form.recipientName.trim() || 'customer'}”</span></label>
            <label className="flex min-h-12 items-center gap-3 py-2 text-sm text-[#5C4A3F]"><input type="checkbox" className="h-5 w-5" checked={form.watermark} onChange={set('watermark')} disabled={!form.recipientName.trim()} /><span>Watermark photos with recipient name</span></label>
            {form.priceMode !== 'hidden' && <label className="flex min-h-12 items-center gap-3 py-2 text-sm text-[#5C4A3F]"><input type="checkbox" className="h-5 w-5" checked={form.showRate} onChange={set('showRate')} /><span>Show current gold rate</span></label>}
            {form.priceMode !== 'hidden' && <label className="flex min-h-12 items-center gap-3 py-2 text-sm text-[#5C4A3F]"><input type="checkbox" className="h-5 w-5" checked={form.showBreakdown} onChange={set('showBreakdown')} /><span>Show price breakdown</span></label>}
          </div>
        </SheetSection>
      </div>
    </ResponsiveFormSheet>
  );
}

export default function StockGallery() {
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [facets, setFacets] = useState({ categories: [], purities: [], weight_range: { min: 0, max: 0 } });
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [sharing, setSharing] = useState(false);
  const [share, setShare] = useState(null);
  const [shareSetup, setShareSetup] = useState(false);
  const [pricingProfiles, setPricingProfiles] = useState([]);
  const [selected, setSelected] = useState(() => new Set());
  const [preview, setPreview] = useState(null);
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setPage(1);
      setSearch(searchInput.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), page_size: '24', sort: filters.sort });
      if (filters.category) params.set('category', filters.category);
      if (filters.purity) params.set('purity', filters.purity);
      if (filters.minWeight !== '') params.set('min_weight', filters.minWeight);
      if (filters.maxWeight !== '') params.set('max_weight', filters.maxWeight);
      if (search) params.set('search', search);
      const response = await get(`/stock-gallery?${params.toString()}`);
      const data = response.data || response;
      setItems(data.items || []);
      if (data.facets) setFacets(data.facets);
      setTotal(data.total || 0);
      setTotalPages(data.total_pages || 1);
    } catch (error) {
      toast.error(error?.response?.data?.detail || 'Could not load stock gallery');
    } finally {
      setLoading(false);
    }
  }, [filters, page, search]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    get('/stock-gallery/pricing-profiles').then((response) => setPricingProfiles((response.data || response).profiles || [])).catch(() => {});
  }, []);

  const activeFilterCount = useMemo(() => [
    filters.category,
    filters.purity,
    filters.minWeight,
    filters.maxWeight,
    search,
  ].filter((value) => value !== '').length, [filters, search]);

  function updateFilter(key, value) {
    setPage(1);
    setFilters((current) => ({ ...current, [key]: value }));
  }

  function resetFilters() {
    setFilters(DEFAULT_FILTERS);
    setSearchInput('');
    setSearch('');
    setPage(1);
  }

  function toggleSelected(tagNumber) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(tagNumber)) next.delete(tagNumber);
      else next.add(tagNumber);
      return next;
    });
  }

  function togglePageSelection() {
    const visibleTags = items.map((item) => item.tag_number);
    const allSelected = visibleTags.length > 0 && visibleTags.every((tag) => selected.has(tag));
    setSelected((current) => {
      const next = new Set(current);
      visibleTags.forEach((tag) => allSelected ? next.delete(tag) : next.add(tag));
      return next;
    });
  }

  async function createShare(settings) {
    setSharing(true);
    try {
      const tagNumbers = Array.from(selected);
      const base = {
        title: settings.title || null,
        recipient_name: settings.recipientName || null,
        recipient_phone: settings.recipientPhone || null,
        recipient_notes: settings.recipientNotes || null,
        customer_label: settings.personalize || settings.watermark ? settings.recipientName || null : null,
        pin: settings.pin || null,
        watermark_customer: !!settings.watermark,
        price_mode: settings.priceMode,
        pricing_profile_id: settings.profileId || null,
        show_rate: !!settings.showRate,
        show_breakdown: !!settings.showBreakdown,
        round_to: Number(settings.roundTo),
        expires_in_days: Number(settings.expires),
      };
      const payload = tagNumbers.length
        ? { ...base, tag_numbers: tagNumbers }
        : {
            ...base,
            filters: {
              category: filters.category || null,
              purity: filters.purity || null,
              min_weight: filters.minWeight === '' ? null : Number(filters.minWeight),
              max_weight: filters.maxWeight === '' ? null : Number(filters.maxWeight),
              search: search || null,
              sort: filters.sort,
            },
          };
      const response = await post('/stock-gallery/shares', payload);
      setShare({ ...(response.data || response), recipient_name: settings.recipientName || null });
      setShareSetup(false);
    } catch (error) {
      toast.error(error?.response?.data?.detail || 'Could not create customer gallery');
    } finally {
      setSharing(false);
    }
  }

  const filterControls = (
    <>
      <select value={filters.category} onChange={(event) => updateFilter('category', event.target.value)} className="h-10 rounded-lg border border-[#D9CEBE] bg-white px-3 text-sm text-[#35251E] outline-none focus:border-[#B58A3A]">
        <option value="">All categories</option>
        {facets.categories.map((option) => <option key={option.value} value={option.value}>{categoryLabel(option.value)} ({option.count})</option>)}
      </select>
      <select value={filters.purity} onChange={(event) => updateFilter('purity', event.target.value)} className="h-10 rounded-lg border border-[#D9CEBE] bg-white px-3 text-sm text-[#35251E] outline-none focus:border-[#B58A3A]">
        <option value="">All purities</option>
        {facets.purities.map((option) => <option key={option.value} value={option.value}>{option.value} ({option.count})</option>)}
      </select>
      <label className="flex h-10 items-center gap-1 rounded-lg border border-[#D9CEBE] bg-white px-3">
        <span className="text-xs text-[#7A685C]">Min</span>
        <input type="number" min="0" step="0.1" value={filters.minWeight} onChange={(event) => updateFilter('minWeight', event.target.value)} placeholder={String(Math.floor(facets.weight_range?.min || 0))} className="w-16 bg-transparent text-sm outline-none" />
        <span className="text-xs text-[#7A685C]">g</span>
      </label>
      <label className="flex h-10 items-center gap-1 rounded-lg border border-[#D9CEBE] bg-white px-3">
        <span className="text-xs text-[#7A685C]">Max</span>
        <input type="number" min="0" step="0.1" value={filters.maxWeight} onChange={(event) => updateFilter('maxWeight', event.target.value)} placeholder={String(Math.ceil(facets.weight_range?.max || 0))} className="w-16 bg-transparent text-sm outline-none" />
        <span className="text-xs text-[#7A685C]">g</span>
      </label>
      <select value={filters.sort} onChange={(event) => updateFilter('sort', event.target.value)} className="h-10 rounded-lg border border-[#D9CEBE] bg-white px-3 text-sm text-[#35251E] outline-none focus:border-[#B58A3A]">
        <option value="newest">Newest added</option>
        <option value="weight_low">Weight: low to high</option>
        <option value="weight_high">Weight: high to low</option>
        <option value="tag_new">Tag: newest first</option>
        <option value="tag_old">Tag: oldest first</option>
      </select>
    </>
  );

  return (
    <AppLayout>
      <div className="mx-auto max-w-[1500px] px-3 pb-28 md:px-5 md:pb-8">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E7D9BE] py-4">
          <div className="flex min-w-0 items-center gap-2">
            <button type="button" onClick={() => navigate(-1)} className="rounded-md p-2 text-[#5C4A3F] hover:bg-white" aria-label="Go back">
              <ChevronLeft size={20} />
            </button>
            <div>
              <h1 className="text-xl font-semibold text-[#1F1612]">Stock Gallery</h1>
              <p className="text-xs text-[#7A685C]">{total} photographed items currently available</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => navigate('/stock/gallery/shares')} className="hidden h-10 items-center gap-2 rounded-lg border border-[#D9CEBE] bg-white px-3 text-sm font-semibold text-[#5C4A3F] hover:bg-[#FBF9F5] sm:flex">
              <SlidersHorizontal size={17} /> Manage
            </button>
            <button type="button" onClick={load} className="rounded-lg border border-[#D9CEBE] bg-white p-2.5 text-[#5C4A3F] hover:bg-[#FBF9F5]" title="Refresh gallery">
              <RefreshCw size={17} className={loading ? 'animate-spin' : ''} />
            </button>
            <button type="button" onClick={() => setShareSetup(true)} disabled={sharing || total === 0} className="flex h-10 items-center gap-2 rounded-lg bg-[#5C0E1B] px-4 text-sm font-semibold text-white hover:bg-[#481018] disabled:opacity-50">
              <Share2 size={17} />
              {selected.size ? `Share ${selected.size}` : 'Share view'}
            </button>
          </div>
        </header>

        <div className="sticky top-0 z-20 -mx-3 border-b border-[#E7D9BE] bg-[#F7F4EF]/95 px-3 py-3 backdrop-blur md:-mx-5 md:px-5">
          <div className="flex gap-2">
            <label className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-lg border border-[#D9CEBE] bg-white px-3 focus-within:border-[#B58A3A]">
              <Search size={17} className="shrink-0 text-[#9A8674]" />
              <input value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Search item, tag, category or size" className="min-w-0 flex-1 bg-transparent text-sm text-[#35251E] outline-none placeholder:text-[#A99889]" />
              {searchInput && <button type="button" onClick={() => setSearchInput('')} className="rounded p-1 text-[#9A8674] hover:bg-[#F7F4EF]" aria-label="Clear search"><X size={15} /></button>}
            </label>
            <button type="button" onClick={() => setShowMobileFilters((current) => !current)} className="relative flex h-10 items-center gap-2 rounded-lg border border-[#D9CEBE] bg-white px-3 text-sm font-medium text-[#5C4A3F] md:hidden">
              <Filter size={17} /> Filters
              {activeFilterCount > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-[#5C0E1B] px-1 text-[10px] text-white">{activeFilterCount}</span>}
            </button>
          </div>
          <div className="mt-2 hidden grid-cols-[1.2fr_0.8fr_auto_auto_1fr] gap-2 md:grid">{filterControls}</div>
          {showMobileFilters && (
            <div className="mt-2 grid grid-cols-2 gap-2 rounded-lg border border-[#D9CEBE] bg-[#FBF9F5] p-3 md:hidden">
              {filterControls}
              <button type="button" onClick={() => { resetFilters(); setShowMobileFilters(false); }} className="col-span-2 h-10 rounded-lg border border-[#D9CEBE] bg-white text-sm font-medium text-[#5C4A3F]">Clear filters</button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 py-3">
          <div className="flex items-center gap-2 text-xs text-[#6E5A4E]">
            <SlidersHorizontal size={14} />
            <span>{total} matches</span>
            {activeFilterCount > 0 && <button type="button" onClick={resetFilters} className="font-semibold text-[#7A1A2C] hover:underline">Clear filters</button>}
          </div>
          {items.length > 0 && (
            <button type="button" onClick={togglePageSelection} className="flex items-center gap-1.5 text-xs font-semibold text-[#5C0E1B] hover:underline">
              <Check size={14} /> {items.every((item) => selected.has(item.tag_number)) ? 'Clear page selection' : 'Select this page'}
            </button>
          )}
        </div>

        {loading ? <GallerySkeleton /> : items.length === 0 ? (
          <div className="flex min-h-[45vh] flex-col items-center justify-center text-center text-[#7A685C]">
            <PackageOpen size={38} className="mb-3 text-[#B8A999]" />
            <p className="font-semibold text-[#4A382F]">No photographed stock matches</p>
            <p className="mt-1 max-w-sm text-sm">Change the filters or clear search to return to all available pieces.</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {items.map((item) => {
              const isSelected = selected.has(item.tag_number);
              const imageEntries = getStockImageDisplayEntries(item);
              const imageUrl = imageEntries[0]?.url;
              return (
                <article key={item.tag_number} className={`group overflow-hidden rounded-lg border bg-white transition ${isSelected ? 'border-[#5C0E1B] ring-2 ring-[#5C0E1B]/15' : 'border-[#E7D9BE] hover:border-[#C8A96E]'}`}>
                  <div className="relative aspect-square overflow-hidden bg-[#F0ECE5]">
                    <button type="button" onClick={() => imageUrl && setPreview({ item, imageEntries })} className="h-full w-full" aria-label={`View ${item.item_name}`}>
                      {imageUrl ? <img src={imageUrl} alt={item.item_name} loading="lazy" className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]" style={{ transform: `rotate(${imageEntries[0]?.rotation || 0}deg)` }} /> : <span className="grid h-full place-items-center text-[#A99889]"><ImageOff size={28} /></span>}
                    </button>
                    <button type="button" onClick={() => toggleSelected(item.tag_number)} className={`absolute left-2 top-2 grid h-8 w-8 place-items-center rounded-md border shadow-sm ${isSelected ? 'border-[#5C0E1B] bg-[#5C0E1B] text-white' : 'border-white/80 bg-white/90 text-[#5C4A3F]'}`} aria-label={isSelected ? 'Remove from selection' : 'Select item'}>
                      {isSelected ? <Check size={17} /> : <span className="h-3.5 w-3.5 rounded-sm border border-[#8B796D]" />}
                    </button>
                    <span className="absolute right-2 top-2 rounded-md bg-black/65 px-2 py-1 font-mono text-[10px] font-semibold text-white">#{item.tag_number}</span>
                    {imageEntries.length > 1 && <span className="absolute bottom-2 right-2 rounded-md bg-black/65 px-2 py-1 text-[10px] text-white">{imageEntries.length} photos</span>}
                  </div>
                  <div className="p-3">
                    <h2 className="truncate text-sm font-semibold text-[#241813]" title={item.item_name}>{item.item_name}</h2>
                    <div className="mt-1 flex items-center justify-between gap-2 text-xs text-[#6E5A4E]">
                      <span className="truncate">{categoryLabel(item.category)} · {item.purity}</span>
                      <span className="shrink-0 font-semibold text-[#5C0E1B]">{formatWeight(item.net_weight_grams)}</span>
                    </div>
                    {(item.size || item.storage_location_name) && <p className="mt-1 truncate text-[10px] text-[#9A8674]">{item.size ? `Size ${item.size}` : ''}{item.size && item.storage_location_name ? ' · ' : ''}{item.storage_location_name || ''}</p>}
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {totalPages > 1 && (
          <div className="mt-6 flex items-center justify-center gap-3">
            <button type="button" onClick={() => setPage((current) => Math.max(1, current - 1))} disabled={page === 1} className="rounded-lg border border-[#D9CEBE] bg-white p-2 text-[#5C4A3F] disabled:opacity-35"><ChevronLeft size={18} /></button>
            <span className="min-w-24 text-center text-sm text-[#6E5A4E]">Page {page} of {totalPages}</span>
            <button type="button" onClick={() => setPage((current) => Math.min(totalPages, current + 1))} disabled={page === totalPages} className="rounded-lg border border-[#D9CEBE] bg-white p-2 text-[#5C4A3F] disabled:opacity-35"><ChevronRight size={18} /></button>
          </div>
        )}
      </div>

      {preview && (
        <StockImageViewer
          images={preview.imageEntries}
          title={preview.item.item_name}
          subtitle={`Tag #${preview.item.tag_number}`}
          onClose={() => setPreview(null)}
          footer={(
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              <span>{categoryLabel(preview.item.category)}</span>
              {preview.item.purity && <span>{preview.item.purity}</span>}
              <span>Net {formatWeight(preview.item.net_weight_grams)}</span>
              {preview.item.storage_location_name && <span>{preview.item.storage_location_name}</span>}
            </div>
          )}
        />
      )}
      {shareSetup && <ShareSetupDialog count={selected.size || total} profiles={pricingProfiles} sharing={sharing} onClose={() => setShareSetup(false)} onCreate={createShare} />}
      <ShareDialog share={share} onClose={() => setShare(null)} />
    </AppLayout>
  );
}
