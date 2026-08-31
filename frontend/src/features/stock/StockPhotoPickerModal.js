import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, RefreshCw, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { get } from '../../utils/api';
import { getImageKey } from '../../utils/imageUtils';

/**
 * StockPhotoPickerModal — browse orphaned R2 uploads (newest first) and pick
 * one or more to attach to a stock item's photo field.
 *
 * Used from StockImageField's "Browse R2 uploads" button so staff can recover
 * photos that were uploaded (e.g. via the R2 image manager, a stock re-upload,
 * or a bulk import step) but never got linked to a stock item's image_urls.
 *
 * Read-only from the picker's point of view — it never deletes anything.
 * Selecting a photo just returns its /api/images/{key} URL(s) to the caller;
 * the caller decides how to merge them into the form's image list.
 */
export default function StockPhotoPickerModal({ open, onClose, onSelect, multiple = false, maxSelectable = 5 }) {
  const [items, setItems] = useState([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [selected, setSelected] = useState([]);

  const load = useCallback(async (targetPage, searchTerm) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(targetPage), page_size: '24' });
      if (searchTerm) params.set('search', searchTerm);
      const res = await get(`/r2/stock-photo-picker?${params.toString()}`);
      const data = res.data || res;
      setItems(data.items || []);
      setTotalPages(data.total_pages || 0);
      setTotal(data.total || 0);
      setPage(data.page || targetPage);
    } catch (error) {
      toast.error(error?.response?.data?.detail || 'Could not load uploaded photos');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setSelected([]);
    setSearch('');
    setSearchInput('');
    load(1, '');
  }, [open, load]);

  if (!open) return null;

  const toggleSelect = (key) => {
    setSelected((prev) => {
      if (prev.includes(key)) return prev.filter((k) => k !== key);
      if (!multiple) return [key];
      if (prev.length >= maxSelectable) {
        toast.error(`You can select up to ${maxSelectable} photos`);
        return prev;
      }
      return [...prev, key];
    });
  };

  const confirmSelection = () => {
    if (!selected.length) return;
    const urls = selected.map((key) => `/api/images/${key}`);
    onSelect(multiple ? urls : urls[0]);
    onClose();
  };

  const submitSearch = (event) => {
    event.preventDefault();
    setSearch(searchInput.trim());
    load(1, searchInput.trim());
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3" role="dialog" aria-modal="true" aria-label="Browse uploaded photos">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#E7D9BE] px-4 py-3">
          <div>
            <h2 className="text-sm font-bold text-[#3A2E22]">Browse uploaded photos</h2>
            <p className="text-[11px] text-[#9A8674]">Newest uploads first · not yet linked to any stock item</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1.5 text-[#9A8674] hover:bg-[#F7EEDB]" aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={submitSearch} className="flex items-center gap-2 border-b border-[#E7D9BE] px-4 py-2.5">
          <div className="relative flex-1">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#9A8674]" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search by filename..."
              className="w-full rounded-lg border border-[#E7D9BE] bg-[#FBF8F1] py-1.5 pl-8 pr-2 text-xs outline-none focus:border-[#B58A3A]"
            />
          </div>
          <button type="submit" className="rounded-lg bg-[#3A2E22] px-3 py-1.5 text-xs font-semibold text-white">Search</button>
          <button type="button" onClick={() => load(page, search)} className="rounded-lg border border-[#E7D9BE] p-1.5 text-[#7A5A24] hover:bg-[#F7EEDB]" aria-label="Refresh" title="Refresh">
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </button>
        </form>

        <div className="flex-1 overflow-y-auto px-4 py-3">
          {loading ? (
            <div className="flex h-40 items-center justify-center text-[#9A8674]">
              <Loader2 size={22} className="animate-spin" />
            </div>
          ) : items.length === 0 ? (
            <div className="flex h-40 flex-col items-center justify-center gap-1 text-center text-[#9A8674]">
              <span className="text-sm font-medium">No unlinked photos found</span>
              <span className="text-[11px]">Uploads from the last hour are hidden until they settle</span>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5">
              {items.map((item) => {
                const isSelected = selected.includes(item.key);
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => toggleSelect(item.key)}
                    className={`group relative aspect-square overflow-hidden rounded-xl border-2 transition ${isSelected ? 'border-[#9B2C3D] ring-2 ring-[#9B2C3D]/30' : 'border-[#E7D9BE] hover:border-[#B58A3A]'}`}
                    title={item.key}
                  >
                    <img 
                      src={`${process.env.REACT_APP_BACKEND_URL || 'http://localhost:8000'}/api/r2/stock-photo-picker/preview/${getImageKey(item.image_url)}`} 
                      alt={item.key} 
                      className="h-full w-full object-cover" 
                      loading="lazy"
                      crossOrigin="use-credentials"
                      onError={(e) => { e.currentTarget.style.opacity = '0.3'; }}
                    />
                    <div className="absolute inset-x-0 bottom-0 bg-black/60 px-1.5 py-1 text-left">
                      <span className="block truncate text-[9px] text-white">{new Date(item.last_modified).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span>
                    </div>
                    {isSelected && (
                      <div className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-[#9B2C3D] text-[10px] font-bold text-white">
                        {multiple ? selected.indexOf(item.key) + 1 : '✓'}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[#E7D9BE] px-4 py-3">
          <div className="flex items-center gap-2 text-[11px] text-[#9A8674]">
            <span>{total} unlinked photo{total === 1 ? '' : 's'}</span>
            {totalPages > 1 && (
              <div className="flex items-center gap-1.5">
                <button type="button" disabled={page <= 1 || loading} onClick={() => load(page - 1, search)} className="rounded-md border border-[#E7D9BE] px-2 py-0.5 disabled:opacity-40">Prev</button>
                <span>{page} / {totalPages}</span>
                <button type="button" disabled={page >= totalPages || loading} onClick={() => load(page + 1, search)} className="rounded-md border border-[#E7D9BE] px-2 py-0.5 disabled:opacity-40">Next</button>
              </div>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="rounded-lg border border-[#E7D9BE] px-3 py-1.5 text-xs font-semibold text-[#7A5A24]">Cancel</button>
            <button
              type="button"
              onClick={confirmSelection}
              disabled={!selected.length}
              className="rounded-lg bg-[#9B2C3D] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
            >
              Use {selected.length || ''} photo{selected.length === 1 ? '' : 's'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
