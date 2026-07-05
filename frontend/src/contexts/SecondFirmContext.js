import React, { createContext, useState, useContext, useEffect } from 'react';
import { setApiFirmId, setApiFirmToken } from '../utils/api';

// Only the SHA-256 hash of the passcode is stored — the actual digits never appear here.
// The hash is baked into the Docker build via REACT_APP_SECOND_FIRM_HASH build arg.
const FIRM_HASH = process.env.REACT_APP_SECOND_FIRM_HASH || '';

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

const _encode = () => btoa('_nj_ie1_' + Date.now().toString(36));
const _decode = (v) => { try { return atob(v || '').includes('_nj_ie1_'); } catch { return false; } };

// Hash whatever the user types using the browser's built-in Web Crypto API (SHA-256).
// The actual passcode never leaves the device.
const _hashInput = async (input) => {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
};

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
    const stored = _store ? _decode(_store.getItem(_SK)) : false;
    // The firm token IS the hash value (backend middleware compares X-Firm-Token === IE1_FIRM_HASH).
    const token = stored && _store ? (_store.getItem(FIRM_TOKEN_KEY) || FIRM_HASH) : '';
    setApiFirmId(stored ? 'IE1' : 'NJ');
    setApiFirmToken(token);
    return stored;
  });

  // IE1-awareness: true once the operator has entered the passcode this session.
  // Used ONLY to decide whether to show the firm-convert button — never grants data access.
  const [ie1Aware, setIe1Aware] = useState(() => {
    if (!_store) return false;
    return _store.getItem(_AWARE_KEY) === '1' || _decode(_store.getItem(_SK));
  });

  // Reveal the NJ→IE1 convert button WITHOUT switching firm — passcode-gated.
  // Triggered by a hidden triple-click on the invoices/estimates page which opens the
  // PIN pad; the SAME IE1 passcode must be entered. On match we set ie1Aware only (no
  // firm switch), so the owner can move an NJ estimate to IE1 while staying in NJ view
  // — no activate→deactivate dance. IE1→NJ button shows on its own (already in IE1).
  const revealConvert = async (code) => {
    if (!FIRM_HASH) return false;
    const inputHash = await _hashInput(code);
    if (inputHash === FIRM_HASH) {
      try { if (_store) _store.setItem(_AWARE_KEY, '1'); } catch { /* ignore */ }
      setIe1Aware(true);
      return true;
    }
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

  // ── Activation: hash the entered code client-side, compare against env hash ──
  // Returns true on correct passcode, false otherwise.
  const activateSecondFirm = async (code) => {
    if (!FIRM_HASH) return false;
    const inputHash = await _hashInput(code);
    if (inputHash === FIRM_HASH) {
      if (_store) {
        _store.setItem(_SK, _encode());
        _store.setItem(FIRM_TOKEN_KEY, FIRM_HASH);  // token = the hash itself
      }
      setActive(true);
      setApiFirmId('IE1');
      setApiFirmToken(FIRM_HASH);
      try { if (_store) _store.setItem(_AWARE_KEY, '1'); } catch { /* ignore */ }
      setIe1Aware(true);
      _clearDraftsForFirm('NJ');
      return true;
    }
    return false;
  };

  const deactivateSecondFirm = async (code) => {
    if (!FIRM_HASH) return false;
    const inputHash = await _hashInput(code);
    if (inputHash === FIRM_HASH) {
      if (_store) {
        _store.removeItem(_SK);
        _store.removeItem(FIRM_TOKEN_KEY);
      }
      setActive(false);
      setApiFirmId('NJ');
      setApiFirmToken('');
      _clearDraftsForFirm('IE1');
      return true;
    }
    return false;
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
