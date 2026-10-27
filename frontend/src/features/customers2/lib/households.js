/**
 * Household grouping for the printable roster.
 *
 * Mirrors the conservative rules in backend/app/services/customer_families.py:
 * a wrong link silences a real customer (one WhatsApp message per family), so
 * only strong evidence groups people automatically and the rest is left for a
 * human to confirm on paper. Nothing here writes to the database.
 */

const HONORIFICS = new Set(['mr', 'mrs', 'ms', 'shri', 'smt', 'dr', 'bhai', 'ben']);
const ADDRESS_NOISE = new Set([
  'road', 'street', 'society', 'nagar', 'park', 'apartment', 'flat', 'block',
  'wing', 'near', 'behind', 'opp', 'opposite', 'house', 'home', 'ta', 'taluka',
  'dist', 'district', 'gujarat', 'india',
]);
// Munim stores the relation as a prefix: S/o, W/o, D/o, H/o.
const RELATION = /^\s*([SWDH])\s*\/\s*o\b\.?\s*/i;
const RELATION_CODE = { S: 'S/o', W: 'W/o', D: 'D/o', H: 'H/o' };

export function normalizePhone(value) {
  let digits = String(value || '').replace(/\D/g, '');
  if (digits.length > 10 && digits.startsWith('91')) digits = digits.slice(-10);
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return digits.length === 10 && '6789'.includes(digits[0]) ? digits : '';
}

export function nameTokens(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z ]/g, ' ')
    .split(/\s+/)
    .filter((word) => word && !HONORIFICS.has(word));
}

/** Hiteshbhai == Hiteshkumar, so a spouse name still matches the other spelling. */
function givenName(token) {
  for (const suffix of ['bhaiya', 'bhai', 'ben', 'kumar']) {
    if (token.endsWith(suffix) && token.length - suffix.length >= 3) {
      return token.slice(0, -suffix.length);
    }
  }
  return token;
}

/**
 * First given name + last name, middle names dropped. Exact match only: this
 * feeds a suggestion sheet, so a near-miss is better left ungrouped.
 */
export function nameKey(value) {
  const tokens = nameTokens(value);
  if (!tokens.length) return '';
  const first = givenName(tokens[0]);
  const last = tokens.length > 1 ? tokens[tokens.length - 1] : '';
  return last ? `${first} ${last}` : first;
}

export function parseRelation(fatherName) {
  const text = String(fatherName || '').trim();
  const match = text.match(RELATION);
  if (!match) return { code: '', name: nameTokens(text).join(' ') };
  return {
    code: RELATION_CODE[match[1].toUpperCase()],
    name: nameTokens(text.slice(match[0].length)).join(' '),
  };
}

function surnameOf(item) {
  const tokens = nameTokens(item?.name);
  return tokens.length > 1 ? tokens[tokens.length - 1] : '';
}

function fatherKey(item) {
  const surname = surnameOf(item);
  const father = parseRelation(item?.father_name).name;
  return surname && father ? `${surname}|${father}` : '';
}

function addressKey(item) {
  const surname = surnameOf(item);
  const address = nameTokens(item?.address)
    .filter((word) => !ADDRESS_NOISE.has(word) && !/^\d+$/.test(word))
    .join(' ');
  const city = nameTokens(String(item?.city || item?.village || '').split(',')[0]).join(' ');
  return surname && address ? `${surname}|${address}|${city}` : '';
}

const byName = (a, b) => String(a?.name || '').localeCompare(String(b?.name || ''));

function bucket(items, keyFn, { min = 2, max = 6 } = {}) {
  const map = new Map();
  for (const item of items) {
    const key = keyFn(item);
    if (!key) continue;
    const list = map.get(key);
    if (list) list.push(item);
    else map.set(key, [item]);
  }
  return Array.from(map.values()).filter((list) => list.length >= min && list.length <= max);
}

/**
 * @returns {{groups: Array<{code:string, reason:string, members:Array}>,
 *            stats: {total:number, people:number, groups:number, singletons:number}}}
 */
export function groupHouseholds(items, { maxSize = 6 } = {}) {
  const list = (items || []).filter(Boolean);
  const keyOf = (item) => item.id || item._id || item.name;
  const taken = new Set();
  const groups = [];

  const claim = (members, reason) => {
    members.forEach((member) => taken.add(keyOf(member)));
    const code = `${reason === 'linked' ? 'L' : reason === 'single' ? 'P' : 'G'}-${groups.length + 1}`;
    groups.push({ code, reason, members: [...members].sort(byName) });
  };

  // 1. Already one household. No size cap: a real family can be large.
  bucket(list, (item) => item.family_id, { max: Infinity }).forEach((members) => claim(members, 'linked'));

  const remaining = () => list.filter((item) => !taken.has(keyOf(item)));

  // 2. Shared phone number. Same cap as the backend, so a shop's switchboard
  //    number cannot pull unrelated customers into one household.
  bucket(remaining(), (item) => normalizePhone(item.contact), { max: maxSize })
    .forEach((members) => claim(members, 'phone'));

  // 3. Husband/wife: "W/o Ramesh Patel" points at a customer named Ramesh Patel.
  //    Only when exactly one unclaimed person matches, so a common name is
  //    never guessed.
  const indexByName = new Map();
  for (const item of remaining()) {
    const key = nameKey(item.name);
    if (!key) continue;
    const list_ = indexByName.get(key);
    if (list_) list_.push(item);
    else indexByName.set(key, [item]);
  }
  for (const item of remaining()) {
    const relation = parseRelation(item.father_name);
    if (relation.code !== 'W/o' && relation.code !== 'H/o') continue;
    const candidates = (indexByName.get(nameKey(relation.name)) || [])
      .filter((candidate) => !taken.has(keyOf(candidate)) && keyOf(candidate) !== keyOf(item));
    if (candidates.length === 1) claim([item, candidates[0]], 'spouse');
  }

  // 4. Same surname and same father: siblings, or a father and his sons.
  bucket(remaining(), fatherKey, { max: maxSize }).forEach((members) => claim(members, 'father'));

  // 5. Same surname and same address: weakest signal, still worth confirming.
  bucket(remaining(), addressKey, { max: maxSize }).forEach((members) => claim(members, 'address'));

  // 6. Everyone else prints as an individual.
  remaining().sort(byName).forEach((item) => claim([item], 'single'));

  const singletons = groups.filter((group) => group.reason === 'single').length;
  return {
    groups,
    stats: {
      total: list.length,
      people: list.length - singletons,
      groups: groups.length - singletons,
      singletons,
    },
  };
}

export const REASON_LABEL = {
  linked: 'Already linked household',
  phone: 'Same phone number',
  spouse: 'Husband / wife',
  father: 'Same father',
  address: 'Same surname and address',
  single: 'Individual',
};