/**
 * Upcoming festivals: AiSensy style template suggestions for the next few
 * festivals on the panchang.
 *
 * Every row already carries a finished Gujarati and English WhatsApp body, so
 * the shop never starts a festive message from a blank page. Copy a body, or
 * hand it to the template studio with Use in Templates.
 *
 * The panel is read only. It sends nothing and stores nothing. Choosing a
 * template only opens a prefilled draft in the studio for review.
 *
 * Design tokens: app/DESIGN.md (cream field, gold accent, wine primary).
 */
import React, { useMemo, useState } from 'react';
import {
  CalendarDays, ChevronDown, Copy, Sparkles, Wand2,
} from 'lucide-react';
import { toast } from 'sonner';
import { FESTIVALS } from '../data/festivalTemplates';

const T = {
  bg: '#F7F4EF', surface: '#FFFFFF', sunk: '#F1ECE3',
  ink: '#1F1612', soft: '#5C4A3F', mute: '#806C5D',
  gold: '#B58A3A', goldSoft: '#E9D9B4',
  line: '#ECE5DA', paid: '#1F6A3F', owed: '#8A1414',
  warnBg: '#F6EDDD', warnFg: '#7A5A18',
  goodBg: '#E4EFE8', badBg: '#F6E4E4',
  cream: '#FFF7E8',
};

const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const CATEGORY_STYLE = {
  MARKETING: { bg: T.warnBg, fg: T.warnFg },
  UTILITY: { bg: T.goodBg, fg: T.paid },
};

const LANGUAGE_LABEL = { gu: 'Gujarati', en: 'English' };

const SHOWN = 6;

/** ISO date to "31 Oct 2026" without touching the locale. */
function formatDate(iso) {
  const [y, m, d] = String(iso).split('-').map(Number);
  if (!y || !m || !d) return iso;
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** Today as YYYY-MM-DD in local time, so the comparison is stable. */
function todayKey() {
  const now = new Date();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${m}-${d}`;
}

export default function WhatsAppFestivals() {
  const [expanded, setExpanded] = useState(null);

  // ISO dates sort correctly as plain strings, so this stays dependency free.
  const upcoming = useMemo(() => {
    const today = todayKey();
    return FESTIVALS
      .filter((f) => f.date >= today)
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  }, []);

  const visible = upcoming.slice(0, SHOWN);

  const copyBody = async (body) => {
    try {
      await navigator.clipboard.writeText(body);
      toast.success('Copied to clipboard');
    } catch {
      toast.error('Could not copy. Select the text and copy it by hand.');
    }
  };

  const useInTemplates = (festival, template) => {
    const label = `${festival.name_en} ${LANGUAGE_LABEL[template.language] || template.language}`;
    window.dispatchEvent(new CustomEvent('nj:template-prefill', {
      detail: {
        label,
        language: template.language,
        body: template.body,
        category: festival.category,
      },
    }));
    toast.success('Opening the template studio');
  };

  return (
    <section className="mt-4 overflow-hidden rounded-card"
             style={{ backgroundColor: T.surface, border: `1px solid ${T.line}` }}>
      <div className="flex flex-wrap items-center gap-2 px-5 py-3" style={{ borderBottom: `1px solid ${T.line}` }}>
        <Sparkles size={14} style={{ color: T.gold }} />
        <h2 className="text-sm font-bold" style={{ color: T.ink }}>Upcoming festivals</h2>
        <span className="text-[11px] tabular-nums" style={{ color: T.mute }}>{upcoming.length}</span>
        <span className="ml-auto text-[10px] tabular-nums" style={{ color: T.mute }}>
          Showing {visible.length} of {upcoming.length}
        </span>
      </div>

      <div className="px-5 py-2" style={{ backgroundColor: T.bg }}>
        <p className="text-[10px]" style={{ color: T.soft }}>
          Two ready bodies sit under every festival, one Gujarati and one English. Copy either, or
          open it in the template studio and edit before sending.
        </p>
      </div>

      {visible.length === 0 ? (
        <p className="px-5 py-6 text-center text-[11px]" style={{ color: T.mute }}>
          No festivals left in the recommended window. Add new dates to the calendar file when the
          panchang is published.
        </p>
      ) : (
        <ul className="divide-y" style={{ borderColor: T.line }}>
          {visible.map((festival) => {
            const isOpen = expanded === festival.id;
            const chip = CATEGORY_STYLE[festival.category] || { bg: T.sunk, fg: T.mute };
            return (
              <li key={festival.id}>
                <button
                  type="button"
                  onClick={() => setExpanded(isOpen ? null : festival.id)}
                  className="flex w-full flex-wrap items-center gap-2 px-5 py-3 text-left"
                >
                  <span className="flex flex-col items-center rounded-lg px-2 py-1"
                        style={{ backgroundColor: T.sunk }}>
                    <span className="text-[15px] font-bold leading-none tabular-nums" style={{ color: T.ink }}>
                      {formatDate(festival.date)}
                    </span>
                  </span>
                  <span className="flex flex-col">
                    <span className="text-[13px] font-bold" style={{ color: T.ink }}>{festival.name_en}</span>
                    <span className="text-[11px]" style={{ color: T.soft }}>{festival.name_gu}</span>
                  </span>
                  <span className="rounded-full px-2 py-0.5 text-[9px] font-bold"
                        style={{ backgroundColor: chip.bg, color: chip.fg }}>
                    {festival.category}
                  </span>
                  <ChevronDown
                    size={13}
                    className="ml-auto"
                    style={{
                      color: T.mute,
                      transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                      transition: `transform 300ms ${EASE}`,
                    }}
                  />
                </button>

                {isOpen && (
                  <div className="space-y-2 px-5 pb-4" style={{ backgroundColor: T.bg }}>
                    {(festival.templates || []).map((template) => (
                      <div
                        key={`${festival.id}-${template.language}`}
                        className="rounded-xl p-3"
                        style={{ backgroundColor: T.surface, border: `1px solid ${T.line}` }}
                      >
                        <div className="mb-1.5 flex flex-wrap items-center gap-2">
                          <span className="rounded px-1.5 py-0.5 text-[9px] font-bold"
                                style={{ backgroundColor: T.sunk, color: T.soft }}>
                            {LANGUAGE_LABEL[template.language] || template.language}
                          </span>
                          <span className="font-mono text-[10px]" style={{ color: T.mute }}>{template.name}</span>
                        </div>
                        <p className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-lg p-2.5 text-[11px] leading-snug"
                           style={{ backgroundColor: T.bg, color: T.soft }}>
                          {template.body}
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => copyBody(template.body)}
                            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold"
                            style={{ backgroundColor: T.sunk, color: T.soft }}
                          >
                            <Copy size={11} />
                            Copy
                          </button>
                          <button
                            type="button"
                            onClick={() => useInTemplates(festival, template)}
                            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold"
                            style={{ backgroundColor: T.ink, color: T.cream }}
                          >
                            <Wand2 size={11} />
                            Use in Templates
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <p className="flex items-center gap-1.5 border-t px-5 py-2.5 text-[10px]"
         style={{ borderColor: T.line, color: T.mute }}>
        <CalendarDays size={10} />
        Dates per public panchang. Confirm before sending.
      </p>
    </section>
  );
}
