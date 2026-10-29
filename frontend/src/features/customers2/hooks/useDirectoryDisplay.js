import { useCallback, useEffect, useRef, useState } from 'react';
import {
  defaultDisplaySettings,
  loadDisplaySettings,
  persistDisplaySettings,
  setDensity as applyDensity,
  toggleColumn as applyToggle,
} from '../lib/displaySettings';

// Directory display preferences (density + visible columns), persisted in
// localStorage under `navrang.directory.display`.
//
// Returns { settings, setDensity, toggleColumn, reset }.
// The shape is always complete: { density, columns } with every known column
// present, so consumers never have to guard against a missing key.
export default function useDirectoryDisplay() {
  const [settings, setSettings] = useState(() => loadDisplaySettings());

  // Skip the initial write: the first render already mirrors what is stored,
  // and a private-mode failure should not trigger a pointless write attempt.
  const hydrated = useRef(false);

  useEffect(() => {
    if (!hydrated.current) {
      hydrated.current = true;
      return;
    }
    persistDisplaySettings(settings);
  }, [settings]);

  const update = useCallback((producer) => {
    setSettings((current) => {
      const next = producer(current);
      return next;
    });
  }, []);

  const setDensity = useCallback((density) => {
    update((current) => applyDensity(current, density));
  }, [update]);

  const toggleColumn = useCallback((key) => {
    update((current) => applyToggle(current, key));
  }, [update]);

  const reset = useCallback(() => {
    update(() => defaultDisplaySettings());
  }, [update]);

  return { settings, setDensity, toggleColumn, reset };
}