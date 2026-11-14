import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Plus, RefreshCw, Calendar, Download, X, ChevronDown, Shield, Hash } from 'lucide-react';
import { get, getApiErrorMessage } from '../utils/api';
import apiClient from '../utils/api';
import { toast } from 'sonner';
import AppLayout from '../components/AppLayout';
import InvoiceCard from '../components/billing/InvoiceCard';
import { useAuth } from '../contexts/AuthContext';
import { useSecondFirm } from '../contexts/SecondFirmContext';

// Heritage color palette - Karat ERP v2 design
const COLORS = {
    wine: '#5C0E1B',
    gold: '#B58A3A',
    cream: '#F7F4EF',
    card: '#FFFFFF',
    card2: '#FBF8F1',
    ink: '#1F1612',
    inkSoft: '#5C4A3F',
    inkMute: '#9A8674',
    rule: '#E7DCC6',
};

const LIST_STYLES = `
.inv-rows > *{ transition: background-color var(--motion-dur-press) var(--motion-ease-out); }
@media (hover:hover) and (pointer:fine){
  .inv-rows > *:hover{ background-color: #FBF8F1; }
}
`;

/* ─── Export Modal (v2 Heritage Style) ─────────────────────────────────── */
function ExportModal({ onClose, currentFirmId }) {
    const todayStr = new Date().toISOString().split('T')[0];
    const firstOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().split('T')[0];
    const [mode, setMode] = useState('date');
    const [startDate, setStartDate] = useState(firstOfMonth);
    const [endDate, setEndDate] = useState(todayStr);
    const [startInv, setStartInv] = useState('');
    const [endInv, setEndInv] = useState('');
    const [loading, setLoading] = useState(false);

    const download = async () => {
        setLoading(true);
        try {
            const params = new URLSearchParams({ firm_id: currentFirmId || 'NJ' });
            if (mode === 'date') {
                if (startDate) params.set('start_date', startDate);
                if (endDate) params.set('end_date', endDate);
            } else {
                if (startInv) params.set('start_invoice', startInv);
                if (endInv) params.set('end_invoice', endInv);
            }
            const res = await apiClient.get(`/exports/invoices/csv?${params}`, { responseType: 'blob' });
            const url = URL.createObjectURL(new Blob([res.data], { type: 'text/csv' }));
            const a = document.createElement('a');
            a.href = url; a.download = `invoices_${new Date().toISOString().slice(0, 10)}.csv`;
            document.body.appendChild(a); a.click();
            document.body.removeChild(a); URL.revokeObjectURL(url);
            toast.success('Downloaded — open in Excel');
            onClose();
        } catch (e) { toast.error(getApiErrorMessage(e, 'Export failed')); }
        finally { setLoading(false); }
    };

    return (
        <div className="fixed inset-0 z-[60] flex items-end md:items-center justify-center" style={{ backgroundColor: 'rgba(31,22,18,0.5)' }} onClick={onClose}>
            <div className="w-full max-w-sm rounded-t-3xl md:rounded-card-lg p-5 shadow-card-lg" style={{ backgroundColor: '#FFFFFF' }} onClick={e => e.stopPropagation()}>
                {/* Header */}
                <div className="flex items-center gap-3 mb-4">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ backgroundColor: '#EBDCB6', color: '#7A591D' }}>
                        <Download size={18} />
                    </div>
                    <div className="flex-1">
                        <h3 className="font-bold text-base" style={{ color: '#1F1612' }}>Export Invoices</h3>
                        <p className="text-xs" style={{ color: '#9A8674' }}>Excel · CSV download</p>
                    </div>
                    <button onClick={onClose} className="w-8 h-8 rounded-lg flex items-center justify-center border" style={{ borderColor: '#E7DCC6', color: '#9A8674' }}><X size={15} /></button>
                </div>

                {/* Tabs */}
                <div className="flex rounded-full p-1 mb-4" style={{ backgroundColor: '#F1ECE3' }}>
                    {[['date', 'By Date Range'], ['number', 'By Invoice #']].map(([val, lbl]) => (
                        <button key={val} onClick={() => setMode(val)}
                            className="flex-1 py-2 rounded-full text-xs font-semibold transition-colors"
                            style={mode === val ? { backgroundColor: '#5C0E1B', color: '#F3E6CC' } : { color: '#5C4A3F' }}>
                            {lbl}
                        </button>
                    ))}
                </div>

                {/* Columns preview */}
                <div className="rounded-xl p-3 mb-4 text-[10px] leading-5 font-mono" style={{ backgroundColor: '#F1ECE3', color: '#9A8674' }}>
                    Invoice No · Name · Taxable · Final · Bank · Cash · CGST · SGST · GST · Debit
                </div>

                {mode === 'date' ? (
                    <div className="grid grid-cols-2 gap-3 mb-4">
                        <div>
                            <label className="text-[10px] font-semibold uppercase tracking-wider block mb-1" style={{ color: '#9A8674' }}>From</label>
                            <input type="date" value={startDate} max={todayStr} onChange={e => setStartDate(e.target.value)}
                                className="w-full rounded-xl px-3 py-2.5 text-sm focus:outline-none font-mono border"
                                style={{ borderColor: '#E7DCC6', backgroundColor: '#FBF8F1', color: '#1F1612' }} />
                        </div>
                        <div>
                            <label className="text-[10px] font-semibold uppercase tracking-wider block mb-1" style={{ color: '#9A8674' }}>To</label>
                            <input type="date" value={endDate} max={todayStr} onChange={e => setEndDate(e.target.value)}
                                className="w-full rounded-xl px-3 py-2.5 text-sm focus:outline-none font-mono border"
                                style={{ borderColor: '#E7DCC6', backgroundColor: '#FBF8F1', color: '#1F1612' }} />
                        </div>
                    </div>
                ) : (
                    <div className="grid grid-cols-2 gap-3 mb-4">
                        <div>
                            <label className="text-[10px] font-semibold uppercase tracking-wider block mb-1" style={{ color: '#9A8674' }}>From #</label>
                            <input type="number" min="1" value={startInv} onChange={e => setStartInv(e.target.value)} placeholder="e.g. 1"
                                className="w-full rounded-xl px-3 py-2.5 text-sm focus:outline-none font-mono border"
                                style={{ borderColor: '#E7DCC6', backgroundColor: '#FBF8F1', color: '#1F1612' }} />
                        </div>
                        <div>
                            <label className="text-[10px] font-semibold uppercase tracking-wider block mb-1" style={{ color: '#9A8674' }}>To #</label>
                            <input type="number" min="1" value={endInv} onChange={e => setEndInv(e.target.value)} placeholder="e.g. 100"
                                className="w-full rounded-xl px-3 py-2.5 text-sm focus:outline-none font-mono border"
                                style={{ borderColor: '#E7DCC6', backgroundColor: '#FBF8F1', color: '#1F1612' }} />
                        </div>
                    </div>
                )}

                <button onClick={download} disabled={loading}
                    className="w-full py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
                    style={{ backgroundColor: '#5C0E1B', color: '#F3E6CC' }}>
                    {loading ? <><RefreshCw size={14} className="animate-spin" /> Generating…</> : <><Download size={14} /> Download Excel (.csv)</>}
                </button>
                <p className="text-[10px] text-center mt-2" style={{ color: '#9A8674' }}>Only Finalized invoices · Opens in Excel / Sheets</p>
            </div>
        </div>
    );
}

