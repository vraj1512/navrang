export const SOURCE_TAGS = {
  'old-erp': {
    label: 'Omunim',
    title: 'From the old Omunim shop software',
    className: 'border-[#D9BC79] bg-[#FBF3E2] text-[#7A5A12]',
  },
  'new-erp': {
    label: 'Navrang',
    title: 'Created in the Navrang ERP',
    className: 'border-[#DCCFC0] bg-white text-[#5C4A3F]',
  },
  merged: {
    label: 'Merged',
    title: 'A reviewed duplicate was folded into this profile',
    className: 'border-[#DCC3C3] bg-[#F8EEEE] text-[#5C0E1B]',
  },
};

export const MANUAL_TAG_CLASS = 'border-[#E7DCC6] bg-[#FBF8F1] text-[#5C4A3F]';
export const SUGGESTED_TAGS = ['vip', 'wholesale', 'bridal', 'nri', 'follow-up', 'old-customer', 'no-whatsapp'];
export const RESERVED_TAGS = new Set(['old-erp', 'new-erp', 'merged', 'duplicate']);

export function tagLabel(tag) {
  return String(tag || '').replace(/-/g, ' ');
}

export function tagTitle(tag) {
  const label = tagLabel(tag);
  return label ? label.charAt(0).toUpperCase() + label.slice(1) : label;
}

/**
 * Tag search used by the directory rail. Matches the readable label and the raw
 * slug, ranks exact and prefix matches first, and keeps count order inside a
 * rank so the most used tags stay at the top.
 */
export function filterTagEntries(entries = [], query = '') {
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) return entries;
  const ranked = [];
  entries.forEach((entry, index) => {
    const label = tagLabel(entry.tag);
    const slug = String(entry.tag || '').toLowerCase();
    if (!label.includes(needle) && !slug.includes(needle)) return;
    const rank = label === needle || slug === needle ? 0 : label.startsWith(needle) || slug.startsWith(needle) ? 1 : 2;
    ranked.push({ entry, rank, index });
  });
  ranked.sort((a, b) => a.rank - b.rank || a.index - b.index);
  return ranked.map((item) => item.entry);
}

export function normalizeTagInput(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export function validateTag(value) {
  const tag = normalizeTagInput(value);
  if (!tag) return { ok: false, error: 'Enter a tag' };
  if (RESERVED_TAGS.has(tag)) return { ok: false, error: 'That tag is reserved for sources' };
  if (!/^[a-z0-9][a-z0-9-]{1,23}$/.test(tag)) {
    return { ok: false, error: 'Use 2-24 lowercase letters, digits or hyphens' };
  }
  return { ok: true, tag };
}
