import React, { useRef } from 'react';
import {
  Dialog,
  DialogContent,
} from '../../../components/ui/DialogV2';
import VoucherPreview from './VoucherPreview';
import VoucherActions from './VoucherActions';
import useVoucherStore from '../store/voucherStore';
import './VoucherDialog.css';

const VoucherDialog = ({ open, onOpenChange }) => {
  const { currentVoucher } = useVoucherStore();
  const voucherRef = useRef();

  if (!currentVoucher) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Payment Receipt"
        description={`Receipt #${currentVoucher.receiptNumber}`}
        size="lg"
      >
        <div className="voucher-dialog-container">
          {/* Voucher Preview */}
          <div className="voucher-preview-wrapper" ref={voucherRef}>
            <VoucherPreview voucher={currentVoucher} />
          </div>

          {/* Actions */}
          <VoucherActions voucher={currentVoucher} voucherRef={voucherRef} />
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default VoucherDialog;
