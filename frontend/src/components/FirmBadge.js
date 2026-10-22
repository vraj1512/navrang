import React from 'react';
import { useSecondFirm } from '../contexts/SecondFirmContext';

/**
 * NJ / IE1 chip for a row in a mixed list. Renders nothing outside IE1 mode,
 * where every list is single-firm and the chip would be noise.
 */
export default function FirmBadge({ firmId, className = '' }) {
  const { currentFirmId } = useSecondFirm();
  if (currentFirmId !== 'IE1') return null;
  const ie1 = firmId === 'IE1';
  return (
    <span
      className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${ie1 ? 'bg-purple-100 text-purple-700' : 'bg-amber-100 text-amber-700'} ${className}`}
    >
      {ie1 ? 'IE1' : 'NJ'}
    </span>
  );
}
