import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Sparkles, Bug, Shield, Wrench, Package, Zap, Search, ChevronDown, ChevronUp } from 'lucide-react';
import CHANGELOG from '../CHANGELOG_FRONTEND';
import GIT_UPDATES from '../git_updates';
import { useSecondFirm } from '../contexts/SecondFirmContext';

// ─── Changelog Data (auto-generated from all git commits) ─────────────────
// Each commit becomes a timeline entry. The header of git_updates.js claims
// IE1 commits are skipped, but the generator let ~24 through; L11 (isolation
// audit) filters them here at render time for non-IE1 sessions. The bundle
// still contains the titles (static import), so this is UI hygiene, not a
// data gate — the real isolation is server-side.

const UPDATES = GIT_UPDATES;

const typeConfig = {
  feat: { icon: Sparkles, label: 'New Feature', color: 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))]', dot: 'bg-[hsl(var(--success))]', emoji: '✨' },
  fix: { icon: Bug, label: 'Bug Fix', color: 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B]', dot: 'bg-[#B58A3A]', emoji: '🐛' },
  infra: { icon: Wrench, label: 'Infrastructure', color: 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9]', dot: 'bg-[#F1ECE3] dark:bg-[#2A231D]', emoji: '🔧' },
  security: { icon: Shield, label: 'Security', color: 'bg-[hsl(var(--destructive)/0.08)] text-destructive', dot: 'bg-destructive', emoji: '🛡️' },
  chore: { icon: Wrench, label: 'Chore', color: 'bg-stone-100 text-stone-700 dark:text-stone-300', dot: 'bg-stone-400', emoji: '🧹' },
};

function splitSentences(text) {
  return String(text || '').match(/[^.!?]+[.!?]+|[^.!?]+$/g)?.map(s => s.trim()).filter(Boolean) || [];
}

function makeRealExample(update) {
  if (update.example) return update.example;
  const sentences = splitSentences(update.desc);
  const concrete = sentences.find(sentence => /example|e\.g\.|when |if |try |asking |rule:|₹|invoice|bill|customer|stock|huid|tag|phone|screen|button|search/i.test(sentence));
  if (concrete) return concrete;
  return `A staff member can use “${update.title}” during the normal shop workflow and see the change immediately.`;
}

function explainUpdate(update) {
  const sentences = splitSentences(update.desc);
  return {
    ...update,
    eli5: update.eli5 || sentences[0] || update.desc,
    example: makeRealExample(update),
  };
}

export function normalizeUpdates(entries, latestDate = new Date().toISOString().slice(0, 10)) {
  const groups = [];
  let flatEntries = [];

  const flushFlatEntries = () => {
    if (!flatEntries.length) return;
    groups.push({ date: latestDate, updates: flatEntries.map(explainUpdate) });
    flatEntries = [];
  };

  entries.forEach((entry) => {
    if (Array.isArray(entry.updates)) {
      flushFlatEntries();
      groups.push({ ...entry, updates: entry.updates.map(explainUpdate) });
    } else {
      flatEntries.push(entry);
    }
  });
  flushFlatEntries();
  return groups;
}

const EXPLAINED_UPDATES = normalizeUpdates(UPDATES)
  .slice()
  .reverse()
  .map((day) => ({ ...day, updates: [...day.updates].reverse() }));

export function filterIE1Updates(groups, canSeeIE1) {
  if (canSeeIE1) return groups;
  const mentionsIE1 = (u) => /\bIE1\b/i.test(`${u.title || ''} ${u.desc || ''} ${u.eli5 || ''} ${u.example || ''}`);
  return groups
    .map((day) => ({ ...day, updates: day.updates.filter((u) => !mentionsIE1(u)) }))
    .filter((day) => day.updates.length > 0);
}

function formatDate(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  const today = new Date(); today.setHours(0,0,0,0);
  const diff = Math.floor((today - d) / 86400000);
  const formatted = d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  if (diff === 0) return `Today — ${formatted}`;
  if (diff === 1) return `Yesterday — ${formatted}`;
  if (diff < 7) return `${diff} days ago — ${formatted}`;
  return formatted;
}

export default function Updates() {
  const navigate = useNavigate();
  const { isSecondFirmMode, ie1Aware } = useSecondFirm();
  const canSeeIE1 = isSecondFirmMode || ie1Aware;
  const explainedUpdates = React.useMemo(
    () => filterIE1Updates(EXPLAINED_UPDATES, canSeeIE1),
    [canSeeIE1],
  );
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [expanded, setExpanded] = useState({});
  const releaseNotes = React.useMemo(() => [...CHANGELOG].reverse(), []);
  const latestVersion = releaseNotes[0]?.version;

  const toggleDay = (date) => setExpanded(p => ({ ...p, [date]: !p[date] }));

  const allUpdates = explainedUpdates.map(day => ({
    ...day,
    updates: day.updates.filter(u => {
      const searchable = `${u.title} ${u.desc} ${u.eli5} ${u.example}`.toLowerCase();
      const matchSearch = !search || searchable.includes(search.toLowerCase());
      const matchFilter = filter === 'all' || u.type === filter;
      return matchSearch && matchFilter;
    })
  })).filter(day => day.updates.length > 0);

  const totalCount = explainedUpdates.reduce((s, d) => s + d.updates.length, 0);
  const featCount = explainedUpdates.flatMap(d => d.updates).filter(u => u.type === 'feat').length;
  const fixCount = explainedUpdates.flatMap(d => d.updates).filter(u => u.type === 'fix').length;

  return (
    <div className="min-h-screen bg-muted">
      {/* Header */}
      <div className="bg-card border-b border-stone-200 sticky top-0 z-50">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button onClick={() => navigate('/')} className="p-2 rounded-lg hover:bg-stone-100 transition-colors">
              <ArrowLeft size={18} className="text-stone-600 dark:text-stone-300" />
            </button>
            <div>
              <h1 className="font-display text-lg font-bold text-stone-900 dark:text-stone-100">Updates</h1>
              <p className="text-[11px] text-stone-500 dark:text-stone-400">{totalCount} changes · {featCount} features · {fixCount} fixes</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Package size={18} className="text-[hsl(var(--success))]" />
            <span className="text-xs font-bold text-[hsl(var(--success))]">{latestVersion || 'v2.5.0'}</span>
          </div>
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-4 py-4 space-y-4">
        {/* Search + Filter */}
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-500 dark:text-stone-400" size={14} />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search updates..."
              className="w-full pl-9 pr-3 py-2.5 bg-card border-2 border-stone-200 rounded-xl text-sm focus:outline-none focus:border-[hsl(var(--success)/0.3)] transition-colors" />
          </div>
          <div className="flex bg-card border-2 border-stone-200 rounded-xl overflow-hidden">
            {[{ id: 'all', label: 'All' }, { id: 'feat', label: 'New' }, { id: 'fix', label: 'Fixes' }].map(f => (
              <button key={f.id} onClick={() => setFilter(f.id)}
                className={`px-3 py-2 text-xs font-semibold transition-colors ${filter === f.id ? 'bg-[hsl(var(--success))] text-white' : 'text-stone-500 dark:text-stone-400 hover:bg-stone-50'}`}>
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {allUpdates.map(day => {
          const isOpen = expanded[day.date] !== false; // default open
          return (
            <div key={day.date} className="bg-card rounded-card shadow-card border border-stone-100 overflow-hidden">
              <button onClick={() => toggleDay(day.date)}
                className="w-full flex items-center justify-between px-4 py-3 hover:bg-stone-50 transition-colors">
                <div className="flex items-center gap-3">
                  <div className="w-2 h-2 rounded-full bg-[hsl(var(--success))]" />
                  <span className="text-sm font-bold text-stone-800 dark:text-stone-100">{formatDate(day.date)}</span>
                  <span className="text-[10px] px-2 py-0.5 bg-stone-100 rounded-full text-stone-500 dark:text-stone-400 font-semibold">{day.updates.length} updates</span>
                </div>
                {isOpen ? <ChevronUp size={16} className="text-stone-500 dark:text-stone-400" /> : <ChevronDown size={16} className="text-stone-500 dark:text-stone-400" />}
              </button>
              {isOpen && (
                <div className="border-t border-stone-100">
                  {day.updates.map((u, i) => {
                    const cfg = typeConfig[u.type] || typeConfig.feat;
                    return (
                      <div key={i} className="flex gap-3 px-4 py-3 border-b border-stone-50 last:border-0 hover:bg-stone-50/50 transition-colors">
                        <div className="flex flex-col items-center pt-1">
                          <div className={`w-1.5 h-1.5 rounded-full ${cfg.dot}`} />
                          {i < day.updates.length - 1 && <div className="w-px flex-1 bg-stone-200 mt-1" />}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${cfg.color} flex items-center gap-1`}>
                              <span aria-hidden="true">{cfg.emoji}</span> {cfg.label}
                            </span>
                            <span className="text-sm font-semibold text-stone-800 dark:text-stone-100">{u.title}</span>
                          </div>
                          <p className="text-xs text-stone-600 dark:text-stone-300 mt-2 leading-relaxed"><strong>ELI5:</strong> {u.eli5}</p>
                          <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 leading-relaxed"><strong>Example:</strong> {u.example}</p>
                          <span className="text-[10px] text-stone-300 mt-1 inline-block font-mono">{u.commit}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}

        {allUpdates.length === 0 && (
          <div className="text-center py-12">
            <Zap size={32} className="text-stone-300 mx-auto mb-2" />
            <p className="text-sm text-stone-500 dark:text-stone-400">No updates match your search</p>
          </div>
        )}

        <div className="space-y-3">
          {releaseNotes.map((entry) => {
            const isLatest = entry.version === latestVersion;
            return (
              <div key={entry.version} className={`rounded-card bg-white p-4 shadow-card ${isLatest ? 'border-2 border-[hsl(var(--success)/0.3)]' : 'border border-stone-100'}`}>
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${isLatest ? 'bg-[hsl(var(--success))] text-white' : 'bg-stone-100 text-stone-600 dark:text-stone-300'}`}>{entry.version}</span>
                  {isLatest && <span className="rounded-full bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] px-2 py-0.5 text-[10px] font-bold text-[#7A591D] dark:text-[#C89B4B]">LATEST</span>}
                  <span className="ml-auto text-xs text-stone-500 dark:text-stone-400">{entry.date}</span>
                </div>
                <div className="mb-3 text-sm font-bold text-stone-900 dark:text-stone-100">{entry.title}</div>
                <ul className="space-y-2.5">
                  {entry.changes.map((c, i) => (
                    <li key={i} className="flex gap-2.5">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#B58A3A]" aria-hidden="true" />
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold text-stone-800 dark:text-stone-100">{c.what}</div>
                        <div className="text-[12px] leading-5 text-stone-500 dark:text-stone-400">{c.eli5}</div>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
