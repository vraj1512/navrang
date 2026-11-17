import React, { createContext, useState, useContext, useEffect, useRef, useCallback } from 'react';
import axios from 'axios';
import { setLoggingOut, setApiFirmId, setApiFirmToken } from '../utils/api';
import { releasePushSubscription } from '../utils/push';

const AuthContext = createContext();

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [authReady, setAuthReady] = useState(false);

  const API_BASE_URL = process.env.REACT_APP_BACKEND_URL || 'https://api.nj.zexus.co';

  // 🔒 P1 FIX #5: Restore authentication on mount (httpOnly cookie ONLY)
  // Security: JWT never stored in localStorage (prevents XSS attacks)
  useEffect(() => {
    const checkAuth = async () => {

      try {
        // Try to fetch user data using httpOnly cookie
        // If cookie exists and is valid, backend will return user info
        const response = await axios.get(`${API_BASE_URL}/api/auth/me`, {
          withCredentials: true // Send httpOnly cookie
        });


        // Cookie is valid, restore user
        setUser(response.data);

        // 🔒 SECURITY FIX: Active cleanup of legacy storage (removed - no longer needed)
        // All authentication now uses httpOnly cookies only
      } catch (error) {
        // Cookie expired, invalid, or doesn't exist
        // User needs to log in
        console.error('🔐 AuthContext: /api/auth/me FAILED:', error.response?.status, error.response?.data);
        setUser(null);
      }

      setIsLoading(false);
      // Mark auth as fully initialized (success or failure)
      // This allows Dashboard redirect logic to run consistently
      setAuthReady(true);
    };

    checkAuth();
  }, [API_BASE_URL]);

  // Idle session timeout — 30 min normally, 8 hours if "Remember me" was checked
  const idleTimerRef = useRef(null);

  const resetIdleTimer = useCallback(() => {
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    if (!user) return;
    // Re-read on each call so pref changes take effect immediately
    const idleMs = localStorage.getItem('nj_extended_session') === '1'
      ? 8 * 60 * 60 * 1000   // 8 hours when Remember Me was checked
      : 30 * 60 * 1000;       // 30 minutes default
    idleTimerRef.current = setTimeout(async () => {
      await logout();
      window.location.href = '/login?reason=idle';
    }, idleMs);
  }, [user]); // eslint-disable-line

  useEffect(() => {
    if (!user) return;
    const events = ['mousedown', 'keydown', 'scroll', 'touchstart'];
    events.forEach(e => window.addEventListener(e, resetIdleTimer, { passive: true }));
    resetIdleTimer();
    return () => {
      events.forEach(e => window.removeEventListener(e, resetIdleTimer));
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    };
  }, [user, resetIdleTimer]);

  // Server-side session heartbeat — keeps sessions.last_activity fresh so the
  // admin session monitor reflects reality. Every 5 min while the tab is
  // visible; best-effort, never blocks or logs out on failure.
  useEffect(() => {
    if (!user) return undefined;
    const beat = () => {
      if (document.visibilityState !== 'visible') return;
      axios.post(`${API_BASE_URL}/api/sessions/update-activity`, {}, {
        withCredentials: true,
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      }).catch(() => { /* heartbeat is advisory */ });
    };
    beat();
    const interval = setInterval(beat, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', beat);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', beat);
    };
  }, [user, API_BASE_URL]);

  const login = async (username, password, rememberMe = false, location = null) => {
    try {
      // 🔒 P1 FIX #5: Login sets httpOnly cookie ONLY (no localStorage)
      // Backend returns token in response body but we DON'T store it
      const payload = {
        username,
        password,
        remember_me: rememberMe
      };
      // Only sent when the login geofence is on; the server validates it.
      if (location && typeof location.latitude === 'number' && typeof location.longitude === 'number') {
        payload.latitude = location.latitude;
        payload.longitude = location.longitude;
        if (typeof location.accuracy === 'number') payload.accuracy = location.accuracy;
      }
      const response = await axios.post(`${API_BASE_URL}/api/auth/login`, payload, {
        withCredentials: true // Ensure cookies are sent/received
      });

      const { user: userData } = response.data;
      // Note: We ignore access_token from response (it's in httpOnly cookie)


      setUser(userData);

      // Persist remember-me choice so idle timer honours it on page reload
      if (rememberMe) {
        localStorage.setItem('nj_extended_session', '1');
      } else {
        localStorage.removeItem('nj_extended_session');
      }

      // NOTE: Do NOT set device_lock_registered here based on biometric_enabled.
      // biometric_enabled reflects the user has enrolled on SOME device, not THIS device.
      // device_lock_registered is set only when THIS device completes registration.

      return { success: true, user: userData };
    } catch (error) {
      console.error('Login error:', error);
      return {
        success: false,
        error: error.response?.data?.detail || 'Login failed. Please try again.'
      };
    }
  };

  /**
   * Login with biometric authentication (WebAuthn)
   * @param {object} userData - User data returned from biometric authentication
   * @returns {Promise<{success: boolean, user?: object, error?: string}>}
   */
  const loginWithBiometric = async (userData) => {
    try {
      // User data already comes with biometric_enabled flag from backend
      // Cookie is already set by the backend in the login/complete response
      setUser(userData);

      return { success: true, user: userData };
    } catch (error) {
      console.error('Biometric login context error:', error);
      return {
        success: false,
        error: 'Failed to save biometric login state.'
      };
    }
  };

  const logout = async () => {
    // Suppress 401-redirect inside apiCall during the brief logout window
    setLoggingOut(true);
    try {
      // Shared shop phone: drop this device from the departing user's push feed
      // before the session dies, otherwise the call 401s and the phone keeps
      // receiving that user's financial notifications.
      await releasePushSubscription().catch(() => false);
      // 🔒 P1 FIX #5: Call backend to clear httpOnly cookie
      await axios.post(`${API_BASE_URL}/api/auth/logout`, {}, {
        withCredentials: true,
        headers: { 'X-Requested-With': 'XMLHttpRequest' } // Required by CSRF middleware
      });
    } catch (error) {
      // Even if backend call fails, clear local state
      console.error('Logout error:', error);
    }

    // Clear local state
    setUser(null);

    // 🔒 SECURITY FIX: Clear all sensitive localStorage items on logout
    // Prevents data leakage on shared computers
    // Note: Auth data is in httpOnly cookies (cleared by backend), this cleans up non-sensitive UI state
    const uiKeys = [
      'jewellery_entry_draft',
      'navrang_rates',
      'lastApprovalCount',
      'lastPaymentReminderCheck',
      'biometric_setup_prompted',
      'dismissedNotifications',
      'nj_extended_session',
      'device_lock_registered',
      '_ie1'
    ];
    uiKeys.forEach(key => localStorage.removeItem(key));
    setApiFirmId('NJ');
    setApiFirmToken('');
    sessionStorage.clear();

    // Note: httpOnly cookie is cleared by backend
    // Reset logout flag after a tick so subsequent /login navigation isn't intercepted
    setTimeout(() => setLoggingOut(false), 500);
  };

  const hasRole = (requiredRoles) => {
    if (!user) return false;
    if (Array.isArray(requiredRoles)) {
      return requiredRoles.includes(user.role);
    }
    return user.role === requiredRoles;
  };

  const isAdmin = () => hasRole('admin');
  const isStaff = () => hasRole(['admin', 'staff', 'manager']);
  const isKarigar = () => hasRole('karigar');

  const hasModuleAccess = (moduleId) => {
    if (!user) return false;
    if (user.role === 'admin') return true;
    const effectivePermissions = user.effective_permissions || user.allowed_modules || [];
    return effectivePermissions.includes(moduleId);
  };

  /**
   * Refresh user data from server (used after biometric setup, etc.)
   * @returns {Promise<boolean>} True if refresh successful
   */
  const refreshUser = async () => {
    try {
      const response = await axios.get(`${API_BASE_URL}/api/auth/me`, {
        withCredentials: true
      });
      setUser(response.data);
      return true;
    } catch (error) {
      console.error('Failed to refresh user:', error);
      return false;
    }
  };

  const value = {
    user,
    isLoading,
    authReady,
    login,
    loginWithBiometric, // NEW: Biometric login function
    logout,
    refreshUser, // NEW: Refresh user data from server
    hasRole,
    isAdmin,
    isStaff,
    isKarigar,
    hasModuleAccess,
    isAuthenticated: !!user, // Only check user (token is in httpOnly cookie)
    biometricEnabled: user?.biometric_enabled || false // NEW: Track biometric status
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};
