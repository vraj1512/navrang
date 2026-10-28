import React, { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { fmtNumber } from '../lib/format';
import { filterTagEntries, tagTitle } from '../lib/tags';

const VISIBLE_LIMIT = 10;

/**
 * Search plus list for manual tags. Used by the desktop rail and the mobile
 * disclosure, so a shop with more than a screenful of tags can still find one.
 * The search matches both the readable label ("Follow up") and the stored slug
 * ("follow-up").
 */
export default function TagFilterPanel({
  entries = [],
  activeTag = '',
  onTag,
  idPrefix = 'directory-tags',
  limit = VISIBLE_LIMIT,
  className = '',
}) {
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState(false);

  const filtered = useMemo(() => filterTagEntries(entries, query), [entries, query]);
  const searching = Boolean(query.trim());

  const visible = useMemo(() => {
    const base = searching || expanded ? filtered : filtered.slice(0, limit);
    if (!activeTag || base.some((entry) => entry.tag === activeTag)) return base;
    const active = filtered.find((entry) => entry.tag === activeTag);
    return active ? [active, ...base] : base;
  }, [filtered, searching, expanded, limit, activeTag]);

  const hidden = filtered.length - visible.length;

  const choose = (tag) => {
    onTag(activeTag === tag ? '' : tag);
  };

  const onSearchKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      setQuery('');
      return;
    }
    if (event.key === 'Enter' && filtered.length === 1) {
      event.preventDefault();
      choose(filtered[0].tag);
    }
  };

  const listId = `${idPrefix}-list`;

  return (
    <div className={className}>
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7E6C5C]" aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onSearchKeyDown}
          placeholder="Find a tag"
          aria-label="Search manual tags"
          aria-controls={listId}
          autoComplete="off"
          className="h-8 w-full appearance-none rounded-lg border border-[#E0D4BF] bg-[#FFFDF8] pl-8 pr-8 [&::-webkit-search-cancel-button]:hidden text-[11px] text-[#1F1612] placeholder:text-[#7E6C5C] transition-colors focus:border-[#B58A3A] focus:outline-none focus:ring-2 focus:ring-[#B58A3A]/25"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Clear tag search"
            className="absolute right-1.5 top-1/2 grid h-5 w-5 -translate-y-1/2 place-items-center rounded-full text-[#7E6C5C] transition-colors hover:bg-[#F0E8D6] hover:text-[#1F1612]"
          >
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        )}
      </div>

      <p className="mt-1.5 px-1 text-[11px] text-[#7E6C5C]" aria-live="polite">
        {searching
          ? `${fmtNumber(filtered.length)} ${filtered.length === 1 ? 'tag matches' : 'tags match'}`
          : `${fmtNumber(entries.length)} ${entries.length === 1 ? 'tag' : 'tags'} in use`}
      </p>

      {visible.length === 0 ? (
        <div className="px-1 py-2">
          <p className="text-[11px] leading-4 text-[#7E6C5C]">
            {searching ? `No tag matches “${query.trim()}”.` : 'No manual tags yet. Tag one customer, or select rows and tag in bulk.'}
          </p>
          {searching && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="mt-1 text-[11px] font-semibold text-[#5C0E1B] underline decoration-[#DCC3C3] underline-offset-2 hover:decoration-[#5C0E1B]"
            >
              Clear search
            </button>
          )}
        </div>
      ) : (
        <div id={listId} className="mt-0.5 space-y-0.5">
          {visible.map(({ tag, count }) => {
            const active = activeTag === tag;
            return (
              <button
                key={tag}
                type="button"
                onClick={() => choose(tag)}
                aria-pressed={active}
                className={`flex w-full items-center gap-2 rounded-[8px] px-2 py-1.5 text-left text-[11px] transition-colors ${
                  active
                    ? 'bg-[#F4E9E9] font-semibold text-[#5C0E1B] ring-1 ring-[#DCC3C3]'
                    : 'text-[#5B4A3E] hover:bg-[#FBF8F1]'
                }`}
              >
                <span className="min-w-0 flex-1 truncate">{tagTitle(tag)}</span>
                <span className={`font-mono text-[11px] ${active ? 'text-[#5C0E1B]' : 'text-[#7E6C5C]'}`}>{fmtNumber(count)}</span>
              </button>
            );
          })}
        </div>
      )}

      {!searching && entries.length > limit && (
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          aria-expanded={expanded}
          className="mt-1 w-full rounded-lg px-2 py-1 text-left text-[11px] font-semibold text-[#7E6C5C] transition-colors hover:bg-[#FBF8F1] hover:text-[#5C0E1B]"
        >
          {expanded ? 'Show fewer tags' : `Show all ${fmtNumber(entries.length)} tags${hidden > 0 ? ` (+${fmtNumber(hidden)})` : ''}`}
        </button>
      )}
    </div>
  );
}