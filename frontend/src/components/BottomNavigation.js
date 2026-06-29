import React from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useSecondFirm } from '../contexts/SecondFirmContext';
import {
  Home, Users, IndianRupee, BarChart3, Menu,
} from 'lucide-react';
import { hapticFeedback } from '../utils/mobileUtils';

/**
 * BottomNavigation – Navrang ERP mobile bottom tab bar.
 *
 * 5 tabs: Home | POS | Customers | Reports | Menu
 * The Menu tab opens the full sidebar drawer (via 'navrang:open-sidebar' event),
 * which contains all navigation + the IE1 firm switcher.
 * Active: emerald icon + label. Inactive: slate-400.
 * Fixed to bottom with safe-area padding for iOS notch.
 */
const BottomNavigation = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, isAdmin, hasModuleAccess } = useAuth();
  const { isSecondFirmMode } = useSecondFirm();

  // Hide on login, panic-entry, or when not authenticated
  const hiddenPaths = ['/login', '/v'];
  if (hiddenPaths.includes(location.pathname)) return null;
  if (!user) return null;

  const allItems = [
    { id: 'home',      label: 'Home',      Icon: Home,        path: '/',          module: null },
    { id: 'pos',       label: 'POS',       Icon: IndianRupee, path: '/pos',       module: 'billing' },
    { id: 'customers', label: 'Customers', Icon: Users,       path: '/customers', module: 'customers' },
    { id: 'reports',   label: 'Reports',   Icon: BarChart3,   path: '/reports',   module: 'reports' },
  ];

  const navItems = allItems.filter(item =>
    !item.module || isAdmin?.() || hasModuleAccess?.(item.module)
  );

  if (navItems.length === 0) navItems.push(allItems[0]);

  const isActive = (path) => {
    if (path === '/') return location.pathname === '/' || location.pathname === '/command-center' || location.pathname === '/dashboard';
    return location.pathname === path || location.pathname.startsWith(path + '/');
  };

  const handleNav = (path) => {
    hapticFeedback.light();
    navigate(path);
  };

  const openSidebar = () => {
    hapticFeedback.light();
    window.dispatchEvent(new CustomEvent('navrang:open-sidebar'));
  };

  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-50 bg-white border-t border-slate-200 md:hidden"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div className="flex items-stretch h-14">
        {/* Regular nav tabs */}
        {navItems.map(({ id, label, Icon, path }) => {
          const active = isActive(path);
          return (
            <button
              key={id}
              onClick={() => handleNav(path)}
              aria-label={label}
              className={[
                'flex flex-col items-center justify-center flex-1 gap-0.5 px-1 transition-colors no-tap-highlight no-min-tap',
                active ? 'text-emerald-600' : 'text-slate-400 active:text-slate-600',
              ].join(' ')}
            >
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

        {/* Menu tab — opens sidebar drawer with full nav + IE1 firm switcher */}
        <button
          onClick={openSidebar}
          aria-label="Open menu"
          className="flex flex-col items-center justify-center flex-1 gap-0.5 px-1 transition-colors no-tap-highlight no-min-tap relative text-slate-400 active:text-slate-600"
        >
          <div className="relative">
            <Menu className="w-5 h-5" strokeWidth={1.8} />
            {/* IE1 mode indicator dot */}
            {isSecondFirmMode && (
              <span className="absolute -top-1 -right-1.5 w-2 h-2 rounded-full bg-amber-400 border border-white" />
            )}
          </div>
          <span className={`text-[10px] font-medium leading-none ${isSecondFirmMode ? 'text-amber-500 font-semibold' : ''}`}>
            {isSecondFirmMode ? 'IE1' : 'Menu'}
          </span>
        </button>
      </div>
    </nav>
  );
};

export default BottomNavigation;
