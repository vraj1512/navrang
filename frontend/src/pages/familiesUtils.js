/** Label and search helpers for the Families page. */

export function familyGroupLabel(family) {
  if (family?.group_mixed) return 'Mixed group';
  const parts = [family?.religion, family?.caste]
    .map((value) => String(value || '').trim())
    .filter(Boolean);
  return parts.join(' · ');
}

export function familyMatches(family, query) {
  const terms = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const haystack = [
    family?.name,
    family?.religion,
    family?.caste,
    ...(family?.members || []).flatMap((member) => [
      member?.name,
      member?.contact,
      member?.father_name,
      member?.city,
      member?.village,
      member?.religion,
      member?.caste,
    ]),
  ].map((value) => String(value || '').toLowerCase()).join(' ');
  return terms.every((term) => haystack.includes(term));
}

export function filterFamilies(families, query) {
  const list = families || [];
  if (!String(query || '').trim()) return list;
  return list.filter((family) => familyMatches(family, query));
}
export const FAMILY_STATUS_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'no_address', label: 'No address' },
  { key: 'no_group', label: 'Group not set' },
  { key: 'mixed', label: 'Mixed group' },
];

export function familyHasAddress(family) {
  if (typeof family?.has_address === 'boolean') return family.has_address;
  // Same rule as the API: a village or city alone cannot be mailed to.
  return (family?.members || []).some((member) => {
    const street = String(member?.address || '').trim();
    return Boolean(street) && street.toUpperCase() !== 'NA';
  });
}

export function familyMatchesStatus(family, status) {
  if (status === 'no_address') return !familyHasAddress(family);
  if (status === 'no_group') {
    return !family?.group_mixed && !family?.religion && !family?.caste;
  }
  if (status === 'mixed') return Boolean(family?.group_mixed);
  return true;
}

export function familyStatusCounts(families = []) {
  const counts = { all: families.length, no_address: 0, no_group: 0, mixed: 0 };
  families.forEach((family) => {
    FAMILY_STATUS_FILTERS.slice(1).forEach(({ key }) => {
      if (familyMatchesStatus(family, key)) counts[key] += 1;
    });
  });
  return counts;
}
