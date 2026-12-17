import axios from 'axios';
import { compressFormDataImages } from './imageCompress';

const API_BASE_URL = process.env.REACT_APP_BACKEND_URL || (
  process.env.NODE_ENV === 'test' ? 'http://test.invalid' : ''
);

// --- Second Firm (IE1) support ---
// Module-level mutable variable so SecondFirmContext can flip it at runtime.
// All GET requests automatically append ?firm_id=NJ or ?firm_id=IE1.
let _currentFirmId = 'NJ';
// Only two firms exist. sessionStorage can hold a stale or misspelled value, and
// a typo silently became an NJ scope: writes then landed in the wrong book.
const API_FIRMS = ['NJ', 'IE1'];
export const setApiFirmId = (firmId) => {
  _currentFirmId = API_FIRMS.includes(firmId) ? firmId : 'NJ';
};
export const getApiFirmId = () => _currentFirmId;

let _firmToken = '';
export const setApiFirmToken = (token) => { _firmToken = token || ''; };
export const getApiFirmToken = () => _firmToken;

if (!API_BASE_URL) {
  console.error('FATAL: REACT_APP_BACKEND_URL environment variable is not set!');
  throw new Error('REACT_APP_BACKEND_URL is required. Please set it in your environment.');
}


const sanitizeErrorMessage = (error) => {
  const status = error.response?.status;
  const detail = error.response?.data?.detail;
  
  // Server errors (500+) - always hide details
  if (status >= 500) {
    console.error('Server error (sanitized for security):', error);
    return 'A server error occurred. Please try again or contact support.';
  }
  
  // If detail is an array (Pydantic validation errors), return generic message
  if (Array.isArray(detail)) {
    console.error('Validation errors (sanitized for security):', detail);
    return 'Invalid input. Please check the form fields and try again.';
  }
  
  // If detail is an object, return generic message
  if (detail && typeof detail === 'object') {
    console.error('Object error (sanitized for security):', detail);
    return 'Invalid request. Please try again.';
  }
  
  if (typeof detail === 'string') {
    // Block patterns that expose internal structure
    // 🔒 SECURITY FIX: Added PII patterns (SRO, Aadhaar, PAN) to prevent sensitive data leakage
    const sensitivePatterns = [
      /File "/i,
      /Traceback/i,
      /line \d+/i,
      /\.py"/i,
      /pydantic/i,
      /mongodb/i,
      /pymongo/i,
      /asyncio/i,
      /starlette/i,
      /fastapi/i,
      /motor/i,
      /s\.r\.o\.|sro/i,           // SRO references (PII)
      /aadhar|aadhaar|pan/i,       // PII patterns
      /validation error.*field/i,
      /field.*required/i,
      /field.*missing/i,
      /KeyError/i,
      /TypeError/i,
      /ValueError/i,
      /AttributeError/i,
      /connection.*refused/i,
      /ECONNREFUSED/i,
    ];
    
    for (const pattern of sensitivePatterns) {
      if (pattern.test(detail)) {
        console.error('Sensitive pattern detected in error (sanitized):', detail);
        return 'An unexpected error occurred. Please try again.';
      }
    }
    
    return detail;
  }
  
  return error.message || 'An error occurred';
};

export const getApiErrorMessage = (error, fallback = 'An error occurred') => {
  const sanitized = error?.sanitizedMessage;
  if (typeof sanitized === 'string' && sanitized.trim()) return sanitized.trim();

  const detail = error?.response?.data?.detail ?? error?.detail;
  if (typeof detail === 'string' && detail.trim()) return detail.trim();

  // Validation arrays and structured error objects are not valid React children.
  // apiCall normally attaches sanitizedMessage; fallback keeps non-api callers safe.
  if (Array.isArray(detail) || (detail && typeof detail === 'object')) return fallback;

  if (typeof error?.message === 'string' && error.message.trim()) return error.message.trim();
  return fallback;
};

