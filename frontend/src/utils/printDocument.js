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
 *
 * The document also needs a second route to paper. iOS 27 (WebKit 327504)
 * silently drops `window.print()` inside a home-screen app, and some iOS builds
 * print the WebView's dark chrome instead of the invoice. Passing `pdfUrl` lets
 * the document fetch the same invoice as a PDF and hand it to the native share
 * sheet, where AirPrint and "Save to Files" both live. Nothing changes on
 * desktop, Android, or iOS Safari, where the browser print dialog still works.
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

const isIOSDevice = () => {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/.test(ua)) return true;
  // iPadOS 13+ reports itself as a Mac; the touch points give it away.
  return navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1;
};

/**
 * Add the PDF/print hints the invoice document reads from its own query string.
 * Kept as a separate export so it can be unit-tested without a DOM.
 *
 * @param {string} url absolute document URL
 * @param {{pdfUrl?: string, filename?: string, title?: string}} hints
 * @returns {string} url with print_pdf / print_name / print_title appended
 */
export function appendPrintHints(url, hints = {}) {
  const { pdfUrl, filename, title } = hints || {};
  if (!url || (!pdfUrl && !filename && !title)) return url;
  try {
    const base = typeof window !== 'undefined' && window.location?.href
      ? window.location.href
      : 'http://localhost/';
    const parsed = new URL(url, base);
    if (pdfUrl) parsed.searchParams.set('print_pdf', pdfUrl);
    if (filename) parsed.searchParams.set('print_name', filename);
    if (title) parsed.searchParams.set('print_title', title);
    return parsed.toString();
  } catch (e) {
    return url;
  }
}

/**
 * @param {string} url absolute URL of the document to print
 * @param {{pdfUrl?: string, filename?: string, title?: string}} hints
 * @returns {Window|null} the opened window, or null when we navigated in place
 */
export function openPrintDocument(url, hints = {}) {
  const target = appendPrintHints(url, hints);
  if (!target) return null;

  if (isStandalonePWA()) {
    // No tabs available. Navigating is the only route that works, and it is
    // better than silently doing nothing.
    window.location.assign(target);
    return null;
  }

  let opened = null;
  try {
    // Never pass 'noopener' in the features string: a window opened with it
    // returns null BY SPECIFICATION, so the null-check below concluded "popup
    // blocked" and navigated the app as well. That made Print open a new tab
    // AND replace the page, which is not what a print button should do.
    // The opener is severed afterwards instead, which is the part that matters.
    opened = window.open(target, '_blank');
  } catch (e) {
    opened = null;
  }
  if (!opened) {
    // Popup blocked, or a WebView with no window support: navigate instead of
    // leaving the user staring at an unchanged screen.
    window.location.assign(target);
    return null;
  }
  try {
    opened.opener = null;
  } catch (e) {
    /* cross-origin window: nothing to sever */
  }
  return opened;
}

export { isStandalonePWA, isIOSDevice };
