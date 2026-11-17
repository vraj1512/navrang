import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { get } from '../utils/api';
import { roleHomePath } from '../utils/roleHome';
import NotificationSystem from './NotificationSystem';
import { ArrowLeft, Sun, Moon } from 'lucide-react';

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
      // Frontend version from public/VERSION file (static file, not API)
      fetch('/VERSION')
        .then(res => res.text())
        .then(version => setVersions(prev => ({ ...prev, frontend: version.trim() })))
        .catch(() => setVersions(prev => ({ ...prev, frontend: 'unknown' })));

      // Backend version
      get('/health/version')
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

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="bg-card border-b border-border sticky top-0 z-50" style={{
      paddingTop: 'max(0.75rem, env(safe-area-inset-top))',
      paddingLeft: 'env(safe-area-inset-left)',
      paddingRight: 'env(safe-area-inset-right)'
    }}>
      <div className="px-3 sm:px-4 py-2 sm:py-3">
        <div className="flex items-center justify-between gap-2">
          {/* Back Button & Title */}
          <div className="flex items-center space-x-1.5 sm:space-x-4 flex-1 min-w-0 overflow-hidden">
            <button
              onClick={() => navigate(roleHomePath(user))}
              className="flex items-center space-x-1 text-primary hover:text-primary/80 transition-colors flex-shrink-0 font-medium"
            >
              <ArrowLeft className="w-4 h-4 sm:w-5 sm:h-5" />
              <span className="text-xs sm:text-base hidden xs:inline">Dash</span>
            </button>

            <div className="border-l border-border h-4 sm:h-6 hidden sm:block flex-shrink-0"></div>

            <div className="min-w-0 flex-1 overflow-hidden">
              <h1 className="text-sm sm:text-xl font-semibold text-foreground truncate font-heading">{title}</h1>
              {subtitle && <p className="text-xs sm:text-sm text-muted-foreground truncate hidden sm:block">{subtitle}</p>}
            </div>
          </div>

          {/* User Info & Actions */}
          <div className="flex items-center space-x-1 sm:space-x-3 flex-shrink-0">
            <div className="text-right hidden lg:block">
              <p className="text-sm font-medium text-foreground truncate max-w-24">{user?.full_name}</p>
              <p className="text-xs text-muted-foreground capitalize">{user?.role}</p>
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

              {/* Theme toggle */}
              <button
                onClick={toggleDarkMode}
                className="p-1.5 sm:p-2 rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
                title={darkMode ? "Light mode" : "Dark mode"}
              >
                {darkMode ? <Sun className="w-4 h-4 sm:w-5 sm:h-5" /> : <Moon className="w-4 h-4 sm:w-5 sm:h-5" />}
              </button>

              <button
                onClick={() => navigate('/suppliers')}
                className="border border-border hover:bg-muted text-foreground px-2 sm:px-3 py-1.5 rounded-lg transition-colors text-xs sm:text-sm font-medium"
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