const apiClient = axios.create({
  baseURL: `${API_BASE_URL}/api`,
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  },
  // 🔒 P1 FIX #5: Enable httpOnly cookies (authentication via cookies ONLY)
  withCredentials: true
});

// 🔒 P1 FIX #5: Removed setAuthToken - authentication via httpOnly cookies ONLY
// No more Authorization header fallback (prevents XSS attacks)

// Append firm_id to ALL requests so backend can scope data to the correct firm.
// PUT/PATCH/DELETE endpoints use firm_id: Optional[str] = Query("NJ") just like GETs.
apiClient.interceptors.request.use((config) => {
  // Only inject firm_id if not already present in URL string or params object.
  // Components that append ?firm_id= directly to the URL string would otherwise
  // produce duplicates like ?firm_id=IE1&firm_id=IE1.
  const urlHasFirmId = typeof config.url === 'string' && config.url.includes('firm_id=');
  const paramsHasFirmId = config.params && config.params.firm_id;
  if (!urlHasFirmId && !paramsHasFirmId) {
    config.params = { ...config.params, firm_id: _currentFirmId };
  }
  if (_firmToken) {
    config.headers = { ...config.headers, 'X-Firm-Token': _firmToken };
  }
  return config;
});

// 🔒 Suppress redirect when user explicitly logging out (prevents flicker / loop)
let _isLoggingOut = false;
export const setLoggingOut = (val) => { _isLoggingOut = !!val; };

// Auth-aware paths that should NOT redirect on 401 (caller handles it)
const AUTH_BYPASS_PATHS = ['/auth/me', '/auth/login', '/auth/logout', '/auth/webauthn/', '/auth/verify-firm'];
const isAuthBypass = (url = '') => AUTH_BYPASS_PATHS.some(p => url.includes(p));

// Function to make authenticated API calls
// Authentication: httpOnly cookie sent automatically (withCredentials: true)
// Supports AbortController via opts.signal — callers can cancel in-flight requests.
export const apiCall = async (method, url, data = null, opts = {}) => {
  const config = {
    method,
    url,
    headers: {
      'Content-Type': 'application/json'
    }
    // Note: Authentication is automatic via httpOnly cookie (withCredentials: true)
  };

  if (data) {
    config.data = data;
  }

  if (opts.params) {
    config.params = { ...opts.params };
  }

  if (opts.signal) {
    config.signal = opts.signal;
  }

  if (opts.timeout) {
    config.timeout = opts.timeout;
  }

  if (opts.responseType) {
    config.responseType = opts.responseType;
  }

  if (opts.headers) {
    config.headers = { ...config.headers, ...opts.headers };
  }

  try {
    const response = await apiClient(config);
    return response;
  } catch (error) {
    // Don't treat user-initiated cancels as errors needing sanitization
    if (axios.isCancel?.(error) || error.name === 'CanceledError' || error.code === 'ERR_CANCELED') {
      throw error;
    }
    if (error.response?.status === 401) {
      // Stale-token detection: only redirect if not already mid-logout
      // and not on auth-related endpoints (caller handles those)
      if (!_isLoggingOut && !isAuthBypass(url) && window.location.pathname !== '/login') {
        // Surface a hint via query param so Login.js can show "Session expired" toast
        window.location.href = '/login?reason=expired';
      }
    }
    if (error.response?.status === 403 && _currentFirmId === 'IE1'
        && typeof error.response?.data?.detail === 'string'
        && error.response.data.detail.startsWith('IE1 access denied')) {
      // Only clear IE1 mode when the IE1FirmAccessMiddleware specifically rejects the token.
      // Generic 403s (role/module permission denied) must NOT clear IE1 mode.
      // Middleware returns: "IE1 access denied: missing firm token." or
      //                     "IE1 access denied: invalid or expired firm token."
      window.dispatchEvent(new CustomEvent('navrang:firm-token-expired'));
    }
    error.sanitizedMessage = sanitizeErrorMessage(error);
    throw error;
  }
};

