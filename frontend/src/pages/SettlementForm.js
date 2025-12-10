import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import apiClient from "../utils/api";
import { API } from "../App";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Textarea } from "../components/ui/textarea";
import { Card } from "../components/ui/card";
import { toast } from "sonner";
import { Toaster } from "../components/ui/sonner";
import imageCompression from "browser-image-compression";
import jsPDF from "jspdf";
import { ChevronLeft, X, ZoomIn } from 'lucide-react';

// Company Details for Voucher
const COMPANY_DETAILS = {
  name: "Navrang Jewellers",
  address: "Choksi Bazar, Junagadh, Gujarat 362001",
  gst: "24AAKFN2459A1ZK",
  phone: "9429159819 / 9898235406",
  email: "contact@navrangjewellers.com"
};

const SettlementForm = () => {
  const navigate = useNavigate();
  const [suppliers, setSuppliers] = useState([]);
  const [ledger, setLedger] = useState([]);
  const [selectedSupplier, setSelectedSupplier] = useState(null);
  const [settlementType, setSettlementType] = useState("");
  const [amount, setAmount] = useState("");
  const [ratePerGram, setRatePerGram] = useState("11150");
  const [notes, setNotes] = useState("");
  const [voucherImage, setVoucherImage] = useState("");
  const [uploadingVoucher, setUploadingVoucher] = useState(false);

  // 🎨 Voucher Modal State
  const [showVoucherModal, setShowVoucherModal] = useState(false);
  const [insuranceValue, setInsuranceValue] = useState("");
  const [selectedCourier, setSelectedCourier] = useState("");

  // Courier options - Updated list
  const courierOptions = [
    "Amrut Kanti",
    "Chandrakantbhai Parmar",
    "Maheshbhai Rajpara",
    "Jayeshbhai",
    "K. Ratanlal"
  ];

  useEffect(() => {
    fetchSuppliers();
    fetchLedger();
  }, []);

  const fetchSuppliers = async () => {
    try {
      const response = await apiClient.get('/suppliers');
      console.log('📦 Suppliers response:', response);
      console.log('📦 Suppliers data:', response.data);
      console.log('📦 Is array?', Array.isArray(response.data));

      // Ensure we always set an array
      // Check for paginated response with items array first
      if (response.data && Array.isArray(response.data.items)) {
        console.log('✅ Found suppliers in response.data.items');
        setSuppliers(response.data.items);
      } else if (Array.isArray(response.data)) {
        console.log('✅ Response.data is array');
        setSuppliers(response.data);
      } else if (response.data && Array.isArray(response.data.data)) {
        console.log('✅ Found suppliers in response.data.data');
        setSuppliers(response.data.data);
      } else if (response.data && typeof response.data === 'object') {
        console.log('⚠️ Response is object, wrapping in array');
        setSuppliers([response.data]);
      } else {
        console.warn('⚠️ Suppliers response is not an array, defaulting to []');
        setSuppliers([]);
      }
    } catch (error) {
      console.error("Error fetching suppliers:", error);
      const errorMsg = error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to load suppliers: ${errorMsg}`);
      setSuppliers([]); // Always set to empty array on error
    }
  };

  const fetchLedger = async () => {
    try {
      const response = await apiClient.get('/ledger');
      console.log('📊 Ledger response:', response);
      console.log('📊 Ledger data:', response.data);
      console.log('📊 Is array?', Array.isArray(response.data));

      // Ensure we always set an array
      if (Array.isArray(response.data)) {
        setLedger(response.data);
      } else if (response.data && Array.isArray(response.data.data)) {
        setLedger(response.data.data);
      } else if (response.data && typeof response.data === 'object') {
        setLedger([response.data]);
      } else {
        console.warn('⚠️ Ledger response is not an array, defaulting to []');
        setLedger([]);
      }
    } catch (error) {
      console.error("Error fetching ledger:", error);
      const errorMsg = error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to load ledger: ${errorMsg}`);
      setLedger([]); // Always set to empty array on error
    }
  };

  const getCurrentBalance = () => {
    if (!selectedSupplier) return { fine: 0, cash: 0 };
    const supplierLedger = ledger.find(l => l.supplier_id === selectedSupplier.id);
    return {
      fine: supplierLedger?.total_fine_pending || 0,
      cash: supplierLedger?.total_cash_pending || 0
    };
  };

  const calculateNewBalance = () => {
    const current = getCurrentBalance();
    let newFine = current.fine;
    let newCash = current.cash;

    if (!amount || !settlementType) return { newFine, newCash };

    const amountNum = parseFloat(amount);

    if (settlementType === "fine_metal") {
      newFine = current.fine - amountNum;
    } else if (settlementType === "rate_cut") {
      newFine = current.fine - amountNum;  // Subtract from fine metal
      const rate = parseFloat(ratePerGram);
      const cashEquivalent = amountNum * rate;
      newCash = current.cash + cashEquivalent;
    } else if (settlementType === "money") {
      newCash = current.cash - amountNum;
    }

    return { newFine, newCash };
  };

  // CRITICAL FIX: Image compression function (copied from JewelleryEntry)
  const compressImage = async (file) => {
    const options = {
      maxSizeMB: 1,
      maxWidthOrHeight: 1920,
      useWebWorker: true,
      quality: 0.85,
      preserveExif: false,
    };

    try {
      const compressedFile = await imageCompression(file, options);
      return compressedFile;
    } catch (error) {
      console.error('Error compressing image:', error);
      toast.error("Image compression failed, using original");
      return file;
    }
  };

  const handleVoucherImageUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validate file type
    const validTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!validTypes.includes(file.type)) {
      toast.error('Please upload a valid image (JPEG, PNG, or WebP)');
      return;
    }

    // Validate file size (10MB limit)
    if (file.size > 10 * 1024 * 1024) {
      toast.error('Image size must be less than 10MB');
      return;
    }

    setUploadingVoucher(true);

    // CRITICAL FIX: Add compression with loading toast
    const loadingToastId = toast.loading("Compressing image...");

    try {
      // Compress the image first
      const compressedFile = await compressImage(file);

      // Update toast
      toast.loading("Uploading to cloud...", { id: loadingToastId });

      // Create proper file object
      const finalFile = new File(
        [compressedFile],
        file.name,
        {
          type: file.type,
          lastModified: Date.now()
        }
      );

      const formData = new FormData();
      formData.append('file', finalFile);

      const response = await apiClient.post('/upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setVoucherImage(response.data.url);
      toast.success('✅ Voucher uploaded & compressed!', { id: loadingToastId });
    } catch (error) {
      console.error('Error uploading voucher:', error);
      const errorMsg = error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to upload voucher: ${errorMsg}`, { id: loadingToastId });
    } finally {
      setUploadingVoucher(false);
    }
  };

  // Generate A4 Settlement Voucher PDF
  const generateVoucherPDF = async (insuranceVal, courier) => {
    if (!selectedSupplier || !settlementType || !amount) {
      toast.error("Missing required information for voucher");
      return null;
    }

    if (!insuranceVal || !courier) {
      toast.error("Insurance value and courier are required");
      return null;
    }

    const doc = new jsPDF('p', 'mm', 'a4');
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 15;
    let yPosition = margin;

    // Helper function to add centered text
    const addCenteredText = (text, y, fontSize = 12, style = 'normal', color = [0, 0, 0]) => {
      doc.setFontSize(fontSize);
      doc.setFont('helvetica', style);
      doc.setTextColor(...color);
      const textWidth = doc.getTextWidth(text);
      doc.text(text, (pageWidth - textWidth) / 2, y);
    };

    // Decorative Border
    doc.setDrawColor(16, 185, 129); // Emerald
    doc.setLineWidth(1.5);
    doc.rect(margin - 5, margin - 5, pageWidth - 2 * margin + 10, pageHeight - 2 * margin + 10);

    // Inner border accent
    doc.setDrawColor(234, 179, 8); // Gold
    doc.setLineWidth(0.5);
    doc.rect(margin - 3, margin - 3, pageWidth - 2 * margin + 6, pageHeight - 2 * margin + 6);

    // Header - Company Details with gradient effect
    doc.setFillColor(16, 185, 129); // Emerald
    doc.rect(margin - 5, margin - 5, pageWidth - 2 * margin + 10, 45, 'F');

    // Gold accent bar
    doc.setFillColor(234, 179, 8); // Gold
    doc.rect(margin - 5, margin + 40, pageWidth - 2 * margin + 10, 3, 'F');

    // Company name with large font
    doc.setTextColor(255, 255, 255);
    addCenteredText('✦ NAVRANG JEWELLERS ✦', yPosition + 10, 26, 'bold', [255, 255, 255]);
    yPosition += 15;

    // Subtitle
    addCenteredText('Trusted Since Generations', yPosition + 5, 9, 'italic', [234, 179, 8]);
    yPosition += 10;

    // Contact details
    addCenteredText(COMPANY_DETAILS.address, yPosition + 3, 10, 'normal', [255, 255, 255]);
    yPosition += 7;
    addCenteredText(`GST: ${COMPANY_DETAILS.gst} | ☎ ${COMPANY_DETAILS.phone}`, yPosition, 9, 'normal', [255, 255, 255]);

    // Reset text color
    doc.setTextColor(0, 0, 0);
    yPosition += 20;

    // Title with decorative elements
    doc.setFillColor(234, 179, 8, 0.1); // Light gold background
    doc.rect(margin, yPosition, pageWidth - 2 * margin, 15, 'F');
    addCenteredText('━━━  SETTLEMENT VOUCHER  ━━━', yPosition + 10, 20, 'bold', [16, 185, 129]);
    yPosition += 20;

    // Voucher Details with boxes
    const currentDate = new Date().toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
    const voucherNo = `NJ/${new Date().getFullYear()}/${Math.floor(Math.random() * 10000).toString().padStart(4, '0')}`;

    // Voucher number and date boxes
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(16, 185, 129);
    doc.setLineWidth(0.5);

    // Voucher No box
    doc.rect(margin, yPosition, (pageWidth - 2 * margin) / 2 - 2, 12, 'FD');
    doc.setFontSize(10);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(16, 185, 129);
    doc.text('Voucher No:', margin + 3, yPosition + 8);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(0, 0, 0);
    doc.text(voucherNo, margin + 30, yPosition + 8);

    // Date box
    doc.rect((pageWidth - 2 * margin) / 2 + margin + 2, yPosition, (pageWidth - 2 * margin) / 2 - 2, 12, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(16, 185, 129);
    doc.text('Date:', (pageWidth - 2 * margin) / 2 + margin + 5, yPosition + 8);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(0, 0, 0);
    doc.text(currentDate, (pageWidth - 2 * margin) / 2 + margin + 18, yPosition + 8);

    yPosition += 18;

    // Supplier Details Box with professional design
    doc.setFillColor(252, 252, 253);
    doc.setDrawColor(16, 185, 129);
    doc.setLineWidth(1);

    const supplierBoxHeight = 42 +
      (selectedSupplier.address ? 6 : 0) +
      (selectedSupplier.gst_number ? 6 : 0) +
      (selectedSupplier.contact || selectedSupplier.phone ? 6 : 0);

    doc.rect(margin, yPosition, pageWidth - 2 * margin, supplierBoxHeight, 'FD');

    // Header bar for supplier section
    doc.setFillColor(16, 185, 129);
    doc.rect(margin, yPosition, pageWidth - 2 * margin, 10, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(255, 255, 255);
    doc.text('TO: SUPPLIER DETAILS', margin + 5, yPosition + 7);

    yPosition += 16;
    doc.setTextColor(0, 0, 0);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('Name:', margin + 5, yPosition);
    doc.setFont('helvetica', 'normal');
    doc.text(selectedSupplier.name, margin + 25, yPosition);
    yPosition += 6;

    if (selectedSupplier.address) {
      doc.setFont('helvetica', 'bold');
      doc.text('Address:', margin + 5, yPosition);
      doc.setFont('helvetica', 'normal');
      const addressText = doc.splitTextToSize(selectedSupplier.address, pageWidth - 2 * margin - 35);
      doc.text(addressText, margin + 25, yPosition);
      yPosition += addressText.length * 5 + 1;
    }
    if (selectedSupplier.gst_number) {
      doc.setFont('helvetica', 'bold');
      doc.text('GST No:', margin + 5, yPosition);
      doc.setFont('helvetica', 'normal');
      doc.text(selectedSupplier.gst_number, margin + 25, yPosition);
      yPosition += 6;
    }
    if (selectedSupplier.contact || selectedSupplier.phone) {
      doc.setFont('helvetica', 'bold');
      doc.text('Phone:', margin + 5, yPosition);
      doc.setFont('helvetica', 'normal');
      doc.text(selectedSupplier.contact || selectedSupplier.phone, margin + 25, yPosition);
      yPosition += 6;
    }

    yPosition += 12;

    // Gold Details Section with premium design
    doc.setFillColor(16, 185, 129);
    doc.setLineWidth(1.5);
    doc.rect(margin, yPosition, pageWidth - 2 * margin, 65, 'FD');

    // Header bar
    doc.setFillColor(234, 179, 8);
    doc.rect(margin, yPosition, pageWidth - 2 * margin, 12, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(255, 255, 255);
    addCenteredText('⬥ GOLD SHIPMENT DETAILS ⬥', yPosition + 8, 14, 'bold', [255, 255, 255]);

    yPosition += 20;
    doc.setFillColor(16, 185, 129);
    doc.rect(margin, yPosition, pageWidth - 2 * margin, 45, 'F');

    // Fine Weight
    doc.setFontSize(13);
    doc.setFont('helvetica', 'bold');
    doc.text('Fine Gold (999 purity):', margin + 10, yPosition + 10);
    doc.setFontSize(16);
    doc.text(`${amount} gm`, pageWidth - margin - 45, yPosition + 10);

    // Divider line
    doc.setDrawColor(255, 255, 255);
    doc.setLineWidth(0.3);
    doc.line(margin + 5, yPosition + 15, pageWidth - margin - 5, yPosition + 15);

    // Insurance Value
    yPosition += 20;
    doc.setFontSize(13);
    doc.setFont('helvetica', 'bold');
    doc.text('Insured Value:', margin + 10, yPosition);
    doc.setFontSize(16);
    doc.text(`₹ ${parseFloat(insuranceVal).toLocaleString('en-IN')}`, pageWidth - margin - 65, yPosition);

    // Divider line
    doc.line(margin + 5, yPosition + 5, pageWidth - margin - 5, yPosition + 5);

    // Courier
    yPosition += 15;
    doc.setFontSize(13);
    doc.setFont('helvetica', 'bold');
    doc.text('Via Courier:', margin + 10, yPosition);
    doc.setFontSize(14);
    doc.text(courier, pageWidth - margin - 60, yPosition);

    yPosition += 15;

    // Notes
    doc.setTextColor(0, 0, 0);
    if (notes) {
      yPosition += 10;
      doc.setFillColor(255, 251, 235);
      doc.setDrawColor(234, 179, 8);
      doc.setLineWidth(0.5);

      const splitNotes = doc.splitTextToSize(notes, pageWidth - 2 * margin - 10);
      const notesHeight = splitNotes.length * 5 + 12;

      doc.rect(margin, yPosition, pageWidth - 2 * margin, notesHeight, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(234, 179, 8);
      doc.text('Notes:', margin + 5, yPosition + 7);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(60, 60, 60);
      doc.text(splitNotes, margin + 5, yPosition + 15);

      yPosition += notesHeight + 5;
    }

    // Signatures section with professional design
    yPosition = pageHeight - 55;
    doc.setDrawColor(16, 185, 129);
    doc.setLineWidth(0.5);

    // Left signature box
    doc.rect(margin, yPosition, 70, 35);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(16, 185, 129);
    doc.text('SUPPLIER', margin + 2, yPosition - 2);

    yPosition += 28;
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.3);
    doc.line(margin + 5, yPosition, margin + 65, yPosition);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(0, 0, 0);
    doc.text('Signature & Stamp', margin + 15, yPosition + 4);

    // Right signature box
    yPosition = pageHeight - 55;
    const rightBoxX = pageWidth - margin - 70;
    doc.setDrawColor(16, 185, 129);
    doc.setLineWidth(0.5);
    doc.rect(rightBoxX, yPosition, 70, 35);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(16, 185, 129);
    doc.text('NAVRANG JEWELLERS', rightBoxX + 2, yPosition - 2);

    yPosition += 28;
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.3);
    doc.line(rightBoxX + 5, yPosition, rightBoxX + 65, yPosition);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(0, 0, 0);
    doc.text('Authorized Signatory', rightBoxX + 8, yPosition + 4);

    // Footer with decorative border
    doc.setDrawColor(234, 179, 8);
    doc.setLineWidth(0.8);
    doc.line(margin, pageHeight - 15, pageWidth - margin, pageHeight - 15);

    doc.setFontSize(8);
    doc.setTextColor(100, 100, 100);
    addCenteredText('✦ This is a computer-generated voucher ✦', pageHeight - 10, 8, 'italic', [100, 100, 100]);
    addCenteredText('Thank you for your valuable business partnership!', pageHeight - 6, 8, 'normal', [16, 185, 129]);

    // Generate PDF blob
    const pdfBlob = doc.output('blob');
    const fileName = `Settlement_${selectedSupplier.name.replace(/\s+/g, '_')}_${currentDate.replace(/\s+/g, '_')}.pdf`;

    // Download PDF for user
    doc.save(fileName);

    // Upload PDF to cloud storage
    try {
      const formData = new FormData();
      const pdfFile = new File([pdfBlob], fileName, { type: 'application/pdf' });
      formData.append('file', pdfFile);

      const uploadToast = toast.loading('Uploading voucher to cloud...');
      const response = await apiClient.post('/upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      toast.success('✅ Voucher generated & uploaded!', { id: uploadToast });
      return response.data.url; // Return the uploaded PDF URL
    } catch (error) {
      console.error('Error uploading voucher PDF:', error);
      toast.error('Voucher generated but failed to upload to cloud');
      return null;
    }
  };

  // 🎯 NEW: Download settlement PDF
  const downloadSettlementPDF = async (settlementId) => {
    try {
      const response = await apiClient.get(`/exports/settlement/${settlementId}/pdf`, {
        responseType: 'blob'
      });

      const blob = new Blob([response.data], { type: 'application/pdf' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `settlement_${settlementId}_${new Date().toISOString().split('T')[0]}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);

      toast.success("PDF downloaded successfully!");
    } catch (error) {
      console.error("Error downloading PDF:", error);
      toast.error("Failed to download PDF");
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!selectedSupplier || !settlementType || !amount) {
      toast.error("Please fill all required fields");
      return;
    }

    try {
      const settlementData = {
        supplier_id: selectedSupplier.id,
        supplier_name: selectedSupplier.name,
        settlement_type: settlementType,
        amount: parseFloat(amount),
        rate_per_gram: settlementType === "rate_cut" ? parseFloat(ratePerGram) || null : null,
        cash_paid: settlementType === "money" ? parseFloat(amount) : null,
        notes: notes || null,  // Send null instead of empty string
        voucher_image: voucherImage || null
      };

      // CRITICAL FIX: Log settlement data for debugging
      console.log("💰 Submitting settlement:", settlementData);

      const response = await apiClient.post('/settlements', settlementData);
      const createdSettlement = response.data;

      // 🎯 NEW: Show success with PDF download option
      toast.success(
        <div>
          <p>Settlement recorded successfully!</p>
          <button
            onClick={() => downloadSettlementPDF(createdSettlement.id)}
            className="mt-2 px-3 py-1 bg-blue-500 hover:bg-blue-600 text-white rounded text-sm"
          >
            📄 Download PDF Voucher
          </button>
        </div>,
        { duration: 10000 }
      );

      // Reset form
      setSelectedSupplier(null);
      setSettlementType("");
      setAmount("");
      setRatePerGram("11150");
      setNotes("");
      setVoucherImage("");

      // Refresh ledger
      fetchLedger();
    } catch (error) {
      console.error("Error recording settlement:", error);
      console.error("Full error object:", JSON.stringify(error.response?.data, null, 2));
      const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || "Unknown error";
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
      toast.error(`Failed to record settlement: ${errorMsg}`);
    }
  };

  // Handle submit with voucher - show modal first
  const handleSubmitWithVoucher = (e) => {
    e.preventDefault();

    if (!selectedSupplier || !settlementType || !amount) {
      toast.error("Please fill all required fields");
      return;
    }

    // Show modal to collect insurance value and courier
    setShowVoucherModal(true);
  };

  // Handle voucher modal confirmation
  const handleVoucherConfirm = async () => {
    if (!insuranceValue || parseFloat(insuranceValue) <= 0) {
      toast.error("Please enter a valid insurance value");
      return;
    }

    if (!selectedCourier) {
      toast.error("Please select a courier");
      return;
    }

    try {
      setShowVoucherModal(false);

      // FIX: Removed cloud upload - just save settlement data
      // PDF will be generated on-demand when user clicks download button

      const settlementData = {
        supplier_id: selectedSupplier.id,
        supplier_name: selectedSupplier.name,
        settlement_type: settlementType,
        amount: parseFloat(amount),
        rate_per_gram: settlementType === "rate_cut" ? parseFloat(ratePerGram) || null : null,
        cash_paid: settlementType === "money" ? parseFloat(amount) : null,
        notes: notes || null,
        voucher_image: voucherImage || null,
        insurance_value: parseFloat(insuranceValue),
        courier: selectedCourier
      };

      console.log("💰 Submitting settlement with voucher:", settlementData);

      const response = await apiClient.post('/settlements', settlementData);
      const createdSettlement = response.data;

      // 🎯 Show success with PDF download option
      toast.success(
        <div>
          <p>Settlement recorded successfully!</p>
          <button
            onClick={() => downloadSettlementPDF(createdSettlement.id)}
            className="mt-2 px-3 py-1 bg-blue-500 hover:bg-blue-600 text-white rounded text-sm"
          >
            📄 Download PDF Voucher
          </button>
        </div>,
        { duration: 10000 }
      );

      // Reset form and modal state
      setSelectedSupplier(null);
      setSettlementType("");
      setAmount("");
      setRatePerGram("11150");
      setNotes("");
      setVoucherImage("");
      setInsuranceValue("");
      setSelectedCourier("");

      // Refresh ledger
      fetchLedger();
    } catch (error) {
      console.error("Error recording settlement:", error);
      console.error("Full error object:", JSON.stringify(error.response?.data, null, 2));
      const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || "Unknown error";
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
      toast.error(`Failed to record settlement: ${errorMsg}`);
    }
  };

  const balance = getCurrentBalance();
  const newBalance = calculateNewBalance();

  // Image modal state
  const [imageModal, setImageModal] = useState({ open: false, url: "", title: "" });

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-50 to-gray-100">
      <Toaster position="top-right" />

      {/* Modern Header - Mobile Responsive */}
      <div className="bg-gradient-to-r from-amber-700 via-amber-600 to-orange-600 text-white shadow-lg">
        <div className="container mx-auto px-4 sm:px-6 py-6">
          <button
            onClick={() => navigate("/")}
            className="flex items-center text-white/90 hover:text-white mb-4 transition-colors"
            data-testid="back-to-dashboard-btn"
          >
            <ChevronLeft className="w-5 h-5 mr-1" />
            <span className="text-sm font-medium">Back to Dashboard</span>
          </button>
          <h1 className="text-3xl font-bold tracking-tight">Record Settlement</h1>
          <p className="text-amber-100 mt-1">Pay suppliers for received jewellery</p>
        </div>
      </div>

      <div className="container mx-auto px-4 sm:px-6 py-6 sm:py-8 max-w-4xl">
        <form onSubmit={handleSubmit}>
          {/* Select Supplier */}
          <Card className="bg-white dark:bg-gray-800 p-8 rounded-2xl shadow-xl border-2 border-amber-200 mb-8">
            <h2 className="text-2xl font-bold text-amber-900 mb-6" style={{ fontFamily: "'Playfair Display', serif" }}>
              Select Supplier
            </h2>
            
            <div>
              <Label className="label-text">Supplier Name *</Label>
              <select
                value={selectedSupplier?.id || ""}
                onChange={(e) => {
                  const supplier = suppliers.find(s => s.id === e.target.value);
                  setSelectedSupplier(supplier);
                }}
                className="input-field"
                data-testid="supplier-select"
                required
              >
                <option value="">Select Supplier</option>
                {Array.isArray(suppliers) && suppliers.map(supplier => (
                  <option key={supplier.id} value={supplier.id}>
                    {supplier.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Current Balance */}
            {selectedSupplier && (
              <div className="mt-6 p-6 bg-amber-50 rounded-xl">
                <h3 className="text-xl font-bold text-amber-900 mb-4">Current Balance:</h3>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className="text-amber-700 mb-2">Fine Payable:</p>
                    <p className="text-3xl font-bold text-amber-900">{balance.fine}g</p>
                  </div>
                  <div>
                    <p className="text-amber-700 mb-2">Cash Payable:</p>
                    <p className="text-3xl font-bold text-amber-900">₹{balance.cash}</p>
                  </div>
                </div>
              </div>
            )}
          </Card>

          {/* Settlement Details */}
          {selectedSupplier && (
            <Card className="bg-white dark:bg-gray-800 p-8 rounded-2xl shadow-xl border-2 border-amber-200 mb-8 fade-in">
              <h2 className="text-2xl font-bold text-amber-900 mb-6" style={{ fontFamily: "'Playfair Display', serif" }}>
                Settlement Details
              </h2>

              <div className="space-y-6">
                {/* Settlement Type */}
                <div>
                  <Label className="label-text">Settlement Type *</Label>
                  <select
                    value={settlementType}
                    onChange={(e) => setSettlementType(e.target.value)}
                    className="input-field"
                    data-testid="settlement-type-select"
                    required
                  >
                    <option value="">Select Type</option>
                    <option value="fine_metal">Fine Metal (999 eqv)</option>
                    <option value="rate_cut">Rate Cut ₹</option>
                    <option value="money">Money ₹</option>
                  </select>
                </div>

                {/* Amount */}
                <div>
                  <Label className="label-text">
                    Amount * 
                    {settlementType === "fine_metal" && " (in grams)"}
                    {settlementType === "rate_cut" && " (in grams to convert)"}
                    {settlementType === "money" && " (in ₹)"}
                  </Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="input-field"
                    placeholder="0.00"
                    data-testid="amount-input"
                    required
                  />
                </div>

                {/* Rate Per Gram (for rate_cut) */}
                {settlementType === "rate_cut" && (
                  <div>
                    <Label className="label-text">Rate Per Gram (₹) *</Label>
                    <Input
                      type="number"
                      step="0.01"
                      value={ratePerGram}
                      onChange={(e) => setRatePerGram(e.target.value)}
                      className="input-field"
                      placeholder="11150"
                      data-testid="rate-per-gram-input"
                      required
                    />
                  </div>
                )}

                {/* Notes */}
                <div>
                  <Label className="label-text">Notes (Optional)</Label>
                  <Textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="input-field min-h-[100px]"
                    placeholder="Any additional notes..."
                    data-testid="notes-input"
                  />
                </div>

                {/* Voucher Image Upload (Optional) */}
                <div>
                  <Label className="label-text">Settlement Voucher/Receipt (Optional)</Label>
                  <p className="text-sm text-gray-600 dark:text-gray-400 mb-2">
                    Upload voucher or receipt if supplier provided one
                  </p>
                  <div className="flex items-center gap-4">
                    <Input
                      type="file"
                      accept="image/jpeg,image/jpg,image/png,image/webp"
                      onChange={handleVoucherImageUpload}
                      disabled={uploadingVoucher}
                      className="input-field"
                      data-testid="voucher-image-input"
                    />
                    {uploadingVoucher && (
                      <div className="flex items-center gap-2 text-amber-600">
                        <svg className="animate-spin h-5 w-5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                        </svg>
                        <span className="text-sm">Uploading...</span>
                      </div>
                    )}
                  </div>
                  {voucherImage && (
                    <div className="mt-3 p-4 bg-green-50 dark:bg-green-900/20 rounded-lg border border-green-200 dark:border-green-700">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <svg className="w-6 h-6 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                          </svg>
                          <span className="text-sm font-medium text-green-800 dark:text-green-300">Voucher uploaded successfully</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <a
                            href={voucherImage}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-sm text-blue-600 hover:text-blue-800 underline"
                          >
                            View
                          </a>
                          <button
                            type="button"
                            onClick={() => setVoucherImage("")}
                            className="text-sm text-red-600 hover:text-red-800 font-medium"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* New Balance Preview */}
                {settlementType && amount && (
                  <div className="p-6 bg-green-50 rounded-xl border-2 border-green-200">
                    <h3 className="text-xl font-bold text-green-900 mb-4">After Settlement:</h3>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <p className="text-green-700 mb-2">Fine Payable:</p>
                        <p className="text-3xl font-bold text-green-900">{newBalance.newFine.toFixed(3)}g</p>
                      </div>
                      <div>
                        <p className="text-green-700 mb-2">Cash Payable:</p>
                        <p className="text-3xl font-bold text-green-900">₹{newBalance.newCash.toFixed(2)}</p>
                      </div>
                    </div>

                    {settlementType === "fine_metal" && (
                      <p className="text-sm text-green-700 mt-4">
                        ✓ Subtracting {amount}g fine metal from balance
                      </p>
                    )}
                    {settlementType === "rate_cut" && (
                      <p className="text-sm text-green-700 mt-4">
                        ✓ Converting {amount}g at ₹{ratePerGram}/g = ₹{(parseFloat(amount) * parseFloat(ratePerGram)).toFixed(2)} added to cash payable
                      </p>
                    )}
                    {settlementType === "money" && (
                      <p className="text-sm text-green-700 mt-4">
                        ✓ Subtracting ₹{amount} from cash payable
                      </p>
                    )}
                  </div>
                )}
              </div>
            </Card>
          )}

          {/* Submit Buttons */}
          {selectedSupplier && (
            <div className="flex flex-col sm:flex-row justify-center gap-4">
              <Button
                type="submit"
                className="btn-primary text-xl sm:text-2xl py-4 sm:py-6 px-8 sm:px-12 bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-700 hover:to-orange-700"
                data-testid="submit-settlement-btn"
              >
                💰 Record Settlement
              </Button>
              <Button
                type="button"
                onClick={handleSubmitWithVoucher}
                className="btn-primary text-xl sm:text-2xl py-4 sm:py-6 px-8 sm:px-12 bg-gradient-to-r from-emerald-600 to-green-600 hover:from-emerald-700 hover:to-green-700"
                data-testid="submit-with-voucher-btn"
              >
                📄 Record with Voucher
              </Button>
            </div>
          )}
        </form>

        {/* 🎨 Voucher Modal - Insurance Value & Courier Selection */}
        {showVoucherModal && (
          <div className="fixed inset-0 bg-black/50 dark:bg-black/70 flex items-center justify-center z-50 p-4 backdrop-blur-sm">
            <Card className="max-w-md w-full p-8 border-2 border-emerald-500 shadow-2xl">
              <div className="mb-6">
                <h3 className="text-2xl font-bold text-amber-900 dark:text-amber-100 mb-2" style={{ fontFamily: "'Playfair Display', serif" }}>
                  Voucher Details
                </h3>
                <p className="text-sm text-amber-700 dark:text-amber-300">
                  Enter insurance value and select courier for shipment voucher
                </p>
              </div>

              <div className="space-y-6">
                {/* Gold Details Summary */}
                <div className="p-4 bg-amber-50 dark:bg-gray-700 rounded-lg border border-amber-200 dark:border-amber-700">
                  <p className="text-sm font-semibold text-amber-900 dark:text-amber-100 mb-2">
                    Shipment Details:
                  </p>
                  <p className="text-lg font-bold text-emerald-700 dark:text-emerald-400">
                    {amount}g Fine Gold (999 purity)
                  </p>
                  <p className="text-sm text-amber-700 dark:text-amber-300">
                    To: {selectedSupplier?.name}
                  </p>
                </div>

                {/* Insurance Value Input */}
                <div>
                  <Label className="label-text">Insurance Value (₹) *</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={insuranceValue}
                    onChange={(e) => setInsuranceValue(e.target.value)}
                    className="input-field"
                    placeholder="Enter insurance value in INR"
                    autoFocus
                    required
                  />
                  <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">
                    Total declared value for insurance purposes
                  </p>
                </div>

                {/* Courier Selection */}
                <div>
                  <Label className="label-text">Select Courier *</Label>
                  <select
                    value={selectedCourier}
                    onChange={(e) => setSelectedCourier(e.target.value)}
                    className="input-field"
                    required
                  >
                    <option value="">Choose courier service</option>
                    {courierOptions.map((courier) => (
                      <option key={courier} value={courier}>
                        {courier}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Action Buttons */}
                <div className="flex gap-3 mt-8">
                  <Button
                    type="button"
                    onClick={handleVoucherConfirm}
                    className="flex-1 bg-gradient-to-r from-emerald-600 to-green-600 hover:from-emerald-700 hover:to-green-700 text-white px-6 py-3 text-lg"
                    disabled={!insuranceValue || !selectedCourier}
                  >
                    ✓ Generate Voucher
                  </Button>
                  <Button
                    type="button"
                    onClick={() => {
                      setShowVoucherModal(false);
                      setInsuranceValue("");
                      setSelectedCourier("");
                    }}
                    className="flex-1 bg-muted hover:bg-muted/80 px-6 py-3 text-lg"
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            </Card>
          </div>
        )}
      </div>

      {/* Image Preview Modal - Better UI */}
      {imageModal.open && (
        <div
          className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-fadeIn"
          onClick={() => setImageModal({ open: false, url: "", title: "" })}
        >
          <div className="relative max-w-4xl max-h-[90vh] w-full">
            {/* Close Button */}
            <button
              onClick={(e) => {
                e.stopPropagation();
                setImageModal({ open: false, url: "", title: "" });
              }}
              className="absolute -top-12 right-0 bg-white/10 hover:bg-white/20 text-white p-2 rounded-lg backdrop-blur-sm transition-colors"
            >
              <X className="w-6 h-6" />
            </button>

            {/* Title */}
            {imageModal.title && (
              <div className="absolute -top-12 left-0 bg-white/10 backdrop-blur-sm text-white px-4 py-2 rounded-lg">
                <p className="font-medium">{imageModal.title}</p>
              </div>
            )}

            {/* Image */}
            <img
              src={imageModal.url}
              alt={imageModal.title}
              className="w-full h-auto max-h-[90vh] object-contain rounded-lg shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            />
          </div>
        </div>
      )}

      <style jsx>{`
        @keyframes fadeIn {
          from {
            opacity: 0;
          }
          to {
            opacity: 1;
          }
        }
        .animate-fadeIn {
          animation: fadeIn 0.2s ease-out;
        }
      `}</style>
    </div>
  );
};

export default SettlementForm;