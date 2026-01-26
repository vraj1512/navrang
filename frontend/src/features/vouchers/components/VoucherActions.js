import React, { useState } from 'react';
import { Download, Share2, Printer, ImageIcon } from 'lucide-react';
import Button from '../../../components/ui/ButtonCustom';
import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';
import { toast } from 'sonner';
import './VoucherActions.css';

const VoucherActions = ({ voucher, voucherRef }) => {
  const [isGenerating, setIsGenerating] = useState(false);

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

  const handleShareWhatsApp = async () => {
    const message = `
*Payment Receipt - Navrang Jewellers*

Receipt #: ${voucher.receiptNumber}
Customer: ${voucher.customerName}
Amount Paid: ₹${voucher.amount.toLocaleString('en-IN')}
Payment Date: ${new Date(voucher.paymentDate).toLocaleDateString('en-IN')}
Payment Method: ${voucher.paymentMethod.toUpperCase()}

Remaining Balance: ₹${voucher.remainingBalance.toLocaleString('en-IN')}

Thank you for your payment!
`.trim();

    // In a real mobile environment, we might try to share the image via Web Share API
    // For now, we'll just open WhatsApp with the text
    const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(message)}`;
    window.open(whatsappUrl, '_blank');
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

      <Button variant="whatsapp" onClick={handleShareWhatsApp}>
        <Share2 className="w-4 h-4" />
        Share WhatsApp
      </Button>

      <Button variant="outline" onClick={handlePrint}>
        <Printer className="w-4 h-4" />
        Print
      </Button>
    </div>
  );
};

export default VoucherActions;
