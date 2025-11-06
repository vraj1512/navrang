import React from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import './BottomNavigation.css';

const BottomNavigation = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { isAdmin } = useAuth();

  // Don't show on login page
  if (location.pathname === '/login') {
    return null;
  }

  const navItems = [
    {
      id: 'dashboard',
      label: 'Home',
      icon: '🏠',
      path: '/dashboard',
      show: true
    },
    {
      id: 'customers',
      label: 'Customers',
      icon: '👥',
      path: '/customer-installments',
      show: true
    },
    {
      id: 'entries',
      label: 'Entries',
      icon: '💎',
      path: '/jewellery-entry',
      show: true
    },
    {
      id: 'approvals',
      label: 'Approvals',
      icon: '✅',
      path: '/notifications',
      show: isAdmin()
    },
    {
      id: 'more',
      label: 'More',
      icon: '☰',
      path: '/suppliers',
      show: true
    }
  ];

  const handleNavigation = (path) => {
    // Haptic feedback for iOS/Android
    if (navigator.vibrate) {
      navigator.vibrate(10); // 10ms vibration
    }

    navigate(path);
  };

  const isActive = (path) => {
    return location.pathname === path;
  };

  return (
    <nav className="bottom-navigation">
      <div className="bottom-nav-container">
        {navItems
          .filter(item => item.show)
          .map((item) => (
            <button
              key={item.id}
              className={`nav-item ${isActive(item.path) ? 'active' : ''}`}
              onClick={() => handleNavigation(item.path)}
              aria-label={item.label}
            >
              <span className="nav-icon">{item.icon}</span>
              <span className="nav-label">{item.label}</span>
            </button>
          ))}
      </div>
    </nav>
  );
};

export default BottomNavigation;
