/**
 * Campaign sender: the Phase B replacement for AiSensy broadcasts.
 *
 * Deliberately staged rather than one button: pick a template, map its
 * variables, count the real reach, save a draft, send one test to yourself,
 * then start. Each step is visible so nobody starts a 500-person blast by
 * accident.
 *
 * Design tokens: app/DESIGN.md (cream field, gold accent, wine primary).
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, Download, Loader2, Megaphone, Play, Send, Square, Upload, Users, X,
} from 'lucide-react';
import { get, post, del, getApiErrorMessage } from '../utils/api';
import { useSecondFirm } from '../contexts/SecondFirmContext';
import { toast } from 'sonner';

const T = {
  bg: '#F7F4EF', surface: '#FFFFFF', sunk: '#F1ECE3',
  ink: '#1F1612', soft: '#5C4A3F', mute: '#806C5D',
  gold: '#B58A3A', goldSoft: '#E9D9B4', wine: '#5C0E1B',
  line: '#ECE5DA', paid: '#1F6A3F', owed: '#8A1414',
  warnBg: '#F6EDDD', warnFg: '#7A5A18',
  goodBg: '#E4EFE8', badBg: '#F6E4E4',
};

const STATUS = {
  draft: { bg: T.sunk, fg: T.soft, label: 'Draft' },
  sending: { bg: T.warnBg, fg: T.warnFg, label: 'Sending' },
  completed: { bg: T.goodBg, fg: T.paid, label: 'Finished' },
  cancelled: { bg: T.badBg, fg: T.owed, label: 'Stopped' },
  interrupted: { bg: T.badBg, fg: T.owed, label: 'Interrupted' },
};

const FIELD_SOURCES = [
  { code: 'first_last', label: 'Name, first and last word' },
  { code: 'full_name', label: 'Full name' },
  { code: 'first_name', label: 'First name only' },
  { code: 'city', label: 'City' },
  { code: 'village', label: 'Village' },
  { code: 'business_name', label: 'Business name' },
  { code: 'static', label: 'Same text for everyone' },
];

const inputStyle = {
  borderRadius: '0.65rem', border: `1px solid ${T.line}`, backgroundColor: T.bg,
  padding: '0.4rem 0.55rem', fontSize: '12px', color: T.ink, outline: 'none',
};

function Pill({ status }) {
  const s = STATUS[status] || { bg: T.sunk, fg: T.mute, label: status || 'Unknown' };
  return (
    <span className="rounded-full px-2 py-0.5 text-[10px] font-bold"
          style={{ backgroundColor: s.bg, color: s.fg }}>{s.label}</span>
  );
}

function Stat({ label, value, tone }) {
  return (
    <div className="rounded-lg px-2.5 py-1.5" style={{ backgroundColor: T.bg }}>
      <p className="text-[9px] font-bold uppercase tracking-wider" style={{ color: T.mute }}>{label}</p>
      <p className="text-sm font-bold tabular-nums" style={{ color: tone || T.ink }}>{value}</p>
    </div>
  );
}

export default function WhatsAppCampaigns() {
  const [limits, setLimits] = useState(null);
  const [templates, setTemplates] = useState([]);
  const [campaigns, setCampaigns] = useState([]);
  const [segments, setSegments] = useState([]);
  const [segmentId, setSegmentId] = useState('');
  const [directorySegments, setDirectorySegments] = useState([]);
  const [directorySegmentId, setDirectorySegmentId] = useState('');
  const [segName, setSegName] = useState('');
  const [segDays, setSegDays] = useState('');
  const [segMin, setSegMin] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [open, setOpen] = useState(false);

  const [templateName, setTemplateName] = useState('');
  const [language, setLanguage] = useState('gu');
  const [firmId, setFirmId] = useState('NJ');
  // L9 (isolation audit): the IE1 option only exists for sessions that have
  // unlocked the second firm. Data was already token-gated; the name wasn't.
  const { isSecondFirmMode, ie1Aware } = useSecondFirm();
  const canUseIE1 = isSecondFirmMode || ie1Aware;
  const [mappings, setMappings] = useState([]);
  const [audience, setAudience] = useState(null);
  const [busy, setBusy] = useState('');
  const [testTo, setTestTo] = useState('');
  const [csvOpen, setCsvOpen] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [csvResult, setCsvResult] = useState(null);
  const [exportingId, setExportingId] = useState('');

  const loadAll = useCallback(async () => {
    try {
      const [l, t, c, sg, ds] = await Promise.all([
        get('/whatsapp/campaigns/limits').catch(() => null),
        get('/whatsapp/templates').catch(() => null),
        get('/whatsapp/campaigns'),
        get('/whatsapp/segments').catch(() => null),
        get('/customer-segments').catch(() => null),
      ]);
      if (sg) setSegments((sg.data || sg).segments || []);
      if (ds) setDirectorySegments((ds.data || ds).segments || []);
      if (l) setLimits(l.data || l);
      if (t) {
        const d = t.data || t;
        setTemplates((d.templates || []).filter((x) => x.approved));
      }
      const cd = c.data || c;
      setCampaigns(cd.campaigns || []);
      setLoadError('');
    } catch (err) {
      setLoadError(getApiErrorMessage(err, 'Could not load campaigns'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadAll(); }, [loadAll]);

  // Poll only while something is actually sending.
  useEffect(() => {
    const anySending = campaigns.some((c) => c.status === 'sending');
    if (!anySending) return undefined;
    const id = setInterval(loadAll, 8000);
    return () => clearInterval(id);
  }, [campaigns, loadAll]);

  const selected = useMemo(
    () => templates.find((t) => t.name === templateName),
    [templates, templateName]
  );

  // Quota maths for the bar. remaining === null means Meta published no ceiling.
  const quota = useMemo(() => {
    if (!limits) return null;
    const cap = Number(limits.daily_cap) || 0;
    const used = Number(limits.used_24h) || 0;
    const raw = limits.remaining;
    const remaining = raw === null || raw === undefined ? null : Number(raw);
    const pct = cap > 0 ? Math.min(100, Math.round((used / cap) * 100)) : 0;
    return { cap, used, remaining, pct };
  }, [limits]);

  // Sending more than what is left means the tail of the list fails.
  const overQuota = Boolean(
    quota && quota.remaining !== null && audience
    && Number(audience.real_send) > quota.remaining
  );

  // Resize the mapping list whenever the chosen template changes.
  useEffect(() => {
    const count = selected?.variable_count || 0;
    setMappings((prev) => {
      const next = [];
      for (let i = 1; i <= count; i += 1) {
        const found = prev.find((m) => m.index === i);
        next.push(found || { index: i, source: 'first_last', value: '' });
      }
      return next;
    });
    setAudience(null);
  }, [templateName]);

  const buildSpec = () => ({
    firm_id: firmId,
    template_name: templateName,
    language,
    category: selected?.category || 'MARKETING',
    mappings,
    segment_id: segmentId || undefined,
    directory_segment_id: directorySegmentId || undefined,
  });

  const saveSegment = async () => {
    const rules = {};
    if (segDays.trim()) rules.last_days = Number(segDays);
    if (segMin.trim()) rules.min_total = Number(segMin);
    if (!segName.trim() || Object.keys(rules).length === 0) {
      toast.error('Give the audience a name and at least one rule');
      return;
    }
    setBusy('segment');
    try {
      const r = await post('/whatsapp/segments', { name: segName.trim(), firm_id: firmId, rules });
      const d = r.data || r;
      toast.success(`Saved. It reaches ${d.count} customers today.`);
      setSegName(''); setSegDays(''); setSegMin('');
      await loadAll();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not save the audience'));
    } finally {
      setBusy('');
    }
  };

  const removeSegment = async (id) => {
    if (!window.confirm('Delete this saved audience? Campaigns already sent are unaffected.')) return;
    try {
      await del(`/whatsapp/segments/${id}`);
      if (segmentId === id) setSegmentId('');
      await loadAll();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not delete'));
    }
  };

  const countAudience = async () => {
    setBusy('count');
    setAudience(null);
    try {
      const r = await post('/whatsapp/campaigns/audience', buildSpec());
      setAudience(r.data || r);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not count the audience'));
    } finally {
      setBusy('');
    }
  };

  const sendTest = async () => {
    if (!testTo.trim()) { toast.error('Type a number to send the test to'); return; }
    setBusy('test');
    try {
      const r = await post('/whatsapp/campaigns/test', { ...buildSpec(), to: testTo.trim() });
      const d = r.data || r;
      toast.success(d.message || 'Test sent');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Test send failed'));
    } finally {
      setBusy('');
    }
  };

  const createDraft = async () => {
    setBusy('create');
    try {
      const r = await post('/whatsapp/campaigns', buildSpec());
      const d = r.data || r;
      toast.success(`${d.will_send} messages queued. Nothing sent yet.`);
      setOpen(false);
      setAudience(null);
      setTemplateName('');
      await loadAll();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not create the draft'));
    } finally {
      setBusy('');
    }
  };

  const start = async (id) => {
    if (!window.confirm('Start sending now? Each message goes out on the paced schedule and cannot be recalled.')) return;
    setBusy(id);
    try {
      await post(`/whatsapp/campaigns/${id}/start`, {});
      toast.success('Sending started');
      await loadAll();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not start'));
    } finally {
      setBusy('');
    }
  };

  const cancel = async (id) => {
    setBusy(id);
    try {
      await post(`/whatsapp/campaigns/${id}/cancel`, {});
      toast.success('Stop requested. The message in flight finishes, then it halts.');
      await loadAll();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not stop'));
    } finally {
      setBusy('');
    }
  };

  const remove = async (id) => {
    if (!window.confirm('Delete this campaign record? Recipients already messaged stay messaged.')) return;
    setBusy(id);
    try {
      await del(`/whatsapp/campaigns/${id}`);
      await loadAll();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not delete'));
    } finally {
      setBusy('');
    }
  };

  // Check a pasted list against our records. Display only: the create call
  // still derives the audience from invoices, so this never becomes the send list.
  const importCsv = async () => {
    if (!csvText.trim()) { toast.error('Paste at least one number first'); return; }
    setBusy('import');
    try {
      const r = await post('/whatsapp/campaigns/import', { csv_text: csvText });
      const d = r.data || r;
      const found = Number(d.found ?? d.count ?? d.valid ?? d.matched ?? 0);
      const rejected = Number(d.rejected ?? d.invalid ?? d.skipped ?? 0);
      setCsvResult({
        found: Number.isFinite(found) ? found : 0,
        rejected: Number.isFinite(rejected) ? rejected : 0,
        numbers: d.numbers || d.found_numbers || d.valid_numbers || [],
      });
      toast.success(`Checked ${found + rejected} pasted numbers.`);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not check that list'));
    } finally {
      setBusy('');
    }
  };

  const exportCampaign = async (c) => {
    setExportingId(c.id);
    try {
      const r = await get(`/whatsapp/campaigns/${c.id}/export`, { responseType: 'text' });
      const csv = typeof r.data === 'string' ? r.data : String(r.data ?? '');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = window.URL.createObjectURL(blob);
      const safeName = String(c.name || 'campaign')
        .replace(/[^a-z0-9._-]+/gi, '-')
        .replace(/^-+|-+$/g, '') || 'campaign';
      const stamp = new Date().toISOString().slice(0, 10);
      const a = document.createElement('a');
      a.href = url;
      a.download = `whatsapp-${safeName}-${stamp}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not export this campaign'));
    } finally {
      setExportingId('');
    }
  };

  return (
    <section className="mt-4 overflow-hidden rounded-card"
             style={{ backgroundColor: T.surface, border: `1px solid ${T.line}` }}>
      <div className="flex flex-wrap items-center gap-2 px-5 py-3" style={{ borderBottom: `1px solid ${T.line}` }}>
        <Megaphone size={14} style={{ color: T.gold }} />
        <h2 className="text-sm font-bold" style={{ color: T.ink }}>Campaigns</h2>
        <span className="text-[11px] tabular-nums" style={{ color: T.mute }}>{campaigns.length}</span>

        {limits && (
          <span className="ml-2 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                style={{
                  backgroundColor: limits.quality_rating === 'RED' ? T.badBg
                    : limits.quality_rating === 'YELLOW' ? T.warnBg : T.goodBg,
                  color: limits.quality_rating === 'RED' ? T.owed
                    : limits.quality_rating === 'YELLOW' ? T.warnFg : T.paid,
                }}>
            {limits.remaining !== null && limits.remaining !== undefined
              ? `${limits.remaining} left today`
              : `${limits.quality_rating || 'Unrated'} · ${limits.throughput || 'unknown'}`}
          </span>
        )}

        <button
          type="button"
          onClick={() => { setOpen((v) => !v); setAudience(null); }}
          className="ml-auto inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold"
          style={{ backgroundColor: open ? T.sunk : T.wine, color: open ? T.soft : '#FFF7E8' }}
        >
          {open ? <X size={12} /> : <Users size={12} />}
          {open ? 'Close' : 'New campaign'}
        </button>
      </div>

      {limits && (
        <div className="px-5 py-2" style={{ backgroundColor: T.bg }}>
          <p className="text-[10px]" style={{ color: T.soft }}>
            {limits.remaining !== null && limits.remaining !== undefined
              ? `${limits.used_24h || 0} of ${limits.daily_cap} unique people messaged in the last ${limits.window_hours || 24}h, so ${limits.remaining} can still be reached.`
              : limits.advice}
          </p>
          {limits.cap_note && (
            <p className="mt-0.5 text-[10px]" style={{ color: T.mute }}>{limits.cap_note}</p>
          )}
        </div>
      )}

      {open && (
        <div className="space-y-3 px-5 py-4" style={{ backgroundColor: T.bg, borderBottom: `1px solid ${T.line}` }}>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block">
              <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider" style={{ color: T.mute }}>Template</span>
              <select style={{ ...inputStyle, width: '100%' }} value={templateName}
                      onChange={(e) => setTemplateName(e.target.value)}>
                <option value="">Choose an approved template</option>
                {templates.map((t) => (
                  <option key={`${t.name}-${t.language}`} value={t.name}>
                    {t.name} ({t.language_label})
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider" style={{ color: T.mute }}>Firm</span>
              <select style={{ ...inputStyle, width: '100%' }} value={firmId}
                      onChange={(e) => { setFirmId(e.target.value); setAudience(null); }}>
                <option value="NJ">NJ</option>
                {canUseIE1 && <option value="IE1">IE1</option>}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider" style={{ color: T.mute }}>Language</span>
              <select style={{ ...inputStyle, width: '100%' }} value={language}
                      onChange={(e) => setLanguage(e.target.value)}>
                {[...new Set(templates.map((t) => t.language))].map((code) => (
                  <option key={code} value={code}>{code}</option>
                ))}
                {templates.length === 0 && <option value="gu">gu</option>}
              </select>
            </label>
          </div>

          <div className="rounded-xl p-3" style={{ backgroundColor: T.surface, border: `1px solid ${T.line}` }}>
            <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider" style={{ color: T.mute }}>
              Who gets it
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <select style={{ ...inputStyle, flex: '1 1 180px' }} value={segmentId}
                      onChange={(e) => { setSegmentId(e.target.value); if (e.target.value) setDirectorySegmentId(''); setAudience(null); }}>
                <option value="">Everyone in {firmId} with a number</option>
                {segments.map((sg) => (
                  <option key={sg.id} value={sg.id}>
                    {sg.name} ({sg.last_count ?? 0})
                  </option>
                ))}
              </select>
              <select style={{ ...inputStyle, flex: '1 1 180px' }} value={directorySegmentId}
                      aria-label="Saved customer segment"
                      onChange={(e) => { setDirectorySegmentId(e.target.value); if (e.target.value) setSegmentId(''); setAudience(null); }}>
                <option value="">Any customer directory segment</option>
                {directorySegments.map((sg) => (
                  <option key={sg.id} value={sg.id}>
                    {sg.name}
                  </option>
                ))}
              </select>
              {segmentId && (
                <button type="button" onClick={() => removeSegment(segmentId)}
                        className="rounded-full px-2 py-1 text-[10px] font-semibold"
                        style={{ backgroundColor: T.badBg, color: T.owed }}>
                  Delete audience
                </button>
              )}
            </div>
            {segments.length === 0 && (
              <p className="mt-1 text-[10px]" style={{ color: T.mute }}>
                No saved audiences yet. Save one below and it becomes reusable.
              </p>
            )}
            {directorySegmentId && (
              <p className="mt-1 text-[10px]" style={{ color: T.mute }}>
                Membership is resolved when the campaign is previewed and created, so it follows the directory filters rather than a frozen list.
              </p>
            )}

            <div className="mt-2 pt-2" style={{ borderTop: `1px solid ${T.line}` }}>
              <button type="button" onClick={() => setCsvOpen((v) => !v)}
                      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold"
                      style={{ backgroundColor: T.sunk, color: T.soft }}>
                <Upload size={11} />
                {csvOpen ? 'Hide pasted list' : 'Paste numbers'}
              </button>

              {csvOpen && (
                <div className="mt-2 space-y-2">
                  <p className="text-[10px]" style={{ color: T.mute }}>
                    Check a pasted list against our records. This does not change who the campaign
                    sends to.
                  </p>
                  <textarea
                    value={csvText}
                    onChange={(e) => setCsvText(e.target.value)}
                    rows={4}
                    placeholder="One number per line, or comma separated"
                    style={{ ...inputStyle, width: '100%', fontFamily: 'monospace', resize: 'vertical' }}
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" onClick={importCsv} disabled={busy === 'import'}
                            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[10px] font-bold disabled:opacity-40"
                            style={{ backgroundColor: T.wine, color: T.surface }}>
                      {busy === 'import' ? <Loader2 size={11} className="animate-spin" /> : <Upload size={11} />}
                      Import
                    </button>
                    {csvResult && (
                      <p className="text-[10px] tabular-nums" style={{ color: T.soft }}>
                        {csvResult.found} found, {csvResult.rejected} rejected
                      </p>
                    )}
                  </div>
                  {csvResult && (
                    <p className="text-[10px]" style={{ color: T.mute }}>
                      {csvResult.found} of the pasted numbers match a customer record. The send list is
                      still counted from invoices, so treat this as a check only.
                    </p>
                  )}
                  {csvResult?.numbers?.length > 0 && (
                    <div className="max-h-24 space-y-0.5 overflow-y-auto rounded-lg p-2"
                         style={{ backgroundColor: T.sunk }}>
                      {csvResult.numbers.slice(0, 50).map((n) => (
                        <p key={n} className="font-mono text-[10px]" style={{ color: T.soft }}>{n}</p>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-2">
              <input style={{ ...inputStyle, flex: '1 1 130px' }} value={segName}
                     onChange={(e) => setSegName(e.target.value)} placeholder="Audience name" />
              <input style={{ ...inputStyle, width: 96 }} value={segDays}
                     onChange={(e) => setSegDays(e.target.value)} placeholder="Last N days" />
              <input style={{ ...inputStyle, width: 110 }} value={segMin}
                     onChange={(e) => setSegMin(e.target.value)} placeholder="Min total" />
              <button type="button" onClick={saveSegment} disabled={busy === 'segment'}
                      className="rounded-full px-3 py-1.5 text-[10px] font-bold"
                      style={{ backgroundColor: T.sunk, color: T.soft }}>
                {busy === 'segment' ? 'Saving' : 'Save audience'}
              </button>
            </div>
          </div>

          {selected?.body_text && (
            <p className="whitespace-pre-wrap rounded-lg p-2.5 text-[11px] leading-snug"
               style={{ backgroundColor: T.surface, color: T.soft, border: `1px solid ${T.line}` }}>
              {selected.body_text}
            </p>
          )}

          {mappings.length > 0 && (
            <div>
              <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider" style={{ color: T.mute }}>
                Filling the blanks
              </p>
              <div className="space-y-1.5">
                {mappings.map((m) => (
                  <div key={m.index} className="flex flex-wrap items-center gap-2 rounded-lg p-2"
                       style={{ backgroundColor: T.surface, border: `1px solid ${T.line}` }}>
                    <span className="rounded px-1.5 py-0.5 font-mono text-[9px] font-bold"
                          style={{ backgroundColor: T.sunk, color: T.soft }}>
                      {`{{${m.index}}}`}
                    </span>
                    <select
                      style={{ ...inputStyle, flex: '1 1 140px' }}
                      value={m.source}
                      onChange={(e) => setMappings((prev) =>
                        prev.map((x) => (x.index === m.index ? { ...x, source: e.target.value } : x)))}
                    >
                      {FIELD_SOURCES.map((s) => <option key={s.code} value={s.code}>{s.label}</option>)}
                    </select>
                    {m.source === 'static' && (
                      <input
                        style={{ ...inputStyle, flex: '1 1 140px' }}
                        value={m.value || ''}
                        placeholder="Text for everyone"
                        onChange={(e) => setMappings((prev) =>
                          prev.map((x) => (x.index === m.index ? { ...x, value: e.target.value } : x)))}
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {quota && (
            <div className="rounded-xl p-3" style={{ backgroundColor: T.surface, border: `1px solid ${T.line}` }}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: T.mute }}>
                  Daily quota
                </p>
                {quota.remaining === null && (
                  <span className="text-[10px] font-semibold" style={{ color: T.mute }}>
                    Meta did not publish a ceiling
                  </span>
                )}
              </div>

              {quota.remaining !== null ? (
                <>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full" style={{ backgroundColor: T.sunk }}>
                    <div className="h-full rounded-full"
                         style={{
                           width: `${quota.pct}%`,
                           backgroundColor: quota.pct > 85 ? T.owed
                             : quota.pct > 60 ? T.gold : T.paid,
                           transition: 'width 600ms cubic-bezier(0.32,0.72,0,1)',
                         }} />
                  </div>
                  <p className="mt-1 text-[10px] tabular-nums" style={{ color: T.soft }}>
                    {quota.used} of {quota.cap} used, {quota.remaining} left today
                  </p>
                </>
              ) : (
                <p className="mt-1 text-[10px]" style={{ color: T.mute }}>
                  Sends are paced by your quality tier instead of a hard daily count.
                </p>
              )}

              {overQuota && (
                <p className="mt-1.5 flex items-start gap-1 rounded-lg px-2 py-1.5 text-[10px] font-semibold"
                   style={{ backgroundColor: T.badBg, color: T.owed }}>
                  <AlertTriangle size={11} className="mt-0.5 shrink-0" />
                  <span>
                    This draft would message {audience.real_send} people but only {quota.remaining} still
                    fit in the {limits.window_hours || 24}h window. Messages past the ceiling fail, so
                    saving is blocked. Shrink the audience or wait for the window to roll over.
                  </span>
                </p>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={countAudience} disabled={!templateName || busy === 'count'}
                    className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold disabled:opacity-40"
                    style={{ backgroundColor: T.sunk, color: T.soft }}>
              {busy === 'count' ? <Loader2 size={12} className="animate-spin" /> : <Users size={12} />}
              Count who gets it
            </button>
            {audience && (
              <button type="button" onClick={createDraft}
                      disabled={busy === 'create' || audience.real_send === 0 || overQuota}
                      className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold disabled:opacity-40"
                      style={{ backgroundColor: T.wine, color: '#FFF7E8' }}>
                {busy === 'create' ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />}
                Save draft
              </button>
            )}
          </div>

          {audience && (
            <div className="rounded-xl p-3" style={{ backgroundColor: T.surface, border: `1px solid ${T.line}` }}>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Stat label="Will get it" value={audience.real_send} tone={T.paid} />
                <Stat label="Left out" value={
                  Object.values(audience.skipped || {}).reduce((a, b) => a + b, 0) + audience.unusable_after_mapping
                } />
                <Stat label="Duration" value={`${audience.estimated_minutes}m`} />
                <Stat label="Pool" value={audience.total_customers} />
              </div>

              <ul className="mt-2 space-y-0.5 text-[10px]" style={{ color: T.mute }}>
                {Object.entries(audience.skipped || {}).filter(([, v]) => v > 0).map(([k, v]) => (
                  <li key={k}>{v} {k.replace('_', ' ')}</li>
                ))}
                {audience.unusable_after_mapping > 0 && (
                  <li>{audience.unusable_after_mapping} missing a name or field</li>
                )}
                {audience.over_cap && (
                  <li style={{ color: T.owed }}>
                    Capped at {audience.capped_to} by your Meta messaging tier.
                  </li>
                )}
              </ul>

              {audience.samples?.length > 0 && (
                <div className="mt-2 space-y-1">
                  <p className="text-[9px] font-bold uppercase tracking-wider" style={{ color: T.mute }}>
                    First {audience.samples.length} as they will read
                  </p>
                  {audience.samples.map((s) => (
                    <p key={s.phone} className="text-[10px]" style={{ color: T.soft }}>
                      {s.phone} · {s.values.filter(Boolean).join(' / ') || 'no values'}
                    </p>
                  ))}
                </div>
              )}

              <div className="mt-2 flex flex-wrap items-center gap-2">
                <input
                  style={{ ...inputStyle, flex: '1 1 130px', fontFamily: 'monospace' }}
                  value={testTo}
                  onChange={(e) => setTestTo(e.target.value)}
                  placeholder="Your own number for a test"
                />
                <button type="button" onClick={sendTest} disabled={busy === 'test'}
                        className="rounded-full px-3 py-1.5 text-[11px] font-bold"
                        style={{ backgroundColor: T.sunk, color: T.soft }}>
                  {busy === 'test' ? 'Sending test' : 'Send one test'}
                </button>
              </div>
              <p className="mt-1.5 text-[10px]" style={{ color: T.mute }}>
                Send a test to your own phone before saving. A blank greeting cannot be recalled.
              </p>
            </div>
          )}
        </div>
      )}

      {loading ? (
        <p className="flex items-center justify-center gap-2 px-5 py-8 text-[11px]" style={{ color: T.mute }}>
          <Loader2 size={12} className="animate-spin" /> Loading
        </p>
      ) : loadError ? (
        <p className="px-5 py-6 text-center text-[11px]" style={{ color: T.owed }}>{loadError}</p>
      ) : campaigns.length === 0 ? (
        <p className="px-5 py-6 text-center text-[11px]" style={{ color: T.mute }}>
          No campaigns yet. Nothing sends until you make one and press start.
        </p>
      ) : (
        <ul className="divide-y" style={{ borderColor: T.line }}>
          {campaigns.map((c) => {
            const done = (c.sent || 0) + (c.failed || 0);
            const pct = c.total ? Math.round((done / c.total) * 100) : 0;
            return (
              <li key={c.id} className="px-5 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-bold" style={{ color: T.ink }}>{c.name}</span>
                  <Pill status={c.status} />
                  <span className="rounded px-1.5 py-0.5 font-mono text-[9px]"
                        style={{ backgroundColor: T.sunk, color: T.soft }}>
                    {c.template_name}
                  </span>
                  <span className="ml-auto flex items-center gap-1.5">
                    <button type="button" onClick={() => exportCampaign(c)} disabled={exportingId === c.id}
                            title="Download this campaign's recipients as a CSV"
                            className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-semibold disabled:opacity-40"
                            style={{ backgroundColor: T.sunk, color: T.soft }}>
                      {exportingId === c.id
                        ? <Loader2 size={10} className="animate-spin" />
                        : <Download size={10} />}
                      CSV
                    </button>
                    {c.status === 'draft' && (
                      <>
                        <button type="button" onClick={() => start(c.id)} disabled={busy === c.id}
                                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold"
                                style={{ backgroundColor: T.wine, color: '#FFF7E8' }}>
                          <Play size={9} /> Start
                        </button>
                        <button type="button" onClick={() => remove(c.id)} disabled={busy === c.id}
                                className="rounded-full px-2 py-1 text-[10px] font-semibold"
                                style={{ backgroundColor: T.sunk, color: T.mute }}>
                          Discard
                        </button>
                      </>
                    )}
                    {c.status === 'sending' && (
                      <button type="button" onClick={() => cancel(c.id)} disabled={busy === c.id}
                              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold"
                              style={{ backgroundColor: T.badBg, color: T.owed }}>
                        <Square size={9} /> Stop
                      </button>
                    )}
                  </span>
                </div>

                <div className="mt-1.5 flex items-center gap-2">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full" style={{ backgroundColor: T.sunk }}>
                    <div className="h-full rounded-full"
                         style={{ width: `${pct}%`, backgroundColor: c.failed ? T.gold : T.paid,
                                  transition: 'width 600ms cubic-bezier(0.32,0.72,0,1)' }} />
                  </div>
                  <span className="text-[10px] tabular-nums" style={{ color: T.mute }}>
                    {c.sent || 0} sent · {c.failed || 0} failed · {c.total || 0} total
                  </span>
                </div>

                {c.status === 'interrupted' && (
                  <p className="mt-1 flex items-center gap-1 text-[10px]" style={{ color: T.owed }}>
                    <AlertTriangle size={9} /> Stopped by a crash. Rows already sent are not retried.
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
