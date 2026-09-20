import React, { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import apiClient from "../utils/api";
import { API } from "../App";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Textarea } from "../components/ui/textarea";
import { Card } from "../components/ui/card";
import { toast } from "sonner";
import imageCompression from "browser-image-compression";
import BulkEntryHelper from "../components/BulkEntryHelper";
import ImageBrowser from "../components/ImageBrowser";
import { convertToApiUrl } from "../utils/imageUtils";
import {
  Check,
  ChevronRight,
  ChevronLeft,
  Upload,
  X,
  AlertCircle,
  CheckCircle,
  Package,
  FileText,
  Image as ImageIcon,
  Eye,
  Calculator,
  ListOrdered,
  FolderOpen
} from "lucide-react";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;

const JewelleryEntry = () => {
  const navigate = useNavigate();
  const [currentStep, setCurrentStep] = useState(1);
  const [suppliers, setSuppliers] = useState([]);
  const [selectedSupplier, setSelectedSupplier] = useState(null);
  // Multi-voucher support
  const [voucherImages, setVoucherImages] = useState([]);
  const [voucherPreviews, setVoucherPreviews] = useState([]);
  const [notes, setNotes] = useState("");

  // Bulk mode toggle
  const [isBulkMode, setIsBulkMode] = useState(false);

  // Image browser
  const [showImageBrowser, setShowImageBrowser] = useState(false);
  const [browserImageType, setBrowserImageType] = useState('voucher'); // 'voucher' or 'jewellery'
  const [selectedItemIndex, setSelectedItemIndex] = useState(null);

  // Validation states
  const [fieldErrors, setFieldErrors] = useState({});
  const [touchedFields, setTouchedFields] = useState({});

  const [items, setItems] = useState([{
    purity: "",
    gross_weight: "",
    net_weight: "",
    net_weight_touched: false,
    wastage_percent: "",
    wastage_auto_filled: false,
    ghat_weight: "",
    fine_payable: 0,
    extra_charges: "",
    item_description: "",
    jewellery_image: null,
    jewellery_images: [], // Multi-image support
    jewellery_previews: [], // Multi-image preview
    jewellery_preview: "" // Legacy
  }]);

  useEffect(() => {
    fetchSuppliers();
    loadDraft();
  }, []);

  // Track latest draft state in a ref so we can save on unmount without stale closures
  const draftStateRef = useRef({});
  useEffect(() => {
    draftStateRef.current = { selectedSupplier, items, voucherImages, voucherPreviews, notes, currentStep };
  }, [selectedSupplier, items, voucherImages, voucherPreviews, notes, currentStep]);

  // Save immediately on unmount — fixes data loss when user navigates away mid-debounce
  useEffect(() => {
    return () => {
      const s = draftStateRef.current;
      if (s.selectedSupplier || s.items?.some(i => i.jewellery_image) || s.voucherImages?.length > 0) {
        try {
          localStorage.setItem('jewellery_entry_draft', JSON.stringify({ ...s, savedAt: new Date().toISOString() }));
        } catch (e) { console.error('Error saving draft on unmount:', e); }
      }
    };
  }, []); // empty deps = cleanup only runs on unmount

  // 🚨 CRITICAL FIX: Auto-save draft to prevent orphaned images
  useEffect(() => {
    // Save draft whenever form state changes (debounced)
    const timer = setTimeout(() => {
      if (selectedSupplier || items.some(item => item.jewellery_image) || voucherImages.length > 0) {
        saveDraft();
      }
    }, 1000); // Debounce 1 second

    return () => clearTimeout(timer);
  }, [selectedSupplier, items, voucherImages, voucherPreviews, notes, currentStep]);

  // Save draft to localStorage
  const saveDraft = () => {
    try {
      const draft = {
        selectedSupplier,
        items,
        voucherImages,
        voucherPreviews,
        notes,
        currentStep,
        savedAt: new Date().toISOString()
      };
      localStorage.setItem('jewellery_entry_draft', JSON.stringify(draft));
    } catch (error) {
      console.error('Error saving draft:', error);
    }
  };

  // Load draft from localStorage
  const loadDraft = () => {
    try {
      const draftStr = localStorage.getItem('jewellery_entry_draft');
      if (draftStr) {
        const draft = JSON.parse(draftStr);
        const savedAt = new Date(draft.savedAt);
        const hoursSince = (new Date() - savedAt) / (1000 * 60 * 60);

        // Only restore if saved within last 24 hours
        if (hoursSince < 24) {
          const restore = window.confirm(
            `Found unsaved entry from ${savedAt.toLocaleString()}. Would you like to continue where you left off?`
          );
          if (restore) {
            setSelectedSupplier(draft.selectedSupplier);
            setItems(draft.items);
            setVoucherImages(draft.voucherImages);
            setVoucherPreviews(draft.voucherPreviews);
            setNotes(draft.notes || '');
            setCurrentStep(draft.currentStep || 1);
            toast.success('Draft restored! Continue your entry.');
          } else {
            clearDraft();
          }
        } else {
          // Draft too old, clear it
          clearDraft();
        }
      }
    } catch (error) {
      console.error('Error loading draft:', error);
    }
  };

  // Clear draft
  const clearDraft = () => {
    localStorage.removeItem('jewellery_entry_draft');
  };

  const fetchSuppliers = async () => {
    try {
      const response = await apiClient.get('/suppliers?page=1&page_size=100');
      if (response.data.items) {
        setSuppliers(response.data.items);
      } else {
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

    if (purityVal >= 99.9) {
      return (netWt + ghatWt).toFixed(3);
    }

    const wastageVal = parseFloat(wastage) || 0;
    return ((netWt * (purityVal + wastageVal) / 100) + ghatWt).toFixed(3);
  };

  // Inline validation function - Updated to allow 0 values for money-only entries
  const validateField = (name, value, itemIndex = null) => {
    let error = "";

    if (itemIndex !== null) {
      // Item field validation
      switch(name) {
        case "purity":
          if (!value || value === "") {
            error = "Purity is required";
          } else if (parseFloat(value) <= 0 || parseFloat(value) > 999) {
            error = "Purity must be between 0 and 999";
          }
          break;
        case "gross_weight":
          // Allow 0 for money-only entries
          if (value === "") {
            error = "Gross weight is required";
          } else if (parseFloat(value) < 0) {
            error = "Gross weight cannot be negative";
          }
          break;
        case "net_weight":
          // Allow 0 for money-only entries
          if (value === "") {
            error = "Net weight is required";
          } else if (parseFloat(value) < 0) {
            error = "Net weight cannot be negative";
          }
          break;
        default:
          break;
      }

      const key = `item_${itemIndex}_${name}`;
      setFieldErrors(prev => ({ ...prev, [key]: error }));
      return error === "";
    } else {
      // Non-item field validation
      if (name === "supplier" && !value) {
        error = "Please select a supplier";
      }
      if (name === "voucherImages" && (!value || value.length === 0)) {
        error = "At least one voucher image is required";
      }

      setFieldErrors(prev => ({ ...prev, [name]: error }));
      return error === "";
    }
  };

  const markFieldTouched = (name, itemIndex = null) => {
    const key = itemIndex !== null ? `item_${itemIndex}_${name}` : name;
    setTouchedFields(prev => ({ ...prev, [key]: true }));
  };

  const isFieldValid = (name, itemIndex = null) => {
    const key = itemIndex !== null ? `item_${itemIndex}_${name}` : name;
    return touchedFields[key] && !fieldErrors[key];
  };

  const hasFieldError = (name, itemIndex = null) => {
    const key = itemIndex !== null ? `item_${itemIndex}_${name}` : name;
    return touchedFields[key] && fieldErrors[key];
  };

  const getFieldError = (name, itemIndex = null) => {
    const key = itemIndex !== null ? `item_${itemIndex}_${name}` : name;
    return fieldErrors[key];
  };

  const handleItemChange = (index, field, value) => {
    const updatedItems = [...items];
    updatedItems[index][field] = value;

    if (field === "wastage_percent") {
      updatedItems[index].wastage_auto_filled = false;
    }

    if (field === "net_weight") {
      updatedItems[index].net_weight_touched = true;
    }

    if (field === "gross_weight" && !updatedItems[index].net_weight_touched) {
      updatedItems[index].net_weight = value;
    }

    if (field === "purity" && value && selectedSupplier && selectedSupplier.default_wastage && (!updatedItems[index].wastage_percent || updatedItems[index].wastage_auto_filled)) {
      // Try multiple key formats: "92", "92.0" (Python str(float) stored old data as "92.0")
      const purityNum = parseFloat(value);
      const purityKey = value.toString();
      const purityKeyFloat = isNaN(purityNum) ? purityKey : (Number.isInteger(purityNum) ? String(purityNum) + ".0" : String(purityNum));
      const wastageVal = selectedSupplier.default_wastage[purityKey] ?? selectedSupplier.default_wastage[purityKeyFloat];
      if (wastageVal !== undefined) {
        updatedItems[index].wastage_percent = wastageVal;
        updatedItems[index].wastage_auto_filled = true;
        toast.success(`Auto-filled wastage: ${wastageVal}% for ${value}% purity`);
      }
    }

    // Auto-disable wastage for 999 purity
    if (field === "purity" && (value === "999" || value === "99.9")) {
      updatedItems[index].wastage_percent = 0;
      updatedItems[index].wastage_auto_filled = true;
    }

    if (field === "net_weight" || field === "purity" || field === "wastage_percent" || field === "ghat_weight") {
      updatedItems[index].fine_payable = calculateFinePayable(
        updatedItems[index].net_weight,
        updatedItems[index].purity,
        updatedItems[index].wastage_percent,
        updatedItems[index].ghat_weight
      );
    }

    setItems(updatedItems);

    // Validate field
    validateField(field, value, index);
  };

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

  const handleImageUpload = async (index, file, type) => {
    if (!file) return;

    const loadingToastId = toast.loading("Compressing image...");

    try {
      const compressedFile = await compressImage(file);
      toast.loading("Uploading to cloud...", { id: loadingToastId });

      const formData = new FormData();
      const finalFile = new File(
        [compressedFile],
        file.name,
        {
          type: file.type,
          lastModified: Date.now()
        }
      );

      formData.append("file", finalFile);

      const response = await apiClient.post('/upload', formData, {
        headers: { "Content-Type": "multipart/form-data" }
      });

      // CRITICAL FIX: Convert relative API URL to full URL for preview
      // Backend returns: "/api/images/filename.jpg"
      // Frontend needs: "https://api.nj.zexus.co/api/images/filename.jpg"
      const imageUrl = response.data.url;
      const fullImageUrl = convertToApiUrl(imageUrl);

      if (type === "voucher") {
        // Add to voucher images array
        setVoucherImages(prev => [...prev, response.data.url]);
        setVoucherPreviews(prev => [...prev, fullImageUrl]);  // Use full URL for preview
        validateField("voucherImages", [...voucherImages, response.data.url]);
        markFieldTouched("voucherImages");
        toast.success(`✅ Voucher page ${voucherImages.length + 1} uploaded!`, { id: loadingToastId });
      } else {
        const updatedItems = [...items];
        // Multi-image support for jewellery items
        const currentImages = updatedItems[index].jewellery_images || [];
        const currentPreviews = updatedItems[index].jewellery_previews || [];

        if (currentImages.length >= 10) {
          toast.error("Maximum 10 images allowed per item", { id: loadingToastId });
          return;
        }

        updatedItems[index].jewellery_images = [...currentImages, response.data.url];
        updatedItems[index].jewellery_previews = [...currentPreviews, fullImageUrl];

        // Legacy support (keep first image as main)
        if (!updatedItems[index].jewellery_image) {
          updatedItems[index].jewellery_image = response.data.url;
          updatedItems[index].jewellery_preview = fullImageUrl;
        }

        setItems(updatedItems);
        toast.success(`✅ Item image ${updatedItems[index].jewellery_images.length} uploaded!`, { id: loadingToastId });
      }
    } catch (error) {
      console.error("Error uploading image:", error);
      if (error.response) {
        toast.error(`❌ Upload failed: ${error.response.data.detail || 'Server error'}`, { id: loadingToastId });
      } else {
        toast.error("❌ Failed to upload image - please check connection", { id: loadingToastId });
      }
    }
  };

  // Handle multiple voucher file selection
  const handleMultipleVoucherUpload = async (files) => {
    if (!files || files.length === 0) return;

    const fileArray = Array.from(files);
    const maxFiles = 10;

    if (voucherImages.length + fileArray.length > maxFiles) {
      toast.error(`Maximum ${maxFiles} voucher images allowed! You can upload ${maxFiles - voucherImages.length} more.`);
      return;
    }

    for (let i = 0; i < fileArray.length; i++) {
      await handleImageUpload(0, fileArray[i], "voucher");
    }
  };

  // Remove a voucher image
  const removeVoucherImage = async (indexToRemove) => {
    const imageToDelete = voucherImages[indexToRemove];

    if (imageToDelete) {
      try {
        // Extract filename from "/api/images/filename.jpg"
        const imageKey = imageToDelete.split('/').pop();

        // Delete from R2 storage
        await apiClient.delete(`/upload/${imageKey}`);
      } catch (error) {
        console.error('Failed to delete image from R2:', error);
        // Continue with removal even if R2 deletion fails (best effort)
      }
    }

    setVoucherImages(prev => prev.filter((_, i) => i !== indexToRemove));
    setVoucherPreviews(prev => prev.filter((_, i) => i !== indexToRemove));
    toast.success(`Removed voucher page ${indexToRemove + 1}`);
  };

  // Handle image selection from browser
  const handleSelectFromBrowser = (imageKey) => {
    // Convert filename to API URL for preview
    const apiUrl = convertToApiUrl(imageKey);

    if (browserImageType === 'voucher') {
      if (voucherImages.length >= 10) {
        toast.error('Maximum 10 voucher images allowed!');
        return;
      }
      // Store filename in voucherImages, API URL in voucherPreviews
      setVoucherImages(prev => [...prev, imageKey]);
      setVoucherPreviews(prev => [...prev, apiUrl]);
      toast.success(`✅ Voucher page ${voucherImages.length + 1} added from storage!`);
    } else if (browserImageType === 'jewellery' && selectedItemIndex !== null) {
      const updatedItems = [...items];
      const currentImages = updatedItems[selectedItemIndex].jewellery_images || [];
      const currentPreviews = updatedItems[selectedItemIndex].jewellery_previews || [];

      if (currentImages.length >= 10) {
        toast.error('Maximum 10 images allowed per item!');
        return;
      }

      updatedItems[selectedItemIndex].jewellery_images = [...currentImages, imageKey];
      updatedItems[selectedItemIndex].jewellery_previews = [...currentPreviews, apiUrl];

      // Legacy support
      if (!updatedItems[selectedItemIndex].jewellery_image) {
        updatedItems[selectedItemIndex].jewellery_image = imageKey;
        updatedItems[selectedItemIndex].jewellery_preview = apiUrl;
      }

      setItems(updatedItems);
      toast.success("✅ Item image added from storage!");
    }
  };

  // Open image browser
  const openImageBrowser = (type, itemIndex = null) => {
    setBrowserImageType(type);
    setSelectedItemIndex(itemIndex);
    setShowImageBrowser(true);
  };

  const addItem = () => {
    setItems([...items, {
      purity: "",
      gross_weight: "",
      net_weight: "",
      net_weight_touched: false,
      wastage_percent: "",
      wastage_auto_filled: false,
      ghat_weight: "",
      fine_payable: 0,
      extra_charges: "",
      item_description: "",
      jewellery_image: null,
      jewellery_images: [],
      jewellery_previews: [],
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
        // In Bulk Mode, items are generated by BulkEntryHelper, skip item validation
        if (isBulkMode) {
          return true; // Bulk items will be validated when "Generate Bulk Entry" is clicked
        }

        // Normal Mode: Validate each item
        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          if (!item.purity || item.gross_weight === "" || item.net_weight === "") {
            toast.error(`Item ${i + 1}: Please fill all required fields (Purity, Gross Weight, Net Weight)`);
            return false;
          }
          if (parseFloat(item.purity) <= 0 || parseFloat(item.purity) > 999) {
            toast.error(`Item ${i + 1}: Purity must be between 0 and 999`);
            return false;
          }
          // Allow 0 values for money-only entries
          if (parseFloat(item.gross_weight) < 0 || parseFloat(item.net_weight) < 0) {
            toast.error(`Item ${i + 1}: Weights cannot be negative`);
            return false;
          }
        }
        return true;

      case 3: // Voucher step (owner skips this step entirely)
        if (canSkipVoucher) {
          return true;
        }
        if (!voucherImages || voucherImages.length === 0) {
          toast.error("At least one voucher image is required");
          return false;
        }
        return true;

      default:
        return true;
    }
  };

  const nextStep = () => {
    if (validateStep(currentStep)) {
      // Owner has no voucher step: Items (2) jumps straight to Review (4)
      setCurrentStep(prev => (canSkipVoucher && prev === 2 ? 4 : Math.min(prev + 1, 4)));
    }
  };

  const prevStep = () => {
    // Owner has no voucher step: Review (4) goes back to Items (2)
    setCurrentStep(prev => (canSkipVoucher && prev === 4 ? 2 : Math.max(prev - 1, 1)));
  };

  const [isSubmitting, setIsSubmitting] = useState(false);

  // Handle bulk entry generation
  const handleBulkGenerate = async (bulkData) => {
    // Validate supplier is selected
    if (!selectedSupplier) {
      toast.error('Please select a supplier first');
      return;
    }

    // Validate required fields
    if (!bulkData.purity || !bulkData.grossWeight || !bulkData.netWeight) {
      toast.error('Please fill all required weight fields');
      return;
    }

    // Convert bulk data to single item format
    const bulkItem = {
      purity: String(bulkData.purity || "92"),
      gross_weight: String(bulkData.grossWeight || "0"),
      net_weight: String(bulkData.netWeight || "0"),
      net_weight_touched: true,
      wastage_percent: String(bulkData.wastagePercent || "0"),
      ghat_weight: "0",
      fine_payable: String(bulkData.finePayable || "0"),
      extra_charges: String(bulkData.extraCharges || "0"),
      item_description: bulkData.description || "", // Contains the full generated description
      jewellery_image: null,
      jewellery_preview: ""
    };

    // Replace items array with single bulk entry
    setItems([bulkItem]);

    // Set notes with item breakdown
    setNotes(`Bulk Entry - ${bulkData.totalPieces} pieces total\n\n${bulkData.description}`);

    // Move to voucher step (owner skips straight to review)
    setCurrentStep(canSkipVoucher ? 4 : 3);

    toast.success(`Bulk entry created! ${bulkData.totalPieces} pieces combined into one entry.`);
    if (!canSkipVoucher) {
      toast.info('Next: Upload voucher image to complete the entry');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (isSubmitting) {
      return;
    }

    // Final validation
    if (!validateStep(1) || !validateStep(2) || !validateStep(3)) {
      return;
    }

    setIsSubmitting(true);
    try {
      const entryData = {
        items: items.map(item => {
          // 🚨 FIX: Recalculate fine_payable before submission to prevent stale values
          const recalculatedFinePayable = calculateFinePayable(
            item.net_weight,
            item.purity,
            item.wastage_percent,
            item.ghat_weight
          );
          
          return {
            supplier_id: selectedSupplier.id,
            supplier_name: selectedSupplier.name,
            purity: parseFloat(item.purity),
            gross_weight: parseFloat(item.gross_weight),
            net_weight: parseFloat(item.net_weight),
            wastage_percent: parseFloat(item.wastage_percent) || 0,
            ghat_weight: parseFloat(item.ghat_weight) || 0,
            fine_payable: parseFloat(recalculatedFinePayable), // Use recalculated value
            extra_charges: parseFloat(item.extra_charges) || 0,
            item_description: item.item_description || "",
            jewellery_image: item.jewellery_image,
            jewellery_images: item.jewellery_images // Multi-image support
          };
        }),
        voucher_images: canSkipVoucher ? (voucherImages || []) : voucherImages, // Owner may send empty array
        notes: notes,
        status: "pending"
      };

      await apiClient.post('/jewellery-entries', entryData);
      toast.success(
        voucherImages.length > 0
          ? `✅ Jewellery entry created successfully with ${voucherImages.length} voucher page(s)!`
          : "✅ Jewellery entry created successfully (no voucher)"
      );

      // Clear draft from localStorage
      clearDraft();

      // Reset form
      setCurrentStep(1);
      setSelectedSupplier(null);
      setItems([{
        purity: "",
        gross_weight: "",
        net_weight: "",
        net_weight_touched: false,
        wastage_percent: "",
        wastage_auto_filled: false,
        ghat_weight: "",
        fine_payable: 0,
        extra_charges: "",
        item_description: "",
        jewellery_image: null,
        jewellery_images: [],
        jewellery_previews: [],
        jewellery_preview: ""
      }]);
      setVoucherImages([]);
      setVoucherPreviews([]);
      setNotes("");
      setFieldErrors({});
      setTouchedFields({});
    } catch (error) {
      console.error("Error creating entry:", error);
      const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || 'Unknown error';
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
      toast.error(`Failed to create entry: ${errorMsg}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  const { user } = useAuth();
  const canSkipVoucher = user?.username === 'vrajanandpara';

  // Progress steps configuration (owner: no voucher step, numbers match internal step state)
  const steps = [
    { number: 1, title: "Supplier", icon: Package },
    { number: 2, title: "Items", icon: ImageIcon },
    ...(canSkipVoucher ? [] : [{ number: 3, title: "Voucher", icon: FileText }]),
    { number: 4, title: "Review", icon: Eye }
  ];

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-50 to-gray-100 dark:from-gray-900 dark:to-gray-950">

      {/* Modern Header */}
      <div className="bg-gradient-to-r from-emerald-800 via-emerald-700 to-green-700 text-white shadow-lg">
        <div className="container mx-auto px-4 sm:px-6 py-6">
          <button
            onClick={() => navigate("/")}
            className="flex items-center text-white/90 hover:text-white mb-4 transition-colors"
          >
            <ChevronLeft className="w-5 h-5 mr-1" />
            <span className="text-sm font-medium">Back to Dashboard</span>
          </button>
          <h1 className="text-3xl font-bold tracking-tight">New Jewellery Entry</h1>
          <p className="text-emerald-100 mt-1">Add received jewellery from suppliers</p>
        </div>
      </div>

      <div className="container mx-auto px-4 sm:px-6 py-6 sm:py-8 max-w-4xl">
        {/* Mode Toggle Switch */}
        <Card className="mb-6 p-4 bg-gradient-to-r from-blue-50 to-indigo-50 dark:from-blue-900/20 dark:to-indigo-900/20 border-2 border-blue-200 dark:border-blue-700/50">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              {isBulkMode ? (
                <Calculator className="h-6 w-6 text-blue-600" />
              ) : (
                <ListOrdered className="h-6 w-6 text-emerald-600" />
              )}
              <div>
                <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100">
                  {isBulkMode ? 'Bulk Entry Mode' : 'Normal Entry Mode'}
                </h3>
                <p className="text-sm text-gray-600 dark:text-gray-400">
                  {isBulkMode
                    ? 'Quick entry for multiple items with combined weights'
                    : 'Standard entry for individual items'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setIsBulkMode(!isBulkMode);
                // Reset to step 1 when switching modes
                setCurrentStep(1);
              }}
              className={`
                relative inline-flex h-8 w-16 items-center rounded-full transition-colors
                ${isBulkMode ? 'bg-blue-600' : 'bg-emerald-600'}
              `}
            >
              <span
                className={`
                  inline-block h-6 w-6 transform rounded-full bg-white dark:bg-gray-200 transition-transform
                  ${isBulkMode ? 'translate-x-9' : 'translate-x-1'}
                `}
              />
            </button>
          </div>
        </Card>

        {/* Progress Indicator - Mobile Optimized (Only show in Normal Mode) */}
        {!isBulkMode && (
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
                      w-10 h-10 sm:w-12 sm:h-12 rounded-full flex items-center justify-center font-bold transition-all duration-300
                      ${isCompleted ? 'bg-emerald-600 text-white' : ''}
                      ${isActive ? 'bg-emerald-600 text-white ring-4 ring-emerald-200 dark:ring-emerald-900' : ''}
                      ${!isActive && !isCompleted ? 'bg-gray-200 dark:bg-gray-700 text-gray-400 dark:text-gray-500' : ''}
                    `}>
                      {isCompleted ? <Check className="w-4 h-4 sm:w-6 sm:h-6" /> : <StepIcon className="w-4 h-4 sm:w-6 sm:h-6" />}
                    </div>
                    <span className={`text-[10px] sm:text-xs mt-1 sm:mt-2 font-medium ${isActive ? 'text-emerald-600' : 'text-gray-500'}`}>
                      {step.title}
                    </span>
                  </div>
                  {index < steps.length - 1 && (
                    <div className={`flex-1 h-0.5 sm:h-1 mx-1 sm:mx-2 rounded transition-all duration-300 ${
                      currentStep > step.number ? 'bg-emerald-600' : 'bg-gray-200 dark:bg-gray-700'
                    }`} />
                  )}
                </React.Fragment>
              );
            })}
          </div>
        </div>
        )}

        <form onSubmit={handleSubmit}>
          {/* BULK MODE UI */}
          {isBulkMode ? (
            <>
              {/* Step 1: Supplier Selection (Same for both modes) */}
              {currentStep === 1 && (
                <Card className="bg-white dark:bg-gray-800 rounded-2xl shadow-lg border-0 p-6 sm:p-8 animate-fade-in">
                  <div className="flex items-center mb-6">
                    <Package className="w-8 h-8 text-blue-600 dark:text-blue-400 mr-3" />
                    <h2 className="text-2xl font-bold text-gray-800 dark:text-gray-100">Select Supplier</h2>
                  </div>

                  <div className="space-y-4">
                    <div>
                      <Label className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2 block">
                        Supplier Name <span className="text-red-500">*</span>
                      </Label>
                      <select
                        value={selectedSupplier?.id || ""}
                        onChange={(e) => {
                          const supplier = suppliers.find(s => s.id === e.target.value);
                          setSelectedSupplier(supplier);
                          validateField("supplier", supplier);
                          markFieldTouched("supplier");
                        }}
                        onBlur={() => {
                          markFieldTouched("supplier");
                          validateField("supplier", selectedSupplier);
                        }}
                        className={`
                          w-full px-4 py-3 rounded-lg border-2 transition-all duration-200 bg-white dark:bg-gray-700 dark:text-white
                          ${hasFieldError("supplier") ? 'border-red-500 focus:border-red-500' : ''}
                          ${isFieldValid("supplier") ? 'border-blue-500 focus:border-blue-500' : ''}
                          ${!hasFieldError("supplier") && !isFieldValid("supplier") ? 'border-gray-300 dark:border-gray-600 focus:border-blue-500' : ''}
                          focus:outline-none focus:ring-2 focus:ring-blue-200 dark:focus:ring-blue-900
                        `}
                      >
                        <option value="">Choose a supplier...</option>
                        {suppliers.map(supplier => (
                          <option key={supplier.id} value={supplier.id}>
                            {supplier.name}
                          </option>
                        ))}
                      </select>

                      {hasFieldError("supplier") && (
                        <div className="flex items-center mt-2 text-red-600 text-sm">
                          <AlertCircle className="w-4 h-4 mr-1" />
                          <span>{getFieldError("supplier")}</span>
                        </div>
                      )}

                      {isFieldValid("supplier") && (
                        <div className="flex items-center mt-2 text-blue-600 dark:text-blue-400 text-sm">
                          <CheckCircle className="w-4 h-4 mr-1" />
                          <span>Supplier selected</span>
                        </div>
                      )}
                    </div>

                    {selectedSupplier && (
                      <div className="mt-6 p-4 bg-blue-50 dark:bg-blue-900/20 rounded-xl border-2 border-blue-200 dark:border-blue-800">
                        <div className="flex items-start">
                          <CheckCircle className="w-5 h-5 text-blue-600 dark:text-blue-400 mr-2 mt-0.5" />
                          <div>
                            <p className="font-semibold text-blue-900 dark:text-blue-100">{selectedSupplier.name}</p>
                            {selectedSupplier.contact && (
                              <p className="text-sm text-blue-700 dark:text-blue-300 mt-1">Contact: {selectedSupplier.contact}</p>
                            )}
                            {selectedSupplier.address && (
                              <p className="text-sm text-blue-700 dark:text-blue-300 mt-1">{selectedSupplier.address}</p>
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex justify-end mt-6 sm:mt-8">
                    <Button
                      type="button"
                      onClick={() => {
                        if (validateStep(1)) {
                          setCurrentStep(2);
                        }
                      }}
                      className="w-full sm:w-auto bg-blue-600 hover:bg-blue-700 text-white px-6 py-3 rounded-lg font-medium flex items-center justify-center transition-colors"
                    >
                      Continue to Bulk Entry
                      <ChevronRight className="w-5 h-5 ml-2" />
                    </Button>
                  </div>
                </Card>
              )}

              {/* Step 2: Bulk Entry Helper */}
              {currentStep === 2 && (
                <div className="space-y-6 animate-fade-in">
                  <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center">
                      <Calculator className="w-8 h-8 text-blue-600 dark:text-blue-400 mr-3" />
                      <h2 className="text-2xl font-bold text-gray-800 dark:text-gray-100">Bulk Item Entry</h2>
                    </div>
                  </div>

                  <BulkEntryHelper onGenerate={handleBulkGenerate} />

                  {/* Back Button */}
                  <div className="flex justify-start mt-6">
                    <Button
                      type="button"
                      onClick={() => setCurrentStep(1)}
                      className="bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 px-6 py-3 rounded-lg font-medium flex items-center transition-colors"
                    >
                      <ChevronLeft className="w-5 h-5 mr-2" />
                      Back to Supplier
                    </Button>
                  </div>
                </div>
              )}

              {/* Step 3: Voucher Upload (after bulk generation) */}
              {currentStep === 3 && (
                <Card className="bg-white dark:bg-gray-800 rounded-2xl shadow-lg border-0 p-6 sm:p-8 animate-fade-in">
                  <div className="flex items-center mb-6">
                    <FileText className="w-8 h-8 text-blue-600 dark:text-blue-400 mr-3" />
                    <h2 className="text-2xl font-bold text-gray-800 dark:text-gray-100">Upload Voucher</h2>
                  </div>

                  <div className="space-y-6">
                    {/* Voucher Images (Multi-upload) */}
                    <div>
                      <Label className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2 block">
                        Voucher Images <span className="text-red-500">*</span>
                        <span className="text-xs text-gray-500 dark:text-gray-400 ml-2">({voucherImages.length}/10 uploaded)</span>
                      </Label>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <label className="cursor-pointer block">
                          <div className={`
                            flex flex-col items-center justify-center px-6 py-8 border-2 border-dashed rounded-xl transition-all
                            ${voucherImages.length === 0 ? 'border-red-300 dark:border-red-800 bg-red-50/30 dark:bg-red-900/20' : 'border-blue-300 dark:border-blue-700 bg-blue-50/30 dark:bg-blue-900/20'}
                            hover:border-blue-500 dark:hover:border-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30
                          `}>
                            <Upload className="w-10 h-10 text-gray-400 dark:text-gray-500 mb-2" />
                            <span className="text-sm text-gray-600 dark:text-gray-400 font-medium">Upload New</span>
                            <span className="text-xs text-gray-500 dark:text-gray-500 mt-1">PNG, JPG (10MB)</span>
                          </div>
                          <input
                            type="file"
                            accept="image/*"
                            multiple
                            onChange={(e) => handleMultipleVoucherUpload(e.target.files)}
                            className="hidden"
                          />
                        </label>

                        <button
                          type="button"
                          onClick={() => openImageBrowser('voucher')}
                          className={`
                            flex flex-col items-center justify-center px-6 py-8 border-2 border-dashed rounded-xl transition-all
                            border-purple-300 dark:border-purple-700 bg-purple-50/30 dark:bg-purple-900/20 hover:border-purple-500 dark:hover:border-purple-600 hover:bg-purple-50 dark:hover:bg-purple-900/30
                          `}
                        >
                          <FolderOpen className="w-10 h-10 text-purple-500 dark:text-purple-400 mb-2" />
                          <span className="text-sm text-purple-600 dark:text-purple-400 font-medium">Browse Gallery</span>
                          <span className="text-xs text-purple-500 dark:text-purple-400 mt-1">Reuse uploaded images</span>
                        </button>
                      </div>

                      {voucherImages.length === 0 && (
                        <div className="flex items-center mt-2 text-amber-600 text-sm">
                          <AlertCircle className="w-4 h-4 mr-1" />
                          <span>Please upload at least one voucher image</span>
                        </div>
                      )}

                      {/* Voucher Previews Grid */}
                      {voucherPreviews.length > 0 && (
                        <div className="mt-4 grid grid-cols-2 md:grid-cols-3 gap-4">
                          {voucherPreviews.map((preview, index) => (
                            <div key={index} className="relative group">
                              <img
                                src={preview}
                                alt={`Voucher Page ${index + 1}`}
                                className="w-full h-40 object-cover rounded-lg border-2 border-blue-500 shadow-md"
                              />
                              <div className="absolute -top-2 -left-2 bg-blue-600 text-white rounded-full w-6 h-6 flex items-center justify-center text-xs font-bold">
                                {index + 1}
                              </div>
                              <button
                                type="button"
                                onClick={() => removeVoucherImage(index)}
                                className="absolute -top-2 -right-2 bg-red-600 hover:bg-red-700 text-white rounded-full p-1.5 opacity-0 group-hover:opacity-100 transition-opacity"
                              >
                                <X className="w-4 h-4" />
                              </button>
                              <div className="absolute bottom-0 left-0 right-0 bg-black/50 text-white text-xs px-2 py-1 rounded-b-lg">
                                Page {index + 1}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Notes Preview */}
                    {notes && (
                      <div className="p-4 bg-blue-50 dark:bg-blue-900/20 rounded-xl border-2 border-blue-200 dark:border-blue-800">
                        <Label className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2 block">
                          Entry Notes
                        </Label>
                        <pre className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap font-mono">{notes}</pre>
                      </div>
                    )}
                  </div>

                  {/* Navigation */}
                  <div className="flex justify-between mt-6 sm:mt-8">
                    <Button
                      type="button"
                      onClick={() => setCurrentStep(2)}
                      className="bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 px-6 py-3 rounded-lg font-medium flex items-center transition-colors"
                    >
                      <ChevronLeft className="w-5 h-5 mr-2" />
                      Back
                    </Button>
                    <Button
                      type="button"
                      onClick={() => {
                        if (validateStep(3)) {
                          setCurrentStep(4);
                        }
                      }}
                      className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-3 rounded-lg font-medium flex items-center transition-colors"
                    >
                      Review Entry
                      <ChevronRight className="w-5 h-5 ml-2" />
                    </Button>
                  </div>
                </Card>
              )}

              {/* Step 4: Review & Submit */}
              {currentStep === 4 && (
                <div className="space-y-6 animate-fade-in">
                  <div className="flex items-center mb-4">
                    <Eye className="w-8 h-8 text-blue-600 dark:text-blue-400 mr-3" />
                    <h2 className="text-2xl font-bold text-gray-800 dark:text-gray-100">Review Bulk Entry</h2>
                  </div>

                  {/* Supplier Summary */}
                  <Card className="bg-white dark:bg-gray-800 rounded-2xl shadow-lg border-0 p-6">
                    <h3 className="font-semibold text-gray-800 dark:text-gray-100 mb-3">Supplier</h3>
                    <div className="flex items-center">
                      <CheckCircle className="w-5 h-5 text-blue-600 dark:text-blue-400 mr-2" />
                      <div>
                        <p className="font-medium text-gray-900 dark:text-white">{selectedSupplier?.name}</p>
                        {selectedSupplier?.contact && (
                          <p className="text-sm text-gray-600 dark:text-gray-400">{selectedSupplier.contact}</p>
                        )}
                      </div>
                    </div>
                  </Card>

                  {/* Bulk Item Summary */}
                  <Card className="bg-white dark:bg-gray-800 rounded-2xl shadow-lg border-0 p-6">
                    <h3 className="font-semibold text-gray-800 dark:text-gray-100 mb-3">Bulk Entry Details</h3>
                    <div className="space-y-4">
                      {items.map((item, index) => (
                        <div key={index} className="p-4 bg-blue-50 dark:bg-blue-900/20 rounded-lg border-2 border-blue-200 dark:border-blue-800">
                          <div className="grid grid-cols-2 gap-3 text-sm mb-3">
                            <div>
                              <span className="text-gray-600 dark:text-gray-400">Purity:</span>
                              <span className="font-medium ml-2 text-gray-900 dark:text-white">{item.purity}</span>
                            </div>
                            <div>
                              <span className="text-gray-600 dark:text-gray-400">Gross:</span>
                              <span className="font-medium ml-2 text-gray-900 dark:text-white">{item.gross_weight}g</span>
                            </div>
                            <div>
                              <span className="text-gray-600 dark:text-gray-400">Net:</span>
                              <span className="font-medium ml-2 text-gray-900 dark:text-white">{item.net_weight}g</span>
                            </div>
                            <div>
                              <span className="text-gray-600 dark:text-gray-400">Fine:</span>
                              <span className="font-bold text-blue-600 dark:text-blue-400 ml-2">{item.fine_payable}g</span>
                            </div>
                            {item.extra_charges && parseFloat(item.extra_charges) > 0 && (
                              <div className="col-span-2">
                                <span className="text-gray-600 dark:text-gray-400">Extra Charges:</span>
                                <span className="font-medium ml-2 text-gray-900 dark:text-white">₹{item.extra_charges}</span>
                              </div>
                            )}
                          </div>
                          {item.item_description && (
                            <div className="mt-3 pt-3 border-t border-blue-300 dark:border-blue-700">
                              <p className="text-xs text-gray-600 dark:text-gray-400 font-medium mb-1">Items:</p>
                              <p className="text-sm text-gray-800 dark:text-gray-200">{item.item_description}</p>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </Card>

                  {/* Voucher Summary */}
                  <Card className="bg-white dark:bg-gray-800 rounded-2xl shadow-lg border-0 p-6">
                    <h3 className="font-semibold text-gray-800 dark:text-gray-100 mb-3">
                      {canSkipVoucher && voucherPreviews.length === 0 
                        ? "No Voucher Uploaded" 
                        : `Voucher Images (${voucherPreviews.length} page${voucherPreviews.length !== 1 ? 's' : ''})`}
                    </h3>
                    {voucherPreviews.length > 0 ? (
                      <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                        {voucherPreviews.map((preview, index) => (
                          <div key={index} className="relative">
                            <img
                              src={preview}
                              alt={`Voucher Page ${index + 1}`}
                              className="w-full h-40 object-cover rounded-lg border-2 border-blue-200 shadow-sm"
                            />
                            <div className="absolute top-2 left-2 bg-blue-600 text-white rounded-full w-6 h-6 flex items-center justify-center text-xs font-bold">
                              {index + 1}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      canSkipVoucher ? (
                        <div className="text-gray-500 dark:text-gray-400 italic py-4">
                          Entry created without voucher (owner privilege)
                        </div>
                      ) : (
                        <div className="text-red-500 dark:text-red-400 py-4">
                          No voucher images uploaded
                        </div>
                      )
                    )}
                  </Card>

                  {/* Navigation */}
                  <div className="flex justify-between mt-6 sm:mt-8">
                    <Button
                      type="button"
                      onClick={() => setCurrentStep(3)}
                      className="bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 px-6 py-3 rounded-lg font-medium flex items-center transition-colors"
                    >
                      <ChevronLeft className="w-5 h-5 mr-2" />
                      Back
                    </Button>
                    <Button
                      type="submit"
                      disabled={isSubmitting}
                      className="bg-blue-600 hover:bg-blue-700 text-white px-8 py-3 rounded-lg font-medium flex items-center transition-colors disabled:bg-gray-400"
                    >
                      {isSubmitting ? (
                        <>
                          <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white mr-2"></div>
                          Submitting...
                        </>
                      ) : (
                        <>
                          <Check className="w-5 h-5 mr-2" />
                          Submit Bulk Entry
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              )}
            </>
          ) : (
            /* NORMAL MODE UI */
            <>
              {/* Step 1: Supplier Selection */}
              {currentStep === 1 && (
            <Card className="bg-white dark:bg-gray-800 rounded-2xl shadow-lg border-0 p-6 sm:p-8 animate-fade-in">
              <div className="flex items-center mb-6">
                <Package className="w-8 h-8 text-emerald-600 dark:text-emerald-400 mr-3" />
                <h2 className="text-2xl font-bold text-gray-800 dark:text-gray-100">Select Supplier</h2>
              </div>

              <div className="space-y-4">
                <div>
                  <Label className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2 block">
                    Supplier Name <span className="text-red-500">*</span>
                  </Label>
                  <select
                    value={selectedSupplier?.id || ""}
                    onChange={(e) => {
                      const supplier = suppliers.find(s => s.id === e.target.value);
                      setSelectedSupplier(supplier);
                      validateField("supplier", supplier);
                      markFieldTouched("supplier");
                    }}
                    onBlur={() => {
                      markFieldTouched("supplier");
                      validateField("supplier", selectedSupplier);
                    }}
                    className={`
                      w-full px-4 py-3 rounded-lg border-2 transition-all duration-200 bg-white dark:bg-gray-700 dark:text-white
                      ${hasFieldError("supplier") ? 'border-red-500 focus:border-red-500' : ''}
                      ${isFieldValid("supplier") ? 'border-emerald-500 focus:border-emerald-500' : ''}
                      ${!hasFieldError("supplier") && !isFieldValid("supplier") ? 'border-gray-300 dark:border-gray-600 focus:border-emerald-500' : ''}
                      focus:outline-none focus:ring-2 focus:ring-emerald-200 dark:focus:ring-emerald-900
                    `}
                  >
                    <option value="">Choose a supplier...</option>
                    {suppliers.map(supplier => (
                      <option key={supplier.id} value={supplier.id}>
                        {supplier.name}
                      </option>
                    ))}
                  </select>

                  {hasFieldError("supplier") && (
                    <div className="flex items-center mt-2 text-red-600 text-sm">
                      <AlertCircle className="w-4 h-4 mr-1" />
                      <span>{getFieldError("supplier")}</span>
                    </div>
                  )}

                  {isFieldValid("supplier") && (
                    <div className="flex items-center mt-2 text-emerald-600 text-sm">
                      <CheckCircle className="w-4 h-4 mr-1" />
                      <span>Supplier selected</span>
                    </div>
                  )}
                </div>

                {selectedSupplier && (
                  <div className="mt-6 p-4 bg-emerald-50 dark:bg-emerald-900/20 rounded-xl border-2 border-emerald-200 dark:border-emerald-800">
                    <div className="flex items-start">
                      <CheckCircle className="w-5 h-5 text-emerald-600 dark:text-emerald-400 mr-2 mt-0.5" />
                      <div>
                        <p className="font-semibold text-emerald-900 dark:text-emerald-100">{selectedSupplier.name}</p>
                        {selectedSupplier.contact && (
                          <p className="text-sm text-emerald-700 dark:text-emerald-300 mt-1">Contact: {selectedSupplier.contact}</p>
                        )}
                        {selectedSupplier.address && (
                          <p className="text-sm text-emerald-700 dark:text-emerald-300 mt-1">{selectedSupplier.address}</p>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex justify-end mt-6 sm:mt-8">
                <Button
                  type="button"
                  onClick={nextStep}
                  className="w-full sm:w-auto bg-emerald-600 hover:bg-emerald-700 text-white px-6 py-3 rounded-lg font-medium flex items-center justify-center transition-colors"
                >
                  Continue
                  <ChevronRight className="w-5 h-5 ml-2" />
                </Button>
              </div>
            </Card>
          )}

          {/* Step 2: Item Details */}
          {currentStep === 2 && (
            <div className="space-y-6 animate-fade-in">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center">
                  <ImageIcon className="w-8 h-8 text-emerald-600 dark:text-emerald-400 mr-3" />
                  <h2 className="text-2xl font-bold text-gray-800 dark:text-gray-100">Item Details</h2>
                </div>
                <span className="text-sm text-gray-600 dark:text-gray-400">
                  {items.length} {items.length === 1 ? 'item' : 'items'}
                </span>
              </div>

              {items.map((item, index) => (
                <Card key={index} className="bg-white dark:bg-gray-800 rounded-2xl shadow-lg border-0 p-6 animate-slide-in">
                  <div className="flex justify-between items-center mb-4">
                    <h3 className="text-lg font-semibold text-gray-800 dark:text-gray-100">Item #{index + 1}</h3>
                    {items.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeItem(index)}
                        className="text-red-600 hover:text-red-700 dark:hover:text-red-500 p-2 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-lg transition-colors"
                      >
                        <X className="w-5 h-5" />
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Purity */}
                    <div>
                      <Label className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2 block">
                        Purity <span className="text-red-500">*</span>
                        <span className="text-xs text-gray-500 dark:text-gray-400 ml-1">(% or parts/1000)</span>
                      </Label>
                      <select
                        value={item.purity}
                        onChange={(e) => handleItemChange(index, "purity", e.target.value)}
                        onBlur={() => {
                          markFieldTouched("purity", index);
                          validateField("purity", item.purity, index);
                        }}
                        className={`
                          w-full px-4 py-2 rounded-lg border-2 transition-all bg-white dark:bg-gray-700 dark:text-white
                          ${hasFieldError("purity", index) ? 'border-red-500 focus:border-red-500' : ''}
                          ${isFieldValid("purity", index) ? 'border-emerald-500' : ''}
                          ${!hasFieldError("purity", index) && !isFieldValid("purity", index) ? 'border-gray-300 dark:border-gray-600 focus:border-emerald-500' : ''}
                          focus:outline-none focus:ring-2 focus:ring-emerald-200 dark:focus:ring-emerald-900
                        `}
                      >
                        <option value="">Select Purity</option>
                        <option value="999">999 - Pure Gold (24K)</option>
                        <option value="92">92% - ~22K Gold</option>
                        <option value="84">84% - ~20K Gold</option>
                        <option value="76">76% - ~18K Gold</option>
                      </select>

                      {hasFieldError("purity", index) && (
                        <div className="flex items-center mt-1 text-red-600 text-xs">
                          <AlertCircle className="w-3 h-3 mr-1" />
                          <span>{getFieldError("purity", index)}</span>
                        </div>
                      )}
                      {isFieldValid("purity", index) && (
                        <div className="flex items-center mt-1 text-emerald-600 text-xs">
                          <CheckCircle className="w-3 h-3 mr-1" />
                          <span>Valid</span>
                        </div>
                      )}
                    </div>

                    {/* Gross Weight */}
                    <div>
                      <Label className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2 block">
                        Gross Weight (g) <span className="text-red-500">*</span>
                      </Label>
                      <Input
                        type="number"
                        inputMode="decimal"
                        step="0.01"
                        value={item.gross_weight}
                        onChange={(e) => handleItemChange(index, "gross_weight", e.target.value)}
                        onBlur={() => {
                          markFieldTouched("gross_weight", index);
                          validateField("gross_weight", item.gross_weight, index);
                        }}
                        className={`
                          ${hasFieldError("gross_weight", index) ? 'border-red-500 focus:border-red-500' : ''}
                          ${isFieldValid("gross_weight", index) ? 'border-emerald-500' : ''}
                        `}
                        placeholder="0.00"
                      />

                      {hasFieldError("gross_weight", index) && (
                        <div className="flex items-center mt-1 text-red-600 text-xs">
                          <AlertCircle className="w-3 h-3 mr-1" />
                          <span>{getFieldError("gross_weight", index)}</span>
                        </div>
                      )}
                      {isFieldValid("gross_weight", index) && (
                        <div className="flex items-center mt-1 text-emerald-600 text-xs">
                          <CheckCircle className="w-3 h-3 mr-1" />
                          <span>Valid</span>
                        </div>
                      )}
                    </div>

                    {/* Net Weight */}
                    <div>
                      <Label className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2 block">
                        Net Weight (g) <span className="text-red-500">*</span>
                      </Label>
                      <Input
                        type="number"
                        inputMode="decimal"
                        step="0.01"
                        value={item.net_weight}
                        onChange={(e) => handleItemChange(index, "net_weight", e.target.value)}
                        onBlur={() => {
                          markFieldTouched("net_weight", index);
                          validateField("net_weight", item.net_weight, index);
                        }}
                        className={`
                          ${hasFieldError("net_weight", index) ? 'border-red-500 focus:border-red-500' : ''}
                          ${isFieldValid("net_weight", index) ? 'border-emerald-500' : ''}
                        `}
                        placeholder="0.00"
                      />

                      {hasFieldError("net_weight", index) && (
                        <div className="flex items-center mt-1 text-red-600 text-xs">
                          <AlertCircle className="w-3 h-3 mr-1" />
                          <span>{getFieldError("net_weight", index)}</span>
                        </div>
                      )}
                      {isFieldValid("net_weight", index) && (
                        <div className="flex items-center mt-1 text-emerald-600 text-xs">
                          <CheckCircle className="w-3 h-3 mr-1" />
                          <span>Valid</span>
                        </div>
                      )}
                    </div>

                    {/* Wastage % */}
                    <div>
                      <Label className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2 block">
                        Wastage %
                      </Label>
                      <Input
                        type="number"
                        step="0.1"
                        value={item.wastage_percent}
                        onChange={(e) => handleItemChange(index, "wastage_percent", e.target.value)}
                        className=""
                        placeholder="0.0"
                        disabled={item.purity === "999"}
                      />
                      {item.purity === "999" && (
                        <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                          Disabled for 999 purity
                        </p>
                      )}
                    </div>

                    {/* Ghat Weight */}
                    <div>
                      <Label className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2 block">
                        Ghat/Rhodium (g)
                      </Label>
                      <Input
                        type="number"
                        step="0.001"
                        value={item.ghat_weight}
                        onChange={(e) => handleItemChange(index, "ghat_weight", e.target.value)}
                        placeholder="0.000"
                      />
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                        999 fine gold charge
                      </p>
                    </div>

                    {/* Fine Payable */}
                    <div>
                      <Label className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2 block">
                        Fine Payable (999 eqv)
                      </Label>
                      <div className="flex items-center px-4 py-3 rounded-lg border-2 border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-900/20">
                        <span className="text-emerald-900 dark:text-emerald-100 font-bold text-lg">
                          {item.fine_payable} g
                        </span>
                      </div>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                        Auto-calculated
                      </p>
                    </div>

                    {/* Extra Charges (Cash) */}
                    <div>
                      <Label className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2 block">
                        Extra Charges (₹)
                      </Label>
                      <Input
                        type="number"
                        step="0.01"
                        value={item.extra_charges}
                        onChange={(e) => handleItemChange(index, "extra_charges", e.target.value)}
                        placeholder="0.00"
                      />
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                        Additional cash amount
                      </p>
                    </div>

                    {/* Item Description */}
                    <div className="md:col-span-2">
                      <Label className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2 block">
                        Item Description (Optional)
                      </Label>
                      <Input
                        type="text"
                        value={item.item_description}
                        onChange={(e) => handleItemChange(index, "item_description", e.target.value)}
                        placeholder="e.g. Gold necklace, Diamond ring..."
                      />
                    </div>

                    {/* Jewellery Image */}
                    <div className="md:col-span-2">
                      <Label className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2 block">
                        Item Images (Optional)
                        <span className="text-xs text-gray-500 dark:text-gray-400 ml-2">
                          ({item.jewellery_images?.length || 0}/10)
                        </span>
                      </Label>
                      <div className="flex flex-col gap-3">
                        <div className="grid grid-cols-2 gap-3">
                          <label className="cursor-pointer">
                            <div className="flex items-center justify-center px-4 py-3 border-2 border-dashed border-gray-300 dark:border-gray-600 rounded-lg hover:border-emerald-500 dark:hover:border-emerald-500 transition-colors">
                              <Upload className="w-5 h-5 text-gray-400 dark:text-gray-500 mr-2" />
                              <span className="text-sm text-gray-600 dark:text-gray-400">Upload New</span>
                            </div>
                            <input
                              type="file"
                              accept="image/*"
                              multiple
                              onChange={(e) => {
                                if (e.target.files && e.target.files.length > 0) {
                                  // Handle multiple files
                                  Array.from(e.target.files).forEach(file => {
                                    handleImageUpload(index, file, "jewellery");
                                  });
                                }
                              }}
                              className="hidden"
                            />
                          </label>

                          <button
                            type="button"
                            onClick={() => openImageBrowser('jewellery', index)}
                            className="flex items-center justify-center px-4 py-3 border-2 border-dashed border-purple-300 dark:border-purple-700 rounded-lg hover:border-purple-500 dark:hover:border-purple-600 bg-purple-50/30 dark:bg-purple-900/20 hover:bg-purple-50 dark:hover:bg-purple-900/30 transition-colors"
                          >
                            <FolderOpen className="w-5 h-5 text-purple-500 dark:text-purple-400 mr-2" />
                            <span className="text-sm text-purple-600 dark:text-purple-400">Browse Gallery</span>
                          </button>
                        </div>

                        {/* Image Grid */}
                        {item.jewellery_previews && item.jewellery_previews.length > 0 && (
                          <div className="grid grid-cols-3 sm:grid-cols-4 gap-3 mt-2">
                            {item.jewellery_previews.map((preview, imgIndex) => (
                              <div key={imgIndex} className="relative group">
                                <img
                                  src={preview}
                                  alt={`Item ${index + 1} Image ${imgIndex + 1}`}
                                  className="w-full h-24 object-cover rounded-lg border-2 border-emerald-500 shadow-sm"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    const updatedItems = [...items];
                                    const newImages = [...updatedItems[index].jewellery_images];
                                    const newPreviews = [...updatedItems[index].jewellery_previews];

                                    // Remove image and preview
                                    newImages.splice(imgIndex, 1);
                                    newPreviews.splice(imgIndex, 1);

                                    updatedItems[index].jewellery_images = newImages;
                                    updatedItems[index].jewellery_previews = newPreviews;

                                    // Update legacy fields
                                    if (newImages.length > 0) {
                                      updatedItems[index].jewellery_image = newImages[0];
                                      updatedItems[index].jewellery_preview = newPreviews[0];
                                    } else {
                                      updatedItems[index].jewellery_image = null;
                                      updatedItems[index].jewellery_preview = "";
                                    }

                                    setItems(updatedItems);
                                  }}
                                  className="absolute -top-2 -right-2 bg-red-600 text-white rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                                <div className="absolute bottom-0 left-0 right-0 bg-black/50 text-white text-[10px] px-1 rounded-b-lg text-center">
                                  {imgIndex + 1}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </Card>
              ))}

              {/* Add Item Button */}
              <button
                type="button"
                onClick={addItem}
                className="w-full py-3 border-2 border-dashed border-emerald-300 dark:border-emerald-700 rounded-xl text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 transition-colors font-medium"
              >
                + Add Another Item
              </button>

              {/* Navigation - Mobile Optimized */}
              <div className="flex flex-col sm:flex-row gap-3 sm:gap-0 sm:justify-between mt-6 sm:mt-8">
                <Button
                  type="button"
                  onClick={prevStep}
                  className="w-full sm:w-auto bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 px-6 py-3 rounded-lg font-medium flex items-center justify-center transition-colors order-2 sm:order-1"
                >
                  <ChevronLeft className="w-5 h-5 mr-2" />
                  Back
                </Button>
                <Button
                  type="button"
                  onClick={nextStep}
                  className="w-full sm:w-auto bg-emerald-600 hover:bg-emerald-700 text-white px-6 py-3 rounded-lg font-medium flex items-center justify-center transition-colors order-1 sm:order-2"
                >
                  Continue
                  <ChevronRight className="w-5 h-5 ml-2" />
                </Button>
              </div>
            </div>
          )}

          {/* Step 3: Voucher & Notes */}
          {currentStep === 3 && (
            <Card className="bg-white dark:bg-gray-800 rounded-2xl shadow-lg border-0 p-6 sm:p-8 animate-fade-in">
              <div className="flex items-center mb-6">
                <FileText className="w-8 h-8 text-emerald-600 dark:text-emerald-400 mr-3" />
                <h2 className="text-2xl font-bold text-gray-800 dark:text-gray-100">Voucher & Notes</h2>
              </div>

              <div className="space-y-6">
                {/* Voucher Images (Multi-upload) */}
                <div>
                  <Label className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2 block">
                    Voucher Images <span className="text-red-500">*</span>
                    <span className="text-xs text-gray-500 dark:text-gray-400 ml-2">({voucherImages.length}/10 uploaded)</span>
                  </Label>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <label className="cursor-pointer block">
                      <div className={`
                        flex flex-col items-center justify-center px-6 py-8 border-2 border-dashed rounded-xl transition-all
                        ${voucherImages.length === 0 ? 'border-red-300 dark:border-red-800 bg-red-50/30 dark:bg-red-900/20' : 'border-emerald-300 dark:border-emerald-700 bg-emerald-50/30 dark:bg-emerald-900/20'}
                        hover:border-emerald-500 dark:hover:border-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-900/30
                      `}>
                        <Upload className="w-10 h-10 text-gray-400 dark:text-gray-500 mb-2" />
                        <span className="text-sm text-gray-600 dark:text-gray-400 font-medium">Upload New</span>
                        <span className="text-xs text-gray-500 dark:text-gray-500 mt-1">PNG, JPG (10MB)</span>
                      </div>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        onChange={(e) => handleMultipleVoucherUpload(e.target.files)}
                        className="hidden"
                      />
                    </label>

                    <button
                      type="button"
                      onClick={() => openImageBrowser('voucher')}
                      className={`
                        flex flex-col items-center justify-center px-6 py-8 border-2 border-dashed rounded-xl transition-all
                        border-blue-300 dark:border-blue-700 bg-blue-50/30 dark:bg-blue-900/20 hover:border-blue-500 dark:hover:border-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30
                      `}
                    >
                      <FolderOpen className="w-10 h-10 text-blue-500 dark:text-blue-400 mb-2" />
                      <span className="text-sm text-blue-600 dark:text-blue-400 font-medium">Browse Gallery</span>
                      <span className="text-xs text-blue-500 dark:text-blue-400 mt-1">Reuse uploaded images</span>
                    </button>
                  </div>

                  {voucherImages.length === 0 && (
                    <div className="flex items-center mt-2 text-amber-600 text-sm">
                      <AlertCircle className="w-4 h-4 mr-1" />
                      <span>Please upload at least one voucher image</span>
                    </div>
                  )}

                  {/* Voucher Previews Grid */}
                  {voucherPreviews.length > 0 && (
                    <div className="mt-4 grid grid-cols-2 md:grid-cols-3 gap-4">
                      {voucherPreviews.map((preview, index) => (
                        <div key={index} className="relative group">
                          <img
                            src={preview}
                            alt={`Voucher Page ${index + 1}`}
                            className="w-full h-40 object-cover rounded-lg border-2 border-emerald-500 shadow-md"
                          />
                          <div className="absolute -top-2 -left-2 bg-emerald-600 text-white rounded-full w-6 h-6 flex items-center justify-center text-xs font-bold">
                            {index + 1}
                          </div>
                          <button
                            type="button"
                            onClick={() => removeVoucherImage(index)}
                            className="absolute -top-2 -right-2 bg-red-600 hover:bg-red-700 text-white rounded-full p-1.5 opacity-0 group-hover:opacity-100 transition-opacity"
                          >
                            <X className="w-4 h-4" />
                          </button>
                          <div className="absolute bottom-0 left-0 right-0 bg-black/50 text-white text-xs px-2 py-1 rounded-b-lg">
                            Page {index + 1}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Notes */}
                <div>
                  <Label className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2 block">
                    Additional Notes (Optional)
                  </Label>
                  <Textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="min-h-[120px] resize-none"
                    placeholder="Any special instructions or notes..."
                  />
                </div>
              </div>

              {/* Navigation - Mobile Optimized */}
              <div className="flex flex-col sm:flex-row gap-3 sm:gap-0 sm:justify-between mt-6 sm:mt-8">
                <Button
                  type="button"
                  onClick={prevStep}
                  className="w-full sm:w-auto bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 px-6 py-3 rounded-lg font-medium flex items-center justify-center transition-colors order-2 sm:order-1"
                >
                  <ChevronLeft className="w-5 h-5 mr-2" />
                  Back
                </Button>
                <Button
                  type="button"
                  onClick={nextStep}
                  className="w-full sm:w-auto bg-emerald-600 hover:bg-emerald-700 text-white px-6 py-3 rounded-lg font-medium flex items-center justify-center transition-colors order-1 sm:order-2"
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
                <Eye className="w-8 h-8 text-emerald-600 dark:text-emerald-400 mr-3" />
                <h2 className="text-2xl font-bold text-gray-800 dark:text-gray-100">Review Entry</h2>
              </div>

              {/* Supplier Summary */}
              <Card className="bg-white dark:bg-gray-800 rounded-2xl shadow-lg border-0 p-6">
                <h3 className="font-semibold text-gray-800 dark:text-gray-100 mb-3">Supplier</h3>
                <div className="flex items-center">
                  <CheckCircle className="w-5 h-5 text-emerald-600 dark:text-emerald-400 mr-2" />
                  <div>
                    <p className="font-medium text-gray-900 dark:text-white">{selectedSupplier?.name}</p>
                    {selectedSupplier?.contact && (
                      <p className="text-sm text-gray-600 dark:text-gray-400">{selectedSupplier.contact}</p>
                    )}
                  </div>
                </div>
              </Card>

              {/* Items Summary */}
              <Card className="bg-white dark:bg-gray-800 rounded-2xl shadow-lg border-0 p-6">
                <h3 className="font-semibold text-gray-800 dark:text-gray-100 mb-3">
                  Items ({items.length})
                </h3>
                <div className="space-y-4">
                  {items.map((item, index) => (
                    <div key={index} className="p-4 bg-gray-50 dark:bg-gray-700/50 rounded-lg">
                      <div className="flex justify-between items-start mb-2">
                        <span className="font-medium text-gray-700 dark:text-gray-300">Item #{index + 1}</span>
                        {item.jewellery_preview && (
                          <img src={item.jewellery_preview} alt="Item" className="w-12 h-12 rounded object-cover" />
                        )}
                      </div>
                      <div className="grid grid-cols-2 gap-2 text-sm">
                        <div>
                          <span className="text-gray-600 dark:text-gray-400">Purity:</span>
                          <span className="font-medium ml-2 text-gray-900 dark:text-white">{item.purity}</span>
                        </div>
                        <div>
                          <span className="text-gray-600 dark:text-gray-400">Gross:</span>
                          <span className="font-medium ml-2 text-gray-900 dark:text-white">{item.gross_weight}g</span>
                        </div>
                        <div>
                          <span className="text-gray-600 dark:text-gray-400">Net:</span>
                          <span className="font-medium ml-2 text-gray-900 dark:text-white">{item.net_weight}g</span>
                        </div>
                        <div>
                          <span className="text-gray-600 dark:text-gray-400">Fine:</span>
                          <span className="font-bold text-emerald-600 dark:text-emerald-400 ml-2">{item.fine_payable}g</span>
                        </div>
                      </div>
                      {item.item_description && (
                        <p className="text-sm text-gray-600 dark:text-gray-400 mt-2">{item.item_description}</p>
                      )}
                    </div>
                  ))}
                </div>
              </Card>

              {/* Voucher Summary */}
              <Card className="bg-white dark:bg-gray-800 rounded-2xl shadow-lg border-0 p-6">
                <h3 className="font-semibold text-gray-800 dark:text-gray-100 mb-3">
                  Voucher Images ({voucherPreviews.length} page{voucherPreviews.length !== 1 ? 's' : ''})
                </h3>
                {voucherPreviews.length > 0 && (
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                    {voucherPreviews.map((preview, index) => (
                      <div key={index} className="relative">
                        <img
                          src={preview}
                          alt={`Voucher Page ${index + 1}`}
                          className="w-full h-40 object-cover rounded-lg border-2 border-emerald-200 shadow-sm"
                        />
                        <div className="absolute top-2 left-2 bg-emerald-600 text-white rounded-full w-6 h-6 flex items-center justify-center text-xs font-bold">
                          {index + 1}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {notes && (
                  <div className="mt-4">
                    <p className="text-sm text-gray-600 dark:text-gray-400 font-medium mb-1">Notes:</p>
                    <p className="text-sm text-gray-700 dark:text-gray-300">{notes}</p>
                  </div>
                )}
              </Card>

              {/* Navigation - Mobile Optimized */}
              <div className="flex flex-col sm:flex-row gap-3 sm:gap-0 sm:justify-between mt-6 sm:mt-8">
                <Button
                  type="button"
                  onClick={prevStep}
                  className="w-full sm:w-auto bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 px-6 py-3 rounded-lg font-medium flex items-center justify-center transition-colors order-2 sm:order-1"
                >
                  <ChevronLeft className="w-5 h-5 mr-2" />
                  Back
                </Button>
                <Button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full sm:w-auto bg-emerald-600 hover:bg-emerald-700 text-white px-8 py-3 rounded-lg font-medium flex items-center justify-center transition-colors disabled:bg-gray-400 order-1 sm:order-2"
                >
                  {isSubmitting ? (
                    <>
                      <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white mr-2"></div>
                      Submitting...
                    </>
                  ) : (
                    <>
                      <Check className="w-5 h-5 mr-2" />
                      Submit Entry
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}
            </>
          )}
        </form>
      </div>

      {/* Image Browser Modal */}
      {showImageBrowser && (
        <ImageBrowser
          imageType={browserImageType}
          onSelectImage={handleSelectFromBrowser}
          onClose={() => setShowImageBrowser(false)}
        />
      )}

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

        @keyframes slide-in {
          from {
            opacity: 0;
            transform: translateX(-10px);
          }
          to {
            opacity: 1;
            transform: translateX(0);
          }
        }

        .animate-fade-in {
          animation: fade-in 0.3s ease-out;
        }

        .animate-slide-in {
          animation: slide-in 0.3s ease-out;
        }
      `}</style>
    </div>
  );
};

export default JewelleryEntry;
