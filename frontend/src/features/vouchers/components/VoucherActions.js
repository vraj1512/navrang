import React, { useState } from 'react';
import { Download, Share2, Printer } from 'lucide-react';
import Button from '../../../components/ui/Button';
import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';
import { toast } from 'react-toastify';
import './VoucherActions.css';

const VoucherActions = ({ voucher, voucherRef }) => {
  const [isGenerating, setIsGenerating] = useState(false);

  const handleDownloadPDF = async () => {
    if (!voucherRef.current) return;

    setIsGenerating(true);
    try {
      const canvas = await html2canvas(voucherRef.current, {
        scale: 2,
        useCORS: true,
        logging: false,
      });

      const imgData = canvas.toDataURL('image/png');
      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4',
      });

      const imgWidth = 190;
      const imgHeight = (canvas.height * imgWidth) / canvas.width;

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

      <Button variant="outline" onClick={handleShareWhatsApp}>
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
