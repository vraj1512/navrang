/**
 * The bug these cover: printing an invoice from an installed iOS PWA did
 * nothing at all, because window.open() returns null in a home-screen web app.
 */

const load = () => {
  let mod;
  jest.isolateModules(() => {
    mod = require('./printDocument');
  });
  return mod;
};

describe('openPrintDocument', () => {
  const realOpen = window.open;
  let assign;

  beforeEach(() => {
    assign = jest.fn();
    delete window.navigator.standalone;
    window.matchMedia = jest.fn().mockReturnValue({ matches: false });
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { assign },
    });
  });

  afterEach(() => {
    window.open = realOpen;
    jest.restoreAllMocks();
  });

  test('opens a new tab when the browser supports it', () => {
    const fakeWindow = { focus: jest.fn() };
    window.open = jest.fn().mockReturnValue(fakeWindow);

    const { openPrintDocument } = load();
    const result = openPrintDocument('https://api.example.com/api/invoices/1/html');

    // No 'noopener' feature string: a window opened with it returns null by
    // spec, and the null-check would then navigate the page as well (the bug
    // where Print opened a tab AND replaced the page). The opener is severed
    // after opening instead.
    expect(window.open).toHaveBeenCalledWith(
      'https://api.example.com/api/invoices/1/html',
      '_blank',
    );
    expect(fakeWindow.opener).toBeNull();
    expect(assign).not.toHaveBeenCalled();
    expect(result).toBe(fakeWindow);
  });

  test('navigates in place when the browser hands back no window', () => {
    // Popup blocked, or a WebView that cannot open one.
    window.open = jest.fn().mockReturnValue(null);

    const { openPrintDocument } = load();
    const result = openPrintDocument('https://api.example.com/api/invoices/7/html');

    expect(assign).toHaveBeenCalledWith('https://api.example.com/api/invoices/7/html');
    expect(result).toBeNull();
  });

  test('navigates in place on an installed iOS PWA, where there are no tabs', () => {
    window.navigator.standalone = true;
    window.open = jest.fn();

    const { openPrintDocument } = load();
    openPrintDocument('https://api.example.com/api/invoices/9/html');

    // window.open is what silently did nothing before; it must not be used.
    expect(window.open).not.toHaveBeenCalled();
    expect(assign).toHaveBeenCalledWith('https://api.example.com/api/invoices/9/html');
  });

  test('treats display-mode:standalone as a PWA too (Android/desktop installs)', () => {
    window.matchMedia = jest.fn().mockReturnValue({ matches: true });
    window.open = jest.fn();

    const { openPrintDocument, isStandalonePWA } = load();

    expect(isStandalonePWA()).toBe(true);
    openPrintDocument('https://api.example.com/api/invoices/11/html');
    expect(window.open).not.toHaveBeenCalled();
    expect(assign).toHaveBeenCalled();
  });

  test('a window.open that throws is treated as a refusal', () => {
    window.open = jest.fn(() => {
      throw new Error('blocked');
    });

    const { openPrintDocument } = load();
    openPrintDocument('https://api.example.com/api/invoices/12/html');

    expect(assign).toHaveBeenCalledWith('https://api.example.com/api/invoices/12/html');
  });

  test('a missing url is a no-op rather than navigating to "undefined"', () => {
    window.open = jest.fn();

    const { openPrintDocument } = load();
    expect(openPrintDocument('')).toBeNull();
    expect(window.open).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });
});

describe('appendPrintHints', () => {
  test('adds the PDF, filename and title the invoice document reads', () => {
    const { appendPrintHints } = load();
    const url = appendPrintHints('https://api.example.com/api/invoices/5/html', {
      pdfUrl: 'https://api.example.com/api/invoices/5/print.pdf',
      filename: 'NJ-INV-0847.pdf',
      title: 'Invoice NJ/1/INV/0847',
    });

    const parsed = new URL(url);
    expect(parsed.searchParams.get('print_pdf'))
      .toBe('https://api.example.com/api/invoices/5/print.pdf');
    expect(parsed.searchParams.get('print_name')).toBe('NJ-INV-0847.pdf');
    expect(parsed.searchParams.get('print_title')).toBe('Invoice NJ/1/INV/0847');
  });

  test('keeps the firm query string intact for IE1 documents', () => {
    const { appendPrintHints } = load();
    const url = appendPrintHints(
      'https://api.example.com/api/invoices/5/html?firm_id=IE1&firm_token=abc',
      { pdfUrl: 'https://api.example.com/api/invoices/5/print.pdf?firm_id=IE1&firm_token=abc' },
    );

    const parsed = new URL(url);
    expect(parsed.searchParams.get('firm_id')).toBe('IE1');
    expect(parsed.searchParams.get('firm_token')).toBe('abc');
    expect(parsed.searchParams.get('print_pdf')).toContain('firm_token=abc');
  });

  test('returns the original url when there are no hints', () => {
    const { appendPrintHints } = load();
    expect(appendPrintHints('https://api.example.com/api/invoices/5/html'))
      .toBe('https://api.example.com/api/invoices/5/html');
  });
});

describe('isIOSDevice', () => {
  const realUA = window.navigator.userAgent;

  afterEach(() => {
    Object.defineProperty(window.navigator, 'userAgent', {
      configurable: true,
      value: realUA,
    });
  });

  const withUserAgent = (ua) => {
    Object.defineProperty(window.navigator, 'userAgent', {
      configurable: true,
      value: ua,
    });
  };

  test('catches iPhone and iPad Safari', () => {
    const { isIOSDevice } = load();
    withUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X)');
    expect(isIOSDevice()).toBe(true);
    withUserAgent('Mozilla/5.0 (iPad; CPU OS 26_0 like Mac OS X)');
    expect(isIOSDevice()).toBe(true);
  });

  test('does not mistake Android for iOS', () => {
    const { isIOSDevice } = load();
    withUserAgent('Mozilla/5.0 (Linux; Android 15; Pixel 9)');
    expect(isIOSDevice()).toBe(false);
  });
});
