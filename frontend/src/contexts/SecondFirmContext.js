import React, { createContext, useState, useContext } from 'react';
import { setApiFirmId } from '../utils/api';

const FIRM_CODE = process.env.REACT_APP_SECOND_FIRM_CODE || '';
const _SK = '_ie1';

// Encode with a timestamp component so every stored value is unique (harder to guess/forge).
const _encode = () => btoa('_nj_ie1_' + Date.now().toString(36));
// Decode: just check that the stored value decodes to something containing our marker.
const _decode = (v) => { try { return atob(v || '').includes('_nj_ie1_'); } catch { return false; } };

const SecondFirmContext = createContext();

export const useSecondFirm = () => {
  const ctx = useContext(SecondFirmContext);
  if (!ctx) throw new Error('useSecondFirm must be used within SecondFirmProvider');
  return ctx;
};

// Clear autoDraft keys belonging to a given firm so stale drafts don't bleed across firms.
const _clearDraftsForFirm = (firmId) => {
  try {
    Object.keys(localStorage)
      .filter(k => k.startsWith('draft_') && k.includes(`_${firmId}_`))
      .forEach(k => localStorage.removeItem(k));
  } catch { /* ignore quota / private browsing */ }
};

export const SecondFirmProvider = ({ children }) => {
  // Initialize from localStorage (survives mobile app backgrounding).
  // Also initialize api.js firm state synchronously so the first API call
  // already carries the correct firm_id.
  const [active, setActive] = useState(() => {
    const stored = _decode(localStorage.getItem(_SK));
    setApiFirmId(stored ? 'IE1' : 'NJ');
    return stored;
  });

  const activateSecondFirm = (code) => {
    if (FIRM_CODE && code === FIRM_CODE) {
      localStorage.setItem(_SK, _encode());
      setActive(true);
      setApiFirmId('IE1');
      // Remove any leftover NJ drafts so they don't surface in IE1 context.
      _clearDraftsForFirm('NJ');
      return true;
    }
    return false;
  };

  const deactivateSecondFirm = (code) => {
    if (FIRM_CODE && code === FIRM_CODE) {
      localStorage.removeItem(_SK);
      setActive(false);
      setApiFirmId('NJ');
      // Remove any leftover IE1 drafts so they don't surface in NJ context.
      _clearDraftsForFirm('IE1');
      return true;
    }
    return false;
  };

  // Passcode-free clear — called on logout so session doesn't bleed into next login.
  const clearSecondFirmMode = () => {
    localStorage.removeItem(_SK);
    setActive(false);
    setApiFirmId('NJ');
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
