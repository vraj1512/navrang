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
 * Active: gold icon + label. Inactive: muted. POS = raised wine/gold FAB.
 * Floating rounded card near the bottom with safe-area padding for iOS notch.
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
    { id: 'pos',       label: 'POS',       Icon: IndianRupee, path: '/pos',       module: 'billing.create' },
    { id: 'customers', label: 'Customers', Icon: Users,       path: '/customers', module: 'customers' },
    { id: 'reports',   label: 'Reports',   Icon: BarChart3,   path: '/reports',   module: 'reports' },
  ];

  const navItems = allItems.filter(item =>
    !item.module || isAdmin?.() || hasModuleAccess?.(item.module)
  );

  if (navItems.length === 0) navItems.push(allItems[0]);

  const isActive = (path) => {
    if (path === '/') return location.pathname === '/' || location.pathname === '/command-center' || location.pathname === '/dashboard' || location.pathname === '/staff-dashboard' || location.pathname === '/karigar-dashboard';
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
      className="fixed left-3 right-3 z-50 bg-white rounded-3xl border border-[#F0E8D6] shadow-[0_12px_34px_rgba(60,40,20,0.14)] md:hidden"
      style={{ bottom: 'calc(env(safe-area-inset-bottom) + 10px)' }}
    >
      <div className="flex items-stretch px-2 py-2">
        {/* Regular nav tabs */}
        {navItems.map(({ id, label, Icon, path }) => {
          const active = isActive(path);
          return (
            <button
              key={id}
              onClick={() => handleNav(path)}
              aria-label={label}
              className={[
                'flex flex-col items-center justify-center flex-1 gap-1 px-1 py-2 rounded-2xl no-tap-highlight no-min-tap',
                'transition-[color,transform] [transition-duration:var(--motion-dur-press)] [transition-timing-function:var(--motion-ease-out)]',
                'active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100',
                active ? 'text-[#9C7530]' : 'text-[#9A8674] active:text-[#5C4A3F]',
              ].join(' ')}
            >
              {id === 'pos' ? (
                <div className={[
                  'w-14 h-14 rounded-2xl flex items-center justify-center -mt-8 mb-0.5 border-4 border-white',
                  'transition-colors [transition-duration:var(--motion-dur-press)] [transition-timing-function:var(--motion-ease-out)] motion-reduce:transition-none',
                  active
                    ? 'bg-[#B58A3A] text-[#241608] shadow-[0_10px_22px_rgba(150,110,40,0.4)]'
                    : 'bg-[#5C0E1B] text-[#EBDCB6] shadow-[0_10px_22px_rgba(92,14,27,0.4)]',
                ].join(' ')}>
                  <Icon className="w-6 h-6" />
                </div>
              ) : (
                <Icon className="w-5 h-5" strokeWidth={active ? 2.2 : 1.8} />
              )}
              <span className={`text-[10px] font-semibold leading-none ${active ? '' : 'font-medium'} ${id === 'pos' ? 'text-[#9C7530]' : ''}`}>
                {label}
              </span>
            </button>
          );
        })}

        {/* Menu tab — opens sidebar drawer with full nav + IE1 firm switcher */}
        <button
          onClick={openSidebar}
          aria-label="Open menu"
          className="flex flex-col items-center justify-center flex-1 gap-1 px-1 py-2 rounded-2xl no-tap-highlight no-min-tap relative text-[#9A8674] active:text-[#5C4A3F] transition-[color,transform] [transition-duration:var(--motion-dur-press)] [transition-timing-function:var(--motion-ease-out)] active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100"
        >
          <div className="relative">
            <Menu className="w-5 h-5" strokeWidth={1.8} />
            {/* IE1 mode indicator dot */}
            {isSecondFirmMode && (
              <span className="absolute -top-1 -right-1.5 w-2 h-2 rounded-full bg-[#B58A3A] border border-white" />
            )}
          </div>
          <span className={`text-[10px] font-medium leading-none ${isSecondFirmMode ? 'text-[#9C7530] font-semibold' : ''}`}>
            {isSecondFirmMode ? 'IE1' : 'Menu'}
          </span>
        </button>
      </div>
    </nav>
  );
};

export default BottomNavigation;
