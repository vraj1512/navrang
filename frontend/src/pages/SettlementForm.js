import React, { useState, useEffect, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { getSettlementAmountError, moneyToFineRate } from "../features/settlements/settlementValidation";
import apiClient from "../utils/api";
import { convertToApiUrl } from "../utils/imageUtils";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Textarea } from "../components/ui/textarea";
import { Card } from "../components/ui/card";
import { toast } from "sonner";
import { compressImageFile } from "../utils/imageCompress";
import {
  Check,
  ChevronRight,
  ChevronLeft,
  Upload,
  X,
  AlertCircle,
  CheckCircle,
  Users,
  DollarSign,
  Truck,
  Eye
} from 'lucide-react';

// A negative payable is an advance held WITH the supplier, not a minus sign to
// read aloud. Show the absolute figure and name it as business instead.
const fineWord = (value) => (value < 0 ? 'Advance Metal With Supplier' : 'Fine Payable');
const cashWord = (value) => (value < 0 ? 'Advance With Supplier' : 'Cash Payable');

const SettlementForm = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [currentStep, setCurrentStep] = useState(1);
  const [suppliers, setSuppliers] = useState([]);
  const [ledger, setLedger] = useState([]);
  const [selectedSupplier, setSelectedSupplier] = useState(null);
  const [settlementType, setSettlementType] = useState("");
  const [amount, setAmount] = useState("");
  const [cashAmount, setCashAmount] = useState("");
  const [ratePerGram, setRatePerGram] = useState("11150");
  const [notes, setNotes] = useState("");
  const [voucherImages, setVoucherImages] = useState([]);
  const [uploadingVoucher, setUploadingVoucher] = useState(false);
  const [insuranceValue, setInsuranceValue] = useState("");
  const [selectedCourier, setSelectedCourier] = useState("");
  const [customCourier, setCustomCourier] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [lastSubmittedId, setLastSubmittedId] = useState(null);  // Track last submission for PDF download
  const submissionRef = useRef(null);

  // Courier options - Updated list
  const courierOptions = [
    "Amrut Kanti",
    "Chandrakantbhai Parmar",
    "Maheshbhai Rajpara",
    "Jayeshbhai",
    "K. Ratanlal",
    "Other — type below"
  ];

  // Resolves to the actual courier name for submit/display
  const effectiveCourier = selectedCourier === "Other — type below" ? customCourier.trim() : selectedCourier;

  useEffect(() => {
    fetchSuppliers();
    fetchLedger();
  }, []);

  // Deep link from the supplier ledger: /settlement?supplier=<id>
  // Only fills an empty selection, so a restored draft or an intentional
  // choice is never overwritten.
  useEffect(() => {
    const wanted = searchParams.get('supplier');
    if (!wanted || selectedSupplier || !suppliers.length) return;
    const match = suppliers.find((supplier) => supplier.id === wanted);
    if (match) setSelectedSupplier(match);
  }, [searchParams, suppliers, selectedSupplier]);

  const fetchSuppliers = async () => {
    try {
      const response = await apiClient.get('/suppliers');
      if (response.data && Array.isArray(response.data.items)) {
        setSuppliers(response.data.items);
      } else if (Array.isArray(response.data)) {
        setSuppliers(response.data);
      } else if (response.data && Array.isArray(response.data.data)) {
        setSuppliers(response.data.data);
      } else {
        setSuppliers([]);
      }
    } catch (error) {
      console.error("Error fetching suppliers:", error);
      const errorMsg = error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to load suppliers: ${errorMsg}`);
      setSuppliers([]);
    }
  };

  const fetchLedger = async () => {
    try {
      const response = await apiClient.get('/ledger');
      if (Array.isArray(response.data)) {
        setLedger(response.data);
      } else if (response.data && Array.isArray(response.data.data)) {
        setLedger(response.data.data);
      } else {
        setLedger([]);
      }
    } catch (error) {
      console.error("Error fetching ledger:", error);
      const errorMsg = error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to load ledger: ${errorMsg}`);
      setLedger([]);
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

    // parseFloat('') is NaN — without the fallback the whole preview renders "NaN.000g" / "₹NaN.00"
    const amountNum = parseFloat(amount) || 0;

    if (settlementType === "fine_metal") {
      newFine = current.fine - amountNum;
    } else if (settlementType === "rate_cut") {
      newFine = current.fine - amountNum;
      const rate = parseFloat(ratePerGram) || 0;
      const cashEquivalent = amountNum * rate;
      newCash = current.cash + cashEquivalent;
    } else if (settlementType === "money") {
      newCash = current.cash - amountNum;
    } else if (settlementType === "money_to_fine") {
      newFine = current.fine + amountNum;
      newCash = current.cash - (parseFloat(cashAmount) || 0);
    }

    return { newFine, newCash };
  };

  const compressImage = async (file) => {
    // Shared app-wide compressor: never throws, returns original on failure.
    return compressImageFile(file);
  };

  const MAX_VOUCHER_IMAGES = 20;

  const handleVoucherImageUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';  // reset so the same file(s) can be picked again
    if (!files.length) return;

    if (voucherImages.length + files.length > MAX_VOUCHER_IMAGES) {
      toast.error(`Maximum ${MAX_VOUCHER_IMAGES} vouchers allowed`);
      return;
    }

    const validTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    for (const f of files) {
      if (!validTypes.includes(f.type)) {
        toast.error(`${f.name}: please use JPEG, PNG, or WebP images`);
        return;
      }
      // Size is checked AFTER compression below: phone cameras shoot >10MB.
    }

    setUploadingVoucher(true);
    const uploaded = [];
    const loadingToastId = toast.loading(`Compressing ${files.length} image${files.length > 1 ? 's' : ''}...`);

    try {
      for (let i = 0; i < files.length; i++) {
        toast.loading(`Uploading voucher ${i + 1} of ${files.length}...`, { id: loadingToastId });
        const compressedFile = await compressImage(files[i]);
        if (compressedFile.size > 10 * 1024 * 1024) {
          throw new Error(`${files[i].name} is still over 10 MB after compression. Please retake at a lower resolution.`);
        }
        const finalFile = new File(
          [compressedFile],
          files[i].name,
          { type: compressedFile.type || files[i].type, lastModified: Date.now() }
        );
        const formData = new FormData();
        formData.append('file', finalFile);
        const response = await apiClient.post('/upload', formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
        uploaded.push(response.data.url);
      }
      setVoucherImages(prev => [...prev, ...uploaded]);
      toast.success(`✅ ${uploaded.length} voucher${uploaded.length > 1 ? 's' : ''} uploaded & compressed!`, { id: loadingToastId });
    } catch (error) {
      console.error('Error uploading voucher:', error);
      const errorMsg = error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to upload voucher: ${errorMsg}`, { id: loadingToastId });
      // Keep whatever succeeded before the failure
      if (uploaded.length) setVoucherImages(prev => [...prev, ...uploaded]);
    } finally {
      setUploadingVoucher(false);
    }
  };

  // Download settlement PDF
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

  // Step validation
  const validateStep = (step) => {
    switch(step) {
      case 1:
        if (!selectedSupplier) {
          toast.error("Please select a supplier");
          return false;
        }
        return true;

      case 2:
        if (!settlementType) {
          toast.error("Please select settlement type");
          return false;
        }
        if (!amount || parseFloat(amount) <= 0) {
          toast.error("Please enter a valid amount");
          return false;
        }
        if (settlementType === "rate_cut" && (!ratePerGram || parseFloat(ratePerGram) <= 0)) {
          toast.error("Please enter a valid rate per gram");
          return false;
        }
        if (settlementType === "money_to_fine" && (!cashAmount || parseFloat(cashAmount) <= 0)) {
          toast.error("Please enter the cash to convert");
          return false;
        }
        const amountError = getSettlementAmountError(
          settlementType,
          amount,
          getCurrentBalance(),
          cashAmount
        );
        if (amountError) {
          toast.error(amountError);
          return false;
        }
        return true;

      case 3:
        // Step 3 is now optional - users can skip voucher generation
        // Only validate if they've started filling courier or insurance
        if ((selectedCourier || insuranceValue) && (!effectiveCourier || !insuranceValue || parseFloat(insuranceValue) <= 0)) {
          toast.error("Please complete both courier and insurance value, or leave both empty to skip voucher");
          return false;
        }
        return true;

      default:
        return true;
    }
  };

  const nextStep = () => {
    if (validateStep(currentStep)) {
      setCurrentStep(prev => Math.min(prev + 1, 4));
    }
  };

  const prevStep = () => {
    setCurrentStep(prev => Math.max(prev - 1, 1));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (isSubmitting) return;

    // Final validation (Step 3 is optional)
    if (!validateStep(1) || !validateStep(2)) {
      return;
    }

    setIsSubmitting(true);
    try {
      const settlementData = {
        supplier_id: selectedSupplier.id,
        supplier_name: selectedSupplier.name,
        settlement_type: settlementType,
        amount: parseFloat(amount),
        rate_per_gram:
          settlementType === "rate_cut"
            ? parseFloat(ratePerGram) || null
            : settlementType === "money_to_fine"
              ? moneyToFineRate(cashAmount, amount) || null
              : null,
        cash_paid:
          settlementType === "money"
            ? parseFloat(amount)
            : settlementType === "money_to_fine"
              ? parseFloat(cashAmount)
              : null,
        notes: notes || null,
        voucher_image: voucherImages[0] || null,  // legacy field: ledger/PDF paths read this
        voucher_images: voucherImages,  // full list (new multi-voucher support)
        payment_method: (settlementType === "rate_cut" || settlementType === "money") ? paymentMethod || null : null,
        // Only include insurance_value and courier if both are provided
        ...(insuranceValue && effectiveCourier && {
          insurance_value: parseFloat(insuranceValue),
          courier: effectiveCourier
        })
      };


      const fingerprint = JSON.stringify(settlementData);
      if (!submissionRef.current || submissionRef.current.fingerprint !== fingerprint) {
        const key = globalThis.crypto?.randomUUID?.()
          || `settlement-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        submissionRef.current = { key, fingerprint };
      }
      const response = await apiClient.post('/settlements', settlementData, {
        headers: { 'Idempotency-Key': submissionRef.current.key }
      });
      const createdSettlement = response.data;

      // Check if response is an approval (staff) or direct settlement (admin)
      const isApproval = createdSettlement.approval_id && !createdSettlement.id;
      const settlementId = isApproval ? createdSettlement.approval_id : createdSettlement.id;

      // Store the ID for PDF download
      setLastSubmittedId(settlementId);

      // Show success message based on approval status
      if (isApproval) {
        // Staff - needs approval, but PDF is NOW available with watermark!
        toast.success(
          <div>
            <p>✅ Settlement submitted for admin approval!</p>
            <p className="text-xs text-stone-600 dark:text-stone-300 mt-1">You can download the voucher now (with "PENDING APPROVAL" watermark).</p>
            <button
              onClick={() => downloadSettlementPDF(settlementId)}
              className="mt-2 px-3 py-1 bg-[#B58A3A] hover:bg-[#9C7530] text-white rounded text-sm font-medium"
            >
              📄 Download Voucher (Pending)
            </button>
          </div>,
          { duration: 12000 }
        );
      } else if (settlementId) {
        // Admin - show PDF download button
        toast.success(
          <div>
            <p>Settlement recorded successfully!</p>
            <button
              onClick={() => downloadSettlementPDF(settlementId)}
              className="mt-2 px-3 py-1 bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white rounded text-sm font-medium"
            >
              📄 Download PDF Voucher
            </button>
          </div>,
          { duration: 10000 }
        );
      } else {
        toast.success("Settlement recorded successfully!");
      }

      // Reset form only after the server confirms this idempotent submission.
      submissionRef.current = null;
      setCurrentStep(1);
      setSelectedSupplier(null);
      setSettlementType("");
      setAmount("");
      setCashAmount("");
      setRatePerGram("11150");
      setNotes("");
      setVoucherImages([]);
      setInsuranceValue("");
      setSelectedCourier("");
      setPaymentMethod("");

      // Refresh ledger
      fetchLedger();
    } catch (error) {
      console.error("Error recording settlement:", error);
      const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || "Unknown error";
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
      toast.error(`Failed to record settlement: ${errorMsg}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  const balance = getCurrentBalance();
  const newBalance = calculateNewBalance();

  // Progress steps configuration
  const steps = [
    { number: 1, title: "Supplier", icon: Users },
    { number: 2, title: "Details", icon: DollarSign },
    { number: 3, title: "Courier", icon: Truck },
    { number: 4, title: "Review", icon: Eye }
  ];

  return (
    <div className="min-h-screen bg-muted">

      {/* Modern Header */}
      <div className="bg-[#B58A3A] text-white shadow-lg">
        <div className="container mx-auto px-4 sm:px-6 py-6">
          <button
            onClick={() => navigate("/")}
            className="flex items-center text-white/90 hover:text-white mb-4 transition-colors"
          >
            <ChevronLeft className="w-5 h-5 mr-1" />
            <span className="text-sm font-medium">Back to Dashboard</span>
          </button>
          <h1 className="font-display text-3xl font-bold tracking-tight">Record Settlement</h1>
          <p className="text-[#E9D9B4] mt-1">Pay suppliers for received jewellery</p>
        </div>
      </div>

      <div className="container mx-auto px-4 sm:px-6 py-6 sm:py-8 max-w-4xl">
        {/* Progress Indicator - Mobile Optimized */}
        <div className="mb-6 sm:mb-8">
          <div className="flex items-center justify-between">
            {steps.map((step, index) => {
              const StepIcon = step.icon;
              const isActive = currentStep === step.number;
              const isCompleted = currentStep > step.number;

              return (
                <React.Fragment key={step.number}>
                  <div className="flex flex-col items-center">
                    <div className={`
                      w-10 h-10 sm:w-12 sm:h-12 rounded-full flex items-center justify-center font-bold transition-colors duration-300
                      ${isCompleted ? 'bg-[#B58A3A] text-white' : ''}
                      ${isActive ? 'bg-[#B58A3A] text-white ring-4 ring-[#D9C9A8]' : ''}
                      ${!isActive && !isCompleted ? 'bg-stone-200 text-stone-500 dark:text-stone-400' : ''}
                    `}>
                      {isCompleted ? <Check className="w-4 h-4 sm:w-6 sm:h-6" /> : <StepIcon className="w-4 h-4 sm:w-6 sm:h-6" />}
                    </div>
                    <span className={`text-[10px] sm:text-xs mt-1 sm:mt-2 font-medium ${isActive ? 'text-[#7A591D] dark:text-[#C89B4B]' : 'text-stone-500 dark:text-stone-400'}`}>
                      {step.title}
                    </span>
                  </div>
                  {index < steps.length - 1 && (
                    <div className={`flex-1 h-0.5 sm:h-1 mx-1 sm:mx-2 rounded transition-colors duration-300 ${
                      currentStep > step.number ? 'bg-[#B58A3A]' : 'bg-stone-200'
                    }`} />
                  )}
                </React.Fragment>
              );
            })}
          </div>
        </div>

        <form onSubmit={handleSubmit}>
          {/* Step 1: Supplier Selection */}
          {currentStep === 1 && (
            <Card className="bg-white dark:bg-stone-800 rounded-card shadow-card border border-[#E7DCC6] dark:border-white/10 p-6 sm:p-8 animate-fade-in">
              <div className="flex items-center mb-6">
                <Users className="w-8 h-8 text-[#7A591D] dark:text-[#C89B4B] mr-3" />
                <h2 className="text-2xl font-bold text-stone-800 dark:text-stone-100">Select Supplier</h2>
              </div>

              <div className="space-y-4">
                <div>
                  <Label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2 block">
                    Supplier Name <span className="text-destructive">*</span>
                  </Label>
                  <select
                    value={selectedSupplier?.id || ""}
                    onChange={(e) => {
                      const supplier = suppliers.find(s => s.id === e.target.value);
                      setSelectedSupplier(supplier);
                    }}
                    className="w-full px-4 py-3 rounded-lg border-2 border-stone-300 dark:border-stone-600 bg-white dark:bg-stone-700 text-stone-900 dark:text-white focus:border-[#D9C9A8] dark:focus:border-[#4A3D2A] focus:outline-none focus:ring-2 focus:ring-ring dark:focus:ring-ring transition-colors"
                  >
                    <option value="">Choose a supplier...</option>
                    {suppliers.map(supplier => (
                      <option key={supplier.id} value={supplier.id}>
                        {supplier.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Current Balance */}
                {selectedSupplier && (
                  <div className="mt-6 p-6 bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] rounded-xl border-2 border-[#D9C9A8] dark:border-[#4A3D2A]">
                    <h3 className="text-xl font-bold text-[#7A591D] dark:text-[#E9D9B4] mb-4 flex items-center">
                      <CheckCircle className="w-5 h-5 mr-2" />
                      Current Balance:
                    </h3>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="bg-white dark:bg-stone-700 p-4 rounded-lg">
                        <p className="text-[#7A591D] dark:text-[#C89B4B] mb-2 text-sm">{fineWord(balance.fine)}:</p>
                        <p className="text-3xl font-bold text-[#7A591D] dark:text-[#E9D9B4]">{Math.abs(balance.fine).toFixed(3)}g</p>
                      </div>
                      <div className="bg-white dark:bg-stone-700 p-4 rounded-lg">
                        <p className="text-[#7A591D] dark:text-[#C89B4B] mb-2 text-sm">{cashWord(balance.cash)}:</p>
                        <p className="text-3xl font-bold text-[#7A591D] dark:text-[#E9D9B4]">₹{Math.abs(balance.cash).toFixed(2)}</p>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex justify-end mt-6 sm:mt-8">
                <Button
                  type="button"
                  onClick={nextStep}
                  className="w-full sm:w-auto bg-[#B58A3A] hover:bg-[#9C7530] text-white px-6 py-3 rounded-lg font-medium flex items-center justify-center transition-colors"
                >
                  Continue
                  <ChevronRight className="w-5 h-5 ml-2" />
                </Button>
              </div>
            </Card>
          )}

          {/* Step 2: Settlement Details */}
          {currentStep === 2 && (
            <Card className="bg-white dark:bg-stone-800 rounded-card shadow-card border border-[#E7DCC6] dark:border-white/10 p-6 sm:p-8 animate-fade-in">
              <div className="flex items-center mb-6">
                <DollarSign className="w-8 h-8 text-[#7A591D] dark:text-[#C89B4B] mr-3" />
                <h2 className="text-2xl font-bold text-stone-800 dark:text-stone-100">Settlement Details</h2>
              </div>

              <div className="space-y-6">
                {/* Settlement Type */}
                <div>
                  <Label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-3 block">
                    Settlement Type <span className="text-destructive">*</span>
                  </Label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <button
                      type="button"
                      onClick={() => setSettlementType("fine_metal")}
                      className={`p-4 rounded-lg border-2 transition-colors text-left ${
                        settlementType === "fine_metal"
                          ? 'border-[#D9C9A8] dark:border-[#4A3D2A] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] ring-2 ring-[#D9C9A8] dark:ring-[#4A3D2A]'
                          : 'border-stone-300 dark:border-stone-600 hover:border-[#D9C9A8] dark:hover:border-[#4A3D2A] dark:hover:border-[#4A3D2A]'
                      }`}
                    >
                      <div className="font-semibold text-stone-900 dark:text-stone-100">Fine Metal</div>
                      <div className="text-xs text-stone-600 dark:text-stone-400 mt-1">999 equivalent</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSettlementType("rate_cut")}
                      className={`p-4 rounded-lg border-2 transition-colors text-left ${
                        settlementType === "rate_cut"
                          ? 'border-[#D9C9A8] dark:border-[#4A3D2A] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] ring-2 ring-[#D9C9A8] dark:ring-[#4A3D2A]'
                          : 'border-stone-300 dark:border-stone-600 hover:border-[#D9C9A8] dark:hover:border-[#4A3D2A] dark:hover:border-[#4A3D2A]'
                      }`}
                    >
                      <div className="font-semibold text-stone-900 dark:text-stone-100">Rate Cut</div>
                      <div className="text-xs text-stone-600 dark:text-stone-400 mt-1">Convert to ₹</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSettlementType("money")}
                      className={`p-4 rounded-lg border-2 transition-colors text-left ${
                        settlementType === "money"
                          ? 'border-[#D9C9A8] dark:border-[#4A3D2A] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] ring-2 ring-[#D9C9A8] dark:ring-[#4A3D2A]'
                          : 'border-stone-300 dark:border-stone-600 hover:border-[#D9C9A8] dark:hover:border-[#4A3D2A] dark:hover:border-[#4A3D2A]'
                      }`}
                    >
                      <div className="font-semibold text-stone-900 dark:text-stone-100">Money</div>
                      <div className="text-xs text-stone-600 dark:text-stone-400 mt-1">Cash payment</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSettlementType("money_to_fine")}
                      className={`p-4 rounded-lg border-2 transition-colors text-left ${
                        settlementType === "money_to_fine"
                          ? 'border-[#D9C9A8] dark:border-[#4A3D2A] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] ring-2 ring-[#D9C9A8] dark:ring-[#4A3D2A]'
                          : 'border-stone-300 dark:border-stone-600 hover:border-[#D9C9A8] dark:hover:border-[#4A3D2A] dark:hover:border-[#4A3D2A]'
                      }`}
                    >
                      <div className="font-semibold text-stone-900 dark:text-stone-100">Money to Fine</div>
                      <div className="text-xs text-stone-600 dark:text-stone-400 mt-1">Convert cash to fine</div>
                    </button>
                  </div>
                </div>

                {/* Amount */}
                {settlementType && (
                  <div>
                    <Label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2 block">
                      Amount <span className="text-destructive">*</span>
                      {settlementType === "fine_metal" && " (in grams)"}
                      {settlementType === "rate_cut" && " (in grams to convert)"}
                      {settlementType === "money" && " (in ₹)"}
                      {settlementType === "money_to_fine" && " (fine grams)"}
                    </Label>
                    <Input
                      type="number"
                      step={settlementType === "money" ? "0.01" : "0.001"}
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      className="text-lg dark:bg-stone-700 dark:text-white dark:border-stone-600"
                      placeholder="0.00"
                    />
                  </div>
                )}

                {/* Cash converted (for money_to_fine) */}
                {settlementType === "money_to_fine" && (
                  <div>
                    <Label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2 block">
                      Cash converted (₹) <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      type="number"
                      step="0.01"
                      value={cashAmount}
                      onChange={(e) => setCashAmount(e.target.value)}
                      className="text-lg dark:bg-stone-700 dark:text-white dark:border-stone-600"
                      placeholder="0.00"
                    />
                    {amount && cashAmount && parseFloat(amount) > 0 && parseFloat(cashAmount) > 0 && (
                      <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                        ₹{parseFloat(cashAmount).toFixed(2)} ÷ {amount}g =
                        {' '}₹{moneyToFineRate(cashAmount, amount).toFixed(2)}/g
                      </p>
                    )}
                    <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                      This reduces cash payable by the rupees above and adds the grams to fine payable.
                      If each entry has its own rate, record one settlement per entry and put its id
                      (for example E-577755) in Notes.
                    </p>
                  </div>
                )}

                {/* Rate Per Gram (for rate_cut) */}
                {settlementType === "rate_cut" && (
                  <div>
                    <Label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2 block">
                      Rate Per Gram (₹) <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      type="number"
                      step="0.01"
                      value={ratePerGram}
                      onChange={(e) => setRatePerGram(e.target.value)}
                      className="text-lg dark:bg-stone-700 dark:text-white dark:border-stone-600"
                      placeholder="11150"
                    />
                  </div>
                )}

                {/* Payment Method (for rate_cut & money) */}
                {(settlementType === "rate_cut" || settlementType === "money") && (
                  <div>
                    <Label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2 block">
                      Payment Method
                    </Label>
                    <select
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value)}
                      className="w-full px-4 py-3 rounded-lg border-2 border-stone-300 dark:border-stone-600 bg-white dark:bg-stone-700 text-stone-900 dark:text-white focus:border-[#D9C9A8] dark:focus:border-[#4A3D2A] focus:outline-none focus:ring-2 focus:ring-ring dark:focus:ring-ring transition-colors"
                    >
                      <option value="">Select payment method...</option>
                      <option value="rtgs">Bank Transfer (RTGS)</option>
                      <option value="cash">Cash</option>
                    </select>
                    <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                      Optional — how this rate cut will be paid
                    </p>
                  </div>
                )}

                {/* New Balance Preview */}
                {settlementType && amount && (
                  <div className="p-6 bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)] rounded-xl border-2 border-[hsl(var(--success)/0.3)] dark:border-[hsl(var(--success)/0.3)]">
                    <h3 className="text-xl font-bold text-[hsl(var(--success))] mb-4">After Settlement:</h3>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="bg-white dark:bg-stone-700 p-4 rounded-lg">
                        <p className="text-[hsl(var(--success))] mb-2 text-sm">{fineWord(newBalance.newFine)}:</p>
                        <p className="text-3xl font-bold text-[hsl(var(--success))]">{Math.abs(newBalance.newFine).toFixed(3)}g</p>
                      </div>
                      <div className="bg-white dark:bg-stone-700 p-4 rounded-lg">
                        <p className="text-[hsl(var(--success))] mb-2 text-sm">{cashWord(newBalance.newCash)}:</p>
                        <p className="text-3xl font-bold text-[hsl(var(--success))]">₹{Math.abs(newBalance.newCash).toFixed(2)}</p>
                      </div>
                    </div>

                    {settlementType === "fine_metal" && (
                      <p className="text-sm text-[hsl(var(--success))] mt-4 flex items-center">
                        <CheckCircle className="w-4 h-4 mr-2" />
                        Subtracting {amount}g fine metal from balance
                      </p>
                    )}
                    {settlementType === "rate_cut" && amount && ratePerGram && (
                      <p className="text-sm text-[hsl(var(--success))] mt-4 flex items-center">
                        <CheckCircle className="w-4 h-4 mr-2" />
                        Converting {amount}g at ₹{ratePerGram}/g = ₹{(parseFloat(amount) * parseFloat(ratePerGram)).toFixed(2)} added to cash payable
                      </p>
                    )}
                    {settlementType === "money" && (
                      <p className="text-sm text-[hsl(var(--success))] mt-4 flex items-center">
                        <CheckCircle className="w-4 h-4 mr-2" />
                        Subtracting ₹{amount} from cash payable
                      </p>
                    )}
                    {settlementType === "money_to_fine" && (
                      <p className="text-sm text-[hsl(var(--success))] mt-4 flex items-center">
                        <CheckCircle className="w-4 h-4 mr-2" />
                        Converting ₹{cashAmount || 0} into {amount}g fine (added to fine payable)
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Navigation */}
              <div className="flex flex-col sm:flex-row gap-3 sm:gap-0 sm:justify-between mt-6 sm:mt-8">
                <Button
                  type="button"
                  onClick={prevStep}
                  className="w-full sm:w-auto bg-stone-200 hover:bg-stone-300 text-stone-700 dark:text-stone-300 px-6 py-3 rounded-lg font-medium flex items-center justify-center transition-colors order-2 sm:order-1"
                >
                  <ChevronLeft className="w-5 h-5 mr-2" />
                  Back
                </Button>
                <Button
                  type="button"
                  onClick={nextStep}
                  className="w-full sm:w-auto bg-[#B58A3A] hover:bg-[#9C7530] text-white px-6 py-3 rounded-lg font-medium flex items-center justify-center transition-colors order-1 sm:order-2"
                >
                  Continue
                  <ChevronRight className="w-5 h-5 ml-2" />
                </Button>
              </div>
            </Card>
          )}

          {/* Step 3: Courier & Insurance */}
          {currentStep === 3 && (
            <Card className="bg-white dark:bg-stone-800 rounded-card shadow-card border border-[#E7DCC6] dark:border-white/10 p-6 sm:p-8 animate-fade-in">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center">
                  <Truck className="w-8 h-8 text-[#7A591D] dark:text-[#C89B4B] mr-3" />
                  <h2 className="text-2xl font-bold text-stone-800 dark:text-stone-100">Courier & Insurance</h2>
                </div>
                <span className="text-sm text-stone-500 dark:text-stone-400 bg-stone-100 dark:bg-stone-700 px-3 py-1 rounded-full">Optional</span>
              </div>
              <p className="text-sm text-stone-600 dark:text-stone-400 mb-6">
                Fill these details to generate a PDF voucher, or skip to just record the settlement.
              </p>

              <div className="space-y-6">
                {/* Shipment Summary */}
                <div className="p-4 bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] rounded-lg border border-[#D9C9A8] dark:border-[#4A3D2A]">
                  <p className="text-sm font-semibold text-[#7A591D] dark:text-[#E9D9B4] mb-2">
                    Shipment Details:
                  </p>
                  <p className="text-lg font-bold text-[#7A591D] dark:text-[#C89B4B]">
                    {amount}g Fine Gold (999 purity)
                  </p>
                  <p className="text-sm text-[#7A591D] dark:text-[#C89B4B]">
                    To: {selectedSupplier?.name}
                  </p>
                </div>

                {/* Courier Selection */}
                <div>
                  <Label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2 block">
                    Select Courier
                  </Label>
                  <select
                    value={selectedCourier}
                    onChange={(e) => { setSelectedCourier(e.target.value); setCustomCourier(""); }}
                    className="w-full px-4 py-3 rounded-lg border-2 border-stone-300 dark:border-stone-600 bg-white dark:bg-stone-700 text-stone-900 dark:text-white focus:border-[#D9C9A8] dark:focus:border-[#4A3D2A] focus:outline-none focus:ring-2 focus:ring-ring dark:focus:ring-ring transition-colors"
                  >
                    <option value="">Choose courier service...</option>
                    {courierOptions.map((courier) => (
                      <option key={courier} value={courier}>
                        {courier}
                      </option>
                    ))}
                  </select>
                  {selectedCourier === "Other — type below" && (
                    <Input
                      className="mt-2"
                      placeholder="Enter courier name..."
                      value={customCourier}
                      onChange={(e) => setCustomCourier(e.target.value)}
                    />
                  )}
                </div>

                {/* Insurance Value */}
                <div>
                  <Label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2 block">
                    Insurance Value (₹)
                  </Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={insuranceValue}
                    onChange={(e) => setInsuranceValue(e.target.value)}
                    className="text-lg dark:bg-stone-700 dark:text-white dark:border-stone-600"
                    placeholder="Enter insurance value in INR"
                  />
                  <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                    Total declared value for insurance purposes
                  </p>
                </div>

                {/* Voucher Image Upload (Optional) */}
                <div>
                  <Label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2 block">
                    Settlement Voucher/Receipt (Optional)
                  </Label>
                  <p className="text-sm text-stone-600 dark:text-stone-400 mb-3">
                    Upload one or more vouchers or receipts (select multiple files at once, up to {MAX_VOUCHER_IMAGES})
                  </p>

                  <label className="cursor-pointer block">
                    <div className="flex flex-col items-center justify-center px-6 py-8 border-2 border-dashed border-stone-300 dark:border-stone-600 rounded-xl hover:border-[#D9C9A8] dark:hover:border-[#4A3D2A] transition-colors">
                      <Upload className="w-12 h-12 text-stone-500 dark:text-stone-400 mb-2" />
                      <span className="text-sm text-stone-600 dark:text-stone-300 font-medium">Click to upload vouchers</span>
                      <span className="text-xs text-stone-500 dark:text-stone-400 mt-1">PNG, JPG up to 10MB each — select multiple</span>
                    </div>
                    <input
                      type="file"
                      accept="image/jpeg,image/jpg,image/png,image/webp"
                      multiple
                      onChange={handleVoucherImageUpload}
                      disabled={uploadingVoucher}
                      className="hidden"
                    />
                  </label>

                  {uploadingVoucher && (
                    <div className="flex items-center gap-2 mt-3 text-[#7A591D] dark:text-[#C89B4B]">
                      <svg className="animate-spin h-5 w-5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg>
                      <span className="text-sm">Uploading...</span>
                    </div>
                  )}

                  {voucherImages.length > 0 && (
                    <div className="mt-4 grid grid-cols-3 sm:grid-cols-4 gap-2">
                      {voucherImages.map((img, idx) => (
                        <div key={`${img}-${idx}`} className="relative">
                          <img
                            src={convertToApiUrl(img)}
                            alt={`Voucher ${idx + 1}`}
                            className="w-full h-24 object-cover rounded-lg border-2 border-[#D9C9A8] dark:border-[#4A3D2A] shadow-sm"
                          />
                          <button
                            type="button"
                            onClick={() => setVoucherImages(prev => prev.filter((_, i) => i !== idx))}
                            disabled={uploadingVoucher}
                            className="absolute -top-2 -right-2 bg-destructive hover:bg-destructive text-white p-1 rounded-full transition-colors"
                            title="Remove"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Notes */}
                <div>
                  <Label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2 block">
                    Additional Notes (Optional)
                  </Label>
                  <Textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="min-h-[100px] resize-none dark:bg-stone-700 dark:text-white dark:border-stone-600"
                    placeholder="Any special instructions or notes..."
                  />
                </div>
              </div>

              {/* Navigation */}
              <div className="flex flex-col sm:flex-row gap-3 sm:gap-0 sm:justify-between mt-6 sm:mt-8">
                <Button
                  type="button"
                  onClick={prevStep}
                  className="w-full sm:w-auto bg-stone-200 hover:bg-stone-300 dark:bg-stone-700 dark:hover:bg-stone-600 text-stone-700 dark:text-stone-200 px-6 py-3 rounded-lg font-medium flex items-center justify-center transition-colors order-2 sm:order-1"
                >
                  <ChevronLeft className="w-5 h-5 mr-2" />
                  Back
                </Button>
                <Button
                  type="button"
                  onClick={nextStep}
                  className="w-full sm:w-auto bg-[#B58A3A] hover:bg-[#9C7530] text-white px-6 py-3 rounded-lg font-medium flex items-center justify-center transition-colors order-1 sm:order-2"
                >
                  Review
                  <ChevronRight className="w-5 h-5 ml-2" />
                </Button>
              </div>
            </Card>
          )}

          {/* Step 4: Review & Submit */}
          {currentStep === 4 && (
            <div className="space-y-6 animate-fade-in">
              <div className="flex items-center mb-4">
                <Eye className="w-8 h-8 text-[#7A591D] dark:text-[#C89B4B] mr-3" />
                <h2 className="text-2xl font-bold text-stone-800 dark:text-stone-100">Review Settlement</h2>
              </div>

              {/* Supplier Summary */}
              <Card className="bg-white dark:bg-stone-800 rounded-card shadow-card border border-[#E7DCC6] dark:border-white/10 p-6">
                <h3 className="font-semibold text-stone-800 dark:text-stone-100 mb-3 flex items-center">
                  <Users className="w-5 h-5 text-[#7A591D] dark:text-[#C89B4B] mr-2" />
                  Supplier
                </h3>
                <div className="flex items-center">
                  <CheckCircle className="w-5 h-5 text-[#7A591D] dark:text-[#C89B4B] mr-2" />
                  <div>
                    <p className="font-medium text-stone-900 dark:text-white">{selectedSupplier?.name}</p>
                    {selectedSupplier?.contact && (
                      <p className="text-sm text-stone-600 dark:text-stone-400">{selectedSupplier.contact}</p>
                    )}
                  </div>
                </div>
              </Card>

              {/* Settlement Details Summary */}
              <Card className="bg-white dark:bg-stone-800 rounded-card shadow-card border border-[#E7DCC6] dark:border-white/10 p-6">
                <h3 className="font-semibold text-stone-800 dark:text-stone-100 mb-4 flex items-center">
                  <DollarSign className="w-5 h-5 text-[#7A591D] dark:text-[#C89B4B] mr-2" />
                  Settlement Details
                </h3>
                <div className="space-y-3">
                  <div className="flex justify-between items-center p-3 bg-stone-50 dark:bg-stone-700/50 rounded-lg">
                    <span className="text-stone-600 dark:text-stone-400">Type:</span>
                    <span className="font-semibold text-stone-900 dark:text-white">
                      {settlementType === "fine_metal" && "Fine Metal (999 eqv)"}
                      {settlementType === "rate_cut" && "Rate Cut ₹"}
                      {settlementType === "money" && "Money ₹"}
                      {settlementType === "money_to_fine" && "Money to Fine"}
                    </span>
                  </div>
                  <div className="flex justify-between items-center p-3 bg-stone-50 dark:bg-stone-700/50 rounded-lg">
                    <span className="text-stone-600 dark:text-stone-400">Amount:</span>
                    <span className="font-bold text-[#7A591D] dark:text-[#C89B4B] text-lg">
                      {settlementType === "money"
                        ? `₹${amount}`
                        : settlementType === "money_to_fine"
                          ? `₹${cashAmount} → ${amount}g`
                          : `${amount}g`}
                    </span>
                  </div>
                  {(settlementType === "rate_cut" || settlementType === "money") && (
                    <>
                    {settlementType === "rate_cut" && (
                    <div className="flex justify-between items-center p-3 bg-stone-50 dark:bg-stone-700/50 rounded-lg">
                      <span className="text-stone-600 dark:text-stone-400">Rate per Gram:</span>
                      <span className="font-semibold text-stone-900 dark:text-white">₹{ratePerGram}</span>
                    </div>
                    )}
                    {paymentMethod && (
                      <div className="flex justify-between items-center p-3 bg-stone-50 dark:bg-stone-700/50 rounded-lg">
                        <span className="text-stone-600 dark:text-stone-400">Payment Method:</span>
                        <span className="font-semibold text-stone-900 dark:text-white">
                          {paymentMethod === 'rtgs' ? 'Bank Transfer (RTGS)' : 'Cash'}
                        </span>
                      </div>
                    )}
                    </>
                  )}
                  {settlementType === "money_to_fine" && (
                    <div className="flex justify-between items-center p-3 bg-stone-50 dark:bg-stone-700/50 rounded-lg">
                      <span className="text-stone-600 dark:text-stone-400">Rate per Gram:</span>
                      <span className="font-semibold text-stone-900 dark:text-white">
                        ₹{moneyToFineRate(cashAmount, amount).toFixed(2)}
                      </span>
                    </div>
                  )}
                </div>

                {/* Balance Impact */}
                <div className="mt-4 p-4 bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)] rounded-lg border border-[hsl(var(--success)/0.3)] dark:border-[hsl(var(--success)/0.3)]">
                  <p className="text-sm font-semibold text-[hsl(var(--success))] mb-3">After Settlement:</p>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <p className="text-xs text-[hsl(var(--success))]">{fineWord(newBalance.newFine)}</p>
                      <p className="text-lg font-bold text-[hsl(var(--success))]">{Math.abs(newBalance.newFine).toFixed(3)}g</p>
                    </div>
                    <div>
                      <p className="text-xs text-[hsl(var(--success))]">{cashWord(newBalance.newCash)}</p>
                      <p className="text-lg font-bold text-[hsl(var(--success))]">₹{Math.abs(newBalance.newCash).toFixed(2)}</p>
                    </div>
                  </div>
                </div>
              </Card>

              {/* Courier & Insurance Summary - Only show if voucher details provided */}
              {(selectedCourier || insuranceValue) && (
                <Card className="bg-white dark:bg-stone-800 rounded-card shadow-card border border-[#E7DCC6] dark:border-white/10 p-6">
                  <h3 className="font-semibold text-stone-800 dark:text-stone-100 mb-4 flex items-center">
                    <Truck className="w-5 h-5 text-[#7A591D] dark:text-[#C89B4B] mr-2" />
                    Voucher Details
                  </h3>
                  <div className="space-y-3">
                    {effectiveCourier && (
                      <div className="flex justify-between items-center p-3 bg-stone-50 dark:bg-stone-700/50 rounded-lg">
                        <span className="text-stone-600 dark:text-stone-400">Courier:</span>
                        <span className="font-semibold text-stone-900 dark:text-white">{effectiveCourier}</span>
                      </div>
                    )}
                    {insuranceValue && (
                      <div className="flex justify-between items-center p-3 bg-stone-50 dark:bg-stone-700/50 rounded-lg">
                        <span className="text-stone-600 dark:text-stone-400">Insurance Value:</span>
                        <span className="font-bold text-[#7A591D] dark:text-[#C89B4B]">₹{parseFloat(insuranceValue).toLocaleString('en-IN')}</span>
                      </div>
                    )}
                  </div>

                  {voucherImages.length > 0 && (
                    <div className="mt-4">
                      <p className="text-sm text-stone-600 dark:text-stone-400 font-medium mb-2">Voucher Images ({voucherImages.length}):</p>
                      <div className="grid grid-cols-3 gap-2 max-w-sm">
                        {voucherImages.map((img, idx) => (
                          <img
                            key={`review-${idx}`}
                            src={convertToApiUrl(img)}
                            alt={`Voucher ${idx + 1}`}
                            className="w-full h-20 object-cover rounded-lg border border-stone-200 dark:border-stone-700"
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {notes && (
                    <div className="mt-4">
                      <p className="text-sm text-stone-600 dark:text-stone-400 font-medium mb-1">Notes:</p>
                      <p className="text-sm text-stone-700 dark:text-stone-300 p-3 bg-stone-50 dark:bg-stone-700/50 rounded-lg">{notes}</p>
                    </div>
                  )}
                </Card>
              )}

              {/* Navigation */}
              <div className="flex flex-col sm:flex-row gap-3 sm:gap-0 sm:justify-between mt-6 sm:mt-8">
                <Button
                  type="button"
                  onClick={prevStep}
                  className="w-full sm:w-auto bg-stone-200 hover:bg-stone-300 dark:bg-stone-700 dark:hover:bg-stone-600 text-stone-700 dark:text-stone-200 px-6 py-3 rounded-lg font-medium flex items-center justify-center transition-colors order-2 sm:order-1"
                >
                  <ChevronLeft className="w-5 h-5 mr-2" />
                  Back
                </Button>
                <Button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full sm:w-auto bg-[#B58A3A] text-white px-8 py-3 rounded-lg font-medium flex items-center justify-center transition-colors disabled:bg-stone-400 dark:disabled:bg-stone-600 order-1 sm:order-2"
                >
                  {isSubmitting ? (
                    <>
                      <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white mr-2"></div>
                      Recording...
                    </>
                  ) : (
                    <>
                      <Check className="w-5 h-5 mr-2" />
                      Record Settlement
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}
        </form>
      </div>

      {/* Add custom animations */}
      <style jsx>{`
        @keyframes fade-in {
          from {
            opacity: 0;
            transform: translateY(10px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

        .animate-fade-in {
          animation: fade-in 0.3s ease-out;
        }
      `}</style>
    </div>
  );
};

export default SettlementForm;
