import React, { useRef, useState } from 'react';
import SecondFirmModal from '../SecondFirmModal';

/* Hidden triple-click hotspot that reveals the NJ→IE1 "Move to IE1" convert button.
   Wrap any innocuous header text with it — it renders its children unchanged and only
   reacts to 3 fast clicks (within 1s). 3 clicks open the PIN pad; the correct IE1
   passcode reveals the convert button WITHOUT switching firm (see revealConvert).
   No visible hint + passcode-gated, so only the owner/admin who knows both the gesture
   and the code can trigger it. The revealed button is itself admin-only. */
export default function ConvertRevealTap({ children, className = '' }) {
  const countRef = useRef(0);
  const timerRef = useRef(null);
  const [showModal, setShowModal] = useState(false);

  const onClick = () => {
    countRef.current += 1;
    clearTimeout(timerRef.current);
    if (countRef.current >= 3) {
      countRef.current = 0;
      setShowModal(true);
    } else {
      timerRef.current = setTimeout(() => { countRef.current = 0; }, 1000);
    }
  };

  return (
    <>
      <span onClick={onClick} className={className} style={{ cursor: 'default' }}>
        {children}
      </span>
      {showModal && <SecondFirmModal mode="reveal" onClose={() => setShowModal(false)} />}
    </>
  );
}
