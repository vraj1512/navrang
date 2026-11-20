import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, Check, CheckCircle2, ChevronRight,
  FileSpreadsheet, FileText, Loader2, PackageCheck, Plus, RefreshCw, Save, Search,
  Send, Share2, ShieldCheck, Trash2, Undo2,
} from 'lucide-react';
import { toast } from 'sonner';
import AppLayout from '../components/AppLayout';
import ConfirmDialog from '../components/ConfirmDialog';
import { del, get, getApiBase, getApiErrorMessage, getApiFirmId, getApiFirmToken, post, put } from '../utils/api';
import { convertToApiUrl } from '../utils/imageUtils';
import { getBatchList } from '../features/stock/stockBatchUtils';
import HallmarkQueue from '../features/stock/HallmarkQueue';
import {
  buildCentreAssignments, dispatchTotals, getDispatchCentres,
  getInitialReturnPieces, indiaDate, normalizeReturnHuid,
} from '../features/stock/hallmarkDispatchUtils';

const TODAY = indiaDate();
const STATUS_LABELS = {
  draft: 'Draft',
  dispatched: 'At centre',
  partially_returned: 'Partially returned',
  completed: 'Completed',
};

function fmtWeight(value) {
  return `${Number(value || 0).toFixed(3)}g`;
}

function getError(error, fallback) {
  return getApiErrorMessage(error, fallback);
}

function StatusPill({ status }) {
  const style = status === 'completed'
    ? 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))]'
    : status === 'partially_returned'
      ? 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9]'
      : status === 'draft'
        ? 'bg-stone-100 text-stone-700 dark:text-stone-300'
        : 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B]';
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
    <div className="grid grid-cols-2 overflow-hidden rounded-lg border border-[#D9C9AD] bg-card md:grid-cols-4">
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