/* ─── CA Pack Modal (v2 Heritage Style) ────────────────────────────────── */
function CaPackModal({ onClose, currentFirmId }) {
    const [startInv, setStartInv] = useState('');
    const [endInv, setEndInv] = useState('');
    const [job, setJob] = useState(null);
    const [polling, setPolling] = useState(false);
    const pollRef = useRef(null);

    const start = async () => {
        if (!startInv || !endInv) { toast.error('Enter both invoice numbers'); return; }
        if (parseInt(endInv) < parseInt(startInv)) { toast.error('End # must be ≥ Start #'); return; }
        try {
            const res = await apiClient.post(`/exports/invoices/bulk-zip?start_invoice=${startInv}&end_invoice=${endInv}`);
            setJob({ job_id: res.data.job_id, total: res.data.total, status: 'queued', progress: 0 });
            setPolling(true);
        } catch (e) { toast.error(getApiErrorMessage(e, 'Failed to start export')); }
    };

    useEffect(() => {
        if (!polling || !job?.job_id) return;
        pollRef.current = setInterval(async () => {
            try {
                const res = await apiClient.get(`/exports/bulk-jobs/${job.job_id}`);
                setJob(prev => ({ ...prev, ...res.data }));
                if (res.data.status === 'done' || res.data.status === 'error') {
                    setPolling(false); clearInterval(pollRef.current);
                }
            } catch { clearInterval(pollRef.current); setPolling(false); }
        }, 1500);
        return () => clearInterval(pollRef.current);
    }, [polling, job?.job_id]);

    const dlZip = async () => {
        try {
            const res = await apiClient.get(`/exports/bulk-jobs/${job.job_id}/download`, { responseType: 'blob' });
            const url = URL.createObjectURL(new Blob([res.data], { type: 'application/zip' }));
            const a = document.createElement('a'); a.href = url;
            a.download = `invoices_pack_${startInv}_to_${endInv}.zip`;
            document.body.appendChild(a); a.click();
            document.body.removeChild(a); URL.revokeObjectURL(url);
            toast.success('Downloaded! Send the ZIP to your CA.');
        } catch { toast.error('Download failed'); }
    };

    const pct = job?.total ? Math.round((job.progress || 0) / job.total * 100) : 0;
    const statusColor = { done: '#1F6A3F', error: '#8A1414', queued: '#9A6B18', processing: '#7A591D' };

    return (
        <div className="fixed inset-0 z-[60] flex items-end md:items-center justify-center" style={{ backgroundColor: 'rgba(31,22,18,0.5)' }} onClick={onClose}>
            <div className="w-full max-w-sm rounded-t-3xl md:rounded-card-lg p-5 shadow-card-lg" style={{ backgroundColor: '#FFFFFF' }} onClick={e => e.stopPropagation()}>
                <div className="flex items-center gap-3 mb-4">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ backgroundColor: '#EBDCB6', color: '#7A591D' }}>
                        <Download size={18} />
                    </div>
                    <div className="flex-1">
                        <h3 className="font-bold text-base" style={{ color: '#1F1612' }}>CA Invoice Pack</h3>
                        <p className="text-xs" style={{ color: '#9A8674' }}>Bulk PDF ZIP · Auto-deleted after download</p>
                    </div>
                    <button onClick={onClose} className="w-8 h-8 rounded-lg flex items-center justify-center border" style={{ borderColor: '#E7DCC6', color: '#9A8674' }}><X size={15} /></button>
                </div>

                {!job ? (
                    <>
                        <div className="grid grid-cols-2 gap-3 mb-4">
                            <div>
                                <label className="text-[10px] font-semibold uppercase tracking-wider block mb-1" style={{ color: '#9A8674' }}>From #</label>
                                <input type="number" min="1" value={startInv} onChange={e => setStartInv(e.target.value)} placeholder="e.g. 1"
                                    className="w-full rounded-xl px-3 py-2.5 text-sm focus:outline-none font-mono border"
                                    style={{ borderColor: '#E7DCC6', backgroundColor: '#FBF8F1', color: '#1F1612' }} />
                            </div>
                            <div>
                                <label className="text-[10px] font-semibold uppercase tracking-wider block mb-1" style={{ color: '#9A8674' }}>To #</label>
                                <input type="number" min="1" value={endInv} onChange={e => setEndInv(e.target.value)} placeholder="e.g. 50"
                                    className="w-full rounded-xl px-3 py-2.5 text-sm focus:outline-none font-mono border"
                                    style={{ borderColor: '#E7DCC6', backgroundColor: '#FBF8F1', color: '#1F1612' }} />
                            </div>
                        </div>
                        {startInv && endInv && parseInt(endInv) >= parseInt(startInv) && (
                            <div className="rounded-xl px-3 py-2 mb-3 text-xs font-semibold" style={{ backgroundColor: 'rgba(181,138,58,0.12)', color: '#7A591D' }}>
                                Up to {parseInt(endInv) - parseInt(startInv) + 1} invoices will be packed
                            </div>
                        )}
                        <button onClick={start} className="w-full py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2"
                            style={{ backgroundColor: '#5C0E1B', color: '#F3E6CC' }}>
                            <Download size={14} /> Build CA Pack
                        </button>
                    </>
                ) : (
                    <div className="space-y-4">
                        <div className="flex items-center gap-3 p-3.5 rounded-xl" style={{ backgroundColor: '#FBF8F1' }}>
                            <div className="w-3 h-3 rounded-full flex-shrink-0" style={{
                                backgroundColor: statusColor[job.status] || '#9A8674',
                                boxShadow: job.status === 'processing' ? `0 0 0 4px ${statusColor.processing}22` : 'none'
                            }} />
                            <div>
                                <div className="text-sm font-semibold" style={{ color: '#1F1612' }}>
                                    {job.status === 'queued' ? 'Queued — starting…' :
                                        job.status === 'processing' ? `Processing ${job.progress} of ${job.total}…` :
                                            job.status === 'done' ? `Done! ${job.total} invoices ready` :
                                                `Error: ${job.error || 'Unknown'}`}
                                </div>
                                {job.status !== 'done' && job.status !== 'error' && (
                                    <div className="text-xs mt-0.5" style={{ color: '#9A8674' }}>Stay on this page</div>
                                )}
                            </div>
                        </div>

                        {(job.status === 'processing' || job.status === 'done') && (
                            <div>
                                <div className="flex justify-between text-xs mb-1.5" style={{ color: '#9A8674' }}>
                                    <span>{job.progress} / {job.total}</span><span>{pct}%</span>
                                </div>
                                <div className="w-full h-2.5 rounded-full" style={{ backgroundColor: '#F1ECE3' }}>
                                    <div className="h-2.5 w-full rounded-full origin-left"
                                        style={{
                                            transform: `scaleX(${pct / 100})`,
                                            transition: 'transform var(--motion-dur-slow) var(--motion-ease-in-out)',
                                            background: 'linear-gradient(90deg, #7A591D, #B58A3A)',
                                        }} />
                                </div>
                            </div>
                        )}

                        {job.status === 'done' && (
                            <button onClick={dlZip} className="w-full py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2"
                                style={{ backgroundColor: '#5C0E1B', color: '#F3E6CC' }}>
                                <Download size={16} /> Download ZIP ({job.total} invoices)
                            </button>
                        )}
                        {job.status === 'error' && (
                            <button onClick={() => setJob(null)} className="w-full py-2.5 rounded-xl text-sm font-semibold border"
                                style={{ borderColor: '#E7DCC6', color: '#5C4A3F' }}>
                                Try Again
                            </button>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}

const DATE_FILTERS = [
    { label: 'All Time', value: '' },
    { label: 'Today', value: 'today' },
    { label: 'This Week', value: 'week' },
    { label: 'This Month', value: 'month' },
    { label: 'Custom', value: 'custom' },
];

const STATUS_FILTERS = [
    { label: 'All', value: '' },
    { label: 'Draft', value: 'Draft' },
    { label: 'Finalized', value: 'Finalized' },
    { label: 'Estimate', value: 'Estimate' },
];

const fmt = n => `₹${(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

function getDateRange(filter) {
    const now = new Date();
    const fmtDate = d => d.toISOString().split('T')[0];
    switch (filter) {
        case 'today': return { from: fmtDate(now), to: fmtDate(now) };
        case 'week': { const d = new Date(now); d.setDate(d.getDate() - 7); return { from: fmtDate(d), to: fmtDate(now) }; }
        case 'month': { const d = new Date(now.getFullYear(), now.getMonth(), 1); return { from: fmtDate(d), to: fmtDate(now) }; }
        default: return { from: '', to: '' };
    }
}

export default function InvoiceListV2() {
    const navigate = useNavigate();
    const { user } = useAuth();
    const { currentFirmId } = useSecondFirm();

    const [invoices, setInvoices] = useState([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState('');
    const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
    const [statusFilter, setStatusFilter] = useState('');
    const [total, setTotal] = useState(0);
    const [page, setPage] = useState(0);
    const [dateFilter, setDateFilter] = useState('');
    const [customFrom, setCustomFrom] = useState('');
    const [customTo, setCustomTo] = useState('');
    const [missingHuid, setMissingHuid] = useState(false);
    const [dateOpen, setDateOpen] = useState(false);
    const [sortBy, setSortBy] = useState('invoice_number');
    const [sortOrder, setSortOrder] = useState('desc');
    const [pageSize, setPageSize] = useState(15);
    const [showExport, setShowExport] = useState(false);
    const [showCaPack, setShowCaPack] = useState(false);
    const [repairing, setRepairing] = useState(false);
    const [resetting, setResetting] = useState(false);
    const [staggerList, setStaggerList] = useState(true);

    // Entrance runs once, on the first populated list only. Filter, search,
    // sort and page changes must stay still.
    useEffect(() => {
        if (loading || invoices.length === 0 || !staggerList) return undefined;
        const t = setTimeout(() => setStaggerList(false), 600);
        return () => clearTimeout(t);
    }, [loading, invoices.length, staggerList]);
    const pageRef = useRef(0);
    const reqIdRef = useRef(0);
    const searchDebounceRef = useRef(null);

    const fetchInvoices = useCallback(async () => {
        const myId = ++reqIdRef.current;
        setLoading(true);
        try {
            const effectiveLimit = pageSize === 0 ? 10000 : pageSize;
            const skip = pageSize === 0 ? 0 : pageRef.current * pageSize;
            let url = `/invoices?limit=${effectiveLimit}&skip=${skip}&firm_id=${currentFirmId}`;
            url += `&sort_by=${sortBy}&sort_order=${sortOrder}`;
            if (statusFilter) url += `&status=${statusFilter}`;
            if (search.trim()) url += `&search=${encodeURIComponent(search.trim())}`;
            if (missingHuid) url += `&missing_huid=true`;
            const range = dateFilter === 'custom' ? { from: customFrom, to: customTo } : getDateRange(dateFilter);
            if (range.from) url += `&date_from=${range.from}`;
            if (range.to) url += `&date_to=${range.to}`;
            const res = await get(url);
            if (myId !== reqIdRef.current) return;
            const data = res.data || res;
            setInvoices(data.invoices || []);
            setTotal(data.total || 0);
        } catch (err) {
            if (myId !== reqIdRef.current) return;
            toast.error('Failed to load invoices');
        } finally {
            if (myId === reqIdRef.current) setLoading(false);
        }
    }, [statusFilter, search, dateFilter, customFrom, customTo, currentFirmId, missingHuid, sortBy, sortOrder, pageSize]);

    useEffect(() => {
        pageRef.current = page;
        fetchInvoices();
    }, [page, statusFilter, dateFilter, customFrom, customTo, search, currentFirmId, missingHuid, sortBy, sortOrder, pageSize]); // eslint-disable-line

    // Debounced search
    const isSearchMount = useRef(true);
    useEffect(() => {
        if (isSearchMount.current) { isSearchMount.current = false; return; }
        clearTimeout(searchDebounceRef.current);
        searchDebounceRef.current = setTimeout(() => setPage(0), 400);
        return () => clearTimeout(searchDebounceRef.current);
    }, [search]); // eslint-disable-line

    const handleUpdateInvoice = useCallback((id, patch) => {
        setInvoices(prev => prev.map(inv => inv.id === id ? { ...inv, ...patch } : inv));
    }, []);

    const handleSort = (field) => {
        if (sortBy === field) setSortOrder(o => o === 'desc' ? 'asc' : 'desc');
        else { setSortBy(field); setSortOrder('desc'); }
        setPage(0);
    };

    const handleRepairCounter = async () => {
        if (repairing) return;
        if (!window.confirm('Fix missing invoice number gap safely? This only moves the NEXT invoice number back to the first unused number. Existing finalized bills are never changed, and no already-used number is reused.')) return;
        setRepairing(true);
        try {
            const { post: apiPost } = await import('../utils/api');
            const res = await apiPost(`/invoices/repair-counter?firm_id=${currentFirmId}`);
            const data = res.data || res;
            toast.success(data.message || 'Invoice counter checked');
        } catch (e) {
            toast.error(e?.sanitizedMessage || 'Could not fix invoice number');
        } finally {
            setRepairing(false);
        }
    };

    const handleResetCounter = async () => {
        if (resetting) return;
        const rawStart = window.prompt(`Reset ${currentFirmId} invoice counter. What should the next invoice number be?`, '1');
        if (rawStart === null) return;
        const newStart = Number.parseInt(rawStart, 10);
        if (!Number.isSafeInteger(newStart) || newStart < 1) {
            toast.error('Enter a whole number greater than 0');
            return;
        }
        const formatted = currentFirmId === 'IE1' ? `IE1/${String(newStart).padStart(4, '0')}` : `NJ/1/INV/${String(newStart).padStart(4, '0')}`;
        if (!window.confirm(`Confirm: the next ${currentFirmId} invoice will be ${formatted}.`)) return;
        setResetting(true);
        try {
            const { post: apiPost } = await import('../utils/api');
            const res = await apiPost(`/invoices/reset-counter?new_start=${newStart}&firm_id=${currentFirmId}`);
            const data = res.data || res;
            toast.success(data.message || 'Invoice counter reset');
        } catch (e) {
            toast.error(getApiErrorMessage(e, 'Could not reset invoice counter'));
        } finally {
            setResetting(false);
        }
    };

    const totalPages = pageSize === 0 ? 1 : Math.ceil(total / pageSize);

    const SortArrow = ({ field }) => {
        if (sortBy !== field) return <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" opacity="0.35"><path d="M12 19V5" /><polyline points="5 12 12 19 19 12" /></svg>;
        return sortOrder === 'desc'
            ? <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M12 19V5" /><polyline points="5 12 12 19 19 12" /></svg>
            : <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M12 5v14" /><polyline points="19 12 12 5 5 12" /></svg>;
    };

    return (
        <AppLayout>
            <style>{LIST_STYLES}</style>
            {/* ── Today Strip — wine header with iOS safe-area support ── */}
            <div className="relative overflow-hidden"
                style={{
                    backgroundColor: COLORS.wine,
                    paddingTop: 'max(14px, env(safe-area-inset-top))',
                    paddingBottom: '14px',
                    paddingLeft: '16px',
                    paddingRight: '16px',
                }}>
                {/* Decorative radial glow */}
                <div className="pointer-events-none absolute inset-0" style={{ background: 'radial-gradient(ellipse at 90% 50%, rgba(181,138,58,0.18) 0%, transparent 65%)' }} />

                {/* Main row */}
                <div className="relative flex items-center gap-2.5">
                    {/* Info block */}
                    <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 text-[10px] font-bold tracking-wider uppercase" style={{ color: '#8FE0B0' }}>
                            <span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse flex-shrink-0" />
                            Live · Counter 1
                        </div>
                        <div className="text-base font-bold mt-0.5 leading-tight font-display" style={{ color: '#FFF7E8' }}>
                            Invoices <span className="font-mono" style={{ color: COLORS.gold }}>· {total}</span>
                        </div>
                    </div>

                    {/* Firm chip */}
                    <span className="text-[10px] font-bold px-2.5 py-1 rounded-lg font-mono flex-shrink-0"
                        style={{
                            backgroundColor: currentFirmId === 'IE1' ? COLORS.gold : 'rgba(233,212,168,0.25)',
                            color: currentFirmId === 'IE1' ? '#241608' : '#EAD8B8',
                            border: currentFirmId === 'IE1' ? 'none' : '1px solid rgba(233,212,168,0.35)',
                        }}>
                        {currentFirmId === 'IE1' ? 'IE1' : 'NJ'}
                    </span>

                    {/* Mobile-only: admin export shortcut icons */}
                    {user?.role === 'admin' && (
                        <div className="flex gap-1.5 md:hidden">
                            <button onClick={handleResetCounter} disabled={resetting}
                                className="min-w-[44px] h-11 flex items-center justify-center rounded-lg disabled:opacity-50"
                                style={{ border: '1px solid rgba(233,212,168,0.3)', backgroundColor: 'rgba(0,0,0,0.14)', color: '#EAD8B8' }}
                                title="Reset invoice counter" aria-label="Reset invoice counter">
                                <Hash size={16} />
                            </button>
                            <button onClick={() => setShowExport(true)}
                                className="min-w-[44px] h-11 flex items-center justify-center rounded-lg"
                                style={{ border: '1px solid rgba(233,212,168,0.3)', backgroundColor: 'rgba(0,0,0,0.14)', color: '#EAD8B8' }}
                                title="Excel export">
                                <Download size={16} />
                            </button>
                        </div>
                    )}

                    {/* Mobile: search toggle */}
                    <button onClick={() => setMobileSearchOpen(v => !v)}
                        className="md:hidden min-w-[44px] h-11 flex items-center justify-center rounded-lg"
                        style={{
                            border: '1px solid rgba(233,212,168,0.3)',
                            backgroundColor: mobileSearchOpen ? 'rgba(181,138,58,0.3)' : 'rgba(0,0,0,0.14)',
                            color: '#EAD8B8',
                        }}
                        title="Search">
                        <Search size={16} />
                    </button>

                    {/* Refresh */}
                    <button onClick={() => fetchInvoices()}
                        className="min-w-[44px] h-11 flex items-center justify-center rounded-lg transition-colors"
                        style={{ border: '1px solid rgba(233,212,168,0.3)', backgroundColor: 'rgba(0,0,0,0.14)', color: '#EAD8B8' }}
                        title="Refresh">
                        <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
                    </button>

                    {/* New invoice */}
                    <button onClick={() => navigate('/pos')}
                        className="flex items-center gap-1.5 h-11 px-4 rounded-lg font-bold text-sm flex-shrink-0"
                        style={{ backgroundColor: COLORS.gold, color: '#241608', touchAction: 'manipulation' }}>
                        <Plus size={15} /><span>New</span>
                    </button>
                </div>

                {/* Mobile inline search (slides in below strip) */}
                {mobileSearchOpen && (
                    <div className="relative mt-2.5 flex items-center gap-2 px-3 py-2.5 rounded-xl md:hidden"
                        style={{ backgroundColor: 'rgba(255,247,232,0.12)', border: '1px solid rgba(233,212,168,0.3)' }}>
                        <Search size={15} style={{ color: 'rgba(233,212,168,0.7)', flexShrink: 0 }} />
                        <input
                            autoFocus
                            value={search}
                            onChange={e => setSearch(e.target.value)}
                            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); setMobileSearchOpen(false); } }}
                            type="search" inputMode="search" enterKeyHint="search"
                            placeholder="Search gross/net wt, HUID, name, invoice #…"
                            className="flex-1 bg-transparent border-0 outline-none text-sm"
                            style={{ color: '#FFF7E8' }} />
                        {search && (
                            <button onClick={() => setSearch('')} className="w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0"
                                style={{ backgroundColor: 'rgba(233,212,168,0.2)', color: '#EAD8B8' }}>
                                <X size={11} />
                            </button>
                        )}
                    </div>
                )}
            </div>

            {/* Admin Tools Row - Desktop only */}
            {user?.role === 'admin' && (
                <div className="hidden md:flex items-center gap-2 px-6 py-3 border-b" style={{ borderColor: COLORS.rule, backgroundColor: COLORS.card2 }}>
                    <button onClick={() => setShowExport(true)}
                        className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors"
                        style={{ backgroundColor: COLORS.card, borderColor: COLORS.rule, color: COLORS.inkSoft }}>
                        <Download size={14} /> Excel export
                    </button>
                    {currentFirmId !== 'IE1' && (
                        <button onClick={() => setShowCaPack(true)}
                            className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors"
                            style={{ backgroundColor: COLORS.card, borderColor: COLORS.rule, color: COLORS.inkSoft }}>
                            <Download size={14} /> CA Pack <span className="text-[9px] font-bold px-1.5 py-0.5 rounded" style={{ backgroundColor: '#EBDCB6', color: '#7A591D' }}>ZIP</span>
                        </button>
                    )}
                    <div className="flex-1" />
                    <button onClick={async () => {
                        if (!window.confirm('Recalculate balance_due for ALL invoices?')) return;
                        try {
                            const { post: apiPost } = await import('../utils/api');
                            const r = await apiPost('/invoices/recalculate-balances');
                            toast.success((r.data || r).message || 'Fixed');
                            fetchInvoices();
                        } catch (e) { toast.error(getApiErrorMessage(e, 'Failed')); }
                    }} className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors"
                        style={{ backgroundColor: COLORS.card, borderColor: COLORS.rule, color: COLORS.inkSoft }}>
                        Fix balances <span className="text-[9px] font-bold px-1.5 py-0.5 rounded" style={{ backgroundColor: '#EBDCB6', color: '#7A591D' }}>Admin</span>
                    </button>
                    <button onClick={handleResetCounter} disabled={resetting}
                        className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors disabled:opacity-50"
                        style={{ backgroundColor: COLORS.card, borderColor: COLORS.rule, color: COLORS.inkSoft }}>
                        <Hash size={14} /> {resetting ? 'Resetting…' : 'Reset invoice #'}
                    </button>
                    <button onClick={handleRepairCounter} disabled={repairing}
                        className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors disabled:opacity-50"
                        style={{ backgroundColor: COLORS.card, borderColor: COLORS.rule, color: COLORS.inkSoft }}>
                        <Hash size={14} /> {repairing ? 'Checking…' : 'Fix missing invoice #'} <span className="text-[9px] font-bold px-1.5 py-0.5 rounded" style={{ backgroundColor: '#EBDCB6', color: '#7A591D' }}>Safe</span>
                    </button>
                </div>
            )}

            {/* Content */}
            <div className="px-4 md:px-6 py-4 md:pb-8 mx-auto w-full max-w-4xl"
                style={{
                    backgroundColor: COLORS.cream,
                    paddingBottom: 'max(96px, calc(env(safe-area-inset-bottom) + 80px))',
                }}>

                {/* Desktop-only search box (mobile search lives in the wine strip) */}
                <div className="hidden md:flex items-center gap-3 px-3.5 py-3 rounded-xl mb-3 border"
                    style={{ backgroundColor: COLORS.card, borderColor: COLORS.rule }}>
                    <Search size={18} style={{ color: COLORS.inkMute }} />
                    <input value={search} onChange={e => setSearch(e.target.value)}
                        type="search" inputMode="search" enterKeyHint="search"
                        placeholder="Search gross/net weight, HUID, name, invoice #, WhatsApp…"
                        className="flex-1 bg-transparent border-0 outline-none text-sm"
                        style={{ color: COLORS.ink }} />
                    {search && (
                        <button onClick={() => setSearch('')}
                            className="w-7 h-7 rounded-full flex items-center justify-center"
                            style={{ backgroundColor: '#F1ECE3', color: COLORS.inkSoft }}>
                            <X size={13} />
                        </button>
                    )}
                </div>

                {/* Active search indicator on mobile */}
                {search && (
                    <div className="md:hidden flex items-center gap-2 mb-3 px-3 py-2 rounded-xl"
                        style={{ backgroundColor: 'rgba(181,138,58,0.12)', border: `1px solid ${COLORS.gold}` }}>
                        <Search size={13} style={{ color: COLORS.gold, flexShrink: 0 }} />
                        <span className="text-xs font-semibold flex-1 truncate" style={{ color: '#7A591D' }}>"{search}"</span>
                        <button onClick={() => setSearch('')} className="w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0"
                            style={{ backgroundColor: 'rgba(181,138,58,0.25)', color: '#7A591D' }}>
                            <X size={10} />
                        </button>
                    </div>
                )}

                {/* Status Filter Pills */}
                <div className="flex gap-2 overflow-x-auto no-scrollbar mb-3 pb-0.5">
                    {STATUS_FILTERS.map(f => (
                        <button key={f.value} onClick={() => { setStatusFilter(f.value); setPage(0); }}
                            className="flex-shrink-0 px-4 py-2 rounded-full text-sm font-semibold transition-colors whitespace-nowrap"
                            style={statusFilter === f.value
                                ? { backgroundColor: COLORS.wine, color: '#F3E6CC', boxShadow: '0 3px 8px rgba(92,14,27,0.2)' }
                                : { backgroundColor: COLORS.card, border: `1px solid ${COLORS.rule}`, color: COLORS.inkSoft }}>
                            {f.label}
                            {f.value === '' && total > 0 && <span className="ml-1.5 text-xs opacity-70 font-mono">{total}</span>}
                        </button>
                    ))}
                </div>

                {/* Tool Row — Date filter + HUID */}
                <div className="flex gap-2 overflow-x-auto no-scrollbar mb-2 items-center">
                    <button onClick={() => setDateOpen(v => !v)}
                        className="flex-shrink-0 flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors"
                        style={dateFilter ? { backgroundColor: COLORS.gold, color: '#241608', borderColor: 'transparent' }
                            : dateOpen ? { backgroundColor: COLORS.card2, border: `1px solid ${COLORS.rule}`, color: COLORS.inkSoft }
                                : { backgroundColor: COLORS.card2, border: `1px solid ${COLORS.rule}`, color: COLORS.inkSoft }}>
                        <Calendar size={13} />
                        <span>{dateFilter ? DATE_FILTERS.find(f => f.value === dateFilter)?.label || 'Custom' : 'Filter by date'}</span>
                        <ChevronDown size={12} className={`transition-transform ${dateOpen ? 'rotate-180' : ''}`} />
                    </button>
                    {currentFirmId !== 'IE1' && (
                        <button onClick={() => { setMissingHuid(v => !v); setPage(0); }}
                            className="flex-shrink-0 flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold transition-colors"
                            style={missingHuid
                                ? { backgroundColor: COLORS.gold, color: '#241608', border: 'none' }
                                : { backgroundColor: COLORS.card2, border: `1.5px solid ${COLORS.gold}`, color: '#7A591D' }}>
                            <Shield size={13} />
                            Missing HUID{missingHuid ? ` (${total})` : ''}
                        </button>
                    )}
                </div>

                {/* Date Panel (collapsible) */}
                {dateOpen && (
                    <div className="mb-3 rounded-xl p-3 border" style={{ backgroundColor: COLORS.card, borderColor: COLORS.rule }}>
                        <div className="flex gap-2 flex-wrap mb-2">
                            {DATE_FILTERS.map(f => (
                                <button key={f.value} onClick={() => { setDateFilter(f.value); if (f.value !== 'custom') setDateOpen(false); }}
                                    className="px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors"
                                    style={dateFilter === f.value
                                        ? { backgroundColor: COLORS.wine, color: '#F3E6CC', borderColor: 'transparent' }
                                        : { backgroundColor: COLORS.card2, borderColor: COLORS.rule, color: COLORS.inkSoft }}>
                                    {f.label}
                                </button>
                            ))}
                        </div>
                        {dateFilter === 'custom' && (
                            <div className="flex gap-2 items-center mt-2 flex-wrap">
                                <input type="date" value={customFrom} onChange={e => setCustomFrom(e.target.value)}
                                    className="rounded-lg px-2 py-1.5 text-xs font-mono border focus:outline-none"
                                    style={{ borderColor: COLORS.rule, backgroundColor: COLORS.card2, color: COLORS.ink }} />
                                <span className="text-xs" style={{ color: COLORS.inkMute }}>to</span>
                                <input type="date" value={customTo} onChange={e => setCustomTo(e.target.value)}
                                    className="rounded-lg px-2 py-1.5 text-xs font-mono border focus:outline-none"
                                    style={{ borderColor: COLORS.rule, backgroundColor: COLORS.card2, color: COLORS.ink }} />
                            </div>
                        )}
                    </div>
                )}

                {missingHuid && (
                    <p className="text-xs mb-2 ml-1" style={{ color: '#9A6B18' }}>
                        Showing finalized gold bills over 2g with no HUID. Copper &amp; jadtar excluded (BIS exempt).
                    </p>
                )}

                {/* Sort Bar */}
                <div className="flex items-center gap-1 overflow-x-auto no-scrollbar mb-3 flex-wrap">
                    <span className="text-[10px] font-bold uppercase tracking-wider mr-1 flex-shrink-0" style={{ color: COLORS.inkMute }}>Sort:</span>
                    {[
                        { key: 'invoice_number', label: 'Invoice #' },
                        { key: 'created_at', label: 'Date' },
                        { key: 'customer_name', label: 'Customer' },
                        { key: 'grand_total', label: 'Amount' },
                        { key: 'balance_due', label: 'Balance' },
                    ].map(({ key, label }) => (
                        <button key={key} onClick={() => handleSort(key)}
                            className="flex-shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors border"
                            style={sortBy === key
                                ? { backgroundColor: COLORS.wine, color: '#F3E6CC', borderColor: 'transparent' }
                                : { backgroundColor: 'transparent', borderColor: 'transparent', color: COLORS.inkSoft }}>
                            {label}<SortArrow field={key} />
                        </button>
                    ))}
                </div>

                {/* Count + Page Size Row */}
                <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
                    <div className="text-xs" style={{ color: COLORS.inkMute }}>
                        Showing <span className="font-semibold font-mono" style={{ color: COLORS.ink }}>
                            {pageSize === 0 ? total : Math.min(page * pageSize + 1, total)}–{Math.min(pageSize === 0 ? total : (page + 1) * pageSize, total)}
                        </span> of <span className="font-semibold font-mono" style={{ color: COLORS.ink }}>{total}</span>
                    </div>
                    <div className="flex items-center gap-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider mr-1" style={{ color: COLORS.inkMute }}>Per page</span>
                        {[15, 20, 40, 100, 0].map(n => (
                            <button key={n} onClick={() => { setPageSize(n); setPage(0); }}
                                className="px-2 py-1.5 rounded-lg text-[11px] font-semibold font-mono border transition-colors"
                                style={pageSize === n
                                    ? { backgroundColor: COLORS.wine, color: '#F3E6CC', borderColor: 'transparent' }
                                    : { backgroundColor: COLORS.card, borderColor: COLORS.rule, color: COLORS.inkSoft }}>
                                {n === 0 ? 'All' : n}
                            </button>
                        ))}
                    </div>
                </div>

                {/* Skeleton Loading — only for a cold load, never over a populated list */}
                {loading && invoices.length === 0 && (
                    <div className="space-y-3">
                        {[1, 2, 3, 4, 5].map(i => (
                            <div key={i} className="flex items-center gap-3 p-4 rounded-card" style={{ backgroundColor: COLORS.card }}>
                                <div className="w-12 h-12 rounded-xl flex-shrink-0 animate-pulse" style={{ background: `linear-gradient(90deg, ${COLORS.rule} 25%, #F6EFDD 50%, ${COLORS.rule} 75%)`, backgroundSize: '200% 100%' }} />
                                <div className="flex-1">
                                    <div className="h-3 w-1/2 rounded animate-pulse mb-2" style={{ backgroundColor: COLORS.rule }} />
                                    <div className="h-2.5 w-1/3 rounded animate-pulse" style={{ backgroundColor: COLORS.rule }} />
                                </div>
                                <div className="text-right">
                                    <div className="h-3.5 w-20 rounded animate-pulse mb-2" style={{ backgroundColor: COLORS.rule }} />
                                    <div className="h-2.5 w-14 rounded animate-pulse ml-auto" style={{ backgroundColor: COLORS.rule }} />
                                </div>
                            </div>
                        ))}
                    </div>
                )}

                {/* Empty State */}
                {!loading && invoices.length === 0 && (
                    <div className="flex flex-col items-center justify-center py-16 rounded-card"
                        style={{ backgroundColor: COLORS.card, color: COLORS.inkMute }}>
                        <div className="w-16 h-16 rounded-full flex items-center justify-center mb-4"
                            style={{ border: `1.5px dashed ${COLORS.rule}`, color: COLORS.gold }}>
                            <Search size={28} />
                        </div>
                        <div className="font-bold text-base mb-1.5" style={{ color: COLORS.inkSoft }}>No invoices found</div>
                        <div className="text-sm text-center max-w-xs leading-relaxed">
                            {search || statusFilter || missingHuid || dateFilter
                                ? 'Try a different search or clear your filters.'
                                : 'Create your first invoice from the POS.'}
                        </div>
                        {(search || statusFilter || missingHuid || dateFilter) ? (
                            <button onClick={() => { setSearch(''); setStatusFilter(''); setMissingHuid(false); setDateFilter(''); setPage(0); }}
                                className="mt-4 px-6 py-2.5 rounded-xl font-semibold text-sm"
                                style={{ backgroundColor: COLORS.gold, color: '#241608' }}>
                                Clear filters
                            </button>
                        ) : (
                            <button onClick={() => navigate('/pos')}
                                className="mt-4 px-6 py-2.5 rounded-xl font-semibold text-sm"
                                style={{ backgroundColor: COLORS.wine, color: '#F3E6CC' }}>
                                Create Invoice
                            </button>
                        )}
                    </div>
                )}

                {/* Invoice Cards List — kept mounted while a background refetch runs:
                    unmounting here closed any open card modal (cards send → refresh). */}
                {invoices.length > 0 && (
                    <div className={`space-y-2.5 inv-rows${staggerList ? ' m-stagger' : ''}${loading ? ' opacity-60 transition-opacity' : ''}`}>
                        {invoices.map(inv => (
                            <InvoiceCard
                                key={inv.id}
                                invoice={inv}
                                onRefresh={fetchInvoices}
                                onUpdateInvoice={handleUpdateInvoice}
                            />
                        ))}
                    </div>
                )}

                {/* Pagination */}
                {!loading && pageSize !== 0 && totalPages > 1 && (
                    <div className="flex items-center justify-center gap-1.5 mt-6 flex-wrap">
                        <button onClick={() => setPage(0)} disabled={page === 0}
                            className="w-9 h-9 flex items-center justify-center rounded-lg border text-xs font-mono disabled:opacity-30"
                            style={{ backgroundColor: COLORS.card, borderColor: COLORS.rule, color: COLORS.inkSoft }}>«</button>
                        <button onClick={() => setPage(p => Math.max(0, p - 1))} disabled={page === 0}
                            className="px-3 h-9 flex items-center justify-center rounded-lg border text-xs font-semibold disabled:opacity-30"
                            style={{ backgroundColor: COLORS.card, borderColor: COLORS.rule, color: COLORS.inkSoft }}>← Prev</button>

                        {Array.from({ length: totalPages }, (_, i) => i)
                            .filter(i => i === 0 || i === totalPages - 1 || Math.abs(i - page) <= 1)
                            .reduce((acc, i, idx, arr) => {
                                if (idx > 0 && arr[idx - 1] !== i - 1) acc.push('…');
                                acc.push(i);
                                return acc;
                            }, [])
                            .map((item, idx) => item === '…'
                                ? <span key={`e${idx}`} className="text-xs px-1" style={{ color: COLORS.inkMute }}>…</span>
                                : <button key={item} onClick={() => setPage(item)}
                                    className="w-9 h-9 rounded-lg text-xs font-semibold font-mono border transition-colors"
                                    style={item === page
                                        ? { backgroundColor: COLORS.wine, color: '#F3E6CC', borderColor: 'transparent' }
                                        : { backgroundColor: COLORS.card, borderColor: COLORS.rule, color: COLORS.inkSoft }}>
                                    {item + 1}
                                </button>
                            )}

                        <button onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))} disabled={page >= totalPages - 1}
                            className="px-3 h-9 flex items-center justify-center rounded-lg border text-xs font-semibold disabled:opacity-30"
                            style={{ backgroundColor: COLORS.card, borderColor: COLORS.rule, color: COLORS.inkSoft }}>Next →</button>
                        <button onClick={() => setPage(totalPages - 1)} disabled={page >= totalPages - 1}
                            className="w-9 h-9 flex items-center justify-center rounded-lg border text-xs font-mono disabled:opacity-30"
                            style={{ backgroundColor: COLORS.card, borderColor: COLORS.rule, color: COLORS.inkSoft }}>»</button>
                    </div>
                )}
            </div>

            {showExport && <ExportModal onClose={() => setShowExport(false)} currentFirmId={currentFirmId} />}
            {showCaPack && <CaPackModal onClose={() => setShowCaPack(false)} currentFirmId={currentFirmId} />}
        </AppLayout>
    );
}
