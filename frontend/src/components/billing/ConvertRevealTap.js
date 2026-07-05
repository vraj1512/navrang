import React, { useRef, useState } from 'react';
import { useSecondFirm } from '../../contexts/SecondFirmContext';

/* Hidden triple-click hotspot that reveals the NJ→IE1 "Move to IE1" convert button
   without switching firm. Wrap any innocuous header element with it — it renders its
   children unchanged and only reacts to 3 fast clicks (within 1s). No visible hint,
   so only the owner/admin who knows the gesture triggers it. The revealed button is
   itself admin-only, so a stray triple-click by staff exposes nothing. */
export default function ConvertRevealTap({ children, className = '' }) {
  const { unlockConvert } = useSecondFirm();
  const countRef = useRef(0);
  const timerRef = useRef(null);
  const [, force] = useState(0);

  const onClick = () => {
    countRef.current += 1;
    clearTimeout(timerRef.current);
    if (countRef.current >= 3) {
      countRef.current = 0;
      unlockConvert?.();
      force(x => x + 1); // re-render so the newly-eligible button appears immediately
    } else {
      timerRef.current = setTimeout(() => { countRef.current = 0; }, 1000);
    }
  };

  return (
    <span onClick={onClick} className={className} style={{ cursor: 'default' }}>
      {children}
    </span>
  );
}
