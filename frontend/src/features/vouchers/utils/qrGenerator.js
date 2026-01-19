/**
 * Generate QR code data for payment verification
 */
export const generateQRData = (voucher) => {
  const qrData = {
    receipt_id: voucher.receiptNumber,
    customer: voucher.customerName,
    amount: voucher.amount,
    date: voucher.paymentDate,
    type: 'payment_receipt',
    timestamp: voucher.generatedAt,
  };

  return JSON.stringify(qrData);
};

/**
 * Parse QR code data
 */
export const parseQRData = (qrString) => {
  try {
    return JSON.parse(qrString);
  } catch (error) {
    console.error('Invalid QR data:', error);
    return null;
  }
};
