import React, { createContext, useState, useContext, useEffect } from 'react';
import { post, setApiFirmId, setApiFirmToken } from '../utils/api';

// IE1 flags live in sessionStorage (not localStorage) so closing the browser tab /
// app always wipes them — the next open always lands in NJ. Page-refresh (F5) inside
// the same tab still keeps IE1 active, so accidental refresh doesn't kick the user
// out. Only staff who know the passcode can re-enter via the triple-click flow.
const _SK            = '_ie1';        // sessionStorage key for active flag
const FIRM_TOKEN_KEY = '_ie1_tok';   // sessionStorage key for the firm token
const _AWARE_KEY     = '_ie1_seen';  // sessionStorage: operator unlocked IE1 at least once this session
                                     // — gates the firm-convert button so non-IE1 admins never see IE1 exists.
                                     // Survives switching back to NJ (so NJ→IE1 convert stays available); cleared on login.
const _store         = (typeof window !== 'undefined' && window.sessionStorage) || null;

const _clearDraftsForFirm = (firmId) => {
  try {
    Object.keys(localStorage)
      .filter(k => k.startsWith('draft_') && k.includes(`_${firmId}_`))
      .forEach(k => localStorage.removeItem(k));
  } catch { /* ignore quota / private browsing */ }
};

const SecondFirmContext = createContext();

export const useSecondFirm = () => {
  const ctx = useContext(SecondFirmContext);
  if (!ctx) throw new Error('useSecondFirm must be used within SecondFirmProvider');
  return ctx;
};

export const SecondFirmProvider = ({ children }) => {
  // Initialise from sessionStorage — IE1 state lasts only as long as the tab is open.
  // Also seed api.js synchronously so the first API call carries the right firm_id.
  const [active, setActive] = useState(() => {
    const token = _store ? _store.getItem(FIRM_TOKEN_KEY) || '' : '';
    const stored = Boolean(token && _store?.getItem(_SK) === '1');
    setApiFirmId(stored ? 'IE1' : 'NJ');
    setApiFirmToken(stored ? token : '');
    return stored;
  });

  // IE1-awareness: true once the operator has entered the passcode this session.
  // Used ONLY to decide whether to show the firm-convert button — never grants data access.
  const [ie1Aware, setIe1Aware] = useState(() => {
    if (!_store) return false;
    return _store.getItem(_AWARE_KEY) === '1' || _store.getItem(_SK) === '1';
  });

  // Reveal the NJ→IE1 convert button WITHOUT switching firm — passcode-gated.
  // Triggered by a hidden triple-click on the invoices/estimates page which opens the
  // PIN pad; the SAME IE1 passcode must be entered. On match we set ie1Aware only (no
  // firm switch), so the owner can move an NJ estimate to IE1 while staying in NJ view
  // — no activate→deactivate dance. IE1→NJ button shows on its own (already in IE1).
  const revealConvert = async (code) => {
    try {
      const response = await post('/auth/verify-firm', { passcode: code });
      if (response.data?.firm_token) {
        // Keep a token for subsequent conversion, but do not switch the firm.
        if (_store) _store.setItem(FIRM_TOKEN_KEY, response.data.firm_token);
        setApiFirmToken(response.data.firm_token);
        setApiFirmId('NJ');
        try { if (_store) _store.setItem(_AWARE_KEY, '1'); } catch { /* ignore */ }
        setIe1Aware(true);
        return true;
      }
    } catch { /* invalid passcode is represented as false for the modal */ }
    return false;
  };

  const clearSecondFirmMode = () => {
    if (_store) {
      _store.removeItem(_SK);
      _store.removeItem(FIRM_TOKEN_KEY);
    }
    // Also wipe the legacy localStorage keys in case an older build wrote them there.
    try {
      localStorage.removeItem(_SK);
      localStorage.removeItem(FIRM_TOKEN_KEY);
    } catch { /* ignore quota / private browsing */ }
    setActive(false);
    setApiFirmId('NJ');
    setApiFirmToken('');
  };

  // When the backend middleware rejects the firm token (expired / rotated),
  // api.js fires this event so React state is cleared without a page reload.
  // Also listen for `navrang:user-logged-in` — fresh login (same or new device)
  // must always start in NJ; only the staff who know the passcode can re-enter IE1.
  useEffect(() => {
    // Fresh login (same or new device) must wipe IE1 awareness too — a different
    // staff member logging into the same tab must not inherit the owner's awareness.
    const onLogin = () => {
      clearSecondFirmMode();
      try { if (_store) _store.removeItem(_AWARE_KEY); } catch { /* ignore */ }
      setIe1Aware(false);
    };
    window.addEventListener('navrang:firm-token-expired', clearSecondFirmMode);
    window.addEventListener('navrang:user-logged-in', onLogin);
    return () => {
      window.removeEventListener('navrang:firm-token-expired', clearSecondFirmMode);
      window.removeEventListener('navrang:user-logged-in', onLogin);
    };
  }, []); // eslint-disable-line

  // Server verification keeps the passcode hash out of the browser build. The
  // returned token is short-lived and bound to the authenticated account.
  const activateSecondFirm = async (code) => {
    try {
      const response = await post('/auth/verify-firm', { passcode: code });
      const token = response.data?.firm_token;
      if (token) {
        if (_store) {
          _store.setItem(_SK, '1');
          _store.setItem(FIRM_TOKEN_KEY, token);
        }
        setActive(true);
        setApiFirmId('IE1');
        setApiFirmToken(token);
        try { if (_store) _store.setItem(_AWARE_KEY, '1'); } catch { /* ignore */ }
        setIe1Aware(true);
        _clearDraftsForFirm('NJ');
        return true;
      }
    } catch { /* invalid passcode is represented as false for the modal */ }
    return false;
  };

  const deactivateSecondFirm = async () => {
    clearSecondFirmMode();
    _clearDraftsForFirm('IE1');
    return true;
  };

  return (
    <SecondFirmContext.Provider value={{
      isSecondFirmMode: active,
      currentFirmId: active ? 'IE1' : 'NJ',
      ie1Aware,
      revealConvert,
      activateSecondFirm,
      deactivateSecondFirm,
      clearSecondFirmMode,
    }}>
      {children}
    </SecondFirmContext.Provider>
  );
};
