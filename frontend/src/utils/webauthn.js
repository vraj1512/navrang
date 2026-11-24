/**
 * WebAuthn (Biometric Authentication) Utilities
 *
 * Handles biometric registration and authentication flows using SimpleWebAuthn.
 * Supports Face ID, Touch ID, Windows Hello, and hardware security keys.
 */

import { startRegistration, startAuthentication, browserSupportsWebAuthn } from '@simplewebauthn/browser';
import axios from 'axios';

const API_BASE_URL = process.env.REACT_APP_BACKEND_URL || window.location.origin;

// 🔒 SECURITY: Backend CSRF middleware requires this header on all authenticated mutations.
// All webauthn axios calls MUST send it (raw axios doesn't inherit apiClient defaults).
const CSRF_HEADERS = { 'X-Requested-With': 'XMLHttpRequest' };

/**
 * Check if the browser and device support WebAuthn
 * @returns {boolean} True if WebAuthn is supported
 */
export const isWebAuthnSupported = () => {
  return browserSupportsWebAuthn();
};

/**
 * Whether THIS origin can use passkeys. The backend pins WEBAUTHN_RP_ID to
 * nj.zexus.co; WebAuthn only allows the RP ID itself or its subdomains, so
 * trade.zexus.co (a sibling, not a subdomain) can never verify a passkey.
 * Gate every enrollment/sign-in affordance on this so users on the trade
 * domain get an honest password-only flow instead of a doomed Face ID popup.
 * Localhost dev keeps working (the backend's dev RP ID is localhost).
 */
export const isWebAuthnRpHost = (hostname) => {
  const host = String(hostname || '').trim().toLowerCase();
  if (!host) return false;
  return host === 'nj.zexus.co'
    || host.endsWith('.nj.zexus.co')
    || host === 'localhost'
    || host === '127.0.0.1';
};

/**
 * Check if platform authenticator (biometrics) is available
 * @returns {Promise<boolean>} True if platform authenticator is available
 */
export const isPlatformAuthenticatorAvailable = async () => {
  if (!isWebAuthnSupported()) {
    return false;
  }
  if (!isWebAuthnRpHost(window.location.hostname)) {
    return false;
  }

  try {
    // Check if platform authenticator is available (Face ID, Touch ID, Windows Hello)
    const available = await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    return available;
  } catch (error) {
    console.error('Error checking platform authenticator availability:', error);
    return false;
  }
};

/**
 * Get a user-friendly name for the biometric type based on platform
 * @returns {string} User-friendly biometric name
 */
export const getBiometricName = () => {
  const platform = navigator.platform.toLowerCase();
  const userAgent = navigator.userAgent.toLowerCase();

  if (platform.includes('mac') || userAgent.includes('mac')) {
    return 'Face ID / Touch ID';
  } else if (platform.includes('win') || userAgent.includes('windows')) {
    return 'Windows Hello';
  } else if (userAgent.includes('android')) {
    return 'Fingerprint / Face Unlock';
  } else if (userAgent.includes('iphone') || userAgent.includes('ipad')) {
    return 'Face ID / Touch ID';
  } else {
    return 'Biometric Login';
  }
};

/**
 * Register a new biometric credential for the current user
 * @param {string} deviceName - Optional user-friendly device name
 * @returns {Promise<{success: boolean, message?: string, error?: string}>}
 */
