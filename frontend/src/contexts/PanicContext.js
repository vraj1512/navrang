import React, { createContext, useState, useContext } from 'react';

// Routes hidden during Inspection Mode (IT/GST raid protection)
export const PANIC_BLOCKED_ROUTES = [
  '/cash-flow',
  '/customer-debits',
  '/customer-installments',
  '/advance-money',
  '/gst-queue',
  '/trash',
  '/data-management',
  '/purge',
  '/analytics/hub-dashboard',
  '/admin/hub-dashboard',
  '/system/hub-dashboard',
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
];

const PANIC_EXIT_CODE = process.env.REACT_APP_PANIC_CODE || 'NAVRANG2026';

const PanicContext = createContext();

export const usePanic = () => {
  const context = useContext(PanicContext);
  if (!context) throw new Error('usePanic must be used within PanicProvider');
  return context;
};

export const PanicProvider = ({ children }) => {
  const [panicMode, setPanicMode] = useState(() => {
    return sessionStorage.getItem('panic_mode') === 'true';
  });

  const activatePanic = () => {
    sessionStorage.setItem('panic_mode', 'true');
    setPanicMode(true);
  };

  // Verify code and activate — used by the secret URL page
  const activatePanicWithCode = (code) => {
    if (code === PANIC_EXIT_CODE) {
      sessionStorage.setItem('panic_mode', 'true');
      setPanicMode(true);
      return true;
    }
    return false;
  };

  const deactivatePanic = (code) => {
    if (code === PANIC_EXIT_CODE) {
      sessionStorage.removeItem('panic_mode');
      setPanicMode(false);
      return true;
    }
    return false;
  };

  const isRouteBlocked = (path) => {
    if (!panicMode) return false;
    return PANIC_BLOCKED_ROUTES.some(blocked => path === blocked || path.startsWith(blocked + '/'));
  };

  return (
    <PanicContext.Provider value={{ panicMode, activatePanic, activatePanicWithCode, deactivatePanic, isRouteBlocked }}>
      {children}
    </PanicContext.Provider>
  );
};
