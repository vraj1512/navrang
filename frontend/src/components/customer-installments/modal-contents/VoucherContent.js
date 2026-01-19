/**
 * Voucher Modal Content
 * Used with ModalContext for displaying payment vouchers
 */

import React from 'react';
import { Download, Share2 } from 'lucide-react';
import { Button } from '../../ui/button';

const VoucherContent = ({ voucherUrl, onDownload, onShare, onClose }) => {
  return (
    <div className="space-y-4">
      {/* Success Message */}
      <div className="text-center mb-4">
        <div className="inline-flex items-center justify-center w-16 h-16 bg-green-100 rounded-full mb-3">
          <span className="text-3xl">🎉</span>
        </div>
        <h3 className="text-xl font-bold text-gray-900 dark:text-gray-100">
          Payment Recorded Successfully!
        </h3>
        <p className="text-sm text-gray-600 dark:text-gray-400 mt-2">
          Your payment voucher has been generated
        </p>
      </div>

      {/* Voucher Image */}
      {voucherUrl && (
        <div className="bg-gray-50 dark:bg-gray-900 rounded-lg p-4 border-2 border-gray-200 dark:border-gray-700">
          <img
            src={voucherUrl}
            alt="Payment Voucher"
            className="w-full rounded-lg shadow-lg"
          />
        </div>
      )}

      {/* Action Buttons */}
      <div className="grid grid-cols-2 gap-3 pt-4">
        <Button
          onClick={onDownload}
          className="bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 text-white"
        >
          <Download className="w-4 h-4 mr-2" />
          Download
        </Button>
        <Button
          onClick={onShare}
          className="bg-gradient-to-r from-green-600 to-green-700 hover:from-green-700 hover:to-green-800 text-white"
        >
          <Share2 className="w-4 h-4 mr-2" />
          Share
        </Button>
      </div>

      <Button
        onClick={onClose}
        className="w-full bg-gray-200 hover:bg-gray-300 text-gray-800"
      >
        Close
      </Button>
    </div>
  );
};

export default VoucherContent;
