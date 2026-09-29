// BIS hallmarking charge per physical piece (revised government rate, 2026).
export const HALLMARK_RATE_PER_PIECE = 75;

export const ADDON_TYPES = [
  { type: 'Diamond', hasWeight: true, hasQty: true, defaultRate: 0, color: 'bg-blue-50 text-blue-600' },
  { type: 'Swarovski', hasWeight: true, hasQty: true, defaultRate: 0, color: 'bg-violet-50 text-violet-600' },
  { type: 'Poto', hasWeight: true, hasQty: true, defaultRate: 0, color: 'bg-cyan-50 text-cyan-600' },
  { type: 'Moti', hasWeight: true, hasQty: true, defaultRate: 0, color: 'bg-pink-50 text-pink-600' },
  { type: 'Stone', hasWeight: true, hasQty: true, defaultRate: 0, color: 'bg-sky-50 text-sky-700' },
  { type: 'Rhodium', hasWeight: false, hasQty: false, defaultRate: 0, color: 'bg-emerald-50 text-emerald-600' },
  { type: 'Dull Polish', hasWeight: false, hasQty: false, defaultRate: 0, color: 'bg-stone-100 text-stone-700' },
  { type: 'Oxodized', hasWeight: false, hasQty: false, defaultRate: 0, color: 'bg-stone-100 text-stone-700' },
  { type: 'Oxodized + Dull Polish', hasWeight: false, hasQty: false, defaultRate: 0, color: 'bg-zinc-100 text-zinc-700' },
  { type: 'Color Painting', hasWeight: false, hasQty: false, defaultRate: 0, color: 'bg-rose-50 text-rose-600' },
  { type: 'Kundan', hasWeight: true, hasQty: true, defaultRate: 0, color: 'bg-purple-50 text-purple-600' },
  { type: 'Copper Core Pipe', hasWeight: true, hasQty: true, defaultRate: 0, color: 'bg-orange-50 text-orange-700' },
  { type: 'Hallmark', hasWeight: false, hasQty: true, defaultRate: 75, color: 'bg-orange-50 text-orange-600' },
  { type: 'Special Labour', hasWeight: false, hasQty: false, defaultRate: 0, color: 'bg-amber-50 text-amber-700' },
  { type: 'Other', hasWeight: true, hasQty: true, defaultRate: 0, color: 'bg-gray-50 text-gray-600' },
];

export const EMPTY_ADDON = { addon_type: '', label: '', quantity: 1, weight: 0, rate: 0, amount: 0 };

export const COMMON_ADDONS = ['Diamond', 'Kundan', 'Rhodium', 'Copper Core Pipe', 'Dull Polish', 'Oxodized', 'Hallmark'];
export const MORE_ADDON_TYPES = ADDON_TYPES.filter(({ type }) => (
  !COMMON_ADDONS.includes(type) || type === 'Dull Polish'
));

export const ADDON_ALIASES = {
  Swaroski: 'Swarovski',
  Oxidise: 'Oxodized',
  'Oxidise + Dull Polish': 'Oxodized + Dull Polish',
  Hallmakr: 'Hallmark',
  'Copper Core': 'Copper Core Pipe',
  'Copper Core Pipe': 'Copper Core Pipe',
};

export function canonicalAddonType(type) {
  return ADDON_ALIASES[String(type || '').trim()] || String(type || '').trim() || 'Other';
}

export function makeAddon(type, pieceCount = 1) {
  const canonicalType = canonicalAddonType(type);
  const c = ADDON_TYPES.find((t) => t.type === canonicalType) || ADDON_TYPES[ADDON_TYPES.length - 1];
  const quantity = canonicalType === 'Hallmark' ? Math.max(1, Number.parseInt(pieceCount, 10) || 1) : 1;
  return {
    ...EMPTY_ADDON,
    addon_type: canonicalType,
    label: canonicalType,
    quantity,
    rate: c.defaultRate || 0,
    amount: c.hasQty ? (c.defaultRate || 0) * quantity : (c.defaultRate || 0),
  };
}

export function recalcAddon(addon, field, value) {
  const updated = { ...addon, [field]: value, addon_type: canonicalAddonType(addon.addon_type) };
  if (updated.addon_type === 'Hallmark') {
    const quantity = Math.max(1, Number.parseInt(updated.quantity, 10) || 1);
    return { ...updated, quantity, rate: HALLMARK_RATE_PER_PIECE, amount: quantity * HALLMARK_RATE_PER_PIECE };
  }
  const c = ADDON_TYPES.find((t) => t.type === updated.addon_type);
  if (field !== 'amount' && c && parseFloat(updated.rate) > 0) {
    if (c.hasQty) updated.amount = (parseInt(updated.quantity, 10) || 1) * (parseFloat(updated.rate) || 0);
  }
  return updated;
}

export function addonsTotal(addons = []) {
  return (addons || []).reduce((sum, a) => sum + (parseFloat(a.amount) || 0), 0);
}

export function rollUpAddonCharges(addons = []) {
  let diamond = 0;
  let rhodium = 0;
  let hallmark = 0;
  let other = 0;
  const otherParts = [];
  (addons || []).forEach((a) => {
    const amt = parseFloat(a.amount) || 0;
    if (amt <= 0) return;
    const t = a.addon_type;
    if (t === 'Diamond') {
      diamond += amt;
    } else if (t === 'Rhodium') {
      rhodium += amt;
    } else if (t === 'Hallmark') {
      hallmark += amt;
    } else {
      other += amt;
      otherParts.push(`${a.label || t}:${amt}`);
    }
  });
  return {
    diamond_charges: diamond,
    rhodium_charges: rhodium,
    hallmark_charges: hallmark,
    other_charges: other,
    other_charges_desc: otherParts.join(', ') || null,
  };
}