function CandidateRow({ item, checked, onChange, explicit = false, centres = [], centreCode = 'VAB', onCentreChange, huidAssigned = false }) {
  return (
    <label className={`grid cursor-pointer gap-3 px-3 py-3 md:grid-cols-[1.5rem_4rem_7rem_1fr_8rem_8rem] md:items-center ${checked ? 'bg-[#FFFDF8]' : 'bg-white'}`}>
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="h-5 w-5 accent-[#5C0E1B]" />
      <JewelleryThumb item={item} />
      <div className="font-mono text-sm font-semibold text-[#5C0E1B]">#{item.tag_number}</div>
      <div className="min-w-0">
        <div className="truncate text-sm font-semibold text-[#2D211B]">{item.item_name}</div>
        <div className="mt-0.5 text-xs text-[#78675B]">{item.category} · {item.purity}/{item.touch} · {item.piece_count} pc</div>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {explicit && <span className="rounded bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] px-1.5 py-0.5 text-[10px] font-semibold text-[#7A591D] dark:text-[#C89B4B]">Explicit opt-in</span>}
          {huidAssigned && <span className="rounded bg-[hsl(var(--success)/0.08)] px-1.5 py-0.5 text-[10px] font-semibold text-[hsl(var(--success))]">HUID ready for print</span>}
          {!item.tag_verified && <span className="rounded bg-[hsl(var(--destructive)/0.08)] px-1.5 py-0.5 text-[10px] font-semibold text-destructive">RFID not tallied</span>}
        </div>
        {huidAssigned && <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 font-mono text-[11px] text-[#5F5046]">{(item.existing_huids || []).map((piece) => <span key={piece.huid}>{piece.huid} · {fmtWeight(piece.weight_grams)} · {piece.issue_date || 'date missing'}</span>)}</div>}
      </div>
      <div className="font-mono text-xs text-[#5F5046]"><div>{fmtWeight(item.gross_weight_grams)} G</div><div className="text-[#9A8674]">{fmtWeight(item.net_weight_grams)} N</div></div>
      <select value={centreCode} onClick={(event) => event.stopPropagation()} onChange={(event) => onCentreChange(event.target.value)} className="h-9 rounded-md border border-[#D9C9AD] bg-card px-2 text-xs font-semibold text-[#2D211B]" aria-label={`Centre for tag ${item.tag_number}`}>
        {centres.map((centre) => <option key={centre.code} value={centre.code}>{centre.code === 'SHREEJI' ? 'Shreeji' : centre.code === 'OTHER' ? 'Other' : centre.code}</option>)}
      </select>
    </label>
  );
}

function CreateDispatch() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialBatch = searchParams.get('batch') || '';
  const initialDraftId = searchParams.get('draft') || '';
  const [batches, setBatches] = useState([]);
  const [dispatches, setDispatches] = useState([]);
  const [centres, setCentres] = useState([]);
  const [selectedBatches, setSelectedBatches] = useState(() => new Set(initialBatch ? [initialBatch] : []));
  const [candidateData, setCandidateData] = useState(null);
  const [selectedReady, setSelectedReady] = useState(() => new Set());
  const [selectedStamped, setSelectedStamped] = useState(() => new Set());
  const [selectedHuid, setSelectedHuid] = useState(() => new Set());
  const [centreByTag, setCentreByTag] = useState({});
  const [centreDetails, setCentreDetails] = useState({});
  const [bulkCentreCode, setBulkCentreCode] = useState('VAB');
  const [loading, setLoading] = useState(true);
  const [candidateLoading, setCandidateLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [editingDraft, setEditingDraft] = useState(null);
  const [stockSearch, setStockSearch] = useState('');
  const [stockResults, setStockResults] = useState([]);
  const [stockSelection, setStockSelection] = useState(() => new Set());
  const [stockSearching, setStockSearching] = useState(false);
  const stockSearchRequest = useRef(0);
  const [allowUnverified, setAllowUnverified] = useState(false);
  const [form, setForm] = useState({ dispatchDate: TODAY, reference: '', notes: '' });

  const loadBase = useCallback(async () => {
    setLoading(true);
    try {
      const requests = [
        get('/stock/batches/recent?limit=30'),
        get('/hallmark-dispatches/centres'),
        get('/hallmark-dispatches?limit=30'),
      ];
      if (initialDraftId) requests.push(get(`/hallmark-dispatches/${encodeURIComponent(initialDraftId)}`));
      const [batchResponse, centreResponse, dispatchResponse, draftResponse] = await Promise.all(requests);
      setBatches(getBatchList(batchResponse.data || batchResponse));
      const nextCentres = (centreResponse.data || centreResponse).centres || [];
      setCentres(nextCentres);
      setDispatches((dispatchResponse.data || dispatchResponse).dispatches || []);
      const draft = draftResponse ? (draftResponse.data || draftResponse) : null;
      if (draft && draft.status !== 'draft') {
        navigate(`/stock/hallmark-dispatches/${draft.id}`, { replace: true });
        return;
      }
      setEditingDraft(draft);
      if (draft) {
        setSelectedBatches(new Set(draft.batch_ids || []));
        setForm({ dispatchDate: draft.dispatch_date || TODAY, reference: draft.reference || '', notes: draft.notes || '' });
        setAllowUnverified(Boolean(draft.allow_unverified_tags));
      }
      const savedCentres = Object.fromEntries((draft?.centres || []).map((centre) => [centre.code, centre]));
      setCentreDetails(Object.fromEntries(nextCentres.map((centre) => [centre.code, { ...centre, ...(savedCentres[centre.code] || {}) }])));
    } catch (error) {
      toast.error(getError(error, 'Could not load hallmark dispatches'));
    } finally {
      setLoading(false);
    }
  }, [initialDraftId, navigate]);

  useEffect(() => { loadBase(); }, [loadBase]);

  useEffect(() => {
    const batchIds = [...selectedBatches];
    if (!batchIds.length) {
      setCandidateData(null);
      setSelectedReady(new Set());
      setSelectedStamped(new Set());
      setSelectedHuid(new Set());
      setCentreByTag({});
      return undefined;
    }
    const controller = new AbortController();
    setCandidateLoading(true);
    post('/hallmark-dispatches/candidates', { batch_ids: batchIds }, { signal: controller.signal })
      .then((response) => {
        const data = response.data || response;
        const draftTags = new Set((editingDraft?.items || []).map((item) => Number(item.tag_number)));
        setCandidateData(data);
        setSelectedReady(new Set((data.ready_items || []).filter((item) => editingDraft && draftTags.has(Number(item.tag_number))).map((item) => Number(item.tag_number))));
        setSelectedStamped(new Set((data.stamped_no_huid_items || []).filter((item) => editingDraft && draftTags.has(Number(item.tag_number))).map((item) => Number(item.tag_number))));
        setSelectedHuid(new Set((data.huid_assigned_items || []).filter((item) => !editingDraft || draftTags.has(Number(item.tag_number))).map((item) => Number(item.tag_number))));
        const savedCentreByTag = Object.fromEntries((editingDraft?.items || []).map((item) => [Number(item.tag_number), item.centre?.code || 'VAB']));
        const allItems = [...(data.ready_items || []), ...(data.stamped_no_huid_items || []), ...(data.huid_assigned_items || [])];
        setCentreByTag(Object.fromEntries(allItems.map((item) => {
          const tag = Number(item.tag_number);
          const importedCentre = item.existing_huids?.find((piece) => ['VAB', 'SHREEJI', 'OTHER'].includes(piece.centre))?.centre;
          return [tag, savedCentreByTag[tag] || importedCentre || 'VAB'];
        })));
        if (!editingDraft) setAllowUnverified(false);
      })
      .catch((error) => {
        if (error?.code !== 'ERR_CANCELED') toast.error(getError(error, 'Could not load eligible stock'));
      })
      .finally(() => setCandidateLoading(false));
    return () => controller.abort();
  }, [selectedBatches, editingDraft]);

  const selectedItems = useMemo(() => [
    ...(candidateData?.ready_items || []).filter((item) => selectedReady.has(Number(item.tag_number))),
    ...(candidateData?.stamped_no_huid_items || []).filter((item) => selectedStamped.has(Number(item.tag_number))),
    ...(candidateData?.huid_assigned_items || []).filter((item) => selectedHuid.has(Number(item.tag_number))),
  ], [candidateData, selectedReady, selectedStamped, selectedHuid]);
  const hasUnverified = selectedItems.some((item) => !item.tag_verified);
  const usedCentreCodes = useMemo(() => [...new Set(selectedItems.map((item) => centreByTag[Number(item.tag_number)] || 'OTHER'))], [selectedItems, centreByTag]);

  function toggleSet(setter, value, checked) {
    setter((current) => {
      const next = new Set(current);
      if (checked) next.add(Number(value)); else next.delete(Number(value));
      return next;
    });
  }

  function assignCentre(tagNumber, code) {
    setCentreByTag((current) => ({ ...current, [Number(tagNumber)]: code }));
  }

  function applyBulkCentre(code) {
    setBulkCentreCode(code);
    setCentreByTag((current) => ({
      ...current,
      ...Object.fromEntries(selectedItems.map((item) => [Number(item.tag_number), code])),
    }));
  }

  function updateCentreDetail(code, field, value) {
    setCentreDetails((current) => ({ ...current, [code]: { ...(current[code] || { code }), [field]: value } }));
  }

  function buildDraftPayload() {
    const batchIds = [...new Set([
      ...selectedBatches,
      ...selectedItems.map((item) => item.batch_id || 'UNBATCHED'),
    ])];
    return {
      batch_ids: batchIds,
      tag_numbers: selectedItems.map((item) => Number(item.tag_number)),
      include_stamped_tag_numbers: [...selectedStamped],
      include_huid_assigned_tag_numbers: [...selectedHuid],
      assignments: buildCentreAssignments(selectedItems, centreByTag, centreDetails),
      dispatch_date: form.dispatchDate,
      reference: form.reference || null,
      notes: form.notes || null,
      allow_unverified_tags: allowUnverified,
      send_now: false,
    };
  }

  function validateDraft() {
    if (!selectedItems.length) {
      toast.error('Select at least one stock item');
      return false;
    }
    const incompleteCentre = usedCentreCodes.find((code) => !centreDetails[code]?.name?.trim() || !centreDetails[code]?.phone?.trim() || !centreDetails[code]?.address?.trim());
    if (incompleteCentre) {
      toast.error(`Complete name, phone, and address for ${incompleteCentre}`);
      return false;
    }
    if (hasUnverified && !allowUnverified) {
      toast.error('Confirm the RFID warning before saving');
      return false;
    }
    return true;
  }

  async function saveDraft({ quiet = false } = {}) {
    if (!validateDraft()) return null;
    setSaving(true);
    try {
      const payload = buildDraftPayload();
      const response = editingDraft
        ? await put(`/hallmark-dispatches/${encodeURIComponent(editingDraft.id)}`, payload)
        : await post('/hallmark-dispatches', payload);
      const saved = response.data || response;
      setEditingDraft(saved);
      setSelectedBatches(new Set(saved.batch_ids || payload.batch_ids));
      if (!quiet) toast.success(`${saved.dispatch_number} draft saved`);
      if (!initialDraftId) navigate(`/stock/hallmark-dispatches?draft=${encodeURIComponent(saved.id)}`, { replace: true });
      return saved;
    } catch (error) {
      toast.error(getError(error, 'Could not save dispatch draft'));
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function searchEligibleStock() {
    const term = stockSearch.trim();
    if (!term) return;
    const requestId = stockSearchRequest.current + 1;
    stockSearchRequest.current = requestId;
    setStockSearching(true);
    try {
      const response = await post('/hallmark-dispatches/candidates', { search: term });
      if (requestId !== stockSearchRequest.current) return;
      const data = response.data || response;
      const rows = [
        ...(data.huid_assigned_items || []).map((item) => ({ ...item, candidate_group: 'huid' })),
        ...(data.ready_items || []).map((item) => ({ ...item, candidate_group: 'ready' })),
        ...(data.stamped_no_huid_items || []).map((item) => ({ ...item, candidate_group: 'stamped' })),
      ];
      setStockResults(rows);
      setStockSelection(new Set());
      if (!rows.length) toast.info('No eligible stock matched this search');
    } catch (error) {
      if (requestId === stockSearchRequest.current) toast.error(getError(error, 'Could not search stock'));
    } finally {
      if (requestId === stockSearchRequest.current) setStockSearching(false);
    }
  }

  function importSelectedStock() {
    const imported = stockResults.filter((item) => stockSelection.has(Number(item.tag_number)));
    if (!imported.length) return;
    setCandidateData((current) => {
      const next = current ? { ...current } : { ready_items: [], stamped_no_huid_items: [], huid_assigned_items: [], excluded_items: [] };
      const addUnique = (key, item) => {
        if (!(next[key] || []).some((row) => Number(row.tag_number) === Number(item.tag_number))) next[key] = [...(next[key] || []), item];
      };
      imported.forEach((item) => addUnique(item.candidate_group === 'huid' ? 'huid_assigned_items' : item.candidate_group === 'stamped' ? 'stamped_no_huid_items' : 'ready_items', item));
      return next;
    });
    imported.forEach((item) => {
      const setter = item.candidate_group === 'huid' ? setSelectedHuid : item.candidate_group === 'stamped' ? setSelectedStamped : setSelectedReady;
      toggleSet(setter, item.tag_number, true);
    });
    setCentreByTag((current) => ({
      ...current,
      ...Object.fromEntries(imported.map((item) => [Number(item.tag_number), item.existing_huids?.[0]?.centre || bulkCentreCode || 'VAB'])),
    }));
    setStockResults([]);
    setStockSelection(new Set());
    setStockSearch('');
    toast.success(`Added ${imported.length} product${imported.length === 1 ? '' : 's'} to this dispatch`);
  }

  async function sendDraft() {
    setSending(true);
    try {
      const saved = await saveDraft({ quiet: true });
      if (!saved) return;
      const response = await post(`/hallmark-dispatches/${encodeURIComponent(saved.id)}/send`, {});
      const sent = response.data || response;
      toast.success(`${sent.dispatch_number} sent to hallmarking centre`);
      navigate(`/stock/hallmark-dispatches/${sent.id}`);
    } catch (error) {
      toast.error(getError(error, 'Could not send this dispatch'));
    } finally {
      setSending(false);
    }
  }

  if (loading) return <AppLayout><div className="flex min-h-[60vh] items-center justify-center bg-[#FBF8F1]"><Loader2 className="mr-2 animate-spin" size={18} /> Loading dispatches</div></AppLayout>;

  return (
    <AppLayout>
      <main className="min-h-screen bg-[#FBF8F1] pb-24 text-[#2D211B]">
        <header className="border-b border-[#E7D9BE] bg-card">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-4 md:px-6">
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => navigate('/stock')} className="grid h-9 w-9 place-items-center rounded-md hover:bg-[#F5EEDC]" aria-label="Back to stock"><ArrowLeft size={19} /></button>
              <div><div className="text-[10px] font-semibold uppercase text-[#7A591D]">Stock operations</div><div className="flex items-center gap-2"><h1 className="text-xl font-semibold">Hallmark Dispatch</h1>{editingDraft && <StatusPill status="draft" />}</div>{editingDraft && <div className="font-mono text-[10px] text-[#7A685C]">{editingDraft.dispatch_number}</div>}</div>
            </div>
            <button type="button" onClick={loadBase} className="grid h-9 w-9 place-items-center rounded-md border border-[#E7D9BE] hover:bg-[#F5EEDC]" aria-label="Refresh"><RefreshCw size={16} /></button>
          </div>
        </header>

        <div className="mx-auto grid max-w-7xl gap-5 px-3 py-5 md:px-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="min-w-0 space-y-5">
            <HallmarkQueue />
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
                    })} className={`min-w-[13rem] rounded-lg border p-3 text-left ${selected ? 'border-[#5C0E1B] bg-[#5C0E1B] text-white' : 'border-[#D9C9AD] bg-white hover:border-[#7A591D]'}`}>
                      <div className="flex items-center justify-between gap-2"><span className="font-mono text-xs font-semibold">{id}</span>{selected && <Check size={15} />}</div>
                      <div className={`mt-1 truncate text-xs ${selected ? 'text-[#EADFCB]' : 'text-[#6F5D50]'}`}>{batch.supplier_name || batch.supplier_names?.join(', ') || 'Supplier'} · {count} products</div>
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="overflow-hidden rounded-lg border border-[#D9C9AD] bg-card">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7D9BE] bg-[#F5EEDC] px-3 py-2.5"><h2 className="text-sm font-semibold">2. Products going to centre</h2><div className="flex items-center gap-2">{(candidateData?.huid_assigned_items || []).length > 0 && <button type="button" onClick={() => setSelectedHuid(new Set((candidateData.huid_assigned_items || []).map((item) => Number(item.tag_number))))} className="rounded-md border border-[hsl(var(--success)/0.3)] bg-card px-2.5 py-1.5 text-[11px] font-semibold text-[hsl(var(--success))] hover:bg-[hsl(var(--success)/0.08)]">Select all HUID-ready</button>}{selectedItems.length > 0 && <button type="button" onClick={() => { setSelectedReady(new Set()); setSelectedStamped(new Set()); setSelectedHuid(new Set()); }} className="rounded-md border border-[#D9C9AD] bg-card px-2.5 py-1.5 text-[11px] font-semibold text-[#67564A]">Clear</button>}{candidateLoading && <Loader2 size={15} className="animate-spin" />}</div></div>
              {!selectedBatches.size && !candidateData ? <div className="p-8 text-center text-sm text-[#7A685C]">Select a batch, or use Add stock below to build a dispatch list.</div> : null}
              {selectedBatches.size > 0 && !candidateLoading && !(candidateData?.ready_items || []).length && !(candidateData?.stamped_no_huid_items || []).length && !(candidateData?.huid_assigned_items || []).length ? <div className="p-8 text-center text-sm text-[#7A685C]">No eligible products in these batches.</div> : null}
              {(candidateData?.ready_items || []).length > 0 && <div className="divide-y divide-[#EFE5D2]">{candidateData.ready_items.map((item) => <CandidateRow key={item.tag_number} item={item} centres={centres} centreCode={centreByTag[Number(item.tag_number)]} onCentreChange={(code) => assignCentre(item.tag_number, code)} checked={selectedReady.has(Number(item.tag_number))} onChange={(checked) => toggleSet(setSelectedReady, item.tag_number, checked)} />)}</div>}
              {(candidateData?.stamped_no_huid_items || []).length > 0 && (
                <div className="border-t-4 border-[#D9C9A8] dark:border-[#4A3D2A]">
                  <div className="flex items-center gap-2 bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] px-3 py-2 text-xs font-semibold text-[#7A591D] dark:text-[#C89B4B]"><AlertTriangle size={14} /> Stamped without recorded HUID</div>
                  <div className="divide-y divide-[#EFE5D2]">{candidateData.stamped_no_huid_items.map((item) => <CandidateRow key={item.tag_number} item={item} explicit centres={centres} centreCode={centreByTag[Number(item.tag_number)]} onCentreChange={(code) => assignCentre(item.tag_number, code)} checked={selectedStamped.has(Number(item.tag_number))} onChange={(checked) => toggleSet(setSelectedStamped, item.tag_number, checked)} />)}</div>
                </div>
              )}
              {(candidateData?.huid_assigned_items || []).length > 0 && (
                <div className="border-t-4 border-[hsl(var(--success)/0.3)]">
                  <div className="flex items-center gap-2 bg-[hsl(var(--success)/0.08)] px-3 py-2 text-xs font-semibold text-[hsl(var(--success))]"><CheckCircle2 size={14} /> HUID imported, send for printing / centre processing</div>
                  <div className="divide-y divide-[#EFE5D2]">{candidateData.huid_assigned_items.map((item) => <CandidateRow key={item.tag_number} item={item} explicit huidAssigned centres={centres} centreCode={centreByTag[Number(item.tag_number)]} onCentreChange={(code) => assignCentre(item.tag_number, code)} checked={selectedHuid.has(Number(item.tag_number))} onChange={(checked) => toggleSet(setSelectedHuid, item.tag_number, checked)} />)}</div>
                </div>
              )}
            </section>

            <section className="overflow-hidden rounded-lg border border-[#D9C9AD] bg-card">
              <div className="flex items-center gap-2 border-b border-[#E7D9BE] bg-[#F5EEDC] px-3 py-2.5"><Plus size={15} /><h2 className="text-sm font-semibold">Add stock item</h2></div>
              <div className="p-3">
                <div className="flex gap-2">
                  <label className="relative flex-1"><Search size={15} className="absolute left-3 top-3 text-[#8B7767]" /><input value={stockSearch} onChange={(event) => setStockSearch(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') searchEligibleStock(); }} placeholder="Search tag number, HUID, batch, item, or supplier" className="h-10 w-full rounded-md border border-[#D9C9AD] pl-9 pr-3 text-sm" /></label>
                  <button type="button" onClick={searchEligibleStock} disabled={stockSearching || !stockSearch.trim()} className="grid h-10 w-10 place-items-center rounded-md bg-[#2D211B] text-white disabled:opacity-40" aria-label="Search eligible stock">{stockSearching ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />}</button>
                </div>
                {stockResults.length > 0 && <div className="mt-3 overflow-hidden rounded-md border border-[#E7D9BE]"><div className="flex items-center justify-between bg-[#FFFDF8] px-3 py-2 text-xs font-semibold"><span>{stockResults.length} eligible products</span><button type="button" onClick={() => setStockSelection(new Set(stockResults.map((item) => Number(item.tag_number))))} className="text-[#5C0E1B]">Select all</button></div><div className="max-h-72 divide-y divide-[#EFE5D2] overflow-y-auto">{stockResults.map((item) => <label key={item.tag_number} className="flex cursor-pointer items-center gap-3 p-3 hover:bg-[#FFFDF8]"><input type="checkbox" checked={stockSelection.has(Number(item.tag_number))} onChange={(event) => toggleSet(setStockSelection, item.tag_number, event.target.checked)} className="h-5 w-5 accent-[#5C0E1B]" /><JewelleryThumb item={item} /><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><span className="font-mono text-xs font-semibold text-[#5C0E1B]">#{item.tag_number}</span>{item.candidate_group === 'huid' && <span className="rounded bg-[hsl(var(--success)/0.08)] px-1.5 py-0.5 text-[10px] font-semibold text-[hsl(var(--success))]">HUID-ready</span>}</div><div className="truncate text-sm font-medium">{item.item_name}</div><div className="truncate text-xs text-[#78675B]">{item.batch_id || 'No batch'} · {item.category} · {fmtWeight(item.gross_weight_grams)}</div></div></label>)}</div><div className="flex justify-end border-t border-[#E7D9BE] p-3"><button type="button" onClick={importSelectedStock} disabled={!stockSelection.size} className="inline-flex min-h-10 items-center gap-2 rounded-md bg-[#5C0E1B] px-4 text-sm font-semibold text-white disabled:opacity-40"><Plus size={15} /> Add selected ({stockSelection.size})</button></div></div>}
              </div>
            </section>

            <TotalsBand items={selectedItems} />

            <section className="rounded-lg border border-[#D9C9AD] bg-card p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-semibold">3. Assign hallmarking centres</h2><span className="text-xs text-[#78675B]">{usedCentreCodes.length} centre{usedCentreCodes.length === 1 ? '' : 's'} in this export</span></div>
              <div className="mb-4 grid grid-cols-3 overflow-hidden rounded-md border border-[#D9C9AD]">
                {centres.map((centre) => <button key={centre.code} type="button" onClick={() => applyBulkCentre(centre.code)} className={`px-3 py-2 text-xs font-semibold ${bulkCentreCode === centre.code ? 'bg-[#5C0E1B] text-white' : 'bg-white text-[#5F5046] hover:bg-[#F5EEDC]'}`}>All to {centre.code === 'SHREEJI' ? 'Shreeji' : centre.code === 'OTHER' ? 'Other' : 'VAB'}</button>)}
              </div>
              <div className="space-y-3">
                {usedCentreCodes.map((code) => {
                  const details = centreDetails[code] || { code, name: '', phone: '', address: '' };
                  const count = selectedItems.filter((item) => centreByTag[Number(item.tag_number)] === code).length;
                  return <div key={code} className="border-t border-[#E7D9BE] pt-3 first:border-t-0 first:pt-0"><div className="mb-2 text-xs font-semibold text-[#5C0E1B]">{code} · {count} products</div><div className="grid gap-3 md:grid-cols-2"><label className="text-xs font-medium text-[#67564A]">Centre name<input value={details.name || ''} onChange={(event) => updateCentreDetail(code, 'name', event.target.value)} className="mt-1 w-full rounded-md border border-[#D9C9AD] px-3 py-2.5 text-sm text-[#2D211B]" /></label><label className="text-xs font-medium text-[#67564A]">Phone<input value={details.phone || ''} onChange={(event) => updateCentreDetail(code, 'phone', event.target.value)} className="mt-1 w-full rounded-md border border-[#D9C9AD] px-3 py-2.5 text-sm text-[#2D211B]" inputMode="tel" /></label><label className="text-xs font-medium text-[#67564A] md:col-span-2">Address<textarea value={details.address || ''} onChange={(event) => updateCentreDetail(code, 'address', event.target.value)} className="mt-1 min-h-16 w-full rounded-md border border-[#D9C9AD] px-3 py-2.5 text-sm text-[#2D211B]" /></label></div></div>;
                })}
                <div className="grid gap-3 border-t border-[#E7D9BE] pt-3 md:grid-cols-2">
                  <label className="text-xs font-medium text-[#67564A]">Dispatch date<input type="date" max={TODAY} value={form.dispatchDate} onChange={(event) => setForm({ ...form, dispatchDate: event.target.value })} className="mt-1 w-full rounded-md border border-[#D9C9AD] px-3 py-2.5 text-sm text-[#2D211B]" /></label>
                  <label className="text-xs font-medium text-[#67564A]">Reference<input value={form.reference} onChange={(event) => setForm({ ...form, reference: event.target.value })} className="mt-1 w-full rounded-md border border-[#D9C9AD] px-3 py-2.5 text-sm text-[#2D211B]" /></label>
                  <label className="text-xs font-medium text-[#67564A] md:col-span-2">Notes<textarea value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} className="mt-1 min-h-20 w-full rounded-md border border-[#D9C9AD] px-3 py-2.5 text-sm text-[#2D211B]" /></label>
                </div>
              </div>
              {hasUnverified && <label className="mt-4 flex items-start gap-2 rounded-md border border-[hsl(var(--destructive)/0.3)] bg-[hsl(var(--destructive)/0.08)] p-3 text-xs text-destructive"><input type="checkbox" checked={allowUnverified} onChange={(event) => setAllowUnverified(event.target.checked)} className="mt-0.5 h-4 w-4 accent-red-700" /><span><b>RFID verification exception.</b> One or more selected tags are not attached and tallied.</span></label>}
              <div className="mt-4 flex flex-wrap justify-end gap-2"><button type="button" onClick={() => saveDraft()} disabled={saving || sending || !selectedItems.length} className="inline-flex min-h-11 items-center gap-2 rounded-md border border-[#5C0E1B] bg-card px-4 py-2.5 text-sm font-semibold text-[#5C0E1B] hover:bg-[#FFF8F0] disabled:opacity-45">{saving ? <Loader2 size={17} className="animate-spin" /> : <Save size={17} />}{saving ? 'Saving' : 'Save draft'}</button><button type="button" onClick={sendDraft} disabled={saving || sending || !selectedItems.length} className="inline-flex min-h-11 items-center gap-2 rounded-md bg-[#5C0E1B] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#76172A] disabled:opacity-45">{sending ? <Loader2 size={17} className="animate-spin" /> : <Send size={17} />}{sending ? 'Sending' : `Send to centre (${selectedItems.length})`}</button></div>
            </section>
          </div>

          <aside>
            <div className="sticky top-4 overflow-hidden rounded-lg border border-[#D9C9AD] bg-card">
              <div className="border-b border-[#E7D9BE] bg-[#F5EEDC] px-3 py-2.5 text-sm font-semibold">Dispatch history</div>
              <div className="max-h-[72vh] divide-y divide-[#EFE5D2] overflow-y-auto">
                {dispatches.length === 0 && <div className="p-6 text-center text-sm text-[#7A685C]">No dispatches yet.</div>}
                {dispatches.map((dispatch) => {
                  const totals = dispatchTotals(dispatch.items);
                  return <button key={dispatch.id} type="button" onClick={() => navigate(dispatch.status === 'draft' ? `/stock/hallmark-dispatches?draft=${dispatch.id}` : `/stock/hallmark-dispatches/${dispatch.id}`)} className="block w-full p-3 text-left hover:bg-[#FFFDF8]"><div className="flex items-center justify-between gap-2"><span className="font-mono text-xs font-semibold text-[#5C0E1B]">{dispatch.dispatch_number}</span><ChevronRight size={15} /></div><div className="mt-1 flex items-center justify-between gap-2"><span className="truncate text-xs text-[#625247]">{getDispatchCentres(dispatch).map((centre) => centre.code || centre.name).join(', ')}</span><StatusPill status={dispatch.status} /></div><div className="mt-2 text-[10px] text-[#8B7767]">{dispatch.dispatch_date} · {totals.products} products · {totals.pieces} pieces</div></button>;
                })}
              </div>
            </div>
          </aside>
        </div>
      </main>
    </AppLayout>
  );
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
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [bisPrecheck, setBisPrecheck] = useState(null);   // F10 warn-only BIS results
  const [prechecking, setPrechecking] = useState(false);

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
      setReturns((current) => ({ ...current, [item.tag_number]: getInitialReturnPieces(item) }));
    }
  }

  function updatePiece(tagNumber, index, field, value) {
    setReturns((current) => ({
      ...current,
      [tagNumber]: (current[tagNumber] || []).map((piece, pieceIndex) => pieceIndex === index ? { ...piece, [field]: field === 'huid' ? normalizeReturnHuid(value) : value } : piece),
    }));
  }

  async function runBisPrecheck() {
    const items = [...selectedTags].map((tagNumber) => ({ tag_number: tagNumber, pieces: returns[tagNumber] || [] }));
    if (!items.length) return toast.error('Select at least one returned tag');
    const incomplete = items.some((item) => item.pieces.some((piece) => piece.huid.length !== 6 || Number(piece.weight_grams) <= 0 || !piece.issue_date || !piece.category.trim()));
    if (incomplete) return toast.error('Complete every piece row before the BIS check');
    setPrechecking(true);
    try {
      const response = await post(`/hallmark-dispatches/${encodeURIComponent(dispatch.id)}/returns/precheck`, { items, notes: null }, { timeout: 120000 });
      const d = response.data || response;
      setBisPrecheck(d.checks || []);
      const bad = (d.checks || []).filter((c) => !c.ok || !c.found || (c.mismatches || []).length || ['sold', 'melted', 'damaged', 'melted/damaged'].includes(String(c.bis_status || '').toLowerCase()));
      if (bad.length) toast.warning(`BIS check: ${bad.length} of ${d.checked} codes need attention (see below)`);
      else toast.success(`BIS check: all ${d.checked} codes verified`);
    } catch (error) {
      toast.error(getError(error, 'BIS precheck failed'));
    } finally {
      setPrechecking(false);
    }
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

  async function removeDispatch() {
    setDeleting(true);
    try {
      await del(`/hallmark-dispatches/${encodeURIComponent(dispatch.id)}`);
      toast.success(`${dispatch.dispatch_number} deleted and stock released`);
      navigate('/stock/hallmark-dispatches');
    } catch (error) {
      toast.error(getError(error, 'Could not delete dispatch'));
    } finally {
      setDeleting(false);
    }
  }

  async function share() {
    const totals = dispatchTotals(dispatch.items);
    const centreNames = getDispatchCentres(dispatch).map((centre) => centre.name || centre.code).join(', ');
    const text = `${dispatch.dispatch_number} · ${dispatch.dispatch_date}\n${centreNames}\n${totals.products} products · ${totals.pieces} pieces · ${fmtWeight(totals.gross)} gross`;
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
  const dispatchCentres = getDispatchCentres(dispatch);
  const canDelete = dispatch.status === 'dispatched' && returnedItems.length === 0;

  return (
    <AppLayout>
      <main className="min-h-screen bg-[#FBF8F1] pb-24 text-[#2D211B]">
        <header className="border-b border-[#E7D9BE] bg-card">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-4 md:px-6">
            <div className="flex items-center gap-3"><button type="button" onClick={() => navigate('/stock/hallmark-dispatches')} className="grid h-9 w-9 place-items-center rounded-md hover:bg-[#F5EEDC]" aria-label="Back to dispatch list"><ArrowLeft size={19} /></button><div><div className="flex items-center gap-2"><h1 className="font-mono text-lg font-semibold">{dispatch.dispatch_number}</h1><StatusPill status={dispatch.status} /></div><div className="mt-0.5 text-xs text-[#78675B]">{dispatch.dispatch_date} · {dispatchCentres.map((centre) => centre.name || centre.code).join(', ')}</div></div></div>
            <div className="flex items-center gap-2">
              {canDelete && <button type="button" onClick={() => setDeleteOpen(true)} disabled={deleting} className="grid h-10 w-10 place-items-center rounded-md border border-[hsl(var(--destructive)/0.3)] bg-card text-destructive hover:bg-[hsl(var(--destructive)/0.08)]" title="Delete dispatch" aria-label="Delete dispatch">{deleting ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={17} />}</button>}
              <button type="button" onClick={() => download('pdf')} disabled={downloading} className="grid h-10 w-10 place-items-center rounded-md border border-[#D9C9AD] bg-card hover:bg-[#F5EEDC]" title="Download PDF" aria-label="Download PDF">{downloading === 'pdf' ? <Loader2 size={16} className="animate-spin" /> : <FileText size={17} />}</button>
              <button type="button" onClick={() => download('excel')} disabled={downloading} className="grid h-10 w-10 place-items-center rounded-md border border-[#D9C9AD] bg-card hover:bg-[#F5EEDC]" title="Download Excel" aria-label="Download Excel">{downloading === 'excel' ? <Loader2 size={16} className="animate-spin" /> : <FileSpreadsheet size={17} />}</button>
              <button type="button" onClick={share} className="inline-flex h-10 items-center gap-2 rounded-md bg-[#5C0E1B] px-3 text-sm font-semibold text-white hover:bg-[#76172A]"><Share2 size={16} /> Share</button>
            </div>
          </div>
        </header>

        <div className="mx-auto max-w-7xl space-y-5 px-3 py-5 md:px-6">
          <TotalsBand items={dispatch.items} />
          <section className="grid gap-3 border-y border-[#D9C9AD] bg-card px-4 py-3 text-xs md:grid-cols-4"><div><span className="text-[#8B7767]">Centres</span><div className="mt-1 font-medium">{dispatchCentres.map((centre) => `${centre.code}: ${centre.phone || '-'}`).join(' · ')}</div></div><div><span className="text-[#8B7767]">Batches</span><div className="mt-1 font-mono font-medium">{(dispatch.batch_ids || []).join(', ')}</div></div><div><span className="text-[#8B7767]">Reference</span><div className="mt-1 font-medium">{dispatch.reference || '-'}</div></div><div><span className="text-[#8B7767]">Returned</span><div className="mt-1 font-medium">{returnedItems.length} / {dispatch.items?.length || 0} products</div></div></section>

          {pendingItems.length > 0 && (
            <section className="overflow-hidden rounded-lg border border-[#D9C9AD] bg-card">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E7D9BE] bg-[#F5EEDC] px-3 py-3"><div><h2 className="text-sm font-semibold">Record returned HUIDs</h2><div className="mt-0.5 text-xs text-[#78675B]">{pendingItems.length} tags pending</div></div><div className="flex min-w-[15rem] items-center gap-2 rounded-md border border-[#D9C9AD] bg-card px-2"><Search size={15} className="text-[#8B7767]" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Tag, product, category" className="w-full py-2 text-sm outline-none" /></div></div>
              <div className="divide-y divide-[#EFE5D2]">
                {filteredPending.map((item) => {
                  const selected = selectedTags.has(Number(item.tag_number));
                  const pieces = returns[item.tag_number] || [];
                  return <div key={item.tag_number} className={selected ? 'bg-[#FFFDF8]' : 'bg-white'}><label className="flex cursor-pointer items-center gap-3 p-3"><input type="checkbox" checked={selected} onChange={(event) => toggleReturnItem(item, event.target.checked)} className="h-5 w-5 accent-[#5C0E1B]" /><JewelleryThumb item={item} /><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><span className="font-mono text-sm font-semibold text-[#5C0E1B]">#{item.tag_number}</span><span className="truncate text-sm font-semibold">{item.item_name}</span>{item.dispatch_purpose === 'existing_huid_print' && <span className="rounded bg-[hsl(var(--success)/0.08)] px-1.5 py-0.5 text-[10px] font-semibold text-[hsl(var(--success))]">Imported HUID</span>}</div><div className="mt-0.5 text-xs text-[#78675B]">{item.category} · {item.purity}/{item.touch} · {Math.max(Number(item.piece_count) || 1, item.existing_huids?.length || 0)} physical pieces · {item.centre?.code || 'OTHER'}</div></div><div className="font-mono text-xs">{fmtWeight(item.gross_weight_grams)}</div></label>
                    {selected && <div className="border-t border-[#EFE5D2] bg-card px-3 pb-3"><div className="hidden grid-cols-[3rem_8rem_8rem_9rem_1fr_8rem] gap-2 py-2 text-[10px] font-semibold uppercase text-[#8B7767] md:grid"><span>Piece</span><span>HUID</span><span>{item.dispatch_purpose === 'existing_huid_print' ? 'Original g' : 'Actual g'}</span><span>BIS issue date</span><span>Category</span><span>Centre</span></div>{pieces.map((piece, index) => <div key={index} className="grid gap-2 border-t border-[#F1E8DA] py-3 md:grid-cols-[3rem_8rem_8rem_9rem_1fr_8rem] md:border-0 md:py-1"><div className="text-xs font-semibold md:pt-2">{index + 1}/{pieces.length}</div><label className="text-[10px] text-[#8B7767] md:text-transparent">HUID<input value={piece.huid} readOnly={item.dispatch_purpose === 'existing_huid_print'} onChange={(event) => updatePiece(item.tag_number, index, 'huid', event.target.value)} placeholder="ABC123" className="mt-1 w-full rounded-md border border-[#D9C9AD] px-2 py-2 font-mono text-sm uppercase text-[#2D211B] read-only:bg-[#F5EEDC] md:mt-0" /></label><label className="text-[10px] text-[#8B7767] md:text-transparent">Weight g<input type="number" min="0.001" step="0.001" value={piece.weight_grams} readOnly={item.dispatch_purpose === 'existing_huid_print'} onChange={(event) => updatePiece(item.tag_number, index, 'weight_grams', event.target.value)} className="mt-1 w-full rounded-md border border-[#D9C9AD] px-2 py-2 font-mono text-sm text-[#2D211B] read-only:bg-[#F5EEDC] md:mt-0" /></label><label className="text-[10px] text-[#8B7767] md:text-transparent">BIS date<input type="date" max={TODAY} value={piece.issue_date} onChange={(event) => updatePiece(item.tag_number, index, 'issue_date', event.target.value)} className="mt-1 w-full rounded-md border border-[#D9C9AD] px-2 py-2 text-sm text-[#2D211B] md:mt-0" /></label><label className="text-[10px] text-[#8B7767] md:text-transparent">Category<input value={piece.category} onChange={(event) => updatePiece(item.tag_number, index, 'category', event.target.value)} className="mt-1 w-full rounded-md border border-[#D9C9AD] px-2 py-2 text-sm text-[#2D211B] md:mt-0" /></label><label className="text-[10px] text-[#8B7767] md:text-transparent">Centre<select value={piece.centre} onChange={(event) => updatePiece(item.tag_number, index, 'centre', event.target.value)} className="mt-1 w-full rounded-md border border-[#D9C9AD] px-2 py-2 text-sm text-[#2D211B] md:mt-0"><option value="VAB">VAB</option><option value="SHREEJI">Shreeji</option><option value="OTHER">Other</option></select></label></div>)}</div>}
                  </div>;
                })}
              </div>
              {selectedTags.size > 0 && <div className="flex flex-wrap items-end justify-between gap-3 border-t border-[#D9C9AD] bg-[#F5EEDC] p-3"><label className="min-w-[15rem] flex-1 text-xs font-medium text-[#67564A]">Return notes<input value={notes} onChange={(event) => setNotes(event.target.value)} className="mt-1 w-full rounded-md border border-[#D9C9AD] bg-card px-3 py-2.5 text-sm text-[#2D211B]" /></label><button type="button" onClick={runBisPrecheck} disabled={prechecking || saving} className="inline-flex min-h-11 items-center gap-2 rounded-md border border-[#B58A3A] bg-card px-4 py-2.5 text-sm font-semibold text-[#7A591D] hover:bg-[#F7EEDB] disabled:opacity-50">{prechecking ? <Loader2 size={17} className="animate-spin" /> : <ShieldCheck size={17} />}{prechecking ? 'Checking BIS' : 'Check with BIS'}</button><button type="button" onClick={saveReturns} disabled={saving} className="inline-flex min-h-11 items-center gap-2 rounded-md bg-[#5C0E1B] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#76172A] disabled:opacity-50">{saving ? <Loader2 size={17} className="animate-spin" /> : <PackageCheck size={17} />}{saving ? 'Saving' : `Save ${selectedTags.size} returned tag${selectedTags.size === 1 ? '' : 's'}`}</button></div>}
              {bisPrecheck && bisPrecheck.length > 0 && (
                <div className="border-t border-[#D9C9AD] bg-card p-3">
                  <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#8B7767]">BIS precheck (advisory, does not block saving)</div>
                  <div className="space-y-1.5">
                    {bisPrecheck.map((c) => {
                      const alertStatus = ['sold', 'melted', 'damaged', 'melted/damaged'].includes(String(c.bis_status || '').toLowerCase());
                      const mismatch = (c.mismatches || []).length > 0;
                      return (
                        <div key={c.huid} className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono font-semibold text-[#5C0E1B]">{c.huid}</span>
                          <span className="text-[#8B7767]">tag {c.tag_number}</span>
                          {!c.ok ? <span className="text-amber-700">check failed: {c.error}</span>
                            : !c.found ? <span className="text-amber-700">not in BIS yet (fresh codes can lag)</span>
                            : alertStatus ? <span className="font-bold text-[#9B2C3D]">BIS: {c.bis_status}</span>
                            : mismatch ? <span className="text-amber-700">{c.mismatches.map((m) => `${m.field}: ours ${m.local} / BIS ${m.bis}`).join(' · ')}</span>
                            : <span className="font-semibold text-[hsl(var(--success))]">BIS ✓ {c.bis_weight_grams != null ? `${c.bis_weight_grams}g` : ''} {c.bis_touch || ''}</span>}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          )}

          {returnedItems.length > 0 && <section className="overflow-hidden rounded-lg border border-[#D9C9AD] bg-card"><div className="flex items-center gap-2 border-b border-[#E7D9BE] bg-[hsl(var(--success)/0.08)] px-3 py-2.5 text-sm font-semibold text-[hsl(var(--success))]"><CheckCircle2 size={16} /> Returned products</div><div className="divide-y divide-[#EFE5D2]">{returnedItems.map((item) => <div key={item.tag_number} className="grid gap-2 p-3 md:grid-cols-[7rem_1fr_1fr_10rem] md:items-center"><span className="font-mono text-sm font-semibold text-[#5C0E1B]">#{item.tag_number}</span><span className="text-sm font-medium">{item.item_name}</span><span className="font-mono text-xs">{(item.returned_huids || []).map((piece) => piece.huid).join(', ')}</span><span className="text-xs text-[#78675B]">{item.returned_at?.slice(0, 10)}</span></div>)}</div></section>}

          <div className="flex justify-start"><button type="button" onClick={() => navigate('/stock/hallmark-dispatches')} className="inline-flex items-center gap-2 rounded-md border border-[#D9C9AD] bg-card px-3 py-2 text-sm font-semibold hover:bg-[#F5EEDC]"><Undo2 size={15} /> Dispatch list</button></div>
        </div>
      </main>
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={`Delete ${dispatch.dispatch_number}?`}
        description="This permanently removes the untouched dispatch and releases every product back to its previous stock status. It cannot be undone."
        confirmText="Delete dispatch"
        confirmVariant="destructive"
        onConfirm={removeDispatch}
      />
    </AppLayout>
  );
}

export default function HallmarkDispatch() {
  const { dispatchId } = useParams();
  return dispatchId ? <DispatchDetail /> : <CreateDispatch />;
}
