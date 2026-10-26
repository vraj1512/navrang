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

export const SOURCE_OPTIONS = [
  { value: 'all', label: 'All sources' },
  { value: 'old', label: 'Omunim' },
  { value: 'new', label: 'Navrang' },
];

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
