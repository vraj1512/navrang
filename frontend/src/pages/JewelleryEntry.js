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

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;

const JewelleryEntry = () => {
  const navigate = useNavigate();
  const [suppliers, setSuppliers] = useState([]);
  const [selectedSupplier, setSelectedSupplier] = useState(null);
  const [voucherImage, setVoucherImage] = useState(null);
  const [voucherPreview, setVoucherPreview] = useState("");
  const [notes, setNotes] = useState("");
  
  const [items, setItems] = useState([{
    purity: "",
    gross_weight: "",
    net_weight: "",
    net_weight_touched: false, // Track if user manually edited net_weight
    wastage_percent: "",
    ghat_weight: "",  // Ghat/Rhodium/Other charge (grams)
    fine_payable: 0,
    extra_charges: "",
    item_description: "",
    jewellery_image: null,
    jewellery_preview: ""
  }]);

  useEffect(() => {
    fetchSuppliers();
  }, []);

  const fetchSuppliers = async () => {
    try {
      // Fetch with pagination (large page size for dropdown, could fetch all pages if needed)
      const response = await apiClient.get('/suppliers?page=1&page_size=100');

      // Handle paginated response
      if (response.data.items) {
        setSuppliers(response.data.items);
      } else {
        // Fallback for old non-paginated response
        setSuppliers(response.data);
      }
    } catch (error) {
      console.error("Error fetching suppliers:", error);
      const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || 'Unknown error';
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
      toast.error(`Failed to load suppliers: ${errorMsg}`);
    }
  };

  const calculateFinePayable = (net_weight, purity, wastage, ghat_weight) => {
    if (!net_weight || !purity) return 0;

    const netWt = parseFloat(net_weight) || 0;
    const ghatWt = parseFloat(ghat_weight) || 0;
    const purityVal = parseFloat(purity) || 0;

    // For 999 purity special case (can be entered as 99.9 or 999 for 100% pure gold)
    if (purityVal >= 99.9) {
      return (netWt + ghatWt).toFixed(3);
    }

    // CORRECT FORMULA: Fine = (Net Weight × (Purity% + Wastage%)) + Ghat Weight
    // Purity is a percentage (0-100), wastage is also a percentage that ADDS to purity
    // Example: net=5g, purity=92, wastage=5, ghat=0.5
    //          → (5 × (92+5)%) + 0.5 = (5 × 97%) + 0.5 = 4.85 + 0.5 = 5.35g
    // Ghat is added AFTER purity calculation
    const wastageVal = parseFloat(wastage) || 0;
    return ((netWt * (purityVal + wastageVal) / 100) + ghatWt).toFixed(3);
  };

  const handleItemChange = (index, field, value) => {
    const updatedItems = [...items];
    updatedItems[index][field] = value;

    // If user is editing net_weight manually, mark it as touched
    if (field === "net_weight") {
      updatedItems[index].net_weight_touched = true;
    }

    // Auto-copy gross to net weight ONLY if user hasn't touched net_weight
    if (field === "gross_weight" && !updatedItems[index].net_weight_touched) {
      updatedItems[index].net_weight = value;
    }

    // Auto-fill wastage from supplier defaults when purity is entered
    if (field === "purity" && value && selectedSupplier && selectedSupplier.default_wastage) {
      const purityKey = value.toString();
      if (selectedSupplier.default_wastage[purityKey] !== undefined) {
        updatedItems[index].wastage_percent = selectedSupplier.default_wastage[purityKey];
        toast.success(`Auto-filled wastage: ${selectedSupplier.default_wastage[purityKey]}% for ${value}% purity`);
      }
    }

    // Auto-disable wastage for 999/99.9 purity
    if (field === "purity" && (value === "999" || value === "99.9")) {
      updatedItems[index].wastage_percent = 0;
    }

    // Calculate fine payable (MUST be AFTER auto-fill so it uses the correct wastage value)
    if (field === "net_weight" || field === "purity" || field === "wastage_percent" || field === "ghat_weight") {
      updatedItems[index].fine_payable = calculateFinePayable(
        updatedItems[index].net_weight,
        updatedItems[index].purity,
        updatedItems[index].wastage_percent,
        updatedItems[index].ghat_weight
      );
    }

    setItems(updatedItems);
  };

  // Image compression function
  const compressImage = async (file) => {
    const options = {
      maxSizeMB: 1, // Maximum file size in MB (reduces 3MB to ~1MB)
      maxWidthOrHeight: 1920, // Max dimension (good for jewellery photos)
      useWebWorker: true, // Use web worker for better performance
      quality: 0.85, // High quality (85%) - maintains clarity for jewellery/voucher text
      preserveExif: false, // Remove EXIF data to save space
    };

    try {
      const compressedFile = await imageCompression(file, options);
      return compressedFile;
    } catch (error) {
      console.error('Error compressing image:', error);
      toast.error("Image compression failed, using original");
      return file; // Return original file if compression fails
    }
  };

  const handleImageUpload = async (index, file, type) => {
    if (!file) return;

    // Create a loading toast that we'll update
    const loadingToastId = toast.loading("Compressing image...");

    try {
      // Compress the image
      const compressedFile = await compressImage(file);

      // Update loading toast
      toast.loading("Uploading to cloud...", { id: loadingToastId });

      const formData = new FormData();

      // Ensure compressed file has proper name and type
      const finalFile = new File(
        [compressedFile],
        file.name, // Keep original filename
        {
          type: file.type, // Keep original MIME type
          lastModified: Date.now()
        }
      );

      formData.append("file", finalFile);

      const response = await apiClient.post('/upload', formData, {
        headers: { "Content-Type": "multipart/form-data" }
      });

      const imageUrl = response.data.url; // Backend returns full R2 URL

      if (type === "voucher") {
        setVoucherImage(response.data.url); // Store full URL
        setVoucherPreview(imageUrl);
      } else {
        const updatedItems = [...items];
        updatedItems[index].jewellery_image = response.data.url; // Store full URL
        updatedItems[index].jewellery_preview = imageUrl;
        setItems(updatedItems);
      }

      // Dismiss loading toast and show success
      toast.success("✅ Image uploaded successfully!", { id: loadingToastId });
    } catch (error) {
      console.error("Error uploading image:", error);

      // Dismiss loading toast and show error
      if (error.response) {
        toast.error(`❌ Upload failed: ${error.response.data.detail || 'Server error'}`, { id: loadingToastId });
      } else {
        toast.error("❌ Failed to upload image - please check connection", { id: loadingToastId });
      }
    }
  };

  const addItem = () => {
    setItems([...items, {
      purity: "",
      gross_weight: "",
      net_weight: "",
      net_weight_touched: false,
      wastage_percent: "",
      ghat_weight: "",
      fine_payable: 0,
      extra_charges: "",
      item_description: "",
      jewellery_image: null,
      jewellery_preview: ""
    }]);
  };

  const removeItem = (index) => {
    if (items.length === 1) {
      toast.error("At least one item is required");
      return;
    }
    const updatedItems = items.filter((_, i) => i !== index);
    setItems(updatedItems);
  };

  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();

    // CRITICAL FIX #32: Prevent double-submission
    if (isSubmitting) {
      return;
    }

    // Validation
    if (!selectedSupplier) {
      toast.error("Please select a supplier");
      return;
    }

    if (!voucherImage) {
      toast.error("Voucher image is mandatory");
      return;
    }

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!item.purity || !item.gross_weight || !item.net_weight) {
        toast.error(`Item ${i + 1}: Please fill all required fields`);
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const entryData = {
        items: items.map(item => ({
          supplier_id: selectedSupplier.id,
          supplier_name: selectedSupplier.name,
          purity: parseFloat(item.purity),
          gross_weight: parseFloat(item.gross_weight),
          net_weight: parseFloat(item.net_weight),
          wastage_percent: parseFloat(item.wastage_percent) || 0,
          ghat_weight: parseFloat(item.ghat_weight) || 0,
          fine_payable: parseFloat(item.fine_payable),
          extra_charges: parseFloat(item.extra_charges) || 0,
          item_description: item.item_description || "",
          jewellery_image: item.jewellery_image
        })),
        voucher_image: voucherImage,
        notes: notes,
        status: "pending"
      };

      await apiClient.post('/jewellery-entries', entryData);
      toast.success("Jewellery entry created successfully");
      
      // Reset form
      setSelectedSupplier(null);
      setItems([{
        purity: "",
        gross_weight: "",
        net_weight: "",
        net_weight_touched: false,
        wastage_percent: "",
        ghat_weight: "",
        fine_payable: 0,
        extra_charges: "",
        item_description: "",
        jewellery_image: null,
        jewellery_preview: ""
      }]);
      setVoucherImage(null);
      setVoucherPreview("");
      setNotes("");
    } catch (error) {
      console.error("Error creating entry:", error);
      const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || 'Unknown error';
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
      toast.error(`Failed to create entry: ${errorMsg}`);
    } finally {
      // CRITICAL FIX #32: Always reset submitting state
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-stone-50 to-neutral-100 dark:from-gray-900 dark:via-gray-800 dark:to-gray-900 transition-colors">
      <Toaster position="top-right" />
      
      {/* Header */}
      <div className="relative bg-gradient-to-r from-amber-900 via-yellow-800 to-orange-900 text-white shadow-2xl">
        <div className="absolute inset-0 bg-black/10"></div>
        <div className="relative container mx-auto px-6 py-8">
          <button
            onClick={() => navigate("/")}
            className="back-button mb-4"
            data-testid="back-to-dashboard-btn"
          >
            ← Back to Dashboard
          </button>
          <h1 className="text-4xl font-bold tracking-tight" style={{ fontFamily: "'Playfair Display', serif" }}>
            Jewellery Entry
          </h1>
          <p className="text-amber-100 mt-2 text-lg">Log received jewellery from suppliers</p>
        </div>
        <div className="absolute bottom-0 left-0 right-0 h-1 bg-gradient-to-r from-amber-400 via-yellow-300 to-orange-400"></div>
      </div>

      <div className="container mx-auto px-6 py-12">
        <form onSubmit={handleSubmit}>
          {/* Step 1: Select Supplier */}
          <Card className="bg-white dark:bg-gray-800 p-8 rounded-3xl shadow-xl border border-stone-200 mb-8">
            <h2 className="text-3xl font-bold text-stone-800 mb-6" style={{ fontFamily: "'Playfair Display', serif" }}>
              Step 1: Select Supplier *
            </h2>
            
            <div>
              <Label className="label-text text-lg">Supplier Name</Label>
              <select
                value={selectedSupplier?.id || ""}
                onChange={(e) => {
                  const supplier = suppliers.find(s => s.id === e.target.value);
                  setSelectedSupplier(supplier);
                }}
                className="input-field text-lg"
                data-testid="supplier-select"
                required
              >
                <option value="">Select Supplier</option>
                {suppliers.map(supplier => (
                  <option key={supplier.id} value={supplier.id}>
                    {supplier.name}
                  </option>
                ))}
              </select>
            </div>

            {selectedSupplier && (
              <div className="mt-6 p-6 bg-amber-50 rounded-2xl border-2 border-amber-200">
                <p className="text-amber-900 font-bold text-xl">✓ Selected: {selectedSupplier.name}</p>
                {selectedSupplier.contact && (
                  <p className="text-amber-700 text-lg mt-2">Contact: {selectedSupplier.contact}</p>
                )}
              </div>
            )}
          </Card>

          {/* Step 2: Add Jewellery Items */}
          {selectedSupplier && (
            <>
              <h2 className="text-4xl font-bold text-stone-800 mb-8" style={{ fontFamily: "'Playfair Display', serif" }}>
                Step 2: Add Jewellery Items for {selectedSupplier.name}
              </h2>

              {items.map((item, index) => (
                <Card key={index} className="bg-white dark:bg-gray-800 p-8 rounded-3xl shadow-xl border border-stone-200 mb-8 fade-in">
                  <div className="flex justify-between items-center mb-6">
                    <h3 className="text-2xl font-bold text-stone-800" style={{ fontFamily: "'Playfair Display', serif" }}>
                      Item #{index + 1}
                    </h3>
                    {items.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeItem(index)}
                        className="text-red-600 hover:text-red-800 font-bold text-xl px-4 py-2"
                        data-testid={`remove-item-${index}`}
                      >
                        🗑️ Remove
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {/* Purity */}
                    <div>
                      <Label className="label-text">Purity * <span className="text-sm text-amber-600">(% or parts/1000)</span></Label>
                      <Input
                        type="number"
                        step="0.1"
                        min="0"
                        max="999"
                        value={item.purity}
                        onChange={(e) => handleItemChange(index, "purity", e.target.value)}
                        className="input-field"
                        placeholder="e.g. 92, 916, 75, 750, 999"
                        list={`purity-suggestions-${index}`}
                        data-testid={`purity-input-${index}`}
                        required
                      />
                      <datalist id={`purity-suggestions-${index}`}>
                        <option value="999">999 - Pure Gold (24K)</option>
                        <option value="916">916 - 22K Gold</option>
                        <option value="91.6">91.6% - 22K Gold</option>
                        <option value="92">92% - ~22K Gold</option>
                        <option value="84">84% - ~20K Gold</option>
                        <option value="750">750 - 18K Gold</option>
                        <option value="75">75% - 18K Gold</option>
                        <option value="76">76% - ~18K Gold</option>
                        <option value="585">585 - 14K Gold</option>
                        <option value="58.5">58.5% - 14K Gold</option>
                        <option value="70">70% - ~14K Gold</option>
                        <option value="375">375 - 9K Gold</option>
                      </datalist>
                    </div>

                    {/* Gross Weight */}
                    <div>
                      <Label className="label-text">Gross Weight (grams) *</Label>
                      <Input
                        type="number"
                        step="0.01"
                        value={item.gross_weight}
                        onChange={(e) => handleItemChange(index, "gross_weight", e.target.value)}
                        className="input-field"
                        placeholder="0.00"
                        data-testid={`gross-weight-${index}`}
                        required
                      />
                    </div>

                    {/* Net Weight */}
                    <div>
                      <Label className="label-text">Net Weight (grams) *</Label>
                      <Input
                        type="number"
                        step="0.01"
                        value={item.net_weight}
                        onChange={(e) => handleItemChange(index, "net_weight", e.target.value)}
                        className="input-field"
                        placeholder="0.00"
                        data-testid={`net-weight-${index}`}
                        required
                      />
                    </div>

                    {/* Wastage % */}
                    <div>
                      <Label className="label-text">Wastage %</Label>
                      <Input
                        type="number"
                        step="0.1"
                        value={item.wastage_percent}
                        onChange={(e) => handleItemChange(index, "wastage_percent", e.target.value)}
                        className="input-field"
                        placeholder="0.0"
                        data-testid={`wastage-${index}`}
                        disabled={item.purity === "999"}
                      />
                      {item.purity === "999" && (
                        <p className="text-sm text-amber-600 mt-1">
                          Wastage disabled for 999 purity (100% pure gold)
                        </p>
                      )}
                    </div>

                    {/* Ghat/Rhodium/Other Charge */}
                    <div>
                      <Label className="label-text">Ghat/Rhodium/Other (grams)</Label>
                      <Input
                        type="number"
                        step="0.001"
                        value={item.ghat_weight}
                        onChange={(e) => handleItemChange(index, "ghat_weight", e.target.value)}
                        className="input-field"
                        placeholder="0.000"
                        data-testid={`ghat-weight-${index}`}
                      />
                      <p className="text-sm text-amber-600 mt-1">
                        999 fine gold charge (e.g., 0.05g rhodium)
                      </p>
                    </div>

                    {/* Fine Payable */}
                    <div>
                      <Label className="label-text">Fine Payable (999 eqv) *</Label>
                      <Input
                        type="text"
                        value={`${item.fine_payable} grams`}
                        readOnly
                        className="input-field bg-amber-50 font-bold text-amber-900"
                        data-testid={`fine-payable-${index}`}
                      />
                      <p className="text-sm text-amber-600 mt-1">
                        {item.purity === "999"
                          ? "Formula: Net Weight + Ghat (100% pure, no wastage)"
                          : "Formula: (Net Weight + Ghat) × (Purity + Wastage) ÷ 100"
                        }
                      </p>
                    </div>

                    {/* Extra Charges */}
                    <div>
                      <Label className="label-text">Extra Charges ₹ (Optional)</Label>
                      <Input
                        type="number"
                        step="0.01"
                        value={item.extra_charges}
                        onChange={(e) => handleItemChange(index, "extra_charges", e.target.value)}
                        className="input-field"
                        placeholder="0.00"
                        data-testid={`extra-charges-${index}`}
                      />
                      <p className="text-sm text-amber-600 mt-1">
                        e.g., Rhodium, Moti, Oxidize
                      </p>
                    </div>

                    {/* Jewellery Image */}
                    <div className="md:col-span-2">
                      <Label className="label-text">Jewellery Image (Optional)</Label>
                      <Input
                        type="file"
                        accept="image/*"
                        onChange={(e) => handleImageUpload(index, e.target.files[0], "jewellery")}
                        className="input-field"
                        data-testid={`jewellery-image-${index}`}
                      />
                      
                      {item.jewellery_preview && (
                        <div className="mt-4">
                          <img
                            src={item.jewellery_preview}
                            alt="Jewellery Preview"
                            className="image-preview"
                            data-testid={`jewellery-preview-${index}`}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                </Card>
              ))}

              {/* Add More Items Button */}
              <div className="mb-8">
                <button
                  type="button"
                  onClick={addItem}
                  className="btn-secondary text-xl py-4 px-8"
                  data-testid="add-item-btn"
                >
                  + Add Another Item
                </button>
              </div>

              {/* Step 3: Voucher and Notes */}
              <Card className="bg-white dark:bg-gray-800 p-8 rounded-3xl shadow-xl border border-stone-200 mb-8">
                <h2 className="text-3xl font-bold text-stone-800 mb-6" style={{ fontFamily: "'Playfair Display', serif" }}>
                  Step 3: Voucher & Notes
                </h2>
                
                <div className="space-y-6">
                  <div>
                    <Label className="label-text">Voucher Image (Mandatory) *</Label>
                    <Input
                      type="file"
                      accept="image/*"
                      onChange={(e) => handleImageUpload(0, e.target.files[0], "voucher")}
                      className="input-field"
                      data-testid="voucher-image-input"
                    />
                    
                    {voucherPreview && (
                      <div className="mt-4">
                        <img
                          src={voucherPreview}
                          alt="Voucher Preview"
                          className="image-preview"
                          data-testid="voucher-preview"
                        />
                      </div>
                    )}
                  </div>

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
                </div>
              </Card>

              {/* Submit Button */}
              <div className="flex justify-center">
                <Button
                  type="submit"
                  className="btn-primary text-2xl py-6 px-12"
                  data-testid="submit-entry-btn"
                >
                  💾 Save Entry
                </Button>
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );
};

export default JewelleryEntry;