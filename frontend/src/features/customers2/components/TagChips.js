import React from 'react';
import { MANUAL_TAG_CLASS, SOURCE_TAGS, tagLabel, tagTitle } from '../lib/tags';

export default function TagChips({ autoTags = [], tags = [], max = 3, onTagClick, size = 'sm', nowrap = false }) {
  const base = size === 'xs'
    ? 'px-1.5 py-0.5 text-[11px]'
    : 'px-2 py-0.5 text-[11px]';
  const all = [
    ...autoTags.filter((tag) => SOURCE_TAGS[tag]).map((tag) => ({ tag, source: true })),
    ...tags.map((tag) => ({ tag, source: false })),
  ];
  const shown = all.slice(0, max);
  const hidden = all.length - shown.length;

  return (
    <div className={`flex items-center gap-1 ${nowrap ? 'flex-nowrap' : 'flex-wrap'}`}>
      {shown.map(({ tag, source }) => {
        const meta = source ? SOURCE_TAGS[tag] : null;
        const className = `inline-flex items-center whitespace-nowrap rounded-full border font-semibold uppercase tracking-[0.06em] ${base} ${
          source ? meta.className : MANUAL_TAG_CLASS
        }`;
        const label = source ? meta.label : tagLabel(tag);
        if (!source && onTagClick) {
          return (
            <button
              key={tag}
              type="button"
              title={tagTitle(tag)}
              onClick={(event) => { event.stopPropagation(); onTagClick(tag); }}
              className={`${className} cursor-pointer transition-colors hover:border-[#B58A3A]`}
            >
              {label}
            </button>
          );
        }
        return <span key={tag} title={source ? meta.title : tagTitle(tag)} className={className}>{label}</span>;
      })}
      {hidden > 0 && (
        <span
          title={all.slice(max).map(({ tag, source }) => (source ? SOURCE_TAGS[tag].label : tagTitle(tag))).join(', ')}
          className={`inline-flex items-center rounded-full border border-[#E7DCC6] bg-white font-semibold text-[#7E6C5C] ${base}`}
        >
          +{hidden}
        </span>
      )}
    </div>
  );
}
