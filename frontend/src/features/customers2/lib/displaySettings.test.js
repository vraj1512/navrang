import {
  COLUMN_KEYS,
  DEFAULT_COLUMNS,
  DISPLAY_STORAGE_KEY,
  clearDisplaySettings,
  defaultDisplaySettings,
  loadDisplaySettings,
  mergeDisplaySettings,
  normalizeDensity,
  parseStoredDisplaySettings,
  persistDisplaySettings,
  setDensity,
  toggleColumn,
} from './displaySettings';

function memoryStorage(seed = {}) {
  const store = { ...seed };
  return {
    store,
    getItem: (key) => (key in store ? store[key] : null),
    setItem: (key, value) => { store[key] = String(value); },
    removeItem: (key) => { delete store[key]; },
  };
}

test('defaults keep the columns the owner already relies on and hide group', () => {
  const settings = defaultDisplaySettings();
  expect(settings.density).toBe('comfortable');
  expect(settings.columns).toEqual({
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
  expect(DEFAULT_COLUMNS).toEqual(settings.columns);
});

test('defaults show the five core columns and leave address/group/spend/udhar off', () => {
  const { columns } = defaultDisplaySettings();
  expect(Object.keys(columns).filter((key) => columns[key]).sort())
    .toEqual(['household', 'lastBill', 'phone', 'source', 'tags'].sort());
  expect(COLUMN_KEYS).not.toContain('customer');
  expect(COLUMN_KEYS).not.toContain('name');
});

test('defaults are copied, so callers cannot mutate the shared default object', () => {
  const first = defaultDisplaySettings();
  first.columns.phone = false;
  expect(defaultDisplaySettings().columns.phone).toBe(true);
  expect(DEFAULT_COLUMNS.phone).toBe(true);
});

test('merge fills missing columns and drops unknown keys', () => {
  const merged = mergeDisplaySettings({ density: 'compact', columns: { phone: false, household: true, bogus: true } });
  expect(merged.density).toBe('compact');
  expect(merged.columns.phone).toBe(false);
  expect(merged.columns.household).toBe(true);
  expect(merged.columns.source).toBe(true);
  expect(merged.columns.tags).toBe(true);
  expect(Object.keys(merged.columns).sort()).toEqual([...COLUMN_KEYS].sort());
  expect(merged.columns).not.toHaveProperty('bogus');
});

test('legacy keys written by an older build are dropped, not carried forward', () => {
  const merged = mergeDisplaySettings({ columns: { city: true, phone: false } });
  expect(merged.columns).not.toHaveProperty('city');
  expect(merged.columns.phone).toBe(false);
  expect(merged.columns.source).toBe(true);
});

test('non-boolean column values fall back per column instead of leaking through', () => {
  const merged = mergeDisplaySettings({ columns: { phone: 'no', household: 0, spend: null, address: true } });
  expect(merged.columns.phone).toBe(true);
  expect(merged.columns.household).toBe(true);
  expect(merged.columns.spend).toBe(false);
  expect(merged.columns.address).toBe(true);
});

test('garbage input always yields valid settings', () => {
  [null, undefined, 'compact', 42, [], [{ density: 'compact' }]].forEach((input) => {
    expect(mergeDisplaySettings(input)).toEqual(defaultDisplaySettings());
  });
});

test('density normalization only accepts the two known modes', () => {
  expect(normalizeDensity('compact')).toBe('compact');
  expect(normalizeDensity('comfortable')).toBe('comfortable');
  expect(normalizeDensity('dense')).toBe('comfortable');
  expect(normalizeDensity(undefined)).toBe('comfortable');
  expect(mergeDisplaySettings({ density: 'DENSE' }).density).toBe('comfortable');
});

test('setDensity ignores invalid density and keeps columns', () => {
  const base = mergeDisplaySettings({ columns: { group: true, udhar: true } });
  expect(setDensity(base, 'compact').density).toBe('compact');
  expect(setDensity(base, 'compact').columns.group).toBe(true);
  expect(setDensity(base, 'compact').columns.udhar).toBe(true);
  expect(setDensity(base, 'nonsense').density).toBe('comfortable');
  expect(base.density).toBe('comfortable');
});

test('toggleColumn flips one column and leaves the rest untouched', () => {
  const base = defaultDisplaySettings();
  const next = toggleColumn(base, 'phone');
  expect(next.columns.phone).toBe(false);
  expect(next.columns.source).toBe(true);
  expect(base.columns.phone).toBe(true);
  expect(toggleColumn(next, 'phone').columns.phone).toBe(true);
});

test('toggleColumn ignores unknown keys', () => {
  const base = defaultDisplaySettings();
  expect(toggleColumn(base, 'nope')).toEqual(base);
});

test('parseStoredDisplaySettings survives empty and corrupt values', () => {
  expect(parseStoredDisplaySettings('')).toEqual(defaultDisplaySettings());
  expect(parseStoredDisplaySettings('   ')).toEqual(defaultDisplaySettings());
  expect(parseStoredDisplaySettings('{oops')).toEqual(defaultDisplaySettings());
  expect(parseStoredDisplaySettings('null')).toEqual(defaultDisplaySettings());
  expect(parseStoredDisplaySettings(undefined)).toEqual(defaultDisplaySettings());
  expect(parseStoredDisplaySettings(JSON.stringify({ density: 'compact' }))).toEqual({
    density: 'compact',
    columns: { ...DEFAULT_COLUMNS },
  });
});

test('load falls back to defaults when nothing is stored', () => {
  const storage = memoryStorage();
  expect(loadDisplaySettings(storage)).toEqual(defaultDisplaySettings());
});

test('persist writes the canonical shape under the documented key, load round-trips it', () => {
  const storage = memoryStorage();
  const settings = mergeDisplaySettings({ density: 'compact', columns: { group: true, spend: true } });
  expect(persistDisplaySettings(settings, storage)).toBe(true);
  expect(JSON.parse(storage.store[DISPLAY_STORAGE_KEY])).toEqual(settings);
  expect(loadDisplaySettings(storage)).toEqual(settings);
});

test('every toggleable column survives a persist/load round trip', () => {
  COLUMN_KEYS.forEach((key) => {
    const storage = memoryStorage();
    const settings = toggleColumn(defaultDisplaySettings(), key);
    persistDisplaySettings(settings, storage);
    expect(loadDisplaySettings(storage).columns[key]).toBe(settings.columns[key]);
  });
});

test('persist sanitizes before writing, so a partial object never corrupts the key', () => {
  const storage = memoryStorage();
  persistDisplaySettings({ columns: { phone: false } }, storage);
  const written = JSON.parse(storage.store[DISPLAY_STORAGE_KEY]);
  expect(written.columns).toEqual({ ...DEFAULT_COLUMNS, phone: false });
  expect(written.density).toBe('comfortable');
});

test('throwing storage never breaks the hook', () => {
  const broken = {
    getItem: () => { throw new Error('blocked'); },
    setItem: () => { throw new Error('blocked'); },
    removeItem: () => { throw new Error('blocked'); },
  };
  expect(loadDisplaySettings(broken)).toEqual(defaultDisplaySettings());
  expect(persistDisplaySettings(defaultDisplaySettings(), broken)).toBe(false);
  expect(clearDisplaySettings(broken)).toBe(false);
});

test('clear removes the stored key', () => {
  const storage = memoryStorage({ [DISPLAY_STORAGE_KEY]: '{"density":"compact"}' });
  expect(clearDisplaySettings(storage)).toBe(true);
  expect(storage.store).not.toHaveProperty(DISPLAY_STORAGE_KEY);
});
