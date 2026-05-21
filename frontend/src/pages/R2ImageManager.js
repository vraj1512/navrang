import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useSecondFirm } from '../contexts/SecondFirmContext';
import { get } from '../utils/api';
import { convertToApiUrl } from '../utils/imageUtils';
import { toast } from 'sonner';
import ImageModal from '../components/ImageModal';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';
import { RefreshCw, Image, Sparkles, ChevronLeft, ChevronRight } from 'lucide-react';

// ── helpers ───────────────────────────────────────────────────────────────────
const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';

// ── sub-components ────────────────────────────────────────────────────────────

function Thumbnail({ presignedUrl, description, onClick }) {
  const [errored, setErrored] = useState(false);
  return (
    <button
      onClick={onClick}
      title={description || 'View image'}
      className="relative group w-full aspect-square rounded-xl overflow-hidden bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 hover:border-emerald-400 dark:hover:border-emerald-500 transition-all focus:outline-none focus:ring-2 focus:ring-emerald-500"
    >
      {errored ? (
        <div className="w-full h-full flex flex-col items-center justify-center gap-1 text-slate-400 dark:text-slate-500">
          <Image size={20} />
          <span className="text-[9px]">unavailable</span>
        </div>
      ) : (
        <img
          src={presignedUrl}
          alt={description || 'jewellery'}
          loading="lazy"
          onError={() => setErrored(true)}
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
        />
      )}
      {description && (
        <div className="absolute bottom-0 inset-x-0 bg-black/50 text-white text-[9px] px-1.5 py-1 truncate opacity-0 group-hover:opacity-100 transition-opacity">
          {description}
        </div>
      )}
    </button>
  );
}

function InvoiceGroup({ group, onImageClick }) {
  return (
    <div className="bg-white dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 rounded-2xl overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-100 dark:border-white/[0.06] flex items-center justify-between">
        <div className="min-w-0">
          <span className="text-[11px] font-bold font-mono text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/10 px-1.5 py-0.5 rounded mr-2">
            {group.invoice_number}
          </span>
          <span className="text-[13px] font-semibold text-slate-800 dark:text-white truncate">{group.customer_name}</span>
        </div>
        <span className="text-[11px] text-slate-400 dark:text-slate-500 flex-shrink-0 ml-2">{fmtDate(group.invoice_date)}</span>
      </div>
      <div className="p-3 grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2">
        {group.images.map((img, i) => (
          <Thumbnail
            key={i}
            presignedUrl={convertToApiUrl(img.image_url)}
            description={img.item_description}
            onClick={() => onImageClick(convertToApiUrl(img.image_url), `${group.invoice_number} — ${img.item_description || `Item ${i + 1}`}`)}
          />
        ))}
      </div>
    </div>
  );
}

function EntryGroup({ group, onImageClick }) {
  return (
    <div className="bg-white dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 rounded-2xl overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-100 dark:border-white/[0.06] flex items-center justify-between">
        <div className="min-w-0">
          <span className="text-[13px] font-semibold text-slate-800 dark:text-white truncate">{group.supplier_name || 'Unknown Supplier'}</span>
        </div>
        <span className="text-[11px] text-slate-400 dark:text-slate-500 flex-shrink-0 ml-2">{fmtDate(group.entry_date)}</span>
      </div>
      <div className="p-3 grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2">
        {group.images.map((img, i) => (
          <Thumbnail
            key={i}
            presignedUrl={convertToApiUrl(img.image_url)}
            description={img.item_description}
            onClick={() => onImageClick(convertToApiUrl(img.image_url), `${group.supplier_name} — ${img.item_description || `Item ${i + 1}`}`)}
          />
        ))}
      </div>
    </div>
  );
}

function Pagination({ page, totalPages, onPrev, onNext }) {
  if (totalPages <= 1) return null;
  return (
    <div className="flex items-center justify-center gap-3 mt-4">
      <button
        onClick={onPrev}
        disabled={page <= 1}
        className="p-2 rounded-lg border border-slate-200 dark:border-white/10 disabled:opacity-30 hover:bg-slate-50 dark:hover:bg-white/5 transition-colors"
      >
        <ChevronLeft size={16} className="text-slate-600 dark:text-slate-400" />
      </button>
      <span className="text-sm text-slate-500 dark:text-slate-400 tabular-nums">
        {page} / {totalPages}
      </span>
      <button
        onClick={onNext}
        disabled={page >= totalPages}
        className="p-2 rounded-lg border border-slate-200 dark:border-white/10 disabled:opacity-30 hover:bg-slate-50 dark:hover:bg-white/5 transition-colors"
      >
        <ChevronRight size={16} className="text-slate-600 dark:text-slate-400" />
      </button>
    </div>
  );
}

// ── main page ─────────────────────────────────────────────────────────────────

