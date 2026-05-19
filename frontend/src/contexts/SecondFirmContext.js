import React, { createContext, useState, useContext, useEffect } from 'react';
import { setApiFirmId, setApiFirmToken } from '../utils/api';
import { post } from '../utils/api';

const _SK = '_ie1';
const FIRM_TOKEN_KEY = '_ie1_tok';

const _encode = () => btoa('_nj_ie1_' + Date.now().toString(36));
const _decode = (v) => { try { return atob(v || '').includes('_nj_ie1_'); } catch { return false; } };

const _clearDraftsForFirm = (firmId) => {
  try {
    Object.keys(localStorage)
      .filter(k => k.startsWith('draft_') && k.includes(`_${firmId}_`))
      .forEach(k => localStorage.removeItem(k));
  } catch { /* ignore */ }
};

const SecondFirmContext = createContext();

export const useSecondFirm = () => {
  const ctx = useContext(SecondFirmContext);
  if (!ctx) throw new Error('useSecondFirm must be used within SecondFirmProvider');
  return ctx;
};

export const SecondFirmProvider = ({ children }) => {
  const [active, setActive] = useState(() => {
    const stored = _decode(localStorage.getItem(_SK));
    const storedToken = localStorage.getItem(FIRM_TOKEN_KEY) || '';
    setApiFirmId(stored ? 'IE1' : 'NJ');
    setApiFirmToken(stored ? storedToken : '');
    return stored;
  });

  const clearSecondFirmMode = () => {
    localStorage.removeItem(_SK);
    localStorage.removeItem(FIRM_TOKEN_KEY);
    setActive(false);
    setApiFirmId('NJ');
    setApiFirmToken('');
  };

  // When the firm token expires mid-session, api.js fires this event so React
  // state and localStorage are cleared without requiring a page reload.
  useEffect(() => {
    window.addEventListener('navrang:firm-token-expired', clearSecondFirmMode);
    return () => window.removeEventListener('navrang:firm-token-expired', clearSecondFirmMode);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Returns true on correct passcode, false otherwise.
  const activateSecondFirm = async (code) => {
    try {
      const res = await post('/auth/verify-firm', { passcode: code });
      const { firm_token } = res.data;
      localStorage.setItem(_SK, _encode());
      localStorage.setItem(FIRM_TOKEN_KEY, firm_token);
      setActive(true);
      setApiFirmId('IE1');
      setApiFirmToken(firm_token);
      _clearDraftsForFirm('NJ');
      return true;
    } catch {
      return false;
    }
  };

  const deactivateSecondFirm = async (code) => {
    try {
      await post('/auth/verify-firm', { passcode: code });
      localStorage.removeItem(_SK);
      localStorage.removeItem(FIRM_TOKEN_KEY);
      setActive(false);
      setApiFirmId('NJ');
      setApiFirmToken('');
      _clearDraftsForFirm('IE1');
      return true;
    } catch {
      return false;
    }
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