// Convenience methods
// Helper for file downloads that need raw fetch (blob responses)
export const getApiBase = () => `${API_BASE_URL}/api`;

export const get = (url, opts) => apiCall('GET', url, null, opts);
export const post = (url, data, opts) => apiCall('POST', url, data, opts);
export const put = (url, data, opts) => apiCall('PUT', url, data, opts);
export const patch = (url, data, opts) => apiCall('PATCH', url, data, opts);
export const del = (url, opts) => apiCall('DELETE', url, null, opts);

// File upload with FormData (multipart/form-data)
// Uses native fetch instead of axios — axios mangles the Content-Type boundary
// when default headers are present. fetch lets the browser set it correctly.
export const postFormData = async (url, formData) => {
  try {
    // Shrink any images in the form BEFORE they hit the wire. This is the
    // single chokepoint for every multipart upload in the app (stock photos,
    // invoice photos, POS item photos, ledger attachments, supplier cards), so
    // putting it here covers all callers without touching parts of the
    // financial flows. Falls back to the original FormData on any problem.
    let body = formData;
    try {
      body = await compressFormDataImages(formData);
    } catch (compressError) {
      console.warn('[postFormData] image compression skipped:', compressError?.message || compressError);
      body = formData;
    }

    // Build fetch headers — include X-Firm-Token if IE1 mode is active so the
    // backend IE1FirmAccessMiddleware allows the request through.
    const fetchHeaders = {
      'X-Requested-With': 'XMLHttpRequest',
      // Do NOT set Content-Type — browser auto-sets "multipart/form-data; boundary=..."
    };
    if (_firmToken) {
      fetchHeaders['X-Firm-Token'] = _firmToken;
    }
    const response = await fetch(`${API_BASE_URL}/api${url}`, {
      method: 'POST',
      body,
      credentials: 'include',
      headers: fetchHeaders,
    });
    if (response.status === 401) {
      window.location.href = '/login';
    }
    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      const error = new Error(errData.detail || 'Upload failed');
      error.response = { status: response.status, data: errData };
      error.sanitizedMessage = sanitizeErrorMessage(error);
      throw error;
    }
    return await response.json();
  } catch (error) {
    if (!error.sanitizedMessage) {
      error.sanitizedMessage = sanitizeErrorMessage(error);
    }
    throw error;
  }
};

// Pagination helper - builds query string for paginated requests
export const buildPaginatedUrl = (baseUrl, { page = 1, pageSize = 50, ...otherParams } = {}) => {
  const params = new URLSearchParams({
    page: page.toString(),
    page_size: pageSize.toString(),
    ...Object.entries(otherParams).reduce((acc, [key, value]) => {
      if (value !== null && value !== undefined && value !== '') {
        acc[key] = value.toString();
      }
      return acc;
    }, {})
  });
  return `${baseUrl}?${params.toString()}`;
};

// Paginated GET request
export const getPaginated = (url, params = {}) => {
  const paginatedUrl = buildPaginatedUrl(url, params);
  return apiCall('GET', paginatedUrl);
};

// Customer Debit API functions
export const createCustomerDebit = (data) => post('/customer-debits', data);
export const getCustomerDebits = (params = {}) => {
  const query = new URLSearchParams(params).toString();
  return get(`/customer-debits${query ? '?' + query : ''}`);
};
export const updateCustomerDebit = (debitId, data) => put(`/customer-debits/${debitId}`, data);
export const deleteCustomerDebit = (debitId) => del(`/customer-debits/${debitId}`);
export const recordDebitPayment = (debitId, data) => post(`/customer-debits/${debitId}/payments`, data);
export const getDebitPayments = (debitId) => get(`/customer-debits/${debitId}/payments`);

// Enhanced Installment API functions
export const updateInstallmentPayment = (paymentId, data) => put(`/installment-payments/${paymentId}`, data);
export const deleteInstallmentPayment = (paymentId) => del(`/installment-payments/${paymentId}`);

export { sanitizeErrorMessage };
export default apiClient;
