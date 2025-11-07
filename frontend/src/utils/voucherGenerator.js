import { formatCurrency } from './numberToWords';

export const generateVoucherImage = async (paymentData) => {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  
  // Set canvas size
  canvas.width = 800;
  canvas.height = 600;
  
  // Background gradient
  const gradient = ctx.createLinearGradient(0, 0, 0, canvas.height);
  gradient.addColorStop(0, '#FEF3C7'); // Light yellow
  gradient.addColorStop(1, '#F59E0B'); // Amber
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  
  // Border
  ctx.strokeStyle = '#D97706';
  ctx.lineWidth = 8;
  ctx.strokeRect(20, 20, canvas.width - 40, canvas.height - 40);
  
  // Inner border
  ctx.strokeStyle = '#92400E';
  ctx.lineWidth = 2;
  ctx.strokeRect(35, 35, canvas.width - 70, canvas.height - 70);
  
  // Title
  ctx.font = 'bold 36px Arial';
  ctx.fillStyle = '#92400E';
  ctx.textAlign = 'center';
  ctx.fillText('NAVRANG JEWELLERS', canvas.width / 2, 100);
  
  // Subtitle
  ctx.font = 'bold 24px Arial';
  ctx.fillStyle = '#B45309';
  ctx.fillText('PAYMENT RECEIPT', canvas.width / 2, 140);
  
  // Date and Receipt No
  ctx.font = 'normal 18px Arial';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#374151';
  ctx.fillText(`Date: ${paymentData.date}`, canvas.width - 60, 180);
  ctx.fillText(`Receipt No: ${paymentData.receiptNo}`, canvas.width - 60, 210);
  
  // Customer details
  ctx.font = 'bold 20px Arial';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#1F2937';
  ctx.fillText('RECEIVED FROM:', 60, 260);
  
  ctx.font = 'normal 22px Arial';
  ctx.fillStyle = '#374151';
  ctx.fillText(paymentData.customerName.toUpperCase(), 60, 290);
  
  // Amount section
  ctx.font = 'bold 20px Arial';
  ctx.fillStyle = '#1F2937';
  ctx.fillText('AMOUNT RECEIVED:', 60, 340);
  
  // Amount in numbers
  ctx.font = 'bold 32px Arial';
  ctx.fillStyle = '#DC2626';
  ctx.fillText(`₹${paymentData.amountReceived.toLocaleString('en-IN')}`, 60, 380);
  
  // Amount in words
  const { words } = formatCurrency(paymentData.amountReceived);
  ctx.font = 'normal 16px Arial';
  ctx.fillStyle = '#374151';
  
  // Wrap text for amount in words
  const maxWidth = canvas.width - 120;
  const lines = wrapText(ctx, `Rupees: ${words}`, maxWidth);
  let yPos = 410;
  lines.forEach(line => {
    ctx.fillText(line, 60, yPos);
    yPos += 25;
  });
  
  // Balance section
  ctx.font = 'bold 20px Arial';
  ctx.fillStyle = '#1F2937';
  ctx.fillText('REMAINING BALANCE:', 60, yPos + 30);
  
  ctx.font = 'bold 28px Arial';
  ctx.fillStyle = paymentData.remainingBalance === 0 ? '#059669' : '#DC2626';
  ctx.fillText(
    paymentData.remainingBalance === 0 
      ? 'FULLY PAID ✓' 
      : `₹${paymentData.remainingBalance.toLocaleString('en-IN')}`, 
    60, 
    yPos + 65
  );
  
  // Footer
  ctx.font = 'normal 16px Arial';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#6B7280';
  ctx.fillText('Thank you for your payment!', canvas.width / 2, canvas.height - 80);
  ctx.fillText('Navrang Jewellers - Your Trusted Partner', canvas.width / 2, canvas.height - 50);
  
  return canvas.toDataURL('image/png');
};

// Helper function to wrap text
function wrapText(ctx, text, maxWidth) {
  const words = text.split(' ');
  const lines = [];
  let currentLine = words[0];

  for (let i = 1; i < words.length; i++) {
    const word = words[i];
    const width = ctx.measureText(currentLine + ' ' + word).width;
    if (width < maxWidth) {
      currentLine += ' ' + word;
    } else {
      lines.push(currentLine);
      currentLine = word;
    }
  }
  lines.push(currentLine);
  return lines;
}

export const generateWhatsAppLink = (phoneNumber, voucherImage, paymentData) => {
  const message = `*Payment Received - Navrang Jewellers*\n\nDear ${paymentData.customerName},\n\nWe have received your payment:\n💰 Amount: ₹${paymentData.amountReceived.toLocaleString('en-IN')}\n📅 Date: ${paymentData.date}\n\n${paymentData.remainingBalance === 0 ? '✅ Your account is now FULLY PAID!' : `💳 Remaining Balance: ₹${paymentData.remainingBalance.toLocaleString('en-IN')}`}\n\nThank you for your trust in Navrang Jewellers!\n\n_This is an automated receipt._`;
  
  const encodedMessage = encodeURIComponent(message);
  
  // Clean phone number (remove +91 if present, ensure it starts with 91)
  let cleanNumber = phoneNumber.replace(/\D/g, '');
  if (cleanNumber.startsWith('91')) {
    cleanNumber = cleanNumber;
  } else if (cleanNumber.length === 10) {
    cleanNumber = '91' + cleanNumber;
  }
  
  return `https://wa.me/${cleanNumber}?text=${encodedMessage}`;
};

// Enhanced WhatsApp sharing - Share image only (no text, no download)
export const shareToWhatsAppWithImage = async (phoneNumber, voucherImageDataUrl, paymentData) => {
  try {
    console.log('🚀 Starting image share (Web Share API - image only)...');

    // Check if Web Share API is available
    if (!navigator.share) {
      console.log('❌ Web Share API not available');
      return { success: false, error: 'Share not supported on this device' };
    }

    console.log('📤 Converting image to file...');

    // Convert base64 to blob
    const response = await fetch(voucherImageDataUrl);
    const blob = await response.blob();
    const file = new File([blob], `Receipt_${paymentData.receiptNo}.png`, {
      type: 'image/png',
      lastModified: Date.now()
    });

    console.log('📦 File created:', file.name, file.size, 'bytes');

    // Share ONLY the image (no text)
    const shareData = {
      files: [file]
    };

    // Check if device can share files
    if (navigator.canShare && !navigator.canShare(shareData)) {
      console.log('❌ Device cannot share files');
      return { success: false, error: 'File sharing not supported on this device' };
    }

    console.log('📤 Opening share sheet...');
    await navigator.share(shareData);

    console.log('✅ Share completed');
    return { success: true, method: 'image_only_share' };

  } catch (error) {
    console.error('❌ Share error:', error);

    // If user cancelled
    if (error.name === 'AbortError') {
      console.log('ℹ️ User cancelled share');
      return { success: false, error: 'User cancelled', cancelled: true };
    }

    return { success: false, error: error.message };
  }
};

// Method to download and share image separately (for devices that don't support file sharing)
export const downloadVoucherForWhatsApp = (voucherImageDataUrl, customerName, paymentData) => {
  try {
    // Create download link
    const link = document.createElement('a');
    link.download = `${customerName.replace(/\s+/g, '_')}_payment_receipt_${paymentData.date.replace(/\//g, '_')}.png`;
    link.href = voucherImageDataUrl;
    
    // Trigger download
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    
    return { success: true };
  } catch (error) {
    console.error('Download failed:', error);
    return { success: false, error: error.message };
  }
};