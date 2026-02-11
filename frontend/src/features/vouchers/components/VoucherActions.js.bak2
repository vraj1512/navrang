import React, { useState } from 'react';
import { Download, Share2, Printer, ImageIcon } from 'lucide-react';
import Button from '../../../components/ui/ButtonCustom';
import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';
import { toast } from 'sonner';
import './VoucherActions.css';

const VoucherActions = ({ voucher, voucherRef }) => {
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSharing, setIsSharing] = useState(false);

  const generateImage = async () => {
    if (!voucherRef.current) return null;
    try {
      const canvas = await html2canvas(voucherRef.current, {
        scale: 2,
        useCORS: true,
        logging: false,
        backgroundColor: '#ffffff'
      });
      return canvas.toDataURL('image/png');
    } catch (error) {
      console.error('Image generation failed:', error);
      throw error;
    }
  };

  const handleDownloadPDF = async () => {
    if (!voucherRef.current) return;

    setIsGenerating(true);
    try {
      const imgData = await generateImage();
      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4',
      });

      const imgWidth = 190;
      // Calculate height based on aspect ratio
      const imgProps = pdf.getImageProperties(imgData);
      const imgHeight = (imgProps.height * imgWidth) / imgProps.width;

      pdf.addImage(imgData, 'PNG', 10, 10, imgWidth, imgHeight);
      pdf.save(`Receipt-${voucher.receiptNumber}.pdf`);

      toast.success('PDF downloaded successfully!');
    } catch (error) {
      console.error('PDF generation failed:', error);
      toast.error('Failed to generate PDF');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDownloadImage = async () => {
    if (!voucherRef.current) return;

    setIsGenerating(true);
    try {
      const imgData = await generateImage();
      const link = document.createElement('a');
      link.href = imgData;
      link.download = `Receipt-${voucher.receiptNumber}.png`;
      link.click();
      toast.success('Image downloaded successfully!');
    } catch (error) {
      toast.error('Failed to generate image');
    } finally {
      setIsGenerating(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  /**
   * 🔥 V1-STYLE WhatsApp Sharing with Image
   * Uses Web Share API to share the actual voucher image (not just text)
   * Falls back to text-only WhatsApp link if device doesn't support file sharing
   */
  const handleShareWhatsApp = async () => {
    if (!voucherRef.current) {
      toast.error('Voucher not ready');
      return;
    }

    setIsSharing(true);

    try {
      console.log('🚀 Starting WhatsApp share (V1-style with image)...');

      // Generate image from HTML
      const imgData = await generateImage();

      // Check if Web Share API is available with file support
      if (navigator.share) {
        console.log('📤 Web Share API available, converting to file...');

        // Convert base64 to blob
        const response = await fetch(imgData);
        const blob = await response.blob();
        const file = new File([blob], `Receipt_${voucher.receiptNumber}.png`, {
          type: 'image/png',
          lastModified: Date.now()
        });

        console.log('📦 File created:', file.name, file.size, 'bytes');

        // Share data with image only (cleaner for WhatsApp)
        const shareData = { files: [file] };

        // Check if device can share files
        if (navigator.canShare && navigator.canShare(shareData)) {
          console.log('📤 Opening share sheet with image...');
          await navigator.share(shareData);
          console.log('✅ Share completed');
          toast.success('Select WhatsApp to send the receipt!', { duration: 3000 });
        } else {
          // Device doesn't support file sharing, use text fallback
          console.log('⚠️ Device cannot share files, using text fallback');
          await shareTextOnly();
        }
      } else {
        // Web Share API not available
        console.log('⚠️ Web Share API not available, using text fallback');
        await shareTextOnly();
      }
    } catch (error) {
      console.error('❌ Share error:', error);

      // If user cancelled, don't show error
      if (error.name === 'AbortError') {
        console.log('ℹ️ User cancelled share');
        return;
      }

      // Fallback to text-only sharing
      console.log('⚠️ Share failed, falling back to text');
      await shareTextOnly();
    } finally {
      setIsSharing(false);
    }
  };

  /**
   * Fallback: Text-only WhatsApp sharing
   */
  const shareTextOnly = async () => {
    const message = `*Payment Receipt - Navrang Jewellers*

Receipt #: ${voucher.receiptNumber}
Customer: ${voucher.customerName}
Amount Paid: ₹${voucher.amount.toLocaleString('en-IN')}
Payment Date: ${new Date(voucher.paymentDate).toLocaleDateString('en-IN')}
Payment Method: ${voucher.paymentMethod.toUpperCase()}

Remaining Balance: ₹${voucher.remainingBalance.toLocaleString('en-IN')}

Thank you for your payment!`;

    const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(message)}`;
    window.open(whatsappUrl, '_blank');
    toast.info('WhatsApp opened with text. For image, download and share manually.');
  };

  return (
    <div className="voucher-actions">
      <Button
        variant="outline"
        onClick={handleDownloadPDF}
        loading={isGenerating}
        disabled={isGenerating}
      >
        <Download className="w-4 h-4" />
        Download PDF
      </Button>

      <Button
        variant="outline"
        onClick={handleDownloadImage}
        disabled={isGenerating}
      >
        <ImageIcon className="w-4 h-4" />
        Download Image
      </Button>

      <Button
        variant="whatsapp"
        onClick={handleShareWhatsApp}
        loading={isSharing}
        disabled={isSharing}
      >
        <Share2 className="w-4 h-4" />
        {isSharing ? 'Sharing...' : 'Share WhatsApp'}
      </Button>

      <Button variant="outline" onClick={handlePrint}>
        <Printer className="w-4 h-4" />
        Print
      </Button>
    </div>
  );
};

export default VoucherActions;
