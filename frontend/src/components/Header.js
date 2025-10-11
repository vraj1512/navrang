import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';

const Header = ({ title, subtitle }) => {
  const navigate = useNavigate();
  const { user, logout } = useAuth();

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <div className="bg-white border-b border-amber-200 shadow-sm sticky top-0 z-50 safe-area">
      <div className="px-3 sm:px-4 py-2 sm:py-3">
        <div className="flex items-center justify-between">
          {/* Back Button & Title */}
          <div className="flex items-center space-x-2 sm:space-x-4 flex-1 min-w-0">
            <button
              onClick={() => navigate('/dashboard')}
              className="flex items-center space-x-1 sm:space-x-2 text-amber-600 hover:text-amber-700 transition-colors flex-shrink-0"
            >
              <svg className="w-4 h-4 sm:w-5 sm:h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 19l-7-7m0 0l7-7m-7 7h18"/>
              </svg>
              <span className="font-medium text-sm sm:text-base">Dashboard</span>
            </button>
            
            <div className="border-l border-gray-300 h-4 sm:h-6 hidden sm:block"></div>
            
            <div className="min-w-0 flex-1">
              <h1 className="text-base sm:text-xl font-bold text-gray-900 truncate">{title}</h1>
              {subtitle && <p className="text-xs sm:text-sm text-gray-600 truncate">{subtitle}</p>}
            </div>
          </div>

          {/* User Info & Actions */}
          <div className="flex items-center space-x-2 sm:space-x-3 flex-shrink-0">
            <div className="text-right hidden md:block">
              <p className="text-sm font-medium text-gray-900 truncate max-w-24">{user?.full_name}</p>
              <p className="text-xs text-gray-500 uppercase tracking-wide">{user?.role}</p>
            </div>
            
            <div className="flex items-center space-x-1 sm:space-x-2">
              {user?.role === 'admin' && (
                <button
                  onClick={() => navigate('/notifications')}
                  className="bg-red-100 hover:bg-red-200 text-red-700 px-2 sm:px-3 py-1.5 rounded-lg transition-colors text-xs sm:text-sm font-medium"
                >
                  <span className="hidden sm:inline">🔔 Notifications</span>
                  <span className="sm:hidden">🔔</span>
                </button>
              )}
              <button
                onClick={() => navigate('/suppliers')}
                className="bg-amber-100 hover:bg-amber-200 text-amber-700 px-2 sm:px-3 py-1.5 rounded-lg transition-colors text-xs sm:text-sm font-medium"
              >
                <span className="hidden sm:inline">Suppliers</span>
                <span className="sm:hidden">Sup</span>
              </button>
              <button
                onClick={handleLogout}
                className="bg-gray-100 hover:bg-gray-200 text-gray-700 px-2 sm:px-3 py-1.5 rounded-lg transition-colors text-xs sm:text-sm font-medium"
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