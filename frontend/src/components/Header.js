import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import NotificationSystem from './NotificationSystem';

const Header = ({ title, subtitle }) => {
  const navigate = useNavigate();
  const { user, logout, isAdmin } = useAuth();
  const [darkMode, setDarkMode] = useState(false);
  const [versions, setVersions] = useState({ frontend: 'loading...', backend: 'loading...' });

  // Initialize dark mode from localStorage
  useEffect(() => {
    const savedMode = localStorage.getItem('darkMode') === 'true';
    setDarkMode(savedMode);
    if (savedMode) {
      document.documentElement.classList.add('dark');
    }
  }, []);

  // Fetch version info (admin only)
  useEffect(() => {
    if (isAdmin && isAdmin()) {
      // Frontend version from public/VERSION file
      fetch('/VERSION')
        .then(res => res.text())
        .then(version => setVersions(prev => ({ ...prev, frontend: version.trim() })))
        .catch(() => setVersions(prev => ({ ...prev, frontend: 'unknown' })));

      // Backend version from health endpoint
      fetch(`${process.env.REACT_APP_BACKEND_URL}/api/health/detailed`, {
        headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
      })
        .then(res => res.json())
        .then(data => setVersions(prev => ({ ...prev, backend: data.version })))
        .catch(() => setVersions(prev => ({ ...prev, backend: 'unknown' })));
    }
  }, [isAdmin]);

  // Toggle dark mode
  const toggleDarkMode = () => {
    const newMode = !darkMode;
    setDarkMode(newMode);
    localStorage.setItem('darkMode', newMode.toString());
    if (newMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  };

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <div className="bg-card dark:bg-card border-b border-border shadow-sm sticky top-0 z-50 transition-all duration-300" style={{
      paddingTop: 'max(0.75rem, env(safe-area-inset-top))',
      paddingLeft: 'env(safe-area-inset-left)',
      paddingRight: 'env(safe-area-inset-right)'
    }}>
      <div className="px-3 sm:px-4 py-2 sm:py-3">
        <div className="flex items-center justify-between gap-2">
          {/* Back Button & Title */}
          <div className="flex items-center space-x-1.5 sm:space-x-4 flex-1 min-w-0 overflow-hidden">
            <button
              onClick={() => navigate('/dashboard')}
              className="flex items-center space-x-1 text-primary hover:text-primary/80 transition-colors flex-shrink-0 font-medium"
            >
              <svg className="w-4 h-4 sm:w-5 sm:h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 19l-7-7m0 0l7-7m-7 7h18"/>
              </svg>
              <span className="text-xs sm:text-base hidden xs:inline">Dash</span>
            </button>

            <div className="border-l border-border h-4 sm:h-6 hidden sm:block flex-shrink-0"></div>

            <div className="min-w-0 flex-1 overflow-hidden">
              <h1 className="text-sm sm:text-xl font-bold text-foreground truncate font-heading">{title}</h1>
              {subtitle && <p className="text-xs sm:text-sm text-muted-foreground truncate hidden sm:block">{subtitle}</p>}
            </div>
          </div>

          {/* User Info & Actions */}
          <div className="flex items-center space-x-1 sm:space-x-3 flex-shrink-0">
            <div className="text-right hidden lg:block">
              <p className="text-sm font-medium text-foreground truncate max-w-24">{user?.full_name}</p>
              <p className="text-xs text-muted-foreground uppercase tracking-wide">{user?.role}</p>
            </div>

            {/* Version Display - Now visible on all screens for admins */}
            {isAdmin && isAdmin() && versions.frontend && versions.backend && (
              <div className="text-[10px] text-muted-foreground/60 font-mono flex gap-1 px-2 py-1 bg-muted/30 rounded">
                <span title={`Frontend: ${versions.frontend}`}>FE:{versions.frontend.substring(0,7)}</span>
                <span title={`Backend: ${versions.backend}`}>BE:{versions.backend.substring(0,7)}</span>
              </div>
            )}

            <div className="flex items-center space-x-0.5 sm:space-x-2">
              {/* Notification Bell - Integrated before dark mode toggle */}
              <NotificationSystem />

              {/* 🎨 Phase 1: Enhanced Dark Mode Toggle */}
              <button
                onClick={toggleDarkMode}
                className="p-1.5 sm:p-2 rounded-lg bg-accent hover:bg-accent/80 transition-all duration-200 group"
                aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
                title={darkMode ? "Light mode" : "Dark mode"}
              >
                {darkMode ? (
                  <svg className="w-4 h-4 sm:w-5 sm:h-5 text-secondary group-hover:rotate-12 transition-transform" fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M10 2a1 1 0 011 1v1a1 1 0 11-2 0V3a1 1 0 011-1zm4 8a4 4 0 11-8 0 4 4 0 018 0zm-.464 4.95l.707.707a1 1 0 001.414-1.414l-.707-.707a1 1 0 00-1.414 1.414zm2.12-10.607a1 1 0 010 1.414l-.706.707a1 1 0 11-1.414-1.414l.707-.707a1 1 0 011.414 0zM17 11a1 1 0 100-2h-1a1 1 0 100 2h1zm-7 4a1 1 0 011 1v1a1 1 0 11-2 0v-1a1 1 0 011-1zM5.05 6.464A1 1 0 106.465 5.05l-.708-.707a1 1 0 00-1.414 1.414l.707.707zm1.414 8.486l-.707.707a1 1 0 01-1.414-1.414l.707-.707a1 1 0 011.414 1.414zM4 11a1 1 0 100-2H3a1 1 0 000 2h1z" clipRule="evenodd" />
                  </svg>
                ) : (
                  <svg className="w-4 h-4 sm:w-5 sm:h-5 text-primary group-hover:rotate-12 transition-transform" fill="currentColor" viewBox="0 0 20 20">
                    <path d="M17.293 13.293A8 8 0 016.707 2.707a8.001 8.001 0 1010.586 10.586z" />
                  </svg>
                )}
              </button>

              <button
                onClick={() => navigate('/suppliers')}
                className="bg-secondary/10 hover:bg-secondary/20 text-secondary-foreground px-2 sm:px-3 py-1.5 rounded-lg transition-colors text-xs sm:text-sm font-medium"
              >
                <span className="hidden sm:inline">Suppliers</span>
                <span className="sm:hidden">Sup</span>
              </button>
              <button
                onClick={handleLogout}
                className="bg-muted hover:bg-muted/80 text-muted-foreground px-2 sm:px-3 py-1.5 rounded-lg transition-colors text-xs sm:text-sm font-medium"
              >
                <span className="hidden sm:inline">Logout</span>
                <span className="sm:hidden">Exit</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Header;