import React, { createContext, useState, useContext, useEffect } from 'react';
import { setApiFirmId, setApiFirmToken } from '../utils/api';

// Only the SHA-256 hash of the passcode is stored — the actual digits never appear here.
// The hash is baked into the Docker build via REACT_APP_SECOND_FIRM_HASH build arg.
const FIRM_HASH = process.env.REACT_APP_SECOND_FIRM_HASH || '';

const _SK           = '_ie1';        // localStorage key for active flag
const FIRM_TOKEN_KEY = '_ie1_tok';   // localStorage key for the firm token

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
  // Initialise from localStorage — survives mobile app backgrounding.
  // Also seed api.js synchronously so the first API call carries the right firm_id.
  const [active, setActive] = useState(() => {
    const stored = _decode(localStorage.getItem(_SK));
    // The firm token IS the hash value (backend middleware compares X-Firm-Token === IE1_FIRM_HASH).
    const token = stored ? (localStorage.getItem(FIRM_TOKEN_KEY) || FIRM_HASH) : '';
    setApiFirmId(stored ? 'IE1' : 'NJ');
    setApiFirmToken(token);
    return stored;
  });

  const clearSecondFirmMode = () => {
    localStorage.removeItem(_SK);
    localStorage.removeItem(FIRM_TOKEN_KEY);
    setActive(false);
    setApiFirmId('NJ');
    setApiFirmToken('');
  };

  // When the backend middleware rejects the firm token (expired / rotated),
  // api.js fires this event so React state is cleared without a page reload.
  // Also listen for `navrang:user-logged-in` — fresh login (same or new device)
  // must always start in NJ; only the staff who know the passcode can re-enter IE1.
  useEffect(() => {
    window.addEventListener('navrang:firm-token-expired', clearSecondFirmMode);
    window.addEventListener('navrang:user-logged-in', clearSecondFirmMode);
    return () => {
      window.removeEventListener('navrang:firm-token-expired', clearSecondFirmMode);
      window.removeEventListener('navrang:user-logged-in', clearSecondFirmMode);
    };
  }, []); // eslint-disable-line

  // ── Activation: hash the entered code client-side, compare against env hash ──
  // Returns true on correct passcode, false otherwise.
  const activateSecondFirm = async (code) => {
    if (!FIRM_HASH) return false;
    const inputHash = await _hashInput(code);
    if (inputHash === FIRM_HASH) {
      localStorage.setItem(_SK, _encode());
      localStorage.setItem(FIRM_TOKEN_KEY, FIRM_HASH);  // token = the hash itself
      setActive(true);
      setApiFirmId('IE1');
      setApiFirmToken(FIRM_HASH);
      _clearDraftsForFirm('NJ');
      return true;
    }
    return false;
  };

  const deactivateSecondFirm = async (code) => {
    if (!FIRM_HASH) return false;
    const inputHash = await _hashInput(code);
    if (inputHash === FIRM_HASH) {
      localStorage.removeItem(_SK);
      localStorage.removeItem(FIRM_TOKEN_KEY);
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
      activateSecondFirm,
      deactivateSecondFirm,
      clearSecondFirmMode,
    }}>
      {children}
    </SecondFirmContext.Provider>
  );
};
