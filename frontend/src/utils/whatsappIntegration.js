// Enhanced WhatsApp Integration - OKCredit Style
// This module provides comprehensive WhatsApp sharing capabilities for mobile and desktop

export class WhatsAppIntegration {
  constructor() {
    this.isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
    this.isAndroid = /Android/i.test(navigator.userAgent);
    this.isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent);
  }

  // Clean and format phone number for WhatsApp
  cleanPhoneNumber(phoneNumber) {
    let cleanNumber = phoneNumber.replace(/\D/g, '');
    
    // Handle Indian numbers
    if (cleanNumber.startsWith('91')) {
      return cleanNumber;
    } else if (cleanNumber.length === 10) {
      return '91' + cleanNumber;
    } else if (cleanNumber.startsWith('0') && cleanNumber.length === 11) {
      return '91' + cleanNumber.substring(1);
    }
    
    return cleanNumber;
  }

  // Generate message text for payment receipt
  generatePaymentMessage(paymentData) {
    return `*💰 Payment Received - Navrang Jewellers*

Dear ${paymentData.customerName},

We have received your payment:
📅 Date: ${paymentData.date}
💳 Amount: ₹${paymentData.amountReceived.toLocaleString('en-IN')}
🧾 Receipt No: ${paymentData.receiptNo}

${paymentData.remainingBalance === 0 
  ? '✅ Your account is now FULLY PAID! 🎉' 
  : `💰 Remaining Balance: ₹${paymentData.remainingBalance.toLocaleString('en-IN')}`}

Thank you for your trust in Navrang Jewellers! 🙏

---
_This is an automated receipt from Navrang Jewellers_`;
  }

  // Method 1: Native sharing with image (Best for mobile)
  async shareWithNativeAPI(phoneNumber, imageDataUrl, paymentData) {
    if (!navigator.share) {
      throw new Error('Native sharing not supported');
    }

    try {
      // Convert base64 to blob
      const response = await fetch(imageDataUrl);
      const blob = await response.blob();
      const file = new File([blob], `payment_receipt_${paymentData.receiptNo}.png`, { 
        type: 'image/png' 
      });

      const shareData = {
        title: `Payment Receipt - ${paymentData.customerName}`,
        text: this.generatePaymentMessage(paymentData),
        files: [file]
      };

      // Check if we can share files
      if (navigator.canShare && navigator.canShare(shareData)) {
        await navigator.share(shareData);
        return { success: true, method: 'native_share_with_image' };
      } else {
        // Share without file
        await navigator.share({
          title: shareData.title,
          text: shareData.text
        });
        return { success: true, method: 'native_share_text_only', downloadImage: true };
      }
    } catch (error) {
      if (error.name === 'AbortError') {
        return { success: false, cancelled: true };
      }
      throw error;
    }
  }

  // Method 2: WhatsApp URL scheme (Works on most mobile devices)
  openWhatsAppWithIntent(phoneNumber, paymentData, imageDataUrl = null) {
    const cleanNumber = this.cleanPhoneNumber(phoneNumber);
    const message = this.generatePaymentMessage(paymentData);
    const encodedMessage = encodeURIComponent(message);

    // Different approaches for different platforms
    if (this.isAndroid) {
      // Android: Try WhatsApp intent first
      const intentUrl = `intent://send?phone=${cleanNumber}&text=${encodedMessage}#Intent;scheme=whatsapp;package=com.whatsapp;end`;
      
      // Create hidden iframe to trigger intent
      const iframe = document.createElement('iframe');
      iframe.style.display = 'none';
      iframe.src = intentUrl;
      document.body.appendChild(iframe);
      
      // Remove iframe after trigger
      setTimeout(() => {
        document.body.removeChild(iframe);
      }, 1000);

      // Fallback to web after delay
      setTimeout(() => {
        window.open(`https://wa.me/${cleanNumber}?text=${encodedMessage}`, '_blank');
      }, 2000);

    } else if (this.isIOS) {
      // iOS: Use whatsapp:// scheme
      const whatsappUrl = `whatsapp://send?phone=${cleanNumber}&text=${encodedMessage}`;
      window.location.href = whatsappUrl;
      
      // Fallback to web version
      setTimeout(() => {
        if (document.hidden) return; // App was opened successfully
        window.open(`https://wa.me/${cleanNumber}?text=${encodedMessage}`, '_blank');
      }, 2500);
      
    } else {
      // Desktop or other platforms
      window.open(`https://wa.me/${cleanNumber}?text=${encodedMessage}`, '_blank');
    }

    return { success: true, method: 'url_scheme', downloadImage: !!imageDataUrl };
  }

  // Method 3: Copy image to clipboard (Great for manual sharing)
  async copyImageToClipboard(imageDataUrl) {
    try {
      if (!navigator.clipboard || !navigator.clipboard.write) {
        throw new Error('Clipboard API not supported');
      }

      const response = await fetch(imageDataUrl);
      const blob = await response.blob();
      
      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': blob })
      ]);

      return { success: true };
    } catch (error) {
      throw error;
    }
  }

  // Method 4: Download image for manual sharing
  downloadImage(imageDataUrl, customerName, receiptNo) {
    const link = document.createElement('a');
    link.download = `${customerName.replace(/\s+/g, '_')}_receipt_${receiptNo}.png`;
    link.href = imageDataUrl;
    
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    return { success: true };
  }

  // Main sharing method - tries best approach based on device capabilities
  async sharePaymentReceipt(phoneNumber, imageDataUrl, paymentData) {
    const results = [];
    
    try {
      // Strategy 1: Try native sharing first (best user experience)
      if (this.isMobile && navigator.share) {
        try {
          const result = await this.shareWithNativeAPI(phoneNumber, imageDataUrl, paymentData);
          if (result.success && !result.downloadImage) {
            return {
              success: true,
              method: 'native_complete',
              message: 'Shared successfully with image and text!'
            };
          }
          results.push(result);
        } catch (error) {
          console.log('Native sharing failed:', error);
        }
      }

      // Strategy 2: WhatsApp URL scheme + download image
      const urlResult = this.openWhatsAppWithIntent(phoneNumber, paymentData, imageDataUrl);
      results.push(urlResult);

      // Strategy 3: Download/copy image for manual sharing
      if (imageDataUrl) {
        if (navigator.clipboard && this.isMobile) {
          try {
            await this.copyImageToClipboard(imageDataUrl);
            results.push({ success: true, method: 'clipboard_copy' });
          } catch (clipError) {
            const downloadResult = this.downloadImage(imageDataUrl, paymentData.customerName, paymentData.receiptNo);
            results.push({ ...downloadResult, method: 'download_fallback' });
          }
        } else {
          const downloadResult = this.downloadImage(imageDataUrl, paymentData.customerName, paymentData.receiptNo);
          results.push({ ...downloadResult, method: 'download' });
        }
      }

      // Determine best success message
      const hasClipboard = results.some(r => r.method === 'clipboard_copy' && r.success);
      const hasDownload = results.some(r => r.method?.includes('download') && r.success);

      if (hasClipboard) {
        return {
          success: true,
          method: 'whatsapp_plus_clipboard',
          message: 'WhatsApp opened and image copied to clipboard! Paste it in the chat.'
        };
      } else if (hasDownload) {
        return {
          success: true,
          method: 'whatsapp_plus_download',
          message: 'WhatsApp opened and image downloaded! Share the downloaded image.'
        };
      } else {
        return {
          success: true,
          method: 'whatsapp_text_only',
          message: 'WhatsApp opened with message text!'
        };
      }

    } catch (error) {
      return {
        success: false,
        error: error.message,
        message: 'Failed to share to WhatsApp. Please try again.'
      };
    }
  }

  // Quick share - just open WhatsApp with text
  quickShareText(phoneNumber, paymentData) {
    const cleanNumber = this.cleanPhoneNumber(phoneNumber);
    const message = this.generatePaymentMessage(paymentData);
    const encodedMessage = encodeURIComponent(message);
    
    window.open(`https://wa.me/${cleanNumber}?text=${encodedMessage}`, '_blank');
    
    return {
      success: true,
      method: 'quick_text',
      message: 'WhatsApp opened with payment message!'
    };
  }
}

// Export singleton instance
export const whatsappIntegration = new WhatsAppIntegration();

// Export utility functions for backward compatibility
export const shareToWhatsApp = (phoneNumber, imageDataUrl, paymentData) => {
  return whatsappIntegration.sharePaymentReceipt(phoneNumber, imageDataUrl, paymentData);
};

export const quickWhatsAppShare = (phoneNumber, paymentData) => {
  return whatsappIntegration.quickShareText(phoneNumber, paymentData);
};