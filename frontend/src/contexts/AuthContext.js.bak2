import React, { createContext, useState, useContext, useEffect } from 'react';
import axios from 'axios';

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

  const API_BASE_URL = process.env.REACT_APP_BACKEND_URL || 'https://api.nj.zexus.co';

  // 🔒 P1 FIX #5: Restore authentication on mount (httpOnly cookie ONLY)
  // Security: JWT never stored in localStorage (prevents XSS attacks)
  useEffect(() => {
    const checkAuth = async () => {
      console.log('🔐 AuthContext: Starting authentication check on mount');
      console.log('🔐 AuthContext: API_BASE_URL =', API_BASE_URL);

      try {
        // Try to fetch user data using httpOnly cookie
        // If cookie exists and is valid, backend will return user info
        console.log('🔐 AuthContext: Calling /api/auth/me with httpOnly cookie...');
        const response = await axios.get(`${API_BASE_URL}/api/auth/me`, {
          withCredentials: true // Send httpOnly cookie
        });

        console.log('🔐 AuthContext: /api/auth/me SUCCESS, response:', response.data);
        console.log('🔐 AuthContext: User biometric_enabled?', response.data.biometric_enabled);

        // Cookie is valid, restore user
        setUser(response.data);
        console.log('🔐 AuthContext: User state updated, isAuthenticated will be TRUE');

        // 🔒 SECURITY FIX: Active cleanup of legacy storage
        localStorage.removeItem('nj_user');
        sessionStorage.removeItem('nj_user');
      } catch (error) {
        // Cookie expired, invalid, or doesn't exist
        // User needs to log in
        console.error('🔐 AuthContext: /api/auth/me FAILED:', error.response?.status, error.response?.data);
        console.log('🔐 AuthContext: Setting user to NULL, isAuthenticated will be FALSE');
        setUser(null);
      }

      setIsLoading(false);
      console.log('🔐 AuthContext: isLoading set to FALSE, authentication check complete');
    };

    checkAuth();
  }, [API_BASE_URL]);

  const login = async (username, password, rememberMe = false) => {
    try {
      // 🔒 P1 FIX #5: Login sets httpOnly cookie ONLY (no localStorage)
      // Backend returns token in response body but we DON'T store it
      const response = await axios.post(`${API_BASE_URL}/api/auth/login`, {
        username,
        password,
        remember_me: rememberMe
      }, {
        withCredentials: true // Ensure cookies are sent/received
      });

      const { user: userData } = response.data;
      // Note: We ignore access_token from response (it's in httpOnly cookie)

      console.log('🔐 AuthContext: Login successful, user data:', userData);
      console.log('🔐 AuthContext: Biometric enabled?', userData.biometric_enabled);

      setUser(userData);

      // NEW: Dispatch event if biometric needs setup
      const hasBeenPrompted = localStorage.getItem('biometric_setup_prompted') === 'true';
      if (!userData.biometric_enabled && !hasBeenPrompted) {
        console.log('🔐 AuthContext: Dispatching biometric-prompt-needed event');
        window.dispatchEvent(new CustomEvent('biometric-prompt-needed', {
          detail: { show: true }
        }));
      }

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
    try {
      // 🔒 P1 FIX #5: Call backend to clear httpOnly cookie
      await axios.post(`${API_BASE_URL}/api/auth/logout`, {}, {
        withCredentials: true // Send cookie for authentication
      });
    } catch (error) {
      // Even if backend call fails, clear local state
      console.error('Logout error:', error);
    }

    // Clear local state
    setUser(null);

    // SECURITY FIX #11: Clear all sensitive localStorage items on logout
    // Prevents data leakage on shared computers
    const sensitiveKeys = [
      'jewellery_entry_draft',
      'navrang_rates',
      'lastApprovalCount',
      'lastPaymentReminderCheck',
      'biometric_setup_prompted',
      'dismissedNotifications'
    ];
    sensitiveKeys.forEach(key => localStorage.removeItem(key));
    sessionStorage.clear();

    // Note: httpOnly cookie is cleared by backend
  };

  const hasRole = (requiredRoles) => {
    if (!user) return false;
    if (Array.isArray(requiredRoles)) {
      return requiredRoles.includes(user.role);
    }
    return user.role === requiredRoles;
  };

  const isAdmin = () => hasRole('admin');
  const isStaff = () => hasRole(['admin', 'staff']);
  const isKarigar = () => hasRole('karigar');

  const hasModuleAccess = (moduleId) => {
    if (!user) return false;
    if (user.role === 'admin') return true;
    const allowedModules = user.allowed_modules || [];
    return allowedModules.includes(moduleId);
  };

  const value = {
    user,
    isLoading,
    login,
    loginWithBiometric, // NEW: Biometric login function
    logout,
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