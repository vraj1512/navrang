import { formatCurrency } from './numberToWords';

// Invoice collection voucher — same idea as the installment payment voucher
// (utils/voucherGenerator.js): draw a receipt photo on a canvas, return a PNG
// data URL. Shows WHICH bill, how much was jama now, and what is left (or
// "FULLY PAID"). House palette: cream paper, gold frame, wine headings.
export const generateInvoiceVoucherImage = async (data) => {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');

  canvas.width = 800;
  canvas.height = 660;

  // Paper gradient (cream → soft gold), matching the installment voucher.
  const gradient = ctx.createLinearGradient(0, 0, 0, canvas.height);
  gradient.addColorStop(0, '#FBF8F1');
  gradient.addColorStop(1, '#EFE3C8');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Double frame: gold outer, wine inner.
  ctx.strokeStyle = '#B58A3A';
  ctx.lineWidth = 8;
  ctx.strokeRect(20, 20, canvas.width - 40, canvas.height - 40);
  ctx.strokeStyle = '#5C0E1B';
  ctx.lineWidth = 2;
  ctx.strokeRect(35, 35, canvas.width - 70, canvas.height - 70);

  // Shop name + receipt type.
  ctx.textAlign = 'center';
  ctx.fillStyle = '#5C0E1B';
  ctx.font = 'bold 36px Arial';
  ctx.fillText('NAVRANG JEWELLERS', canvas.width / 2, 96);
  ctx.fillStyle = '#7A591D';
  ctx.font = 'bold 22px Arial';
  ctx.fillText('PAYMENT RECEIPT', canvas.width / 2, 132);

  // Date + receipt number.
  ctx.textAlign = 'right';
  ctx.fillStyle = '#3A2F26';
  ctx.font = 'normal 17px Arial';
  ctx.fillText(`Date: ${data.date}`, canvas.width - 60, 170);
  ctx.fillText(`Receipt No: ${data.receiptNo}`, canvas.width - 60, 196);

  // Customer.
  ctx.textAlign = 'left';
  ctx.fillStyle = '#2A231D';
  ctx.font = 'bold 18px Arial';
  ctx.fillText('RECEIVED FROM:', 60, 196);
  ctx.fillStyle = '#3A2F26';
  ctx.font = 'normal 22px Arial';
  ctx.fillText(String(data.customerName || 'Customer').toUpperCase(), 60, 226);

  // Which bill.
  ctx.fillStyle = '#2A231D';
  ctx.font = 'bold 18px Arial';
  ctx.fillText('AGAINST BILL:', 60, 274);
  ctx.fillStyle = '#5C0E1B';
  ctx.font = 'bold 24px Arial';
  ctx.fillText(String(data.invoiceNumber || 'Invoice'), 60, 304);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#3A2F26';
  ctx.font = 'normal 18px Arial';
  ctx.fillText(`Bill total: ₹${Number(data.billTotal || 0).toLocaleString('en-IN')}`, canvas.width - 60, 304);
  if (data.paymentMethod) {
    ctx.font = 'normal 15px Arial';
    ctx.fillStyle = '#7A685C';
    ctx.fillText(`Mode: ${data.paymentMethod}${data.reference ? ` · ${data.reference}` : ''}`, canvas.width - 60, 274);
  }

  // Divider.
  ctx.strokeStyle = '#D9C9A8';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(60, 326);
  ctx.lineTo(canvas.width - 60, 326);
  ctx.stroke();

  // Amount jama now.
  ctx.textAlign = 'left';
  ctx.fillStyle = '#2A231D';
  ctx.font = 'bold 18px Arial';
  ctx.fillText('AMOUNT RECEIVED (JAMA):', 60, 362);
  ctx.fillStyle = '#5C0E1B';
  ctx.font = 'bold 34px Arial';
  ctx.fillText(`₹${Number(data.amountReceived || 0).toLocaleString('en-IN')}`, 60, 402);

  // Amount in words (formatCurrency already appends "Rupees Only").
  const { words } = formatCurrency(Number(data.amountReceived || 0));
  ctx.font = 'normal 15px Arial';
  ctx.fillStyle = '#3A2F26';
  let yPos = 430;
  wrapText(ctx, words, canvas.width - 120).forEach((line) => {
    ctx.fillText(line, 60, yPos);
    yPos += 22;
  });

  // Remaining balance (server truth after this payment).
  const remaining = Number(data.remainingBalance || 0);
  const done = remaining <= 0.5;
  ctx.fillStyle = '#2A231D';
  ctx.font = 'bold 18px Arial';
  ctx.fillText('BALANCE ON THIS BILL:', 60, yPos + 26);
  ctx.font = 'bold 30px Arial';
  ctx.fillStyle = done ? '#1F6A3F' : '#8A1414';
  ctx.fillText(done ? 'FULLY PAID ✓' : `₹${remaining.toLocaleString('en-IN')} left`, 60, yPos + 62);
  if (!done && Number(data.paidTotal || 0) > 0) {
    ctx.textAlign = 'right';
    ctx.font = 'normal 16px Arial';
    ctx.fillStyle = '#3A2F26';
    ctx.fillText(`Paid so far: ₹${Number(data.paidTotal).toLocaleString('en-IN')}`, canvas.width - 60, yPos + 62);
  }

  // Footer.
  ctx.textAlign = 'center';
  ctx.fillStyle = '#8A7565';
  ctx.font = 'normal 15px Arial';
  ctx.fillText('Thank you for your payment!', canvas.width / 2, canvas.height - 74);
  ctx.fillText('Navrang Jewellers - Your Trusted Partner', canvas.width / 2, canvas.height - 48);

  return canvas.toDataURL('image/png');
};

// Helper: wrap text to a max pixel width (same technique as voucherGenerator).
function wrapText(ctx, text, maxWidth) {
  const words = String(text).split(' ');
  const lines = [];
  let currentLine = words[0] || '';
  for (let i = 1; i < words.length; i++) {
    const word = words[i];
    if (ctx.measureText(currentLine + ' ' + word).width < maxWidth) {
      currentLine += ' ' + word;
    } else {
      lines.push(currentLine);
      currentLine = word;
    }
  }
  lines.push(currentLine);
  return lines;
}