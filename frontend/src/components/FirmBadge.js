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
      className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${ie1 ? 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9]' : 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B]'} ${className}`}
    >
      {ie1 ? 'IE1' : 'NJ'}
    </span>
  );
}
