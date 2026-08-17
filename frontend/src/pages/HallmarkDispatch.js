import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, Check, CheckCircle2, ChevronRight,
  FileSpreadsheet, FileText, Loader2, PackageCheck, RefreshCw, Search,
  Send, Share2, Undo2,
} from 'lucide-react';
import { toast } from 'sonner';
import AppLayout from '../components/AppLayout';
import { get, getApiBase, getApiFirmId, getApiFirmToken, post } from '../utils/api';
import { convertToApiUrl } from '../utils/imageUtils';
import { getBatchList } from '../features/stock/stockBatchUtils';
import { dispatchTotals, indiaDate, normalizeReturnHuid } from '../features/stock/hallmarkDispatchUtils';

const TODAY = indiaDate();
const STATUS_LABELS = {
  dispatched: 'At centre',
  partially_returned: 'Partially returned',
  completed: 'Completed',
};

function fmtWeight(value) {
  return `${Number(value || 0).toFixed(3)}g`;
}

function getError(error, fallback) {
  return error?.response?.data?.detail || error?.sanitizedMessage || fallback;
}

function StatusPill({ status }) {
  const style = status === 'completed'
    ? 'bg-emerald-100 text-emerald-800'
    : status === 'partially_returned'
      ? 'bg-blue-100 text-blue-800'
      : 'bg-amber-100 text-amber-800';
  return <span className={`inline-flex rounded-md px-2 py-1 text-[11px] font-semibold ${style}`}>{STATUS_LABELS[status] || status}</span>;
}

function JewelleryThumb({ item }) {
  const source = convertToApiUrl(item.image_url || item.thumbnail_url || item.image_urls?.[0]);
  if (!source) return <div className="grid h-14 w-14 shrink-0 place-items-center rounded-md bg-[#F5EEDC] text-[10px] text-[#8B7767]">No photo</div>;
  return <img src={source} alt={item.item_name || `Tag ${item.tag_number}`} className="h-14 w-14 shrink-0 rounded-md border border-[#E7D9BE] object-cover" />;
}

async function fetchDownload(dispatchId, format) {
  const firmId = getApiFirmId();
  const headers = { 'X-Requested-With': 'XMLHttpRequest' };
  const firmToken = getApiFirmToken();
  if (firmToken) headers['X-Firm-Token'] = firmToken;
  const response = await fetch(`${getApiBase()}/hallmark-dispatches/${encodeURIComponent(dispatchId)}/${format}?firm_id=${encodeURIComponent(firmId)}`, {
    credentials: 'include',
    headers,
  });
  if (!response.ok) throw new Error('Download failed');
  return response.blob();
}

function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function TotalsBand({ items }) {
  const totals = dispatchTotals(items);
  return (
    <div className="grid grid-cols-2 overflow-hidden rounded-lg border border-[#D9C9AD] bg-white md:grid-cols-4">
      {[
        ['Products', totals.products],
        ['Physical pieces', totals.pieces],
        ['Gross weight', fmtWeight(totals.gross)],
        ['Net weight', fmtWeight(totals.net)],
      ].map(([label, value], index) => (
        <div key={label} className={`p-3 md:p-4 ${index ? 'border-l border-[#E7D9BE]' : ''} ${index > 1 ? 'border-t md:border-t-0' : ''}`}>
          <div className="text-[10px] font-semibold uppercase text-[#8B7767]">{label}</div>
          <div className="mt-1 font-mono text-lg font-semibold text-[#2D211B]">{value}</div>
        </div>
      ))}
    </div>
  );
}

