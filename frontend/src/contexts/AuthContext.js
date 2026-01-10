import React, { createContext, useState, useContext, useEffect } from 'react';
import axios from 'axios';
import { setAuthToken } from '../utils/api';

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

  const API_BASE_URL = process.env.REACT_APP_BACKEND_URL || import.meta.env.REACT_APP_BACKEND_URL;

  // CRITICAL FIX #64: Restore authentication on mount (token + cookie dual approach)
  useEffect(() => {
    const checkAuth = async () => {
      try {
        const savedUser = localStorage.getItem('nj_user') || sessionStorage.getItem('nj_user');
        const savedToken = localStorage.getItem('nj_token') || sessionStorage.getItem('nj_token');

        if (savedUser && savedToken) {
          try {
            // Restore Authorization header from saved token
            setAuthToken(savedToken);

            // Verify token is still valid by calling /auth/me
            const response = await axios.get(`${API_BASE_URL}/api/auth/me`, {
              withCredentials: true, // Send httpOnly cookie (if available)
              headers: {
                'Authorization': `Bearer ${savedToken}` // Fallback to header
              }
            });

            // If successful, restore user
            setUser(JSON.parse(savedUser));
          } catch (error) {
            // Token/cookie expired or invalid - clear everything and force re-login
            console.log('Session expired or invalid - please log in again');
            try {
              localStorage.removeItem('nj_user');
              sessionStorage.removeItem('nj_user');
              localStorage.removeItem('nj_token');
              sessionStorage.removeItem('nj_token');
            } catch (storageError) {
              // Private mode or storage quota exceeded
              console.warn('Storage cleanup failed:', storageError);
            }
            setAuthToken(null);
            setUser(null);
          }
        }
      } catch (storageError) {
        // CRITICAL FIX: Handle private mode or storage unavailable
        console.warn('Storage access failed:', storageError);
      }

      setIsLoading(false);
    };

    checkAuth();
  }, [API_BASE_URL]);

  const login = async (username, password, rememberMe = false) => {
    try {
      // CRITICAL FIX #64: Login sets both httpOnly cookie AND Authorization header
      // Cookie for cross-origin security, header for same-origin fallback
      const response = await axios.post(`${API_BASE_URL}/api/auth/login`, {
        username,
        password,
        remember_me: rememberMe
      }, {
        withCredentials: true // Ensure cookies are sent/received
      });

      const { access_token, user: userData } = response.data;

      setUser(userData);

      // CRITICAL FIX #64: Set Authorization header as fallback alongside httpOnly cookie
      setAuthToken(access_token);

      // CRITICAL FIX: Store user data and token with error handling for private mode
      try {
        const storage = rememberMe ? localStorage : sessionStorage;
        storage.setItem('nj_user', JSON.stringify(userData));
        storage.setItem('nj_token', access_token);
      } catch (storageError) {
        // Private mode or quota exceeded - app still works with cookies
        console.warn('Storage unavailable (private mode?). Using session-only auth.', storageError);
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

  const logout = async () => {
    try {
      // CRITICAL FIX #64: Call backend to clear httpOnly cookie
      await axios.post(`${API_BASE_URL}/api/auth/logout`, {}, {
        withCredentials: true // Send cookie for authentication
      });
    } catch (error) {
      // Even if backend call fails, clear local state
      console.error('Logout error:', error);
    }

    // Clear local state
    setUser(null);

    // Clear Authorization header
    setAuthToken(null);

    // Clear user data and token from storage
    localStorage.removeItem('nj_user');
    sessionStorage.removeItem('nj_user');
    localStorage.removeItem('nj_token');
    sessionStorage.removeItem('nj_token');

    // Note: httpOnly cookie is also cleared by backend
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

  const value = {
    user,
    token: null, // CRITICAL FIX #60: Token no longer exposed (in httpOnly cookie)
    isLoading,
    login,
    logout,
    hasRole,
    isAdmin,
    isStaff,
    isKarigar,
    isAuthenticated: !!user // Only check user since token is in httpOnly cookie
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};