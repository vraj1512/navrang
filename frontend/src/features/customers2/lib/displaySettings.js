// Pure helpers for the customer directory display preferences.
// Kept free of React so the merge/persist rules can be unit tested directly.
//
// Stored shape (localStorage key `navrang.directory.display`):
//   { density: 'comfortable' | 'compact',
//     columns: { source, phone, household, address, group, spend, udhar, lastBill, tags } }
//
// Anything unknown, corrupt or missing falls back to the defaults. A partial
// stored object (for example one written by an older build that only knew
// about three columns) is merged over the defaults rather than discarded.
//
// The customer name column is always rendered by the table and is deliberately
// not part of this shape, so there is no way for stored data to hide it.

export const DISPLAY_STORAGE_KEY = 'navrang.directory.display';

export const DENSITY_COMFORTABLE = 'comfortable';
export const DENSITY_COMPACT = 'compact';
export const DENSITIES = [DENSITY_COMFORTABLE, DENSITY_COMPACT];

// Order here is the order the settings panel renders the checkboxes in.
export const COLUMN_KEYS = [
  'source',
  'phone',
  'household',
  'address',
  'group',
  'spend',
  'udhar',
  'lastBill',
  'tags',
];

export const COLUMN_LABELS = {
  source: 'Source',
  phone: 'Phone',
  household: 'Household',
  address: 'Address',
  group: 'Group',
  spend: 'Total spend',
  udhar: 'Udhar',
  lastBill: 'Last bill',
  tags: 'Tags',
};

export const DEFAULT_COLUMNS = Object.freeze({
  source: true,
  phone: true,
  household: true,
  address: false,
  group: false,
  spend: false,
  udhar: false,
  lastBill: true,
  tags: true,
});

export const DEFAULT_DISPLAY_SETTINGS = Object.freeze({
  density: DENSITY_COMFORTABLE,
  columns: DEFAULT_COLUMNS,
});

export function isDensity(value) {
  return DENSITIES.includes(value);
}

export function normalizeDensity(value) {
  return isDensity(value) ? value : DENSITY_COMFORTABLE;
}

export function defaultDisplaySettings() {
  return { density: DEFAULT_DISPLAY_SETTINGS.density, columns: { ...DEFAULT_COLUMNS } };
}

function coerceColumns(raw) {
  const columns = {};
  COLUMN_KEYS.forEach((key) => {
    const value = raw && typeof raw === 'object' ? raw[key] : undefined;
    columns[key] = typeof value === 'boolean' ? value : DEFAULT_COLUMNS[key];
  });
  return columns;
}

// Accepts anything (parsed JSON, null, an array, a string) and always returns a
// complete, valid settings object. Never throws.
export function mergeDisplaySettings(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return defaultDisplaySettings();
  }
  return {
    density: normalizeDensity(raw.density),
    columns: coerceColumns(raw.columns),
  };
}

export function setDensity(settings, density) {
  return mergeDisplaySettings({ ...(settings || {}), density });
}

export function toggleColumn(settings, key) {
  const current = mergeDisplaySettings(settings);
  if (!COLUMN_KEYS.includes(key)) return current;
  return {
    density: current.density,
    columns: { ...current.columns, [key]: !current.columns[key] },
  };
}

function resolveStorage(storage) {
  if (storage) return storage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch (error) {
    // Private mode / blocked storage: fall through to the defaults.
  }
  return null;
}

export function parseStoredDisplaySettings(value) {
  if (typeof value !== 'string' || !value.trim()) return defaultDisplaySettings();
  try {
    return mergeDisplaySettings(JSON.parse(value));
  } catch (error) {
    return defaultDisplaySettings();
  }
}

export function loadDisplaySettings(storage) {
  const target = resolveStorage(storage);
  if (!target) return defaultDisplaySettings();
  try {
    return parseStoredDisplaySettings(target.getItem(DISPLAY_STORAGE_KEY));
  } catch (error) {
    return defaultDisplaySettings();
  }
}

// Returns true when the write landed. Callers use the result only for
// diagnostics; a failed write must never break the directory.
export function persistDisplaySettings(settings, storage) {
  const target = resolveStorage(storage);
  const next = mergeDisplaySettings(settings);
  if (!target) return false;
  try {
    target.setItem(DISPLAY_STORAGE_KEY, JSON.stringify(next));
    return true;
  } catch (error) {
    return false;
  }
}

export function clearDisplaySettings(storage) {
  const target = resolveStorage(storage);
  if (!target) return false;
  try {
    target.removeItem(DISPLAY_STORAGE_KEY);
    return true;
  } catch (error) {
    return false;
  }
}
