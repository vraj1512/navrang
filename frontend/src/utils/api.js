import axios from 'axios';

// Create axios instance with base configuration
const API_BASE_URL = process.env.REACT_APP_BACKEND_URL || import.meta.env.REACT_APP_BACKEND_URL;

const apiClient = axios.create({
  baseURL: `${API_BASE_URL}/api`,
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
  },
  // CRITICAL FIX #60: Enable cookies for httpOnly authentication
  withCredentials: true
});

// CRITICAL FIX #60: Deprecated - token now in httpOnly cookie
// Kept for backward compatibility but does nothing
export const setAuthToken = (token) => {
  // No-op: Authentication is now via httpOnly cookie
  // This function is kept to avoid breaking existing code
};

// Function to get auth headers for direct axios calls
// CRITICAL FIX #60: No longer includes Authorization header (uses cookies)
export const getAuthHeaders = () => {
  return {
    'Content-Type': 'application/json'
  };
};

// Function to make authenticated API calls
// CRITICAL FIX #60: Authentication via httpOnly cookie (automatic with withCredentials)
export const apiCall = async (method, url, data = null) => {
  const config = {
    method,
    url,
    headers: {
      'Content-Type': 'application/json'
    }
    // Note: Authorization is automatic via httpOnly cookie (withCredentials: true)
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
      // Clear stored user data (token is in httpOnly cookie, cleared by backend)
      localStorage.removeItem('nj_user');
      sessionStorage.removeItem('nj_user');

      // Redirect to login
      window.location.href = '/login';
    }
    throw error;
  }
};

// Convenience methods
export const get = (url) => apiCall('GET', url);
export const post = (url, data) => apiCall('POST', url, data);
export const put = (url, data) => apiCall('PUT', url, data);
export const del = (url) => apiCall('DELETE', url);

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