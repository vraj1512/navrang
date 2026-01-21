import axios from 'axios';

// Create axios instance with base configuration
// Note: In CRA, REACT_APP_* env vars are replaced at BUILD time
// If not set during build, falls back to production backend
const API_BASE_URL = process.env.REACT_APP_BACKEND_URL || 'https://api.nj.zexus.co';

// Debug log for troubleshooting
console.log('🔧 API Base URL:', API_BASE_URL);

const apiClient = axios.create({
  baseURL: `${API_BASE_URL}/api`,
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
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
    // Handle token expiration
    if (error.response?.status === 401) {
      // Redirect to login (cookie will be cleared by backend on next /auth/me call)
      window.location.href = '/login';
    }
    throw error;
  }
};

// Convenience methods
export const get = (url) => apiCall('GET', url);
export const post = (url, data) => apiCall('POST', url, data);
export const put = (url, data) => apiCall('PUT', url, data);
export const patch = (url, data) => apiCall('PATCH', url, data);
export const del = (url) => apiCall('DELETE', url);

// File upload with FormData (multipart/form-data)
export const postFormData = async (url, formData) => {
  try {
    const response = await apiClient.post(url, formData, {
      headers: {
        'Content-Type': 'multipart/form-data'
      }
    });
    return response;
  } catch (error) {
    if (error.response?.status === 401) {
      window.location.href = '/login';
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

export default apiClient;