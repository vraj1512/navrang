/**
 * Voucher Modal Content
 * Used with ModalContext for displaying payment vouchers
 * FIX: Added null checks and better error handling
 */

import React from 'react';
import { Download, Share2, X } from 'lucide-react';
import { Button } from '../../ui/button';

const VoucherContent = ({ voucherUrl, onDownload, onShare, onClose }) => {
  if (!voucherUrl) {
    return (
      <div className="text-center py-8">
        <p className="text-destructive">Voucher generation failed. Please try again.</p>
        <Button onClick={onClose} className="mt-4">Close</Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Success Message */}
      <div className="text-center mb-4">
        <div className="inline-flex items-center justify-center w-16 h-16 bg-[hsl(var(--success)/0.08)] rounded-full mb-3">
          <span className="text-3xl">🎉</span>
        </div>
        <h3 className="text-xl font-bold text-stone-900 dark:text-stone-100">
          Payment Recorded Successfully!
        </h3>
        <p className="text-sm text-stone-600 dark:text-stone-400 mt-2">
          Your payment voucher has been generated
        </p>
      </div>

      {/* Voucher Image */}
      <div className="bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] rounded-lg p-4 border-2 border-[#D9C9A8] dark:border-[#6B5836]">
        <img
          src={voucherUrl}
          alt="Payment Voucher"
          className="w-full rounded-lg shadow-lg"
          onError={(e) => {
            console.error('Voucher image failed to load');
            e.target.style.display = 'none';
          }}
        />
      </div>

      {/* Action Buttons */}
      <div className="grid grid-cols-2 gap-3 pt-4">
        <Button
          onClick={onDownload}
          className="bg-primary text-white"
        >
          <Download className="w-4 h-4 mr-2" />
          Download
        </Button>
        <Button
          onClick={onShare}
          className="bg-[hsl(var(--success))] text-white"
        >
          <Share2 className="w-4 h-4 mr-2" />
          Share
        </Button>
      </div>

      <Button
        onClick={onClose}
        className="w-full bg-stone-200 dark:bg-stone-600 hover:bg-stone-300 dark:hover:bg-stone-500 text-stone-800 dark:text-stone-100"
      >
        Close
      </Button>
    </div>
  );
};

export default VoucherContent;
