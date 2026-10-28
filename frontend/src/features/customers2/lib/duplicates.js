/**
 * Review suggestions are already a small server-built list. Search narrows that
 * list without pretending to rescan: every member field a staff member would
 * type is matched, case-insensitively.
 */
export function filterDuplicateGroups(groups = [], query = '') {
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) return groups;
  return groups.filter((group) => (group.members || []).some((member) => (
    [member.name, member.contact, member.father_name, member.city, member.village]
      .some((value) => String(value || '').toLowerCase().includes(needle))
  )));
}