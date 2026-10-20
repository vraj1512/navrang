/**
 * Open a print-ready document (invoice HTML, certificate, challan PDF).
 *
 * Why this exists: an installed PWA on iOS has no tab model. When the app is
 * running from the home screen, `window.open(url, '_blank')` returns null and
 * does nothing at all — the tap looks like it was ignored, which is exactly how
 * "printing an invoice does not work on the iPhone" presents itself. The same
 * thing happens on some Android PWA builds.
 *
 * So: in a standalone PWA we navigate the app itself to the document, and
 * everywhere else we keep the familiar new-tab behaviour but fall back to
 * navigation if the browser refused to give us a window (popup blocker, or a
 * WebView that cannot open one). The documents carry a Back control so the user
 * is not stranded after printing.
 */

const isStandalonePWA = () => {
  if (typeof window === 'undefined') return false;
  // navigator.standalone is the iOS-only flag; the media query covers Android
  // and desktop-installed PWAs.
  const iosStandalone = window.navigator?.standalone === true;
  let displayMode = false;
  try {
    displayMode = window.matchMedia?.('(display-mode: standalone)')?.matches === true;
  } catch (e) {
    displayMode = false;
  }
  return iosStandalone || displayMode;
};

/**
 * @param {string} url absolute URL of the document to print
 * @returns {Window|null} the opened window, or null when we navigated in place
 */
export function openPrintDocument(url) {
  if (!url) return null;

  if (isStandalonePWA()) {
    // No tabs available. Navigating is the only route that works, and it is
    // better than silently doing nothing.
    window.location.assign(url);
    return null;
  }

  let opened = null;
  try {
    opened = window.open(url, '_blank', 'noopener');
  } catch (e) {
    opened = null;
  }
  if (!opened) {
    // Popup blocked, or a WebView with no window support: navigate instead of
    // leaving the user staring at an unchanged screen.
    window.location.assign(url);
    return null;
  }
  return opened;
}

export { isStandalonePWA };
