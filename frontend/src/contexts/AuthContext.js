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

  // CRITICAL FIX #60: Check authentication via httpOnly cookie on mount
  // CRITICAL FIX #63: Auto-migration for PWA users with old localStorage tokens
  useEffect(() => {
    const checkAuth = async () => {
      // Clean up old localStorage tokens from pre-cookie implementation
      const oldToken = localStorage.getItem('nj_token') || sessionStorage.getItem('nj_token');
      if (oldToken) {
        console.log('🔄 Migrating from old token-based auth to httpOnly cookies');
        localStorage.removeItem('nj_token');
        sessionStorage.removeItem('nj_token');
      }

      const savedUser = localStorage.getItem('nj_user') || sessionStorage.getItem('nj_user');

      if (savedUser) {
        try {
          // Verify the cookie is still valid by calling /auth/me
          const response = await axios.get(`${API_BASE_URL}/api/auth/me`, {
            withCredentials: true // Send httpOnly cookie
          });

          // If successful, restore user from localStorage
          setUser(JSON.parse(savedUser));
        } catch (error) {
          // Cookie expired or invalid - clear user data and force re-login
          console.log('Session expired or invalid - please log in again');
          localStorage.removeItem('nj_user');
          sessionStorage.removeItem('nj_user');
          setUser(null);
        }
      }

      setIsLoading(false);
    };

    checkAuth();
  }, [API_BASE_URL]);

  const login = async (username, password, rememberMe = false) => {
    try {
      // CRITICAL FIX #60: Login now sets httpOnly cookie automatically
      // No need to store JWT in localStorage - it's in secure httpOnly cookie
      const response = await axios.post(`${API_BASE_URL}/api/auth/login`, {
        username,
        password,
        remember_me: rememberMe
      }, {
        withCredentials: true // Ensure cookies are sent/received
      });

      const { user: userData } = response.data;
      // Note: access_token is still returned for backward compatibility but not stored

      setUser(userData);

      // Only store user data (not token) for UI purposes
      if (rememberMe) {
        localStorage.setItem('nj_user', JSON.stringify(userData));
      } else {
        sessionStorage.setItem('nj_user', JSON.stringify(userData));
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
      // CRITICAL FIX #60: Call backend to clear httpOnly cookie
      await axios.post(`${API_BASE_URL}/api/auth/logout`, {}, {
        withCredentials: true // Send cookie for authentication
      });
    } catch (error) {
      // Even if backend call fails, clear local state
      console.error('Logout error:', error);
    }

    // Clear local state
    setUser(null);

    // Clear user data from storage (token was never stored)
    localStorage.removeItem('nj_user');
    sessionStorage.removeItem('nj_user');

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