function CandidateRow({ item, checked, onChange, explicit = false }) {
  return (
    <label className={`grid cursor-pointer gap-3 px-3 py-3 md:grid-cols-[1.5rem_4rem_7rem_1fr_8rem] md:items-center ${checked ? 'bg-[#FFFDF8]' : 'bg-white'}`}>
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="h-5 w-5 accent-[#5C0E1B]" />
      <JewelleryThumb item={item} />
      <div className="font-mono text-sm font-semibold text-[#5C0E1B]">#{item.tag_number}</div>
      <div className="min-w-0">
        <div className="truncate text-sm font-semibold text-[#2D211B]">{item.item_name}</div>
        <div className="mt-0.5 text-xs text-[#78675B]">{item.category} · {item.purity}/{item.touch} · {item.piece_count} pc</div>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {explicit && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">Explicit opt-in</span>}
          {!item.tag_verified && <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-800">RFID not tallied</span>}
        </div>
      </div>
      <div className="font-mono text-xs text-[#5F5046]"><div>{fmtWeight(item.gross_weight_grams)} G</div><div className="text-[#9A8674]">{fmtWeight(item.net_weight_grams)} N</div></div>
    </label>
  );
}

function CreateDispatch() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialBatch = searchParams.get('batch') || '';
  const [batches, setBatches] = useState([]);
  const [dispatches, setDispatches] = useState([]);
  const [centres, setCentres] = useState([]);
  const [selectedBatches, setSelectedBatches] = useState(() => new Set(initialBatch ? [initialBatch] : []));
  const [candidateData, setCandidateData] = useState(null);
  const [selectedReady, setSelectedReady] = useState(() => new Set());
  const [selectedStamped, setSelectedStamped] = useState(() => new Set());
  const [loading, setLoading] = useState(true);
  const [candidateLoading, setCandidateLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [allowUnverified, setAllowUnverified] = useState(false);
  const [form, setForm] = useState({
    centreCode: 'VAB', centreName: 'VAB Hallmarking Centre', phone: '917016348099',
    address: '', dispatchDate: TODAY, reference: '', notes: '',
  });

  const loadBase = useCallback(async () => {
    setLoading(true);
    try {
      const [batchResponse, centreResponse, dispatchResponse] = await Promise.all([
        get('/stock/batches/recent?limit=30'),
        get('/hallmark-dispatches/centres'),
        get('/hallmark-dispatches?limit=30'),
      ]);
      setBatches(getBatchList(batchResponse.data || batchResponse));
      setCentres((centreResponse.data || centreResponse).centres || []);
      setDispatches((dispatchResponse.data || dispatchResponse).dispatches || []);
    } catch (error) {
      toast.error(getError(error, 'Could not load hallmark dispatches'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadBase(); }, [loadBase]);

  useEffect(() => {
    const batchIds = [...selectedBatches];
    if (!batchIds.length) {
      setCandidateData(null);
      setSelectedReady(new Set());
      setSelectedStamped(new Set());
      return undefined;
    }
    const controller = new AbortController();
    setCandidateLoading(true);
    post('/hallmark-dispatches/candidates', { batch_ids: batchIds }, { signal: controller.signal })
      .then((response) => {
        const data = response.data || response;
        setCandidateData(data);
        setSelectedReady(new Set((data.ready_items || []).map((item) => Number(item.tag_number))));
        setSelectedStamped(new Set());
        setAllowUnverified(false);
      })
      .catch((error) => {
        if (error?.code !== 'ERR_CANCELED') toast.error(getError(error, 'Could not load eligible stock'));
      })
      .finally(() => setCandidateLoading(false));
    return () => controller.abort();
  }, [selectedBatches]);

  const selectedItems = useMemo(() => [
    ...(candidateData?.ready_items || []).filter((item) => selectedReady.has(Number(item.tag_number))),
    ...(candidateData?.stamped_no_huid_items || []).filter((item) => selectedStamped.has(Number(item.tag_number))),
  ], [candidateData, selectedReady, selectedStamped]);
  const hasUnverified = selectedItems.some((item) => !item.tag_verified);

  function toggleSet(setter, value, checked) {
    setter((current) => {
      const next = new Set(current);
      if (checked) next.add(Number(value)); else next.delete(Number(value));
      return next;
    });
  }

  function chooseCentre(code) {
    const centre = centres.find((entry) => entry.code === code);
    setForm((current) => ({
      ...current,
      centreCode: code,
      centreName: centre?.name || '',
      phone: centre?.phone || '',
      address: centre?.address || '',
    }));
  }

  async function createDispatch() {
    if (!selectedItems.length) return toast.error('Select at least one stock item');
    if (!form.centreName.trim()) return toast.error('Enter the hallmarking centre name');
    if (!form.phone.trim()) return toast.error('Enter the hallmarking centre phone');
    if (!form.address.trim()) return toast.error('Enter the hallmarking centre address');
    if (hasUnverified && !allowUnverified) return toast.error('Confirm the RFID warning before dispatch');
    setSaving(true);
    try {
      const response = await post('/hallmark-dispatches', {
        batch_ids: [...selectedBatches],
        tag_numbers: selectedItems.map((item) => Number(item.tag_number)),
        include_stamped_tag_numbers: [...selectedStamped],
        centre: { code: form.centreCode, name: form.centreName, phone: form.phone, address: form.address },
        dispatch_date: form.dispatchDate,
        reference: form.reference || null,
        notes: form.notes || null,
        allow_unverified_tags: allowUnverified,
      });
      const created = response.data || response;
      toast.success(`${created.dispatch_number} confirmed`);
      navigate(`/stock/hallmark-dispatches/${created.id}`);
    } catch (error) {
      toast.error(getError(error, 'Could not confirm dispatch'));
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <AppLayout><div className="flex min-h-[60vh] items-center justify-center bg-[#FBF8F1]"><Loader2 className="mr-2 animate-spin" size={18} /> Loading dispatches</div></AppLayout>;

  return (
    <AppLayout>
      <main className="min-h-screen bg-[#FBF8F1] pb-24 text-[#2D211B]">
        <header className="border-b border-[#E7D9BE] bg-white">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-4 md:px-6">
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => navigate('/stock')} className="grid h-9 w-9 place-items-center rounded-md hover:bg-[#F5EEDC]" aria-label="Back to stock"><ArrowLeft size={19} /></button>
              <div><div className="text-[10px] font-semibold uppercase text-[#9C7530]">Stock operations</div><h1 className="text-xl font-semibold">Hallmark Dispatch</h1></div>
            </div>
            <button type="button" onClick={loadBase} className="grid h-9 w-9 place-items-center rounded-md border border-[#E7D9BE] hover:bg-[#F5EEDC]" aria-label="Refresh"><RefreshCw size={16} /></button>
          </div>
        </header>

        <div className="mx-auto grid max-w-7xl gap-5 px-3 py-5 md:px-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="min-w-0 space-y-5">
            <section>
              <div className="mb-2 flex items-center justify-between"><h2 className="text-sm font-semibold">1. Select stock batches</h2><span className="font-mono text-xs text-[#7A685C]">{selectedBatches.size} selected</span></div>
              <div className="flex gap-2 overflow-x-auto pb-2">
                {batches.map((batch) => {
                  const id = batch.batch_id || batch.id;
                  const selected = selectedBatches.has(id);
                  const count = batch.item_count ?? batch.total_items ?? batch.count ?? batch.items?.length ?? 0;
                  return (
                    <button key={id} type="button" onClick={() => setSelectedBatches((current) => {
                      const next = new Set(current);
                      if (selected) next.delete(id); else next.add(id);
                      return next;
                    })} className={`min-w-[13rem] rounded-lg border p-3 text-left ${selected ? 'border-[#5C0E1B] bg-[#5C0E1B] text-white' : 'border-[#D9C9AD] bg-white hover:border-[#9C7530]'}`}>
                      <div className="flex items-center justify-between gap-2"><span className="font-mono text-xs font-semibold">{id}</span>{selected && <Check size={15} />}</div>
                      <div className={`mt-1 truncate text-xs ${selected ? 'text-[#EADFCB]' : 'text-[#6F5D50]'}`}>{batch.supplier_name || batch.supplier_names?.join(', ') || 'Supplier'} · {count} products</div>
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="overflow-hidden rounded-lg border border-[#D9C9AD] bg-white">
              <div className="flex items-center justify-between border-b border-[#E7D9BE] bg-[#F5EEDC] px-3 py-2.5"><h2 className="text-sm font-semibold">2. Products going to centre</h2>{candidateLoading && <Loader2 size={15} className="animate-spin" />}</div>
              {!selectedBatches.size ? <div className="p-8 text-center text-sm text-[#7A685C]">Select one or more batches.</div> : null}
              {selectedBatches.size > 0 && !candidateLoading && !(candidateData?.ready_items || []).length && !(candidateData?.stamped_no_huid_items || []).length ? <div className="p-8 text-center text-sm text-[#7A685C]">No eligible products in these batches.</div> : null}
              {(candidateData?.ready_items || []).length > 0 && <div className="divide-y divide-[#EFE5D2]">{candidateData.ready_items.map((item) => <CandidateRow key={item.tag_number} item={item} checked={selectedReady.has(Number(item.tag_number))} onChange={(checked) => toggleSet(setSelectedReady, item.tag_number, checked)} />)}</div>}
              {(candidateData?.stamped_no_huid_items || []).length > 0 && (
                <div className="border-t-4 border-amber-200">
                  <div className="flex items-center gap-2 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900"><AlertTriangle size={14} /> Stamped without recorded HUID</div>
                  <div className="divide-y divide-[#EFE5D2]">{candidateData.stamped_no_huid_items.map((item) => <CandidateRow key={item.tag_number} item={item} explicit checked={selectedStamped.has(Number(item.tag_number))} onChange={(checked) => toggleSet(setSelectedStamped, item.tag_number, checked)} />)}</div>
                </div>
              )}
            </section>

            <TotalsBand items={selectedItems} />

            <section className="rounded-lg border border-[#D9C9AD] bg-white p-4">
              <h2 className="mb-3 text-sm font-semibold">3. Hallmarking centre</h2>
              <div className="mb-4 grid grid-cols-3 overflow-hidden rounded-md border border-[#D9C9AD]">
                {centres.map((centre) => <button key={centre.code} type="button" onClick={() => chooseCentre(centre.code)} className={`px-3 py-2 text-xs font-semibold ${form.centreCode === centre.code ? 'bg-[#5C0E1B] text-white' : 'bg-white text-[#5F5046] hover:bg-[#F5EEDC]'}`}>{centre.code === 'SHREEJI' ? 'Shreeji' : centre.code === 'OTHER' ? 'Other' : 'VAB'}</button>)}
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <label className="text-xs font-medium text-[#67564A]">Centre name<input value={form.centreName} onChange={(event) => setForm({ ...form, centreName: event.target.value })} className="mt-1 w-full rounded-md border border-[#D9C9AD] px-3 py-2.5 text-sm text-[#2D211B]" /></label>
                <label className="text-xs font-medium text-[#67564A]">Phone<input value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} className="mt-1 w-full rounded-md border border-[#D9C9AD] px-3 py-2.5 text-sm text-[#2D211B]" inputMode="tel" /></label>
                <label className="text-xs font-medium text-[#67564A] md:col-span-2">Address<textarea value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} className="mt-1 min-h-20 w-full rounded-md border border-[#D9C9AD] px-3 py-2.5 text-sm text-[#2D211B]" /></label>
                <label className="text-xs font-medium text-[#67564A]">Dispatch date<input type="date" max={TODAY} value={form.dispatchDate} onChange={(event) => setForm({ ...form, dispatchDate: event.target.value })} className="mt-1 w-full rounded-md border border-[#D9C9AD] px-3 py-2.5 text-sm text-[#2D211B]" /></label>
                <label className="text-xs font-medium text-[#67564A]">Reference<input value={form.reference} onChange={(event) => setForm({ ...form, reference: event.target.value })} className="mt-1 w-full rounded-md border border-[#D9C9AD] px-3 py-2.5 text-sm text-[#2D211B]" /></label>
                <label className="text-xs font-medium text-[#67564A] md:col-span-2">Notes<textarea value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} className="mt-1 min-h-20 w-full rounded-md border border-[#D9C9AD] px-3 py-2.5 text-sm text-[#2D211B]" /></label>
              </div>
              {hasUnverified && <label className="mt-4 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-900"><input type="checkbox" checked={allowUnverified} onChange={(event) => setAllowUnverified(event.target.checked)} className="mt-0.5 h-4 w-4 accent-red-700" /><span><b>RFID verification exception.</b> One or more selected tags are not attached and tallied.</span></label>}
              <div className="mt-4 flex justify-end"><button type="button" onClick={createDispatch} disabled={saving || !selectedItems.length} className="inline-flex min-h-11 items-center gap-2 rounded-md bg-[#5C0E1B] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#76172A] disabled:opacity-45">{saving ? <Loader2 size={17} className="animate-spin" /> : <Send size={17} />}{saving ? 'Confirming' : `Confirm dispatch (${selectedItems.length})`}</button></div>
            </section>
          </div>

          <aside>
            <div className="sticky top-4 overflow-hidden rounded-lg border border-[#D9C9AD] bg-white">
              <div className="border-b border-[#E7D9BE] bg-[#F5EEDC] px-3 py-2.5 text-sm font-semibold">Dispatch history</div>
              <div className="max-h-[72vh] divide-y divide-[#EFE5D2] overflow-y-auto">
                {dispatches.length === 0 && <div className="p-6 text-center text-sm text-[#7A685C]">No dispatches yet.</div>}
                {dispatches.map((dispatch) => {
                  const totals = dispatchTotals(dispatch.items);
                  return <button key={dispatch.id} type="button" onClick={() => navigate(`/stock/hallmark-dispatches/${dispatch.id}`)} className="block w-full p-3 text-left hover:bg-[#FFFDF8]"><div className="flex items-center justify-between gap-2"><span className="font-mono text-xs font-semibold text-[#5C0E1B]">{dispatch.dispatch_number}</span><ChevronRight size={15} /></div><div className="mt-1 flex items-center justify-between gap-2"><span className="truncate text-xs text-[#625247]">{dispatch.centre?.name}</span><StatusPill status={dispatch.status} /></div><div className="mt-2 text-[10px] text-[#8B7767]">{dispatch.dispatch_date} · {totals.products} products · {totals.pieces} pieces</div></button>;
                })}
              </div>
            </div>
          </aside>
        </div>
      </main>
    </AppLayout>
  );
}

function blankPiece(item, centreCode) {
  return { huid: '', weight_grams: '', issue_date: TODAY, category: item.category || '', centre: centreCode || 'OTHER' };
}

function DispatchDetail() {
  const { dispatchId } = useParams();
  const navigate = useNavigate();
  const [dispatch, setDispatch] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState('');
  const [query, setQuery] = useState('');
  const [selectedTags, setSelectedTags] = useState(() => new Set());
  const [returns, setReturns] = useState({});
  const [notes, setNotes] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await get(`/hallmark-dispatches/${encodeURIComponent(dispatchId)}`);
      setDispatch(response.data || response);
    } catch (error) {
      toast.error(getError(error, 'Could not load dispatch'));
    } finally {
      setLoading(false);
    }
  }, [dispatchId]);
  useEffect(() => { load(); }, [load]);

  const pendingItems = useMemo(() => (dispatch?.items || []).filter((item) => item.return_status !== 'returned'), [dispatch]);
  const filteredPending = useMemo(() => pendingItems.filter((item) => `${item.tag_number} ${item.item_name} ${item.category}`.toLowerCase().includes(query.toLowerCase().trim())), [pendingItems, query]);

  function toggleReturnItem(item, checked) {
    setSelectedTags((current) => {
      const next = new Set(current);
      if (checked) next.add(Number(item.tag_number)); else next.delete(Number(item.tag_number));
      return next;
    });
    if (checked && !returns[item.tag_number]) {
      setReturns((current) => ({ ...current, [item.tag_number]: Array.from({ length: Math.max(1, Number(item.piece_count) || 1) }, () => blankPiece(item, dispatch.centre?.code)) }));
    }
  }

  function updatePiece(tagNumber, index, field, value) {
    setReturns((current) => ({
      ...current,
      [tagNumber]: (current[tagNumber] || []).map((piece, pieceIndex) => pieceIndex === index ? { ...piece, [field]: field === 'huid' ? normalizeReturnHuid(value) : value } : piece),
    }));
  }

  async function saveReturns() {
    const items = [...selectedTags].map((tagNumber) => ({ tag_number: tagNumber, pieces: returns[tagNumber] || [] }));
    if (!items.length) return toast.error('Select at least one returned tag');
    const incomplete = items.some((item) => item.pieces.some((piece) => piece.huid.length !== 6 || Number(piece.weight_grams) <= 0 || !piece.issue_date || !piece.category.trim()));
    if (incomplete) return toast.error('Complete HUID, actual weight, BIS issue date, and category for every physical piece');
    setSaving(true);
    try {
      const response = await post(`/hallmark-dispatches/${encodeURIComponent(dispatch.id)}/returns`, { items, notes: notes || null });
      setDispatch(response.data || response);
      setSelectedTags(new Set());
      setReturns({});
      setNotes('');
      toast.success(`${items.length} returned tag${items.length === 1 ? '' : 's'} saved`);
    } catch (error) {
      toast.error(getError(error, 'Could not save returned HUIDs'));
    } finally {
      setSaving(false);
    }
  }

  async function download(format) {
    setDownloading(format);
    try {
      const blob = await fetchDownload(dispatch.id, format);
      saveBlob(blob, `${dispatch.dispatch_number}.${format === 'excel' ? 'xlsx' : 'pdf'}`);
    } catch {
      toast.error('Download failed');
    } finally {
      setDownloading('');
    }
  }

  async function share() {
    const totals = dispatchTotals(dispatch.items);
    const text = `${dispatch.dispatch_number} · ${dispatch.dispatch_date}\n${dispatch.centre?.name || ''}\n${totals.products} products · ${totals.pieces} pieces · ${fmtWeight(totals.gross)} gross`;
    try {
      const blob = await fetchDownload(dispatch.id, 'pdf');
      const file = new File([blob], `${dispatch.dispatch_number}.pdf`, { type: 'application/pdf' });
      if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
        await navigator.share({ title: dispatch.dispatch_number, text, files: [file] });
        return;
      }
    } catch (error) {
      if (error?.name === 'AbortError') return;
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  }

  if (loading || !dispatch) return <AppLayout><div className="flex min-h-[60vh] items-center justify-center bg-[#FBF8F1]"><Loader2 className="mr-2 animate-spin" size={18} /> Loading dispatch</div></AppLayout>;
  const returnedItems = (dispatch.items || []).filter((item) => item.return_status === 'returned');

  return (
    <AppLayout>
      <main className="min-h-screen bg-[#FBF8F1] pb-24 text-[#2D211B]">
        <header className="border-b border-[#E7D9BE] bg-white">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-4 md:px-6">
            <div className="flex items-center gap-3"><button type="button" onClick={() => navigate('/stock/hallmark-dispatches')} className="grid h-9 w-9 place-items-center rounded-md hover:bg-[#F5EEDC]" aria-label="Back to dispatch list"><ArrowLeft size={19} /></button><div><div className="flex items-center gap-2"><h1 className="font-mono text-lg font-semibold">{dispatch.dispatch_number}</h1><StatusPill status={dispatch.status} /></div><div className="mt-0.5 text-xs text-[#78675B]">{dispatch.dispatch_date} · {dispatch.centre?.name}</div></div></div>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => download('pdf')} disabled={downloading} className="grid h-10 w-10 place-items-center rounded-md border border-[#D9C9AD] bg-white hover:bg-[#F5EEDC]" title="Download PDF" aria-label="Download PDF">{downloading === 'pdf' ? <Loader2 size={16} className="animate-spin" /> : <FileText size={17} />}</button>
              <button type="button" onClick={() => download('excel')} disabled={downloading} className="grid h-10 w-10 place-items-center rounded-md border border-[#D9C9AD] bg-white hover:bg-[#F5EEDC]" title="Download Excel" aria-label="Download Excel">{downloading === 'excel' ? <Loader2 size={16} className="animate-spin" /> : <FileSpreadsheet size={17} />}</button>
              <button type="button" onClick={share} className="inline-flex h-10 items-center gap-2 rounded-md bg-[#5C0E1B] px-3 text-sm font-semibold text-white hover:bg-[#76172A]"><Share2 size={16} /> Share</button>
            </div>
          </div>
        </header>

        <div className="mx-auto max-w-7xl space-y-5 px-3 py-5 md:px-6">
          <TotalsBand items={dispatch.items} />
          <section className="grid gap-3 border-y border-[#D9C9AD] bg-white px-4 py-3 text-xs md:grid-cols-4"><div><span className="text-[#8B7767]">Centre phone</span><div className="mt-1 font-medium">{dispatch.centre?.phone || '-'}</div></div><div><span className="text-[#8B7767]">Batches</span><div className="mt-1 font-mono font-medium">{(dispatch.batch_ids || []).join(', ')}</div></div><div><span className="text-[#8B7767]">Reference</span><div className="mt-1 font-medium">{dispatch.reference || '-'}</div></div><div><span className="text-[#8B7767]">Returned</span><div className="mt-1 font-medium">{returnedItems.length} / {dispatch.items?.length || 0} products</div></div></section>

          {pendingItems.length > 0 && (
            <section className="overflow-hidden rounded-lg border border-[#D9C9AD] bg-white">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E7D9BE] bg-[#F5EEDC] px-3 py-3"><div><h2 className="text-sm font-semibold">Record returned HUIDs</h2><div className="mt-0.5 text-xs text-[#78675B]">{pendingItems.length} tags pending</div></div><div className="flex min-w-[15rem] items-center gap-2 rounded-md border border-[#D9C9AD] bg-white px-2"><Search size={15} className="text-[#8B7767]" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Tag, product, category" className="w-full py-2 text-sm outline-none" /></div></div>
              <div className="divide-y divide-[#EFE5D2]">
                {filteredPending.map((item) => {
                  const selected = selectedTags.has(Number(item.tag_number));
                  const pieces = returns[item.tag_number] || [];
                  return <div key={item.tag_number} className={selected ? 'bg-[#FFFDF8]' : 'bg-white'}><label className="flex cursor-pointer items-center gap-3 p-3"><input type="checkbox" checked={selected} onChange={(event) => toggleReturnItem(item, event.target.checked)} className="h-5 w-5 accent-[#5C0E1B]" /><JewelleryThumb item={item} /><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><span className="font-mono text-sm font-semibold text-[#5C0E1B]">#{item.tag_number}</span><span className="truncate text-sm font-semibold">{item.item_name}</span></div><div className="mt-0.5 text-xs text-[#78675B]">{item.category} · {item.purity}/{item.touch} · {item.piece_count} physical piece{Number(item.piece_count) === 1 ? '' : 's'}</div></div><div className="font-mono text-xs">{fmtWeight(item.gross_weight_grams)}</div></label>
                    {selected && <div className="border-t border-[#EFE5D2] bg-white px-3 pb-3"><div className="hidden grid-cols-[3rem_8rem_8rem_9rem_1fr_8rem] gap-2 py-2 text-[10px] font-semibold uppercase text-[#8B7767] md:grid"><span>Piece</span><span>HUID</span><span>Actual g</span><span>BIS issue date</span><span>Category</span><span>Centre</span></div>{pieces.map((piece, index) => <div key={index} className="grid gap-2 border-t border-[#F1E8DA] py-3 md:grid-cols-[3rem_8rem_8rem_9rem_1fr_8rem] md:border-0 md:py-1"><div className="text-xs font-semibold md:pt-2">{index + 1}/{pieces.length}</div><label className="text-[10px] text-[#8B7767] md:text-transparent">HUID<input value={piece.huid} onChange={(event) => updatePiece(item.tag_number, index, 'huid', event.target.value)} placeholder="ABC123" className="mt-1 w-full rounded-md border border-[#D9C9AD] px-2 py-2 font-mono text-sm uppercase text-[#2D211B] md:mt-0" /></label><label className="text-[10px] text-[#8B7767] md:text-transparent">Actual g<input type="number" min="0.001" step="0.001" value={piece.weight_grams} onChange={(event) => updatePiece(item.tag_number, index, 'weight_grams', event.target.value)} className="mt-1 w-full rounded-md border border-[#D9C9AD] px-2 py-2 font-mono text-sm text-[#2D211B] md:mt-0" /></label><label className="text-[10px] text-[#8B7767] md:text-transparent">BIS date<input type="date" max={TODAY} value={piece.issue_date} onChange={(event) => updatePiece(item.tag_number, index, 'issue_date', event.target.value)} className="mt-1 w-full rounded-md border border-[#D9C9AD] px-2 py-2 text-sm text-[#2D211B] md:mt-0" /></label><label className="text-[10px] text-[#8B7767] md:text-transparent">Category<input value={piece.category} onChange={(event) => updatePiece(item.tag_number, index, 'category', event.target.value)} className="mt-1 w-full rounded-md border border-[#D9C9AD] px-2 py-2 text-sm text-[#2D211B] md:mt-0" /></label><label className="text-[10px] text-[#8B7767] md:text-transparent">Centre<select value={piece.centre} onChange={(event) => updatePiece(item.tag_number, index, 'centre', event.target.value)} className="mt-1 w-full rounded-md border border-[#D9C9AD] px-2 py-2 text-sm text-[#2D211B] md:mt-0"><option value="VAB">VAB</option><option value="SHREEJI">Shreeji</option><option value="OTHER">Other</option></select></label></div>)}</div>}
                  </div>;
                })}
              </div>
              {selectedTags.size > 0 && <div className="flex flex-wrap items-end justify-between gap-3 border-t border-[#D9C9AD] bg-[#F5EEDC] p-3"><label className="min-w-[15rem] flex-1 text-xs font-medium text-[#67564A]">Return notes<input value={notes} onChange={(event) => setNotes(event.target.value)} className="mt-1 w-full rounded-md border border-[#D9C9AD] bg-white px-3 py-2.5 text-sm text-[#2D211B]" /></label><button type="button" onClick={saveReturns} disabled={saving} className="inline-flex min-h-11 items-center gap-2 rounded-md bg-[#5C0E1B] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#76172A] disabled:opacity-50">{saving ? <Loader2 size={17} className="animate-spin" /> : <PackageCheck size={17} />}{saving ? 'Saving' : `Save ${selectedTags.size} returned tag${selectedTags.size === 1 ? '' : 's'}`}</button></div>}
            </section>
          )}

          {returnedItems.length > 0 && <section className="overflow-hidden rounded-lg border border-[#D9C9AD] bg-white"><div className="flex items-center gap-2 border-b border-[#E7D9BE] bg-emerald-50 px-3 py-2.5 text-sm font-semibold text-emerald-900"><CheckCircle2 size={16} /> Returned products</div><div className="divide-y divide-[#EFE5D2]">{returnedItems.map((item) => <div key={item.tag_number} className="grid gap-2 p-3 md:grid-cols-[7rem_1fr_1fr_10rem] md:items-center"><span className="font-mono text-sm font-semibold text-[#5C0E1B]">#{item.tag_number}</span><span className="text-sm font-medium">{item.item_name}</span><span className="font-mono text-xs">{(item.returned_huids || []).map((piece) => piece.huid).join(', ')}</span><span className="text-xs text-[#78675B]">{item.returned_at?.slice(0, 10)}</span></div>)}</div></section>}

          <div className="flex justify-start"><button type="button" onClick={() => navigate('/stock/hallmark-dispatches')} className="inline-flex items-center gap-2 rounded-md border border-[#D9C9AD] bg-white px-3 py-2 text-sm font-semibold hover:bg-[#F5EEDC]"><Undo2 size={15} /> Dispatch list</button></div>
        </div>
      </main>
    </AppLayout>
  );
}

export default function HallmarkDispatch() {
  const { dispatchId } = useParams();
  return dispatchId ? <DispatchDetail /> : <CreateDispatch />;
}
