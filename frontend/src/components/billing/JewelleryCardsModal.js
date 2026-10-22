import React, { useEffect, useState } from 'react';
import { Camera, Check, Image as ImageIcon, Send, X } from 'lucide-react';
import { toast } from 'sonner';
import apiClient, { get } from '../../utils/api';

/**
 * One card per invoice line, sent to the hallmarking centre that owns its HUID.
 * The backend builds the message (weights only for Rudraksh Mara / Copper Bangles)
 * and records what was sent, so this only has to share and mark.
 */
export default function JewelleryCardsModal({ invoiceId, onClose, onSent }) {
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [busyItem, setBusyItem] = useState(null);
    const [replaced, setReplaced] = useState({});
    const [proceed, setProceed] = useState(false);

    useEffect(() => {
        let alive = true;
        get(`/invoices/${invoiceId}/cards`)
            .then(r => { if (alive) setData(r.data || r); })
            .catch(e => toast.error(e?.sanitizedMessage || 'Could not load cards'))
            .finally(() => { if (alive) setLoading(false); });
        return () => { alive = false; };
    }, [invoiceId]);

    const setItem = (itemId, patch) => setData(prev => ({
        ...prev,
        items: prev.items.map(it => it.item_id === itemId ? { ...it, ...patch } : it),
        pending: prev.items.filter(it => !(it.item_id === itemId ? patch.sent_at : it.sent_at)).length,
    }));

    const share = async (item) => {
        const file = replaced[item.item_id];
        let imageFile = file;
        if (!imageFile && item.image_url) {
            try {
                const res = await fetch(`${process.env.REACT_APP_BACKEND_URL}${item.image_url}`);
                const blob = await res.blob();
                imageFile = new File([blob], `card-${item.item_id}.jpg`, { type: blob.type || 'image/jpeg' });
            } catch {
                imageFile = null; // photo could not be fetched; text-only send still works
            }
        }

        const title = `${item.centre} - ${data.customer_name || ''}`;
        if (navigator.share) {
            try {
                await navigator.share({
                    title,
                    text: item.message,
                    ...(imageFile && navigator.canShare?.({ files: [imageFile] }) ? { files: [imageFile] } : {}),
                });
            } catch (e) {
                if (e.name === 'AbortError') return;
                window.open(`https://wa.me/${item.phone}?text=${encodeURIComponent(item.message)}`, '_blank');
            }
        } else {
            window.open(`https://wa.me/${item.phone}?text=${encodeURIComponent(item.message)}`, '_blank');
        }

        setBusyItem(item.item_id);
        try {
            const r = await apiClient.post(
                `/invoices/${invoiceId}/cards/${encodeURIComponent(item.item_id)}/sent`,
                {},
                { params: { centre: item.centre, image_source: replaced[item.item_id] ? 'replaced' : 'invoice' } }
            );
            setItem(item.item_id, { sent_at: (r.data || r).sent_at });
            onSent?.();
        } catch (e) {
            toast.error(e?.response?.data?.detail || 'Sent, but could not record it');
        } finally {
            setBusyItem(null);
        }
    };

    return (
        <div className="fixed inset-0 z-[65] flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
            <div className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl" onClick={e => e.stopPropagation()}>
                <div className="flex items-start justify-between border-b border-slate-100 px-4 py-3">
                    <div>
                        <h3 className="text-sm font-bold text-slate-900">Jewellery cards</h3>
                        <p className="text-[11px] text-slate-500">
                            {data ? `${data.invoice_number || ''} · ${data.pending} of ${data.items.length} left` : 'Loading…'}
                        </p>
                    </div>
                    <button onClick={onClose} className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100" aria-label="Close"><X size={17} /></button>
                </div>

                {loading && <div className="p-6 text-center text-xs text-slate-500">Loading items…</div>}

                {!loading && data && !data.trackable && !proceed && (
                    <div className="p-5 text-center">
                        <p className="text-xs text-slate-600">
                            This bill is older than 22 Oct 2026, so cards were never tracked for it.
                            Did you already send its cards manually?
                        </p>
                        <div className="mt-4 flex gap-2">
                            <button onClick={onClose} className="h-10 flex-1 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600">
                                Yes, already issued
                            </button>
                            <button onClick={() => setProceed(true)} className="h-10 flex-1 rounded-lg bg-slate-900 text-xs font-semibold text-white">
                                Not yet — send now
                            </button>
                        </div>
                    </div>
                )}

                {!loading && data && (data.trackable || proceed) && (
                    <>
                        {data.missing_images > 0 && (
                            <div className="mx-4 mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                                {data.missing_images} item{data.missing_images > 1 ? 's have' : ' has'} no photo yet. Add or replace the photo below to send that card.
                            </div>
                        )}
                        <div className="max-h-[60vh] overflow-y-auto p-3">
                            {data.items.map(item => {
                                const replacement = replaced[item.item_id];
                                const photo = replacement ? URL.createObjectURL(replacement) : (item.image_url ? `${process.env.REACT_APP_BACKEND_URL}${item.image_url}` : null);
                                return (
                                    <div key={item.item_id} className="mb-2 flex items-start gap-2 rounded-xl border border-slate-100 p-2">
                                        <div className="h-12 w-12 flex-shrink-0 overflow-hidden rounded-lg bg-slate-100">
                                            {photo
                                                ? <img src={photo} alt={item.description || 'Item'} className="h-full w-full object-cover" />
                                                : <div className="grid h-full w-full place-items-center text-slate-400"><ImageIcon size={16} /></div>}
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <div className="truncate text-[11px] font-semibold text-slate-800">{item.description}</div>
                                            <div className="text-[10px] text-slate-500">
                                                {item.purity}{item.huid ? ` · HUID ${item.huid}` : ''}
                                            </div>
                                            <div className="mt-0.5 text-[9px] font-bold uppercase tracking-wide text-slate-400">to {item.centre}</div>
                                        </div>
                                        <div className="flex flex-shrink-0 flex-col items-end gap-1">
                                            {item.sent_at ? (
                                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[9px] font-bold text-emerald-700"><Check size={10} /> Sent</span>
                                            ) : (
                                                <button
                                                    onClick={() => share(item)}
                                                    disabled={!photo || busyItem === item.item_id}
                                                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[10px] font-bold text-white disabled:opacity-40"
                                                    title={photo ? `Send to ${item.centre}` : 'Add a photo first'}
                                                >
                                                    <Send size={11} /> Send
                                                </button>
                                            )}
                                            <label className="inline-flex cursor-pointer items-center gap-1 text-[9px] font-semibold text-slate-500 hover:text-slate-800">
                                                <Camera size={10} /> Replace
                                                <input type="file" accept="image/*" className="hidden"
                                                    onChange={e => {
                                                        const file = e.target.files?.[0];
                                                        if (file) setReplaced(prev => ({ ...prev, [item.item_id]: file }));
                                                        e.target.value = '';
                                                    }} />
                                            </label>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </>
                )}
            </div>
        </div>
    );
}
