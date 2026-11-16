import React from 'react';
import { createPortal } from 'react-dom';
import { Download, Share2, X } from 'lucide-react';
import { toast } from 'sonner';
import { shareToWhatsAppWithImage } from '../../utils/voucherGenerator';

// Receipt photo sheet — same experience as the installment plan voucher modal
// (pages/CustomerInstallments.js): the generated PNG in a card, Download and
// Share buttons. Portaled to <body> at z-110: above the collect form sheet
// (ResponsiveFormSheet, z-100), the mobile bottom nav (z-50), below toasts
// (sonner, z-130).
export default function InvoiceVoucherModal({ image, data, onClose }) {
  if (!image || !data) return null;

  const fileName = `Receipt_${data.invoiceNumber || 'Invoice'}_${data.receiptNo}`.replace(/[^\w.-]+/g, '_') + '.png';

  const download = () => {
    const link = document.createElement('a');
    link.href = image;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success('Voucher downloaded');
  };

  const share = async () => {
    const result = await shareToWhatsAppWithImage(data.customerPhone || '', image, {
      receiptNo: data.receiptNo,
      customerName: data.customerName,
      amountReceived: data.amountReceived,
      date: data.date,
      remainingBalance: data.remainingBalance,
    });
    if (result.success) return;
    if (result.cancelled) return;
    // Desktop / no file-share support: save the photo so it can be attached
    // in WhatsApp manually — same fallback the installment flow relies on.
    download();
    toast.info('Sharing not supported here — photo saved, attach it in WhatsApp');
  };

  return createPortal((
    <div className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div className="relative bg-card rounded-t-3xl sm:rounded-card w-full max-w-lg max-h-[90vh] overflow-y-auto shadow-card-lg">
        <div className="flex justify-center pt-3 pb-1 sm:hidden">
          <div className="w-10 h-1 rounded-full bg-[#E7DCC6] dark:bg-[#3A2F26]" />
        </div>
        <div className="px-5 pb-2 pt-2 flex items-center justify-between">
          <h3 className="font-display text-[17px] font-bold text-stone-900 dark:text-stone-100">Payment voucher</h3>
          <button
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-[#F7F4EF] dark:hover:bg-[#3A2F26]"
          >
            <X className="w-4 h-4 text-[#8A7565] dark:text-[#CBBBA9]" />
          </button>
        </div>
        <div className="px-5 pb-8 space-y-4">
          <div className="rounded-card overflow-hidden border border-[#E7DCC6] dark:border-[#3A2F26]">
            <img src={image} alt={`Payment voucher for ${data.invoiceNumber}`} className="w-full h-auto" />
          </div>
          <div className="flex gap-3">
            <button
              onClick={share}
              className="flex-1 py-3.5 rounded-card bg-[#5C0E1B] text-white font-semibold text-[15px] flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
            >
              <Share2 className="w-4 h-4" />
              Share
            </button>
            <button
              onClick={download}
              className="flex-1 py-3.5 rounded-card bg-[#B58A3A] text-white font-semibold text-[15px] flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
            >
              <Download className="w-4 h-4" />
              Download
            </button>
          </div>
          <button
            onClick={onClose}
            className="w-full py-3 rounded-card border border-[#E7DCC6] dark:border-[#3A2F26] text-[#8A7565] dark:text-[#CBBBA9] font-semibold text-[15px] hover:bg-[#F7F4EF] dark:hover:bg-[#3A2F26] transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  ), document.body);
}