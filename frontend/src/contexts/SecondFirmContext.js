import React, { createContext, useState, useContext } from 'react';
import { setApiFirmId, setApiFirmToken } from '../utils/api';

// Only the SHA-256 hash of the passcode is stored — the actual digits never appear here.
const FIRM_HASH = process.env.REACT_APP_SECOND_FIRM_HASH || '';
const _SK = '_ie1';

const _encode = () => btoa('_nj_ie1_' + Date.now().toString(36));
const _decode = (v) => { try { return atob(v || '').includes('_nj_ie1_'); } catch { return false; } };

// Hash whatever the user types using the browser's built-in Web Crypto API (SHA-256).
const _hashInput = async (input) => {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
};

const SecondFirmContext = createContext();

export const useSecondFirm = () => {
  const ctx = useContext(SecondFirmContext);
  if (!ctx) throw new Error('useSecondFirm must be used within SecondFirmProvider');
  return ctx;
};

const _clearDraftsForFirm = (firmId) => {
  try {
    Object.keys(localStorage)
      .filter(k => k.startsWith('draft_') && k.includes(`_${firmId}_`))
      .forEach(k => localStorage.removeItem(k));
  } catch { /* ignore */ }
};

export const SecondFirmProvider = ({ children }) => {
  const [active, setActive] = useState(() => {
    const stored = _decode(localStorage.getItem(_SK));
    setApiFirmId(stored ? 'IE1' : 'NJ');
    setApiFirmToken(stored ? FIRM_HASH : '');
    return stored;
  });

  // Returns true on correct passcode, false otherwise.
  const activateSecondFirm = async (code) => {
    if (!FIRM_HASH) return false;
    const inputHash = await _hashInput(code);
    if (inputHash === FIRM_HASH) {
      localStorage.setItem(_SK, _encode());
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
      setActive(false);
      setApiFirmId('NJ');
      setApiFirmToken('');
      _clearDraftsForFirm('IE1');
      return true;
    }
    return false;
  };

  const clearSecondFirmMode = () => {
    localStorage.removeItem(_SK);
    setActive(false);
    setApiFirmId('NJ');
    setApiFirmToken('');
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
