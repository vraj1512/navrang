/**
 * Initial dark-mode preference: honor the saved 'darkMode' flag when present,
 * otherwise fall back to the OS prefers-color-scheme setting. Used as the lazy
 * initializer for the per-dashboard darkMode state.
 */
export function getInitialDarkMode() {
  const saved = localStorage.getItem('darkMode');
  if (saved !== null) return saved === 'true';
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export default getInitialDarkMode;
