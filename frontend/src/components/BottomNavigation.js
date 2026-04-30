import React from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import {
  Home, Users, Gem, Bell, MoreHorizontal,
  IndianRupee, BarChart3, Package
} from 'lucide-react';

/**
 * BottomNavigation – Navrang ERP mobile bottom tab bar.
 * Design ref: iZq4x.png, AvmA7.png, FSIhK.png, mFNyu.png (mobile screens)
 *
 * 5 tabs: Home | POS | Customers | Reports | More
 * Active: emerald icon + label, inactive: slate-400
 * Fixed to bottom with safe-area padding for iOS notch
 */
const BottomNavigation = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, isAdmin, hasModuleAccess } = useAuth();

  // Hide on login, panic-entry, or when not authenticated
  const hiddenPaths = ['/login', '/v'];
  if (hiddenPaths.includes(location.pathname)) return null;
  if (!user) return null;

  // Build nav items, then filter by module access (admin sees everything)
  const allItems = [
    { id: 'home',      label: 'Home',      Icon: Home,          path: '/dashboard',      module: null },
    { id: 'pos',       label: 'POS',       Icon: IndianRupee,   path: '/pos',            module: 'billing' },
    { id: 'customers', label: 'Customers', Icon: Users,         path: '/customers',      module: 'customers' },
    { id: 'reports',   label: 'Reports',   Icon: BarChart3,     path: '/reports',        module: 'reports' },
    isAdmin?.()
      ? { id: 'alerts', label: 'Approvals', Icon: Bell,         path: '/notifications',  module: null }
      : { id: 'orders', label: 'Orders',    Icon: Package,      path: '/orders',         module: 'orders' },
  ];

  const navItems = allItems.filter(item =>
    !item.module || isAdmin?.() || hasModuleAccess?.(item.module)
  );

  // If everything got filtered out (rare), at least keep Home
  if (navItems.length === 0) navItems.push(allItems[0]);

  const isActive = (path) =>
    location.pathname === path || location.pathname.startsWith(path + '/');

  const handleNav = (path) => {
    if (navigator.vibrate) navigator.vibrate(10);
    navigate(path);
  };

  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-50 bg-white border-t border-slate-200 md:hidden"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div className="flex items-stretch h-14">
        {navItems.map(({ id, label, Icon, path }) => {
          const active = isActive(path);
          return (
            <button
              key={id}
              onClick={() => handleNav(path)}
              aria-label={label}
              className={[
                'flex flex-col items-center justify-center flex-1 gap-0.5 px-1 transition-colors no-tap-highlight no-min-tap',
                active ? 'text-emerald-600' : 'text-slate-400 hover:text-slate-600 active:text-slate-600',
              ].join(' ')}
            >
              {/* Icon wrapper — active gets filled green circle on POS */}
              {id === 'pos' ? (
                <div className={[
                  'w-9 h-9 rounded-full flex items-center justify-center transition-colors mb-px',
                  active ? 'bg-emerald-600 text-white' : 'bg-slate-100',
                ].join(' ')}>
                  <Icon className="w-4 h-4" />
                </div>
              ) : (
                <Icon className={`w-5 h-5 transition-transform ${active ? 'scale-110' : ''}`} strokeWidth={active ? 2.2 : 1.8} />
              )}
              <span className={`text-[10px] font-medium leading-none ${active ? 'font-semibold' : ''}`}>
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};

export default BottomNavigation;
