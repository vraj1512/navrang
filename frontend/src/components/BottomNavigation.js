import React, { useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useSecondFirm } from '../contexts/SecondFirmContext';
import {
  Home, Users, IndianRupee, BarChart3, Menu, LayoutDashboard, FileText,
} from 'lucide-react';
import { hapticFeedback } from '../utils/mobileUtils';

/**
 * BottomNavigation – Navrang ERP mobile bottom tab bar.
 *
 * 6 tabs: Home | Dashboard/Invoices | POS | Customers | Reports | Menu
 * Home = role landing (admin → Command Center, staff → Staff Dashboard).
 * Second tab: the owner's business dashboard (/dashboard) for admins, and
 * Invoices for staff. Staff tapping a "/dashboard" tab only ever bounced
 * through a redirect back to their own dashboard, so the tab looked dead.
 * The Menu tab opens the full sidebar drawer (via 'navrang:open-sidebar' event),
 * which contains all navigation + the IE1 firm switcher.
 * Active: gold icon + label. Inactive: muted. POS = raised wine/gold FAB.
 * Floating rounded card near the bottom with safe-area padding for iOS notch.
 */
// Many pages render <BottomNavigation /> themselves INSIDE <AppLayout>, which
// already renders one. Two stacked navs double the DOM and make taps hit the
// covered copy. Exactly one instance claims the slot; duplicates render null
// until the owner unmounts (route change), then a survivor re-renders.
let navOwner = null;
const navWaiters = new Set();

const BottomNavigation = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, isAdmin, hasModuleAccess } = useAuth();
  const { isSecondFirmMode } = useSecondFirm();
  const [slotToken] = useState(() => ({}));
  const [hasSlot, setHasSlot] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const tryClaim = () => {
      if (cancelled) return;
      if (!navOwner) {
        navOwner = slotToken;
        setHasSlot(true);
      } else {
        navWaiters.add(tryClaim);
      }
    };
    tryClaim();
    return () => {
      cancelled = true;
      navWaiters.delete(tryClaim);
      if (navOwner === slotToken) {
        navOwner = null;
        // Wake one waiter (or all — each re-checks ownership atomically).
        [...navWaiters].forEach(fn => fn());
      }
    };
  }, [slotToken]);

  // Hide on login, panic-entry, or when not authenticated
  const hiddenPaths = ['/login', '/v'];
  if (hiddenPaths.includes(location.pathname)) return null;
  if (!user) return null;
  if (!hasSlot) return null;

  const adminView = Boolean(isAdmin?.());
  const allItems = [
    { id: 'home',      label: 'Home',      Icon: Home,            path: '/',          module: null },
    adminView
      ? { id: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard, path: '/dashboard', module: null }
      : { id: 'dashboard', label: 'Invoices',  Icon: FileText,        path: '/invoices',  module: 'billing.view' },
    { id: 'pos',       label: 'POS',       Icon: IndianRupee,     path: '/pos',       module: 'billing.create' },
    { id: 'customers', label: 'Customers', Icon: Users,           path: '/customers', module: 'customers' },
    { id: 'reports',   label: 'Reports',   Icon: BarChart3,       path: '/reports',   module: 'reports' },
  ];

  const navItems = allItems.filter(item =>
    !item.module || isAdmin?.() || hasModuleAccess?.(item.module)
  );

  if (navItems.length === 0) navItems.push(allItems[0]);

  const isActive = (path) => {
    if (path === '/') return location.pathname === '/' || location.pathname === '/command-center' || location.pathname === '/staff-dashboard' || location.pathname === '/karigar-dashboard';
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
      className="fixed left-3 right-3 z-50 bg-card rounded-3xl border border-border shadow-card-lg md:hidden"
      style={{ bottom: 'calc(env(safe-area-inset-bottom) + 8px)' }}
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
                'flex flex-col items-center justify-center flex-1 gap-1 px-1 py-2 rounded-card no-tap-highlight no-min-tap',
                'transition-[color,transform] [transition-duration:var(--motion-dur-press)] [transition-timing-function:var(--motion-ease-out)]',
                'active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100',
                active ? 'text-[#7A591D] dark:text-[#C89B4B]' : 'text-muted-foreground active:text-foreground',
              ].join(' ')}
            >
              {id === 'pos' ? (
                <div className={[
                  'w-14 h-14 rounded-card flex items-center justify-center -mt-8 mb-0.5 border-4 border-card',
                  'transition-colors [transition-duration:var(--motion-dur-press)] [transition-timing-function:var(--motion-ease-out)] motion-reduce:transition-none',
                  active
                    ? 'bg-[#B58A3A] text-[#241608] shadow-card'
                    : 'bg-[#5C0E1B] text-[#EBDCB6] shadow-card',
                ].join(' ')}>
                  <Icon className="w-6 h-6" strokeWidth={1.8} />
                </div>
              ) : (
                <Icon className="w-5 h-5" strokeWidth={1.8} />
              )}
              <span className={`text-[10px] font-medium leading-none ${id === 'pos' ? 'text-[#7A591D] dark:text-[#C89B4B]' : ''}`}>
                {label}
              </span>
            </button>
          );
        })}

        {/* Menu tab — opens sidebar drawer with full nav + IE1 firm switcher */}
        <button
          onClick={openSidebar}
          aria-label="Open menu"
          className="flex flex-col items-center justify-center flex-1 gap-1 px-1 py-2 rounded-card no-tap-highlight no-min-tap relative text-muted-foreground active:text-foreground transition-[color,transform] [transition-duration:var(--motion-dur-press)] [transition-timing-function:var(--motion-ease-out)] active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100"
        >
          <div className="relative">
            <Menu className="w-5 h-5" strokeWidth={1.8} />
            {/* IE1 mode indicator dot */}
            {isSecondFirmMode && (
              <span className="absolute -top-1 -right-1.5 w-2 h-2 rounded-full bg-[#B58A3A] border border-card" />
            )}
          </div>
          <span className={`text-[10px] font-medium leading-none ${isSecondFirmMode ? 'text-[#7A591D] dark:text-[#C89B4B]' : ''}`}>
            {isSecondFirmMode ? 'IE1' : 'Menu'}
          </span>
        </button>
      </div>
    </nav>
  );
};

export default BottomNavigation;
