import React, { createContext, useState, useContext, useEffect } from 'react';
import axios from 'axios';
import { setAuthToken } from '../utils/api';
import { cleanupNotifications, notificationManager } from '../utils/notifications';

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
  const [token, setToken] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  const API_BASE_URL = process.env.REACT_APP_BACKEND_URL || import.meta.env.REACT_APP_BACKEND_URL;

  // Check for existing token on mount
  useEffect(() => {
    const savedToken = localStorage.getItem('nj_token') || sessionStorage.getItem('nj_token');
    const savedUser = localStorage.getItem('nj_user') || sessionStorage.getItem('nj_user');
    
    if (savedToken && savedUser) {
      try {
        setToken(savedToken);
        setUser(JSON.parse(savedUser));
        // Set default authorization header
        setAuthToken(savedToken);
      } catch (error) {
        console.error('Error parsing saved user data:', error);
        logout();
      }
    }
    setIsLoading(false);
  }, []);

  const login = async (username, password, rememberMe = false) => {
    try {
      const response = await axios.post(`${API_BASE_URL}/api/auth/login`, {
        username,
        password,
        remember_me: rememberMe
      });

      const { access_token, user: userData } = response.data;
      
      setToken(access_token);
      setUser(userData);
      
      // Set authorization header for future requests
      setAuthToken(access_token);
      
      // Store in localStorage if remember me is checked
      if (rememberMe) {
        localStorage.setItem('nj_token', access_token);
        localStorage.setItem('nj_user', JSON.stringify(userData));
      } else {
        // Store in sessionStorage for browser session only
        sessionStorage.setItem('nj_token', access_token);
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

  const logout = () => {
    setToken(null);
    setUser(null);
    
    // Clear storage
    localStorage.removeItem('nj_token');
    localStorage.removeItem('nj_user');
    sessionStorage.removeItem('nj_token');
    sessionStorage.removeItem('nj_user');
    
    // Remove authorization header
    setAuthToken(null);
    
    // Cleanup notifications
    cleanupNotifications();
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
    token,
    isLoading,
    login,
    logout,
    hasRole,
    isAdmin,
    isStaff,
    isKarigar,
    isAuthenticated: !!user && !!token
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};