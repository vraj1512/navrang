import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Check, Image as ImageIcon, RotateCw, X } from 'lucide-react';
import { toast } from 'sonner';
import apiClient, { get } from '../../utils/api';
import { convertToApiUrl, fetchImageFile } from '../../utils/imageUtils';
import Modal from '../ui/Modal';

/**
 * Share sheet and clipboard writes only run while the browser still counts the
 * click as a user gesture. The gesture is spent by the first await, so the card
 * photo has to be in hand before the button is pressed. Fetching it inside the
 * click handler made Web Share throw NotAllowedError, and the fallback then sent
 * the message text with no photo at all.
 */
async function fetchCardFile(item) {
    return fetchImageFile(item.image_url, `card-${item.item_id}.jpg`);
}

/** Clipboard images must be PNG; the stored card photo is usually JPEG. */
async function toPng(blob) {
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext('2d').drawImage(bitmap, 0, 0);
    return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

async function copyImageToClipboard(file) {
    try {
        if (!file || !navigator.clipboard?.write || typeof ClipboardItem === 'undefined') return false;
        const png = await toPng(file);
        if (!png) return false;
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
        return true;
    } catch {
        return false;
    }
}

function downloadFile(file) {
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * One card per invoice line, sent to the hallmarking centre that owns its HUID.
 * The backend builds the message (weights only for Rudraksh Mara / Copper Bangles)
 * and records what was sent, so this only has to share and mark.
 *
 * Rendered through the portal Modal so it always sits above the mobile bottom
 * nav, with house-palette dark variants and safe-area padding on the sheet.
 */
export default function JewelleryCardsModal({ invoiceId, onClose, onSent }) {
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState('');
    const [busyItem, setBusyItem] = useState(null);
    const [replaced, setReplaced] = useState({});
    const [proceed, setProceed] = useState(false);
    const [imageFiles, setImageFiles] = useState({});
    const fetchedCards = useRef(new Set());

    const load = () => {
        setLoading(true);
        setLoadError('');
        get(`/invoices/${invoiceId}/cards`)
            .then(r => setData(r.data || r))
            .catch(e => setLoadError(e?.sanitizedMessage || e?.response?.data?.detail || 'Could not load cards'))
            .finally(() => setLoading(false));
    };

    useEffect(() => {
        // A different bill in the same mounted modal must not reuse the previous
        // bill's photos or its list of already-fetched item ids.
        setData(null);
        setImageFiles({});
        fetchedCards.current = new Set();
        load();
    }, [invoiceId]); // load is stable per invoiceId; refetch only when the bill changes

    // Photos are pulled once, ahead of any click, so Send can reach the share
    // sheet while the browser still trusts it as a user gesture. Marking a card
    // sent replaces the data object, so completed ids are remembered and never
    // fetched a second time. The untracked prompt shows no cards, so nothing is
    // fetched until the operator chooses to send.
    useEffect(() => {
        if (!data || !(data.trackable || proceed)) return undefined;
        const pending = (data.items || []).filter(
            (item) => convertToApiUrl(item.image_url) && !fetchedCards.current.has(item.item_id)
        );
        if (pending.length === 0) return undefined;
        pending.forEach((item) => fetchedCards.current.add(item.item_id));
        let alive = true;
        (async () => {
            const loaded = await Promise.all(pending.map(async (item) => [item.item_id, await fetchCardFile(item)]));
            if (alive) setImageFiles((current) => ({ ...current, ...Object.fromEntries(loaded.filter(([, file]) => file)) }));
        })();
        return () => { alive = false; };
    }, [data, proceed]);

    // Object URLs for replaced photos are made once per file and revoked on
    // unmount — creating one inside render leaked a URL on every re-render.
    const replacedUrls = useMemo(() => {
        const map = {};
        Object.entries(replaced).forEach(([id, file]) => { map[id] = URL.createObjectURL(file); });
        return map;
    }, [replaced]);
    useEffect(() => () => {
        Object.values(replacedUrls).forEach((url) => {
            // jsdom (and a few old WebViews) do not implement revokeObjectURL.
            if (url && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url);
        });
    }, [replacedUrls]);

    const markSent = (itemId, sentAt) => setData(prev => ({
        ...prev,
        items: prev.items.map(it => it.item_id === itemId ? { ...it, sent_at: sentAt } : it),
        pending: prev.items.filter(it => !(it.item_id === itemId ? sentAt : it.sent_at)).length,
    }));

    // When the sheet cannot carry the file, the chat opens with the message and
    // the photo is put where the user can attach it with one keystroke.
    const openChatWithPhoto = (item, file, chatUrl) => {
        window.open(chatUrl, '_blank', 'noopener,noreferrer');
        if (!file) {
            const direct = convertToApiUrl(item.image_url);
            if (direct) {
                // The card does have a photo; only the in-page fetch failed, so
                // hand over the image itself instead of claiming there is none.
                window.open(direct, '_blank', 'noopener,noreferrer');
                toast.message('Photo opened in a new tab. Save it and attach it in the chat.');
            } else {
                toast.message('This card has no photo, so only the message was shared.');
            }
            return;
        }
        copyImageToClipboard(file).then((copied) => {
            if (copied) {
                toast.success('Photo copied. Paste it into the chat with Ctrl+V, then send.');
            } else {
                downloadFile(file);
                toast.message('Photo saved. Attach it in the chat before sending.');
            }
        });
    };

    const share = async (item) => {
        const file = replaced[item.item_id] || imageFiles[item.item_id] || null;
        const title = `${item.centre} · ${data.customer_name || ''}`;
        const chatUrl = `https://wa.me/${item.phone}?text=${encodeURIComponent(item.message)}`;

        if (file && navigator.share && navigator.canShare?.({ files: [file] })) {
            try {
                await navigator.share({ title, text: item.message, files: [file] });
            } catch (e) {
                if (e.name === 'AbortError') return;
                openChatWithPhoto(item, file, chatUrl);
            }
        } else {
            openChatWithPhoto(item, file, chatUrl);
        }

        setBusyItem(item.item_id);
        try {
            const r = await apiClient.post(
                `/invoices/${invoiceId}/cards/${encodeURIComponent(item.item_id)}/sent`,
                {},
                { params: { centre: item.centre, image_source: replaced[item.item_id] ? 'replaced' : 'invoice' } }
            );
            markSent(item.item_id, (r.data || r).sent_at);
            onSent?.();
        } catch (e) {
            toast.error(e?.response?.data?.detail || 'Sent, but could not record it');
        } finally {
            setBusyItem(null);
        }
    };

    const total = data?.items.length || 0;
    const sent = data ? total - data.pending : 0;

    return (
        <Modal onClose={onClose} z={65} align="end" className="p-0 sm:p-4">
            <div
                className="nj-sheet flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[20px] bg-white shadow-card-lg dark:bg-[#241C18] sm:max-h-[85vh] sm:rounded-card"
                onClick={e => e.stopPropagation()}
            >
                <header className="flex-shrink-0 px-5 pb-4 pt-5">
                    <div className="flex items-start justify-between gap-3">
                        <div>
                            <h2 className="font-display text-[17px] font-semibold tracking-tight text-[#1F1612] dark:text-[#F1EAE0]">
                                Jewellery cards
                            </h2>
                            <p className="mt-0.5 text-[11px] text-[#5C4A3F] dark:text-[#CBBBA9]">
                                <span className="font-mono">{data?.invoice_number || 'Invoice'}</span>
                                {data && ` · ${data.customer_name || 'Customer'}`}
                            </p>
                        </div>
                        <button onClick={onClose} className="grid h-8 w-8 place-items-center rounded-full text-[#5C4A3F] transition-colors hover:bg-[#F1ECE3] dark:text-[#CBBBA9] dark:hover:bg-[#3A2F26]" aria-label="Close">
                            <X size={16} />
                        </button>
                    </div>

                    {data && (data.trackable || proceed) && total > 0 && (
                        <div className="mt-4 flex items-center gap-3">
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#F1ECE3] dark:bg-[#3A2F26]">
                                <div className="h-full rounded-full bg-[#B58A3A] transition-[width] duration-300 ease-out" style={{ width: `${(sent / total) * 100}%` }} />
                            </div>
                            <span className="text-[10px] font-semibold tabular-nums text-[#5C4A3F] dark:text-[#CBBBA9]">
                                {sent}/{total} sent
                            </span>
                        </div>
                    )}
                </header>

                {loading && <div className="px-5 pb-8 text-center text-xs text-[#8A7565] dark:text-stone-400">Loading items…</div>}

                {!loading && loadError && (
                    <div className="px-5 pb-6 text-center">
                        <p className="text-[13px] text-[#5C4A3F] dark:text-[#CBBBA9]">{loadError}</p>
                        <button onClick={load} className="mt-3 h-10 rounded-xl border border-[#E7DCC6] px-4 text-xs font-semibold text-[#5C4A3F] transition-colors hover:bg-[#F7F4EF] dark:border-[#3A2F26] dark:text-[#CBBBA9] dark:hover:bg-[#3A2F26]">
                            Try again
                        </button>
                    </div>
                )}

                {!loading && !loadError && data && !data.trackable && !proceed && (
                    <div className="px-5 pb-6" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 24px)' }}>
                        <p className="text-[13px] leading-relaxed text-[#5C4A3F] dark:text-[#CBBBA9]">
                            This bill predates card tracking. Were its cards already sent by hand?
                        </p>
                        <div className="mt-4 flex gap-2">
                            <button onClick={onClose} className="h-11 flex-1 rounded-xl border border-[#E7DCC6] text-xs font-semibold text-[#5C4A3F] transition-colors hover:bg-[#F7F4EF] dark:border-[#3A2F26] dark:text-[#CBBBA9] dark:hover:bg-[#3A2F26]">
                                Yes, already issued
                            </button>
                            <button onClick={() => setProceed(true)} className="h-11 flex-1 rounded-xl bg-[#5C0E1B] text-xs font-semibold text-white transition-opacity hover:opacity-90 dark:bg-[#7A1F2E]">
                                Not yet — send now
                            </button>
                        </div>
                    </div>
                )}

                {!loading && data && (data.trackable || proceed) && (
                    <>
                        {data.missing_images > 0 && (
                            <div className="mx-5 mb-3 flex-shrink-0 rounded-xl bg-[#FBF3E2] px-3 py-2.5 text-[11px] leading-snug text-[#7A5A18] dark:bg-[#3A2F1D] dark:text-[#C89B4B]">
                                {data.missing_images} item{data.missing_images > 1 ? 's' : ''} without a photo. Add or replace one to send that card.
                            </div>
                        )}
                        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-5 pb-4">
                            {data.items.map(item => {
                                const replacement = replaced[item.item_id];
                                const photo = replacement ? replacedUrls[item.item_id] : convertToApiUrl(item.image_url);
                                const isSent = Boolean(item.sent_at);
                                return (
                                    <article key={item.item_id} className={`flex items-center gap-3 rounded-[14px] border border-[#E7DCC6] p-2.5 dark:border-[#3A2F26] ${isSent ? 'bg-[#F7F4EF] dark:bg-[#1F1814]' : 'bg-white dark:bg-[#241C18]'}`}>
                                        <div className="h-14 w-14 flex-shrink-0 overflow-hidden rounded-xl bg-[#F1ECE3] dark:bg-[#3A2F26]">
                                            {photo
                                                ? <img src={photo} alt={item.description || 'Item'} className="h-full w-full object-cover" />
                                                : <div className="grid h-full w-full place-items-center text-[#8A7565] dark:text-stone-400"><ImageIcon size={18} /></div>}
                                        </div>

                                        <div className="min-w-0 flex-1">
                                            <p className="truncate text-[13px] font-semibold leading-snug text-[#1F1612] dark:text-[#F1EAE0]">{item.description}</p>
                                            <p className="mt-0.5 truncate text-[11px] tabular-nums text-[#5C4A3F] dark:text-[#CBBBA9]">
                                                {item.purity}{item.huid ? ` · HUID ${item.huid}` : ''}
                                            </p>
                                            <span className={`mt-1.5 inline-flex items-center rounded-full px-2 py-0.5 text-[9px] font-bold tracking-[0.08em] ${item.centre === 'VAB' ? 'bg-[#E9D9B4] text-[#4A3610] dark:bg-[#3A2F1D] dark:text-[#C89B4B]' : 'bg-[#5C0E1B] text-[#F7E9C9] dark:bg-[#7A1F2E]'}`}>
                                                {item.centre}
                                            </span>
                                        </div>

                                        <div className="flex flex-shrink-0 flex-col items-end gap-1.5">
                                            {isSent ? (
                                                <>
                                                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[hsl(var(--success))]">
                                                        <Check size={12} strokeWidth={3} /> Sent
                                                    </span>
                                                    <button
                                                        onClick={() => share(item)}
                                                        disabled={busyItem === item.item_id}
                                                        className="inline-flex items-center gap-1 rounded-lg border border-[#B58A3A] px-2.5 py-1.5 text-[10px] font-semibold text-[#7A5A18] transition-colors hover:bg-[#F7F4EF] disabled:opacity-40 dark:text-[#C89B4B] dark:hover:bg-[#3A2F26]"
                                                    >
                                                        <RotateCw size={11} /> Resend
                                                    </button>
                                                </>
                                            ) : (
                                                <button
                                                    onClick={() => share(item)}
                                                    disabled={!photo || busyItem === item.item_id}
                                                    className="rounded-lg bg-[#5C0E1B] px-3 py-2 text-[11px] font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-35 dark:bg-[#7A1F2E]"
                                                    title={photo ? `Send to ${item.centre}` : 'Add a photo first'}
                                                >
                                                    {busyItem === item.item_id ? 'Sending…' : 'Send'}
                                                </button>
                                            )}
                                            <label className="inline-flex cursor-pointer items-center gap-1 text-[9px] font-medium text-[#8A7565] transition-colors hover:opacity-70 dark:text-stone-400">
                                                <Camera size={10} /> {replacement ? 'Photo replaced' : 'Replace photo'}
                                                <input type="file" accept="image/*" className="hidden"
                                                    onChange={e => {
                                                        const file = e.target.files?.[0];
                                                        if (file) setReplaced(prev => ({ ...prev, [item.item_id]: file }));
                                                        e.target.value = '';
                                                    }} />
                                            </label>
                                        </div>
                                    </article>
                                );
                            })}
                        </div>
                    </>
                )}

                {!loading && data && (data.trackable || proceed) && (
                    <footer
                        className="flex flex-shrink-0 items-center justify-between gap-3 border-t border-[#E7DCC6] bg-[#F7F4EF] px-5 py-3 dark:border-[#3A2F26] dark:bg-[#1F1814]"
                        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 12px)' }}
                    >
                        <span className="text-[11px] tabular-nums text-[#5C4A3F] dark:text-[#CBBBA9]">
                            {data.pending === 0 ? 'All cards sent' : `${data.pending} card${data.pending > 1 ? 's' : ''} left`}
                        </span>
                        <button onClick={onClose} className="rounded-xl bg-[#1F1612] px-4 py-2 text-[11px] font-semibold text-[#FFF7E8] transition-opacity hover:opacity-90 dark:bg-[#F1EAE0] dark:text-[#241C18]">
                            Done
                        </button>
                    </footer>
                )}
            </div>
        </Modal>
    );
}