export const registerBiometric = async (deviceName = null) => {
  try {
    // Check if WebAuthn is supported
    if (!isWebAuthnSupported()) {
      return {
        success: false,
        error: 'Biometric authentication is not supported on this browser. Please try using Chrome, Safari, or Edge.'
      };
    }
    if (!isWebAuthnRpHost(window.location.hostname)) {
      return {
        success: false,
        error: 'Device lock can only be set up on nj.zexus.co — passkeys are tied to that domain. Sign in there once to enable it.'
      };
    }

    // Step 1: Get registration options from backend
    const optionsResponse = await axios.post(
      `${API_BASE_URL}/api/auth/webauthn/register/options`,
      {},
      { withCredentials: true, headers: CSRF_HEADERS }
    );

    const options = optionsResponse.data;

    // Step 2: Start registration with the authenticator
    let credential;
    try {
      credential = await startRegistration(options);
    } catch (error) {
      // User cancelled or error during registration
      if (error.name === 'NotAllowedError') {
        return {
          success: false,
          error: 'Biometric registration was cancelled. Please try again when ready.'
        };
      } else if (error.name === 'InvalidStateError') {
        return {
          success: false,
          error: 'This device is already registered. Please use a different device or delete the existing registration.'
        };
      } else {
        throw error;
      }
    }

    // Step 3: Send credential to backend for verification and storage
    const verificationResponse = await axios.post(
      `${API_BASE_URL}/api/auth/webauthn/register/complete`,
      {
        credential,
        challenge: options.challenge,
        device_name: deviceName || getDefaultDeviceName()
      },
      { withCredentials: true, headers: CSRF_HEADERS }
    );

    return {
      success: true,
      message: verificationResponse.data.message || 'Biometric authentication registered successfully!'
    };

  } catch (error) {
    console.error('Biometric registration error:', error);

    // Handle specific error cases
    if (error.response?.status === 400) {
      return {
        success: false,
        error: error.response.data.detail || 'Registration failed. Please try again.'
      };
    } else if (error.response?.status === 401) {
      return {
        success: false,
        error: 'Your session has expired. Please log in again.'
      };
    } else {
      return {
        success: false,
        error: error.message || 'Failed to register biometric authentication. Please try again.'
      };
    }
  }
};

/**
 * Authenticate using biometric credential
 * @param {string} username - Username for authentication
 * @returns {Promise<{success: boolean, user?: object, error?: string}>}
 */
export const loginBiometric = async (username, location = null) => {
  try {
    // Check if WebAuthn is supported
    if (!isWebAuthnSupported()) {
      return {
        success: false,
        error: 'Biometric authentication is not supported on this browser.'
      };
    }

    // Validate username
    if (!username || username.trim() === '') {
      return {
        success: false,
        error: 'Username is required for biometric login.'
      };
    }

    // Step 1: Get authentication options from backend
    const optionsResponse = await axios.post(
      `${API_BASE_URL}/api/auth/webauthn/login/options`,
      { username: username.trim() },
      { withCredentials: true, headers: CSRF_HEADERS }
    );

    const options = optionsResponse.data;

    // Step 2: Start authentication with the authenticator
    let credential;
    try {
      credential = await startAuthentication(options);
    } catch (error) {
      // User cancelled or error during authentication
      if (error.name === 'NotAllowedError') {
        return {
          success: false,
          error: 'Biometric authentication was cancelled.'
        };
      } else if (error.name === 'InvalidStateError') {
        return {
          success: false,
          error: 'No registered biometric credentials found. Please register first.'
        };
      } else {
        throw error;
      }
    }

    // Step 3: Send credential to backend for verification
    const verificationResponse = await axios.post(
      `${API_BASE_URL}/api/auth/webauthn/login/complete`,
      {
        credential,
        challenge: options.challenge,
        // Same location fields the password form sends. Biometric sign-in was the
        // only login path that never sent a position, so enabling the login
        // geofence left it as the unguarded way in.
        ...(location && typeof location.latitude === "number" && typeof location.longitude === "number"
          ? { latitude: location.latitude, longitude: location.longitude,
              ...(typeof location.accuracy === "number" ? { accuracy: location.accuracy } : {}) }
          : {}),
      },
      { withCredentials: true, headers: CSRF_HEADERS }
    );

    const { user, access_token } = verificationResponse.data;

    return {
      success: true,
      user,
      token: access_token // Note: Token is also in httpOnly cookie
    };

  } catch (error) {
    console.error('Biometric login error:', error);

    // Handle specific error cases
    if (error.response?.status === 401) {
      return {
        success: false,
        error: error.response.data.detail || 'Biometric authentication failed. Please try again or use password login.'
      };
    } else if (error.response?.status === 403) {
      return {
        success: false,
        error: error.response.data.detail || 'Login not allowed at this time.'
      };
    } else {
      return {
        success: false,
        error: error.message || 'Biometric authentication failed. Please try again.'
      };
    }
  }
};

