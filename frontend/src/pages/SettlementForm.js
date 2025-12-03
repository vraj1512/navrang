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
import imageCompression from "browser-image-compression";  // CRITICAL FIX: Add image compression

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

      await apiClient.post('/settlements', settlementData);
      toast.success("Settlement recorded successfully");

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

  const balance = getCurrentBalance();
  const newBalance = calculateNewBalance();

  return (
    <div className="min-h-screen bg-gradient-to-br from-amber-50 via-orange-50 to-yellow-50 dark:from-gray-900 dark:via-gray-800 dark:to-gray-900 transition-colors">
      <Toaster position="top-right" />
      
      {/* Header */}
      <div className="bg-gradient-to-r from-amber-800 to-orange-900 text-white py-6 shadow-lg">
        <div className="container mx-auto px-4">
          <button
            onClick={() => navigate("/")}
            className="back-button mb-4"
            data-testid="back-to-dashboard-btn"
          >
            ← Back to Dashboard
          </button>
          <h1 className="text-4xl font-bold" style={{ fontFamily: "'Playfair Display', serif" }}>
            Record Settlement
          </h1>
          <p className="text-amber-100 mt-2">Record payments to suppliers</p>
        </div>
      </div>

      <div className="container mx-auto px-4 py-8">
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

          {/* Submit Button */}
          {selectedSupplier && (
            <div className="flex justify-center">
              <Button
                type="submit"
                className="btn-primary text-2xl py-6 px-12"
                data-testid="submit-settlement-btn"
              >
                💰 Record Settlement
              </Button>
            </div>
          )}
        </form>
      </div>
    </div>
  );
};

export default SettlementForm;