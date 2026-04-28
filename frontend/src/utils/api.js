import axios from 'axios';

const API_BASE_URL = process.env.REACT_APP_BACKEND_URL;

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

// Function to make authenticated API calls
// Authentication: httpOnly cookie sent automatically (withCredentials: true)
export const apiCall = async (method, url, data = null) => {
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

  try {
    const response = await apiClient(config);
    return response;
  } catch (error) {
    if (error.response?.status === 401) {
      window.location.href = '/login';
    }
    error.sanitizedMessage = sanitizeErrorMessage(error);
    throw error;
  }
};

// Convenience methods
// Helper for file downloads that need raw fetch (blob responses)
export const getApiBase = () => `${API_BASE_URL}/api`;

export const get = (url) => apiCall('GET', url);
export const post = (url, data) => apiCall('POST', url, data);
export const put = (url, data) => apiCall('PUT', url, data);
export const patch = (url, data) => apiCall('PATCH', url, data);
export const del = (url) => apiCall('DELETE', url);

// File upload with FormData (multipart/form-data)
// Uses native fetch instead of axios — axios mangles the Content-Type boundary
// when default headers are present. fetch lets the browser set it correctly.
export const postFormData = async (url, formData) => {
  try {
    const response = await fetch(`${API_BASE_URL}/api${url}`, {
      method: 'POST',
      body: formData,
      credentials: 'include',
      headers: {
        // CSRF protection: backend requires this header on all authenticated mutations
        'X-Requested-With': 'XMLHttpRequest',
        // Do NOT set Content-Type — browser auto-sets "multipart/form-data; boundary=..."
      },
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