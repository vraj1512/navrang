import React from 'react';
import { QRCodeSVG as QRCode } from 'qrcode.react';
import { Check } from 'lucide-react';
import { generateQRData } from '../utils/qrGenerator';
import './VoucherPreview.css';

const VoucherPreview = ({ voucher }) => {
  const formatCurrency = (amount) => {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0,
    }).format(amount);
  };

  const formatDate = (dateString) => {
    // 🛡️ BUG FIX: Safe date parsing with fallback
    try {
      if (!dateString) return '-';
      const date = new Date(dateString);
      if (isNaN(date.getTime())) return '-';
      return date.toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      });
    } catch (e) {
      console.warn('Invalid date in VoucherPreview:', dateString);
      return '-';
    }
  };

  const qrData = generateQRData(voucher);

  return (
    <div className="voucher-preview">
      {/* Header */}
      <div className="voucher-header">
        <div className="voucher-brand">
          <div className="voucher-logo">
            <div className="logo-circle">N</div>
          </div>
          <div className="voucher-company">
            <h1 className="company-name">Navrang Jewellers</h1>
            <p className="company-tagline">Payment Receipt</p>
          </div>
        </div>
        <div className="voucher-receipt-number">
          <span className="receipt-label">Receipt #</span>
          <span className="receipt-value">{voucher.receiptNumber}</span>
        </div>
      </div>

      {/* Success Icon */}
      <div className="voucher-success-icon">
        <div className="success-circle">
          <Check className="w-8 h-8" />
        </div>
        <p className="success-text">Payment Received</p>
      </div>

      {/* Amount */}
      <div className="voucher-amount-section">
        <div className="voucher-amount-label">Amount Paid</div>
        <div className="voucher-amount-value">{formatCurrency(voucher.amount)}</div>
      </div>

      {/* Details */}
      <div className="voucher-details">
        <div className="voucher-detail-row">
          <span className="detail-label">Customer Name</span>
          <span className="detail-value">{voucher.customerName}</span>
        </div>
        <div className="voucher-detail-row">
          <span className="detail-label">Payment Date</span>
          <span className="detail-value">{formatDate(voucher.paymentDate)}</span>
        </div>
        <div className="voucher-detail-row">
          <span className="detail-label">Payment Method</span>
          <span className="detail-value">{(voucher.paymentMethod || 'cash').toUpperCase()}</span>
        </div>
      </div>

      {/* Balance Summary */}
      <div className="voucher-balance">
        <div className="balance-row">
          <span className="balance-label">Total Amount</span>
          <span className="balance-value">{formatCurrency(voucher.totalAmount)}</span>
        </div>
        <div className="balance-row">
          <span className="balance-label">Total Paid</span>
          <span className="balance-value balance-paid">{formatCurrency(voucher.paidAmount)}</span>
        </div>
        <div className="balance-row balance-row-highlight">
          <span className="balance-label">Remaining Balance</span>
          <span className="balance-value balance-remaining">{formatCurrency(voucher.remainingBalance)}</span>
        </div>
      </div>

      {/* QR Code */}
      <div className="voucher-qr">
        <QRCode value={qrData} size={100} level="H" />
        <p className="qr-label">Scan for verification</p>
      </div>

      {/* Footer */}
      <div className="voucher-footer">
        <p className="footer-text">Thank you for your payment!</p>
        <p className="footer-note">
          For any queries, please contact us with the receipt number.
        </p>
      </div>
    </div>
  );
};

export default VoucherPreview;