export default function R2ImageManager() {
  const navigate = useNavigate();
  const { isAdmin } = useAuth();
  const { currentFirmId, isSecondFirmMode } = useSecondFirm();

  const [tab, setTab] = useState('invoices');   // 'invoices' | 'entries'
  const [page, setPage] = useState(1);
  const [data, setData] = useState([]);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);

  const [modalUrl, setModalUrl] = useState(null);
  const [modalTitle, setModalTitle] = useState('');

  // Access guard
  useEffect(() => {
    if (!isAdmin()) {
      toast.error('Admin access required.');
      navigate('/dashboard');
    }
  }, []); // eslint-disable-line

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const endpoint = tab === 'invoices' ? '/r2/invoice-images' : '/r2/entry-images';
      const res = await get(endpoint, { params: { page, page_size: 20 } });
      const d = res.data;
      setData(d.items || []);
      setTotalPages(d.total_pages || 1);
      setTotal(d.total || 0);
    } catch (err) {
      toast.error('Failed to load images');
      setData([]);
    } finally {
      setLoading(false);
    }
  }, [tab, page, currentFirmId]); // eslint-disable-line

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Reset page when tab or firm changes
  useEffect(() => { setPage(1); }, [tab, currentFirmId]);

  const openModal = (url, title) => { setModalUrl(url); setModalTitle(title); };
  const closeModal = () => { setModalUrl(null); setModalTitle(''); };

  return (
    <AppLayout>
      <div className="min-h-screen bg-[#FAFBFC] dark:bg-[#0F172A]" style={{ fontFamily: "'Space Grotesk', system-ui, sans-serif" }}>

        {/* Header */}
        <div className="bg-white dark:bg-[#0F172A] border-b border-slate-200 dark:border-white/10 px-4 sm:px-6 py-4 sticky top-0 z-40">
          <div className="max-w-5xl mx-auto flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-purple-600 grid place-items-center flex-shrink-0">
                <Image className="w-5 h-5 text-white" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-base font-bold text-slate-900 dark:text-white leading-tight">R2 Image Gallery</h1>
                  {isSecondFirmMode ? (
                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-300 dark:border-amber-500/30">IE1</span>
                  ) : (
                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-400">NJ</span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {loading ? 'Loading…' : `${total} record${total !== 1 ? 's' : ''} with images`}
                </p>
              </div>
            </div>
            <button
              onClick={fetchData}
              disabled={loading}
              className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-white/5 transition-colors disabled:opacity-40"
              title="Refresh"
            >
              <RefreshCw size={16} className={`text-slate-500 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="bg-white dark:bg-[#0F172A] border-b border-slate-100 dark:border-white/10 px-4 sm:px-6">
          <div className="max-w-5xl mx-auto flex gap-0">
            {[
              { id: 'invoices', label: 'Invoice Images', Icon: Image },
              { id: 'entries',  label: 'Entry Images',   Icon: Sparkles },
            ].map(({ id, label, Icon }) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`flex items-center gap-2 px-4 py-3 text-sm font-semibold border-b-2 transition-colors ${
                  tab === id
                    ? 'border-emerald-600 text-emerald-700 dark:text-emerald-400'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300'
                }`}
              >
                <Icon size={14} />
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Content */}
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-5 pb-24 sm:pb-8 space-y-4">

          {loading && (
            <div className="flex flex-col items-center justify-center py-20 gap-3 text-slate-400">
              <RefreshCw size={28} className="animate-spin" />
              <span className="text-sm">Loading images…</span>
            </div>
          )}

          {!loading && data.length === 0 && (
            <div className="flex flex-col items-center justify-center py-20 gap-3 text-slate-400 dark:text-slate-500">
              <Image size={36} className="opacity-40" />
              <p className="text-sm font-medium">No images found for {currentFirmId}</p>
              <p className="text-xs">Images are attached to {tab === 'invoices' ? 'invoice line items' : 'jewellery entry items'}</p>
            </div>
          )}

          {!loading && data.length > 0 && (
            <>
              {tab === 'invoices'
                ? data.map((group) => (
                    <InvoiceGroup key={group.invoice_id} group={group} onImageClick={openModal} />
                  ))
                : data.map((group) => (
                    <EntryGroup key={group.entry_id} group={group} onImageClick={openModal} />
                  ))
              }
              <Pagination
                page={page}
                totalPages={totalPages}
                onPrev={() => setPage((p) => Math.max(1, p - 1))}
                onNext={() => setPage((p) => Math.min(totalPages, p + 1))}
              />
            </>
          )}
        </div>
      </div>

      {modalUrl && (
        <ImageModal
          imageUrl={modalUrl}
          title={modalTitle}
          onClose={closeModal}
        />
      )}

      <BottomNavigation />
    </AppLayout>
  );
}
