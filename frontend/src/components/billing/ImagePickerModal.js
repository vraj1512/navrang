import React, { useState, useEffect } from 'react';
import { X, ChevronLeft, ChevronRight, Images } from 'lucide-react';
import { get } from '../../utils/api';

/**
 * ImagePickerModal — browse existing R2 images and attach one to an invoice line item.
 *
 * Props:
 *   isOpen   {bool}     — controls visibility
 *   onClose  {fn}       — called on backdrop click or ✕
 *   onSelect {fn}       — called with the chosen /api/images/{key} URL string
 *   firmId   {string}   — current firm ("NJ"|"IE1"); firm_id is auto-injected into
 *                         every API call by the api.js interceptor, so this prop is
 *                         not appended to the URL manually.
 */
export default function ImagePickerModal({ isOpen, onClose, onSelect }) {
  const [activeTab, setActiveTab] = useState('entries');
  const [items, setItems] = useState([]);
  const [page, setPage] = useState(1);
  const [hasNext, setHasNext] = useState(false);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    if (!isOpen) return;

    let cancelled = false;
    setLoading(true);
    setError(null);

    get(`/r2/image-picker-gallery?source=${activeTab}&page=${page}&page_size=20`)
      .then(res => {
        if (cancelled) return;
        setItems(res.data.items || []);
        setHasNext(res.data.has_next);
        setTotal(res.data.total);
      })
      .catch(err => {
        if (cancelled) return;
        setError(err.sanitizedMessage || 'Failed to load images');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => { cancelled = true; };
  }, [isOpen, activeTab, page, retryKey]);

  const switchTab = (tab) => {
    if (tab === activeTab) return;
    setActiveTab(tab);
    setPage(1);
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 bg-black/50 z-50 flex items-end md:items-center justify-center"
      onClick={onClose}
    >
      {/* Panel — stop click propagation so backdrop click doesn't fire from inside */}
      <div
        className="bg-card w-full max-h-[85vh] rounded-t-2xl md:rounded-card md:max-w-2xl flex flex-col shadow-card"
        onClick={e => e.stopPropagation()}
      >
        {/* Header: tab switcher + close button */}
        <div className="flex items-center justify-between px-4 pt-4 pb-3 border-b flex-shrink-0">
          <div className="flex gap-2">
            <button
              onClick={() => switchTab('entries')}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                activeTab === 'entries'
                  ? 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B]'
                  : 'text-stone-500 dark:text-stone-400 hover:bg-stone-100'
              }`}
            >
              Jewellery Items
            </button>
            <button
              onClick={() => switchTab('invoices')}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                activeTab === 'invoices'
                  ? 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B]'
                  : 'text-stone-500 dark:text-stone-400 hover:bg-stone-100'
              }`}
            >
              Invoice Photos
            </button>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-stone-500 dark:text-stone-400 hover:bg-stone-100 rounded-lg"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body: scrollable image grid */}
        <div className="flex-1 overflow-y-auto p-4 min-h-0">
          {loading ? (
            <div className="grid grid-cols-3 md:grid-cols-4 gap-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="aspect-square bg-stone-200 animate-pulse rounded-lg" />
              ))}
            </div>
          ) : error ? (
            <div className="flex flex-col items-center justify-center py-12 text-stone-500 dark:text-stone-400">
              <p className="text-sm mb-3">{error}</p>
              <button
                onClick={() => setRetryKey(k => k + 1)}
                className="text-sm px-3 py-1.5 bg-stone-100 hover:bg-stone-200 rounded-lg"
              >
                Retry
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-stone-500 dark:text-stone-400">
              <Images size={40} className="mb-3 opacity-40" />
              <p className="text-sm">No images found</p>
              <p className="text-xs mt-1 text-stone-300">
                {activeTab === 'entries'
                  ? 'Upload photos in Jewellery Entries to see them here'
                  : 'Photos attached to invoice items will appear here'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-3 md:grid-cols-4 gap-3">
              {items.map((img, i) => (
                <button
                  key={`${img.image_url}-${i}`}
                  type="button"
                  className="aspect-square relative overflow-hidden rounded-lg border-2 border-transparent hover:border-[#D9C9A8] dark:hover:border-[#4A3D2A] focus:border-[#D9C9A8] dark:focus:border-[#4A3D2A] focus:outline-none cursor-pointer transition-colors group"
                  onClick={() => { onSelect(img.image_url); onClose(); }}
                  title={img.description}
                >
                  <img
                    src={`${process.env.REACT_APP_BACKEND_URL}${img.image_url}`}
                    alt={img.description}
                    className="w-full h-full object-cover"
                    onError={e => {
                      e.target.style.display = 'none';
                      if (e.target.nextSibling) e.target.nextSibling.style.display = 'flex';
                    }}
                  />
                  {/* Fallback shown when img fails to load */}
                  <span
                    style={{ display: 'none' }}
                    className="absolute inset-0 bg-stone-100 flex items-center justify-center"
                  >
                    <Images size={20} className="text-stone-300" />
                  </span>
                  {/* Description overlay on hover */}
                  <span className="absolute bottom-0 left-0 right-0 bg-black/60 text-white text-xs p-1 opacity-0 group-hover:opacity-100 transition-opacity truncate text-left">
                    {img.description}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Footer: image count + pagination */}
        {!loading && !error && total > 0 && (
          <div className="flex items-center justify-between px-4 py-3 border-t flex-shrink-0 text-sm text-stone-600 dark:text-stone-300">
            <span>{total} image{total !== 1 ? 's' : ''}</span>
            <div className="flex items-center gap-1">
              <button
                onClick={() => setPage(p => p - 1)}
                disabled={page === 1}
                className="p-1.5 rounded hover:bg-stone-100 disabled:opacity-30 disabled:cursor-not-allowed"
                aria-label="Previous page"
              >
                <ChevronLeft size={16} />
              </button>
              <span className="px-1">Page {page}</span>
              <button
                onClick={() => setPage(p => p + 1)}
                disabled={!hasNext}
                className="p-1.5 rounded hover:bg-stone-100 disabled:opacity-30 disabled:cursor-not-allowed"
                aria-label="Next page"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
