import React, { createContext, useState, useContext, useEffect, useCallback } from 'react';

// Routes hidden during restricted view mode
// Exported for Dashboard filtering (no suspicious naming)
export const LIMITED_ROUTES = [
  '/cash-flow',
  '/customer-debits',
  '/customer-installments',
  '/advance-money',
  '/gst-queue',
  '/trash',
  '/data-management',
  '/purge',
  '/analytics/hub-dashboard',
  // Old hub paths (now redirect to /admin) — keep listed so any stale bookmarks
  // from before the refactor still get hidden in panic mode.
  '/admin/hub-dashboard',
  '/system/hub-dashboard',
  // New unified Admin Control Panel — must be in this list so panic mode hides it
  // (it replaces the old AdminHub + SystemHub which were already hidden).
  '/admin',
  '/users',
  '/payment-reminders',
  '/reports',
  '/export-center',
  '/updates',
  '/parcel-delivery',
  '/r2-images',
  '/notifications',
  '/master-ledger-analytics',
  '/jewellery-card',
  '/suppliers',
  '/supplier-master',
  '/jewellery-entry',
  '/settlement',
  '/ledger',
  '/supplier-returns',
];

// Obfuscated storage key + value
const _SK = '_nj';
const _encode = () => btoa('1');
const _decode = (v) => { try { return atob(v) === '1'; } catch { return false; } };

const VIEW_CODE = process.env.REACT_APP_VIEW_CODE || process.env.REACT_APP_PANIC_CODE || 'NAVRANG2026';

const ViewContext = createContext();

export const useViewMode = () => {
  const context = useContext(ViewContext);
  if (!context) throw new Error('useViewMode must be used within ViewProvider');
  return context;
};

// Legacy alias — so existing imports don't break during migration
export const usePanic = useViewMode;

export const ViewProvider = ({ children }) => {
  const [restricted, setRestricted] = useState(() => {
    return _decode(sessionStorage.getItem(_SK));
  });

  // Layer 3: Intercept browser Back/Forward to blocked routes
  const handlePopState = useCallback(() => {
    if (!_decode(sessionStorage.getItem(_SK))) return;
    const path = window.location.pathname;
    const blocked = LIMITED_ROUTES.some(b => path === b || path.startsWith(b + '/'));
    if (blocked) {
      window.history.replaceState(null, '', '/invoices');
      window.location.replace('/invoices');
    }
  }, []);

  useEffect(() => {
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [handlePopState]);

  // Verify code and activate
  const activateViewMode = (code) => {
    if (code === VIEW_CODE) {
      sessionStorage.setItem(_SK, _encode());
      setRestricted(true);
      // Layer 4: Clean /v from browser history
      window.history.replaceState(null, '', '/invoices');
      return true;
    }
    return false;
  };

  const deactivateViewMode = (code) => {
    if (code === VIEW_CODE) {
      sessionStorage.removeItem(_SK);
      setRestricted(false);
      return true;
    }
    return false;
  };

  const isRouteLimited = (path) => {
    if (!restricted) return false;
    return LIMITED_ROUTES.some(blocked => path === blocked || path.startsWith(blocked + '/'));
  };

  const value = {
    restricted,
    activateViewMode,
    deactivateViewMode,
    isRouteLimited,
  };

  return (
    <ViewContext.Provider value={value}>
      {children}
    </ViewContext.Provider>
  );
};

// Legacy alias for App.js import
export const PanicProvider = ViewProvider;
