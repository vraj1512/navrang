import axios from 'axios';

// Create axios instance with base configuration
const API_BASE_URL = process.env.REACT_APP_BACKEND_URL || import.meta.env.REACT_APP_BACKEND_URL;

const apiClient = axios.create({
  baseURL: `${API_BASE_URL}/api`,
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
  }
});

// Function to set auth token
export const setAuthToken = (token) => {
  if (token) {
    apiClient.defaults.headers.common['Authorization'] = `Bearer ${token}`;
    axios.defaults.headers.common['Authorization'] = `Bearer ${token}`;
  } else {
    delete apiClient.defaults.headers.common['Authorization'];
    delete axios.defaults.headers.common['Authorization'];
  }
};

// Function to get auth headers for direct axios calls
export const getAuthHeaders = () => {
  const token = localStorage.getItem('nj_token') || sessionStorage.getItem('nj_token');
  return token ? {
    'Authorization': `Bearer ${token}`,
    'Content-Type': 'application/json'
  } : {
    'Content-Type': 'application/json'
  };
};

// Function to make authenticated API calls
export const apiCall = async (method, url, data = null) => {
  const token = localStorage.getItem('nj_token') || sessionStorage.getItem('nj_token');
  
  const config = {
    method,
    url,
    headers: {
      'Content-Type': 'application/json',
      ...(token && { 'Authorization': `Bearer ${token}` })
    }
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
      // Clear stored auth data
      localStorage.removeItem('nj_token');
      localStorage.removeItem('nj_user');
      sessionStorage.removeItem('nj_token');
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