import React, { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Gem, ImageOff, Search, ShieldCheck, X } from 'lucide-react';

import { get } from '../utils/api';


function formatWeight(value) {
  if (value === null || value === undefined) return '-';
  return `${Number(value).toFixed(3)} g`;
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

export default function PublicStockGallery() {
  const { token } = useParams();
  const [gallery, setGallery] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [preview, setPreview] = useState(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    get(`/stock-gallery/public/${encodeURIComponent(token)}`)
      .then((response) => { if (active) setGallery(response.data || response); })
      .catch((requestError) => {
        if (active) setError(requestError?.response?.data?.detail || 'This gallery is unavailable.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token]);

  const categories = useMemo(() => Array.from(new Set((gallery?.items || []).map((item) => item.category).filter(Boolean))).sort(), [gallery]);
  const filteredItems = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (gallery?.items || []).filter((item) => {
      if (category && String(item.category).toLowerCase() !== category.toLowerCase()) return false;
      if (!needle) return true;
      return [item.item_name, item.category, item.purity, item.tag_number, item.size]
        .some((value) => String(value || '').toLowerCase().includes(needle));
    });
  }, [category, gallery, search]);

  function movePreview(direction) {
    if (!preview) return;
    const images = preview.item.image_urls || [];
    setPreview((current) => ({ ...current, index: (current.index + direction + images.length) % images.length }));
  }

  if (loading) {
    return <main className="min-h-[100dvh] bg-[#F6F4F1] px-3 py-6"><div className="mx-auto max-w-6xl"><div className="mb-6 h-16 w-64 animate-pulse rounded bg-[#E9E4DE]" /><PublicGallerySkeleton /></div></main>;
  }

  if (error || !gallery) {
    return (
      <main className="grid min-h-[100dvh] place-items-center bg-[#F6F4F1] px-5 text-center">
        <div className="max-w-md">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-lg bg-[#5C0E1B] text-[#F0DFC2]"><Gem size={26} /></div>
          <h1 className="mt-5 text-2xl font-semibold text-[#201712]">Gallery unavailable</h1>
          <p className="mt-2 text-sm leading-6 text-[#6F6259]">{error || 'This link may have expired. Please ask Navrang Jewellers for a new gallery link.'}</p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-[100dvh] bg-[#F6F4F1] text-[#201712]">
      <header className="border-b border-[#E4DDD4] bg-white">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-4">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-[#5C0E1B] text-[#EBDCB6]"><Gem size={22} /></div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-[#8A6E37]">NAVRANG JEWELLERS</p>
            <h1 className="truncate text-lg font-semibold">{gallery.title}</h1>
          </div>
          <div className="hidden items-center gap-1.5 text-xs text-[#6F6259] sm:flex"><ShieldCheck size={15} className="text-[#28704A]" /> Live availability</div>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-3 pb-12 pt-5 sm:px-4">
        <section className="mb-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-2xl font-semibold">Available collection</p>
              <p className="mt-1 text-sm text-[#74675E]">{gallery.item_count} pieces currently in stock. Use the tag number when asking about an item.</p>
            </div>
            {gallery.original_item_count > gallery.item_count && <p className="text-xs text-[#8A6E37]">Some shared pieces are no longer available.</p>}
          </div>
        </section>

        <div className="sticky top-0 z-20 -mx-3 border-y border-[#E4DDD4] bg-[#F6F4F1]/95 px-3 py-3 backdrop-blur sm:-mx-4 sm:px-4">
          <div className="flex gap-2">
            <label className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-lg border border-[#D9D0C6] bg-white px-3 focus-within:border-[#9C7530]">
              <Search size={17} className="shrink-0 text-[#93857B]" />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search this collection" className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-[#A89C93]" />
              {search && <button type="button" onClick={() => setSearch('')} className="rounded p-1 text-[#93857B]" aria-label="Clear search"><X size={15} /></button>}
            </label>
            <select value={category} onChange={(event) => setCategory(event.target.value)} className="h-10 max-w-[45%] rounded-lg border border-[#D9D0C6] bg-white px-3 text-sm outline-none focus:border-[#9C7530]">
              <option value="">All types</option>
              {categories.map((value) => <option key={value} value={value}>{categoryLabel(value)}</option>)}
            </select>
          </div>
        </div>

        {filteredItems.length === 0 ? (
          <div className="flex min-h-[40vh] flex-col items-center justify-center text-center text-[#766A61]">
            <ImageOff size={36} className="mb-3 text-[#B2A69D]" />
            <p className="font-semibold text-[#453930]">No items match</p>
            <button type="button" onClick={() => { setSearch(''); setCategory(''); }} className="mt-2 text-sm font-semibold text-[#7A1A2C] hover:underline">Show all pieces</button>
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {filteredItems.map((item) => {
              const imageUrl = item.image_urls?.[0];
              return (
                <article key={item.tag_number} className="overflow-hidden rounded-lg border border-[#E2DBD2] bg-white">
                  <button type="button" onClick={() => imageUrl && setPreview({ item, index: 0 })} className="relative block aspect-square w-full overflow-hidden bg-[#EEEAE5]" aria-label={`View ${item.item_name}`}>
                    {imageUrl ? <img src={imageUrl} alt={item.item_name} loading="lazy" className="h-full w-full object-cover transition duration-300 hover:scale-[1.03]" /> : <span className="grid h-full place-items-center text-[#A89C93]"><ImageOff size={28} /></span>}
                    <span className="absolute right-2 top-2 rounded-md bg-black/65 px-2 py-1 font-mono text-[10px] font-semibold text-white">#{item.tag_number}</span>
                    {item.image_urls?.length > 1 && <span className="absolute bottom-2 right-2 rounded-md bg-black/65 px-2 py-1 text-[10px] text-white">{item.image_urls.length} photos</span>}
                  </button>
                  <div className="p-3">
                    <h2 className="truncate text-sm font-semibold" title={item.item_name}>{item.item_name}</h2>
                    <p className="mt-1 truncate text-xs text-[#71645B]">{categoryLabel(item.category)} · {item.purity}{item.size ? ` · Size ${item.size}` : ''}</p>
                    <p className="mt-2 text-sm font-semibold text-[#5C0E1B]">{formatWeight(item.net_weight_grams)}</p>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        <footer className="mt-10 border-t border-[#DED6CC] pt-5 text-center text-xs leading-5 text-[#7B6F66]">
          Availability can change after this gallery is shared. Final price depends on the live gold rate and billing details at the shop.
        </footer>
      </div>

      {preview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-3" onClick={() => setPreview(null)}>
          <button type="button" onClick={() => setPreview(null)} className="absolute right-4 top-4 z-10 rounded-md bg-white/10 p-2 text-white hover:bg-white/20" aria-label="Close image"><X size={22} /></button>
          {preview.item.image_urls.length > 1 && <button type="button" onClick={(event) => { event.stopPropagation(); movePreview(-1); }} className="absolute left-3 z-10 rounded-md bg-white/10 p-2 text-white hover:bg-white/20" aria-label="Previous image"><ChevronLeft size={25} /></button>}
          <img src={preview.item.image_urls[preview.index]} alt={preview.item.item_name} className="max-h-[86vh] max-w-full object-contain" onClick={(event) => event.stopPropagation()} />
          {preview.item.image_urls.length > 1 && <button type="button" onClick={(event) => { event.stopPropagation(); movePreview(1); }} className="absolute right-3 z-10 rounded-md bg-white/10 p-2 text-white hover:bg-white/20" aria-label="Next image"><ChevronRight size={25} /></button>}
          <div className="absolute bottom-4 left-1/2 max-w-[85vw] -translate-x-1/2 rounded-md bg-black/70 px-4 py-2 text-center text-sm text-white">{preview.item.item_name} · Tag #{preview.item.tag_number}</div>
        </div>
      )}
    </main>
  );
}