/**
 * Get all registered biometric credentials for the current user
 * @returns {Promise<{success: boolean, credentials?: array, error?: string}>}
 */
export const listCredentials = async () => {
  try {
    const response = await axios.get(
      `${API_BASE_URL}/api/auth/webauthn/credentials`,
      { withCredentials: true }
    );

    return {
      success: true,
      credentials: response.data
    };

  } catch (error) {
    console.error('Error fetching credentials:', error);
    return {
      success: false,
      error: error.response?.data?.detail || 'Failed to fetch credentials.'
    };
  }
};

/**
 * Delete a specific biometric credential
 * @param {string} credentialId - ID of the credential to delete
 * @returns {Promise<{success: boolean, message?: string, error?: string}>}
 */
export const deleteCredential = async (credentialId) => {
  try {
    const response = await axios.delete(
      `${API_BASE_URL}/api/auth/webauthn/credentials/${credentialId}`,
      { withCredentials: true, headers: CSRF_HEADERS }
    );

    return {
      success: true,
      message: response.data.message || 'Credential deleted successfully.'
    };

  } catch (error) {
    console.error('Error deleting credential:', error);
    return {
      success: false,
      error: error.response?.data?.detail || 'Failed to delete credential.'
    };
  }
};

/**
 * Authenticate using discoverable device lock (no username needed)
 * Device finds the credential automatically using Face ID / fingerprint / PIN
 * @returns {Promise<{success: boolean, user?: object, cancelled?: boolean, error?: string}>}
 */
export const loginBiometricDiscoverable = async (location = null) => {
  try {
    if (!isWebAuthnSupported()) {
      return { success: false, error: 'not_supported' };
    }

    // Get auth options — no username, OS finds credential automatically
    const optionsResponse = await axios.post(
      `${API_BASE_URL}/api/auth/webauthn/login/options`,
      {},
      { withCredentials: true, headers: CSRF_HEADERS }
    );

    const options = optionsResponse.data;

    // Trigger device lock prompt
    let credential;
    try {
      credential = await startAuthentication(options);
    } catch (error) {
      if (error.name === 'NotAllowedError') {
        return { success: false, cancelled: true };
      }
      return { success: false, error: error.message };
    }

    // Verify with backend
    const verificationResponse = await axios.post(
      `${API_BASE_URL}/api/auth/webauthn/login/complete`,
      {
        credential,
        challenge: options.challenge,
        // Same location fields the password form sends. Biometric sign-in was the
        // only login path that never sent a position, so enabling the login
        // geofence left it as the unguarded way in.
        ...(location && typeof location.latitude === "number" && typeof location.longitude === "number"
          ? { latitude: location.latitude, longitude: location.longitude,
              ...(typeof location.accuracy === "number" ? { accuracy: location.accuracy } : {}) }
          : {}),
      },
      { withCredentials: true, headers: CSRF_HEADERS }
    );

    return {
      success: true,
      user: verificationResponse.data.user
    };

  } catch (error) {
    console.error('Device lock login error:', error);
    return {
      success: false,
      error: error.response?.data?.detail || error.message || 'Authentication failed'
    };
  }
};

/**
 * Get a default device name based on browser and platform
 * @returns {string} Default device name
 */
const getDefaultDeviceName = () => {
  const platform = navigator.platform;
  const userAgent = navigator.userAgent;

  // Try to identify device type
  if (userAgent.includes('iPhone')) {
    return 'iPhone';
  } else if (userAgent.includes('iPad')) {
    return 'iPad';
  } else if (userAgent.includes('Mac')) {
    return 'Mac';
  } else if (userAgent.includes('Windows')) {
    return 'Windows PC';
  } else if (userAgent.includes('Android')) {
    return 'Android Device';
  } else if (userAgent.includes('Linux')) {
    return 'Linux Device';
  } else {
    return 'Unknown Device';
  }
};
