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