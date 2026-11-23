import React, { useState, useEffect, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import apiClient, { postFormData } from "../utils/api";
import { API } from "../App";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Textarea } from "../components/ui/textarea";
import { Card } from "../components/ui/card";
import { toast } from "sonner";
import BulkEntryHelper from "../components/BulkEntryHelper";
import ImageBrowser from "../components/ImageBrowser";
import { convertToApiUrl } from "../utils/imageUtils";
import {
  isNangSupplier,
  emptyNangItem,
  emptyGoodsItem,
  calcNangTotal,
  calcGoodsTotal,
  calcNangItemTotal,
  toNangPayload,
  nangPcs,
  NANG_RATE_DEFAULT
} from "../features/nang/nang";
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

// Normal blank gold item, shared by initial state / addItem / reset
const blankGoldItem = () => ({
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
});

const JewelleryEntry = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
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

  const [items, setItems] = useState([blankGoldItem()]);

  // Nang (diamond/stone setting) suppliers: per-piece ₹ labour, no gold weights
  const isNangMode = isNangSupplier(selectedSupplier);

  // Supplier switch: nang suppliers get a fresh nang item and never bulk mode;
  // leaving a nang supplier restores the normal blank gold item.
  const handleSupplierChange = (supplier) => {
    const wasNang = isNangSupplier(selectedSupplier);
    setSelectedSupplier(supplier);
    if (isNangSupplier(supplier)) {
      setIsBulkMode(false);
      setItems([emptyNangItem()]);
    } else if (wasNang) {
      setItems([blankGoldItem()]);
    }
    validateField("supplier", supplier);
    markFieldTouched("supplier");
  };

  // Nang field edits: keep extra_charges (the ₹ total) live on every change
  const handleNangChange = (index, field, value) => {
    const updatedItems = [...items];
    const item = { ...updatedItems[index], [field]: value };
    if (item.item_kind === 'goods') {
      if (field === 'goods_qty' || field === 'goods_rate') {
        const qty = parseFloat(item.goods_qty);
        const rate = parseFloat(item.goods_rate);
        if (qty > 0 && rate > 0) {
          item.extra_charges = calcGoodsTotal(item);
        }
      }
      // 'extra_charges' edited directly: user override, keep as typed
    } else if (field === 'c_pcs' || field === 's_pcs' || field === 'rate_per_pc' || field === 'pota_amount') {
      item.extra_charges = calcNangTotal(item);
    }
    updatedItems[index] = item;
    setItems(updatedItems);
  };

  // Kind toggle: swap in the kind's blank fields but keep description + images
  const handleNangKindChange = (index, kind) => {
    const current = items[index];
    const currentKind = current.item_kind === 'goods' ? 'goods' : 'nang';
    if (currentKind === kind) return;
    const base = kind === 'goods' ? emptyGoodsItem() : emptyNangItem();
    const updatedItems = [...items];
    updatedItems[index] = {
      ...base,
      item_description: current.item_description,
      jewellery_image: current.jewellery_image,
      jewellery_images: current.jewellery_images || [],
      jewellery_previews: current.jewellery_previews || [],
      jewellery_preview: current.jewellery_preview || ""
    };
    setItems(updatedItems);
  };

  useEffect(() => {
    fetchSuppliers();
    loadDraft();
  }, []);

  // Deep link from the supplier ledger: /jewellery-entry?supplier=<id>
  // A restored draft wins, so nothing already in progress gets overwritten.
  useEffect(() => {
    const wanted = searchParams.get('supplier');
    if (!wanted || selectedSupplier || !suppliers.length) return;
    const match = suppliers.find((supplier) => supplier.id === wanted);
    if (match) {
      setSelectedSupplier(match);
      if (isNangSupplier(match)) {
        setIsBulkMode(false);
        setItems([emptyNangItem()]);
      }
    }
  }, [searchParams, suppliers, selectedSupplier]);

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

  const handleImageUpload = async (index, file, type) => {
    if (!file) return;

    const loadingToastId = toast.loading("Compressing image...");

    try {
      toast.loading("Uploading to cloud...", { id: loadingToastId });

      // postFormData compresses the image centrally, then uploads it.
      const formData = new FormData();
      formData.append("file", file, file.name || "image.jpg");

      const response = await postFormData('/upload', formData);

      // CRITICAL FIX: Convert relative API URL to full URL for preview
      // Backend returns: "/api/images/filename.jpg"
      // Frontend needs: "https://api.nj.zexus.co/api/images/filename.jpg"
      const imageUrl = response.url || response.filename;
      const fullImageUrl = convertToApiUrl(imageUrl);

      if (type === "voucher") {
        // Add to voucher images array
        setVoucherImages(prev => [...prev, imageUrl]);
        setVoucherPreviews(prev => [...prev, fullImageUrl]);  // Use full URL for preview
        validateField("voucherImages", [...voucherImages, imageUrl]);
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

        updatedItems[index].jewellery_images = [...currentImages, imageUrl];
        updatedItems[index].jewellery_previews = [...currentPreviews, fullImageUrl];

        // Legacy support (keep first image as main)
        if (!updatedItems[index].jewellery_image) {
          updatedItems[index].jewellery_image = imageUrl;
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
    setItems([...items, isNangMode ? emptyNangItem() : blankGoldItem()]);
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

        // Nang mode: per-piece ₹ labour, description + counts/amount only
        if (isNangMode) {
          for (let i = 0; i < items.length; i++) {
            const item = items[i];
            if (!item.item_description || !item.item_description.trim()) {
              toast.error(`Item ${i + 1}: Piece / Item description is required`);
              return false;
            }
            if (item.item_kind === 'goods') {
              if (!(calcNangItemTotal(item) > 0)) {
                toast.error(`Item ${i + 1}: Enter qty × rate or an amount greater than 0`);
                return false;
              }
            } else {
              if (!(nangPcs(item) > 0)) {
                toast.error(`Item ${i + 1}: Enter C or S piece counts`);
                return false;
              }
              if (!(parseFloat(item.rate_per_pc) > 0)) {
                toast.error(`Item ${i + 1}: Rate per piece must be greater than 0`);
                return false;
              }
            }
          }
          return true;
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
          // Nang suppliers: ₹-only payload, gold fields pinned to 0
          if (isNangMode) {
            return toNangPayload(item, selectedSupplier);
          }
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
      setItems([blankGoldItem()]);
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
    <div className="min-h-screen bg-muted">

      {/* Modern Header */}
      <div className="bg-[hsl(var(--success))] text-white shadow-lg">
        <div className="container mx-auto px-4 sm:px-6 py-6">
          <button
            onClick={() => navigate("/")}
            className="flex items-center text-white/90 hover:text-white mb-4 transition-colors"
          >
            <ChevronLeft className="w-5 h-5 mr-1" />
            <span className="text-sm font-medium">Back to Dashboard</span>
          </button>
          <h1 className="font-display text-3xl font-bold tracking-tight">New Jewellery Entry</h1>
          <p className="text-[hsl(var(--success))] mt-1">Add received jewellery from suppliers</p>
        </div>
      </div>

      <div className="container mx-auto px-4 sm:px-6 py-6 sm:py-8 max-w-4xl">
        {/* Mode Toggle Switch (hidden for nang suppliers: bulk makes no sense) */}
        {!isNangMode && (
        <Card className="mb-6 p-4 bg-muted border-2 border-border">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              {isBulkMode ? (
                <Calculator className="h-6 w-6 text-[#5C4A3F] dark:text-[#CBBBA9]" />
              ) : (
                <ListOrdered className="h-6 w-6 text-[hsl(var(--success))]" />
              )}
              <div>
                <h3 className="text-lg font-bold text-stone-900 dark:text-stone-100">
                  {isBulkMode ? 'Bulk Entry Mode' : 'Normal Entry Mode'}
                </h3>
                <p className="text-sm text-stone-600 dark:text-stone-400">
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
                ${isBulkMode ? 'bg-[#F1ECE3] dark:bg-[#2A231D]' : 'bg-[hsl(var(--success))]'}
              `}
            >
              <span
                className={`
                  inline-block h-6 w-6 transform rounded-full bg-white dark:bg-stone-200 transition-transform
                  ${isBulkMode ? 'translate-x-9' : 'translate-x-1'}
                `}
              />
            </button>
          </div>
        </Card>
        )}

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
                      w-10 h-10 sm:w-12 sm:h-12 rounded-full flex items-center justify-center font-bold transition-colors duration-300
                      ${isCompleted ? 'bg-[hsl(var(--success))] text-white' : ''}
                      ${isActive ? 'bg-[hsl(var(--success))] text-white ring-4 ring-green-200 dark:ring-green-900' : ''}
                      ${!isActive && !isCompleted ? 'bg-stone-200 dark:bg-stone-700 text-stone-500 dark:text-stone-400' : ''}
                    `}>
                      {isCompleted ? <Check className="w-4 h-4 sm:w-6 sm:h-6" /> : <StepIcon className="w-4 h-4 sm:w-6 sm:h-6" />}
                    </div>
                    <span className={`text-[10px] sm:text-xs mt-1 sm:mt-2 font-medium ${isActive ? 'text-[hsl(var(--success))]' : 'text-stone-500 dark:text-stone-400'}`}>
                      {step.title}
                    </span>
                  </div>
                  {index < steps.length - 1 && (
                    <div className={`flex-1 h-0.5 sm:h-1 mx-1 sm:mx-2 rounded transition-colors duration-300 ${
                      currentStep > step.number ? 'bg-[hsl(var(--success))]' : 'bg-stone-200 dark:bg-stone-700'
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
                <Card className="bg-white dark:bg-stone-800 rounded-card shadow-card border border-[#E7DCC6] dark:border-white/10 p-6 sm:p-8 animate-fade-in">
                  <div className="flex items-center mb-6">
                    <Package className="w-8 h-8 text-[#5C4A3F] dark:text-[#CBBBA9] mr-3" />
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
                          handleSupplierChange(suppliers.find(s => s.id === e.target.value));
                        }}
                        onBlur={() => {
                          markFieldTouched("supplier");
                          validateField("supplier", selectedSupplier);
                        }}
                        className={`
                          w-full px-4 py-3 rounded-lg border-2 transition-colors duration-200 bg-white dark:bg-stone-700 dark:text-white
                          ${hasFieldError("supplier") ? 'border-[hsl(var(--destructive)/0.3)] focus:border-[hsl(var(--destructive)/0.3)]' : ''}
                          ${isFieldValid("supplier") ? 'border-border focus:border-border' : ''}
                          ${!hasFieldError("supplier") && !isFieldValid("supplier") ? 'border-stone-300 dark:border-stone-600 focus:border-border' : ''}
                          focus:outline-none focus:ring-2 focus:ring-ring dark:focus:ring-ring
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
                        <div className="flex items-center mt-2 text-destructive text-sm">
                          <AlertCircle className="w-4 h-4 mr-1" />
                          <span>{getFieldError("supplier")}</span>
                        </div>
                      )}

                      {isFieldValid("supplier") && (
                        <div className="flex items-center mt-2 text-[#5C4A3F] dark:text-[#CBBBA9] text-sm">
                          <CheckCircle className="w-4 h-4 mr-1" />
                          <span>Supplier selected</span>
                        </div>
                      )}
                    </div>

                    {selectedSupplier && (
                      <div className="mt-6 p-4 bg-[#F1ECE3] dark:bg-muted rounded-xl border-2 border-border">
                        <div className="flex items-start">
                          <CheckCircle className="w-5 h-5 text-[#5C4A3F] dark:text-[#CBBBA9] mr-2 mt-0.5" />
                          <div>
                            <p className="font-semibold text-[#5C4A3F] dark:text-blue-100">{selectedSupplier.name}</p>
                            {selectedSupplier.contact && (
                              <p className="text-sm text-[#5C4A3F] dark:text-[#A08D7B] mt-1">Contact: {selectedSupplier.contact}</p>
                            )}
                            {selectedSupplier.address && (
                              <p className="text-sm text-[#5C4A3F] dark:text-[#A08D7B] mt-1">{selectedSupplier.address}</p>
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
                      className="w-full sm:w-auto bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] px-6 py-3 rounded-lg font-medium flex items-center justify-center transition-colors"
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
                      <Calculator className="w-8 h-8 text-[#5C4A3F] dark:text-[#CBBBA9] mr-3" />
                      <h2 className="text-2xl font-bold text-stone-800 dark:text-stone-100">Bulk Item Entry</h2>
                    </div>
                  </div>

                  <BulkEntryHelper onGenerate={handleBulkGenerate} />

                  {/* Back Button */}
                  <div className="flex justify-start mt-6">
                    <Button
                      type="button"
                      onClick={() => setCurrentStep(1)}
                      className="bg-stone-200 dark:bg-stone-700 hover:bg-stone-300 dark:hover:bg-stone-600 text-stone-700 dark:text-stone-200 px-6 py-3 rounded-lg font-medium flex items-center transition-colors"
                    >
                      <ChevronLeft className="w-5 h-5 mr-2" />
                      Back to Supplier
                    </Button>
                  </div>
                </div>
              )}

              {/* Step 3: Voucher Upload (after bulk generation) */}
              {currentStep === 3 && (
                <Card className="bg-white dark:bg-stone-800 rounded-card shadow-card border border-[#E7DCC6] dark:border-white/10 p-6 sm:p-8 animate-fade-in">
                  <div className="flex items-center mb-6">
                    <FileText className="w-8 h-8 text-[#5C4A3F] dark:text-[#CBBBA9] mr-3" />
                    <h2 className="text-2xl font-bold text-stone-800 dark:text-stone-100">Upload Voucher</h2>
                  </div>

                  <div className="space-y-6">
                    {/* Voucher Images (Multi-upload) */}
                    <div>
                      <Label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2 block">
                        Voucher Images <span className="text-destructive">*</span>
                        <span className="text-xs text-stone-500 dark:text-stone-400 ml-2">({voucherImages.length}/10 uploaded)</span>
                      </Label>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <label className="cursor-pointer block">
                          <div className={`
                            flex flex-col items-center justify-center px-6 py-8 border-2 border-dashed rounded-xl transition-colors
                            ${voucherImages.length === 0 ? 'border-[hsl(var(--destructive)/0.3)] dark:border-[hsl(var(--destructive)/0.3)] bg-[hsl(var(--destructive)/0.1)] dark:bg-[hsl(var(--destructive)/0.1)]' : 'border-border dark:border-border bg-muted dark:bg-muted'}
                            hover:border-border dark:hover:border-border hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] dark:hover:bg-muted
                          `}>
                            <Upload className="w-10 h-10 text-stone-500 dark:text-stone-400 mb-2" />
                            <span className="text-sm text-stone-600 dark:text-stone-400 font-medium">Upload New</span>
                            <span className="text-xs text-stone-500 dark:text-stone-400 mt-1">PNG, JPG (10MB)</span>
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
                          className={`flex flex-col items-center justify-center px-6 py-8 border-2 border-dashed rounded-xl transition-colors border-border dark:border-border bg-muted dark:bg-muted hover:border-border dark:hover:border-border hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] dark:hover:bg-muted`}
                        >
                          <FolderOpen className="w-10 h-10 text-[#5C4A3F] dark:text-[#CBBBA9] mb-2" />
                          <span className="text-sm text-[#5C4A3F] dark:text-[#CBBBA9] font-medium">Browse Gallery</span>
                          <span className="text-xs text-[#5C4A3F] dark:text-[#CBBBA9] mt-1">Reuse uploaded images</span>
                        </button>
                      </div>

                      {voucherImages.length === 0 && (
                        <div className="flex items-center mt-2 text-[#7A591D] dark:text-[#C89B4B] text-sm">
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
                                className="w-full h-40 object-cover rounded-lg border-2 border-border shadow-md"
                              />
                              <div className="absolute -top-2 -left-2 bg-[#F1ECE3] dark:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] rounded-full w-6 h-6 flex items-center justify-center text-xs font-bold">
                                {index + 1}
                              </div>
                              <button
                                type="button"
                                onClick={() => removeVoucherImage(index)}
                                className="absolute -top-2 -right-2 bg-destructive hover:bg-destructive text-white rounded-full p-1.5 opacity-0 group-hover:opacity-100 transition-opacity"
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
                      <div className="p-4 bg-[#F1ECE3] dark:bg-muted rounded-xl border-2 border-border">
                        <Label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2 block">
                          Entry Notes
                        </Label>
                        <pre className="text-sm text-stone-700 dark:text-stone-300 whitespace-pre-wrap font-mono">{notes}</pre>
                      </div>
                    )}
                  </div>

                  {/* Navigation */}
                  <div className="flex justify-between mt-6 sm:mt-8">
                    <Button
                      type="button"
                      onClick={() => setCurrentStep(2)}
                      className="bg-stone-200 dark:bg-stone-700 hover:bg-stone-300 dark:hover:bg-stone-600 text-stone-700 dark:text-stone-200 px-6 py-3 rounded-lg font-medium flex items-center transition-colors"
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
                      className="bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] px-6 py-3 rounded-lg font-medium flex items-center transition-colors"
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
                    <Eye className="w-8 h-8 text-[#5C4A3F] dark:text-[#CBBBA9] mr-3" />
                    <h2 className="text-2xl font-bold text-stone-800 dark:text-stone-100">Review Bulk Entry</h2>
                  </div>

                  {/* Supplier Summary */}
                  <Card className="bg-white dark:bg-stone-800 rounded-card shadow-card border border-[#E7DCC6] dark:border-white/10 p-6">
                    <h3 className="font-semibold text-stone-800 dark:text-stone-100 mb-3">Supplier</h3>
                    <div className="flex items-center">
                      <CheckCircle className="w-5 h-5 text-[#5C4A3F] dark:text-[#CBBBA9] mr-2" />
                      <div>
                        <p className="font-medium text-stone-900 dark:text-white">{selectedSupplier?.name}</p>
                        {selectedSupplier?.contact && (
                          <p className="text-sm text-stone-600 dark:text-stone-400">{selectedSupplier.contact}</p>
                        )}
                      </div>
                    </div>
                  </Card>

                  {/* Bulk Item Summary */}
                  <Card className="bg-white dark:bg-stone-800 rounded-card shadow-card border border-[#E7DCC6] dark:border-white/10 p-6">
                    <h3 className="font-semibold text-stone-800 dark:text-stone-100 mb-3">Bulk Entry Details</h3>
                    <div className="space-y-4">
                      {items.map((item, index) => (
                        <div key={index} className="p-4 bg-[#F1ECE3] dark:bg-muted rounded-lg border-2 border-border">
                          <div className="grid grid-cols-2 gap-3 text-sm mb-3">
                            <div>
                              <span className="text-stone-600 dark:text-stone-400">Purity:</span>
                              <span className="font-medium ml-2 text-stone-900 dark:text-white">{item.purity}</span>
                            </div>
                            <div>
                              <span className="text-stone-600 dark:text-stone-400">Gross:</span>
                              <span className="font-medium ml-2 text-stone-900 dark:text-white">{item.gross_weight}g</span>
                            </div>
                            <div>
                              <span className="text-stone-600 dark:text-stone-400">Net:</span>
                              <span className="font-medium ml-2 text-stone-900 dark:text-white">{item.net_weight}g</span>
                            </div>
                            <div>
                              <span className="text-stone-600 dark:text-stone-400">Fine:</span>
                              <span className="font-bold text-[#5C4A3F] dark:text-[#CBBBA9] ml-2">{item.fine_payable}g</span>
                            </div>
                            {item.extra_charges && parseFloat(item.extra_charges) > 0 && (
                              <div className="col-span-2">
                                <span className="text-stone-600 dark:text-stone-400">Extra Charges:</span>
                                <span className="font-medium ml-2 text-stone-900 dark:text-white">₹{item.extra_charges}</span>
                              </div>
                            )}
                          </div>
                          {item.item_description && (
                            <div className="mt-3 pt-3 border-t border-border">
                              <p className="text-xs text-stone-600 dark:text-stone-400 font-medium mb-1">Items:</p>
                              <p className="text-sm text-stone-800 dark:text-stone-200">{item.item_description}</p>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </Card>

                  {/* Voucher Summary */}
                  <Card className="bg-white dark:bg-stone-800 rounded-card shadow-card border border-[#E7DCC6] dark:border-white/10 p-6">
                    <h3 className="font-semibold text-stone-800 dark:text-stone-100 mb-3">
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
                              className="w-full h-40 object-cover rounded-lg border-2 border-border shadow-sm"
                            />
                            <div className="absolute top-2 left-2 bg-[#F1ECE3] dark:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] rounded-full w-6 h-6 flex items-center justify-center text-xs font-bold">
                              {index + 1}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      canSkipVoucher ? (
                        <div className="text-stone-500 dark:text-stone-400 italic py-4">
                          Entry created without voucher (owner privilege)
                        </div>
                      ) : (
                        <div className="text-destructive py-4">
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
                      className="bg-stone-200 dark:bg-stone-700 hover:bg-stone-300 dark:hover:bg-stone-600 text-stone-700 dark:text-stone-200 px-6 py-3 rounded-lg font-medium flex items-center transition-colors"
                    >
                      <ChevronLeft className="w-5 h-5 mr-2" />
                      Back
                    </Button>
                    <Button
                      type="submit"
                      disabled={isSubmitting}
                      className="bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] px-8 py-3 rounded-lg font-medium flex items-center transition-colors disabled:bg-stone-400"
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
            <Card className="bg-white dark:bg-stone-800 rounded-card shadow-card border border-[#E7DCC6] dark:border-white/10 p-6 sm:p-8 animate-fade-in">
              <div className="flex items-center mb-6">
                <Package className="w-8 h-8 text-[hsl(var(--success))] mr-3" />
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
                      handleSupplierChange(suppliers.find(s => s.id === e.target.value));
                    }}
                    onBlur={() => {
                      markFieldTouched("supplier");
                      validateField("supplier", selectedSupplier);
                    }}
                    className={`
                      w-full px-4 py-3 rounded-lg border-2 transition-colors duration-200 bg-white dark:bg-stone-700 dark:text-white
                      ${hasFieldError("supplier") ? 'border-[hsl(var(--destructive)/0.3)] focus:border-[hsl(var(--destructive)/0.3)]' : ''}
                      ${isFieldValid("supplier") ? 'border-[hsl(var(--success)/0.3)] focus:border-[hsl(var(--success)/0.3)]' : ''}
                      ${!hasFieldError("supplier") && !isFieldValid("supplier") ? 'border-stone-300 dark:border-stone-600 focus:border-[hsl(var(--success)/0.3)]' : ''}
                      focus:outline-none focus:ring-2 focus:ring-ring dark:focus:ring-ring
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
                    <div className="flex items-center mt-2 text-destructive text-sm">
                      <AlertCircle className="w-4 h-4 mr-1" />
                      <span>{getFieldError("supplier")}</span>
                    </div>
                  )}

                  {isFieldValid("supplier") && (
                    <div className="flex items-center mt-2 text-[hsl(var(--success))] text-sm">
                      <CheckCircle className="w-4 h-4 mr-1" />
                      <span>Supplier selected</span>
                    </div>
                  )}
                </div>

                {isNangMode && (
                  <div className="p-3 bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)] rounded-lg border border-[hsl(var(--success)/0.3)] flex items-start">
                    <AlertCircle className="w-4 h-4 text-[hsl(var(--success))] mr-2 mt-0.5" />
                    <p className="text-sm text-stone-700 dark:text-stone-300">
                      Diamond / nang setting supplier — per-piece labour entry, no gold weights.
                    </p>
                  </div>
                )}

                {selectedSupplier && (
                  <div className="mt-6 p-4 bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)] rounded-xl border-2 border-[hsl(var(--success)/0.3)] dark:border-[hsl(var(--success)/0.3)]">
                    <div className="flex items-start">
                      <CheckCircle className="w-5 h-5 text-[hsl(var(--success))] mr-2 mt-0.5" />
                      <div>
                        <p className="font-semibold text-[hsl(var(--success))]">{selectedSupplier.name}</p>
                        {selectedSupplier.contact && (
                          <p className="text-sm text-[hsl(var(--success))] mt-1">Contact: {selectedSupplier.contact}</p>
                        )}
                        {selectedSupplier.address && (
                          <p className="text-sm text-[hsl(var(--success))] mt-1">{selectedSupplier.address}</p>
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
                  className="w-full sm:w-auto bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white px-6 py-3 rounded-lg font-medium flex items-center justify-center transition-colors"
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
                  <ImageIcon className="w-8 h-8 text-[hsl(var(--success))] mr-3" />
                  <h2 className="text-2xl font-bold text-stone-800 dark:text-stone-100">{isNangMode ? "Nang / Goods Details" : "Item Details"}</h2>
                </div>
                <span className="text-sm text-stone-600 dark:text-stone-400">
                  {items.length} {items.length === 1 ? 'item' : 'items'}
                </span>
              </div>

              {items.map((item, index) => (
                <Card key={index} className="bg-white dark:bg-stone-800 rounded-card shadow-card border border-[#E7DCC6] dark:border-white/10 p-6 animate-slide-in">
                  <div className="flex justify-between items-center mb-4">
                    <h3 className="text-lg font-semibold text-stone-800 dark:text-stone-100">Item #{index + 1}</h3>
                    {items.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeItem(index)}
                        className="text-destructive hover:text-destructive p-2 hover:bg-[hsl(var(--destructive)/0.08)] dark:hover:bg-[hsl(var(--destructive)/0.1)] rounded-lg transition-colors"
                      >
                        <X className="w-5 h-5" />
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {isNangMode ? (
                      <>
                        {/* Kind toggle */}
                        <div className="md:col-span-2">
                          <Label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2 block">
                            Item Type
                          </Label>
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => handleNangKindChange(index, 'nang')}
                              className={`px-4 py-2 rounded-lg border-2 font-medium text-sm transition-colors ${
                                item.item_kind !== 'goods'
                                  ? 'bg-[hsl(var(--success))] text-white border-[hsl(var(--success))]'
                                  : 'bg-white dark:bg-stone-700 text-stone-700 dark:text-stone-300 border-stone-300 dark:border-stone-600'
                              }`}
                            >
                              Nang setting
                            </button>
                            <button
                              type="button"
                              onClick={() => handleNangKindChange(index, 'goods')}
                              className={`px-4 py-2 rounded-lg border-2 font-medium text-sm transition-colors ${
                                item.item_kind === 'goods'
                                  ? 'bg-[hsl(var(--success))] text-white border-[hsl(var(--success))]'
                                  : 'bg-white dark:bg-stone-700 text-stone-700 dark:text-stone-300 border-stone-300 dark:border-stone-600'
                              }`}
                            >
                              Goods (moti etc)
                            </button>
                          </div>
                        </div>

                        {/* Piece / Item (required in nang mode) */}
                        <div className="md:col-span-2">
                          <Label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2 block">
                            Piece / Item <span className="text-destructive">*</span>
                          </Label>
                          <Input
                            type="text"
                            value={item.item_description}
                            onChange={(e) => handleNangChange(index, "item_description", e.target.value)}
                            placeholder="e.g. Karan savaliya har, Longset, Butti"
                          />
                        </div>

                        {item.item_kind === 'goods' ? (
                          <>
                            {/* Goods Qty */}
                            <div>
                              <Label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2 block">
                                Qty
                              </Label>
                              <Input
                                type="number"
                                inputMode="numeric"
                                step="1"
                                value={item.goods_qty}
                                onChange={(e) => handleNangChange(index, "goods_qty", e.target.value)}
                                placeholder="0"
                              />
                              <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">Optional</p>
                            </div>

                            {/* Goods Rate */}
                            <div>
                              <Label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2 block">
                                Rate (₹)
                              </Label>
                              <Input
                                type="number"
                                inputMode="decimal"
                                step="0.01"
                                value={item.goods_rate}
                                onChange={(e) => handleNangChange(index, "goods_rate", e.target.value)}
                                placeholder="0.00"
                              />
                              <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">Optional</p>
                            </div>

                            {/* Goods Amount (editable, auto-filled from qty × rate) */}
                            <div className="md:col-span-2">
                              <Label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2 block">
                                Amount (₹) <span className="text-destructive">*</span>
                              </Label>
                              <Input
                                type="number"
                                inputMode="decimal"
                                step="0.01"
                                value={item.extra_charges}
                                onChange={(e) => handleNangChange(index, "extra_charges", e.target.value)}
                                placeholder="0.00"
                              />
                              <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                                Auto-fills from qty × rate; edit to override
                              </p>
                            </div>
                          </>
                        ) : (
                          <>
                            {/* C pcs */}
                            <div>
                              <Label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2 block">
                                C pcs
                              </Label>
                              <Input
                                type="number"
                                inputMode="numeric"
                                step="1"
                                value={item.c_pcs}
                                onChange={(e) => handleNangChange(index, "c_pcs", e.target.value)}
                                placeholder="0"
                              />
                            </div>

                            {/* S pcs */}
                            <div>
                              <Label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2 block">
                                S pcs
                              </Label>
                              <Input
                                type="number"
                                inputMode="numeric"
                                step="1"
                                value={item.s_pcs}
                                onChange={(e) => handleNangChange(index, "s_pcs", e.target.value)}
                                placeholder="0"
                              />
                            </div>

                            {/* Rate per piece */}
                            <div>
                              <Label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2 block">
                                Rate (₹/pc)
                              </Label>
                              <Input
                                type="number"
                                inputMode="decimal"
                                step="0.01"
                                value={item.rate_per_pc}
                                onChange={(e) => handleNangChange(index, "rate_per_pc", e.target.value)}
                                placeholder={String(NANG_RATE_DEFAULT)}
                              />
                              <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                                Usually ₹{NANG_RATE_DEFAULT} per stone
                              </p>
                            </div>

                            {/* Pota extra */}
                            <div>
                              <Label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2 block">
                                Pota (₹)
                              </Label>
                              <Input
                                type="number"
                                inputMode="decimal"
                                step="0.01"
                                value={item.pota_amount}
                                onChange={(e) => handleNangChange(index, "pota_amount", e.target.value)}
                                placeholder="0.00"
                              />
                              <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                                Extra cash line on voucher
                              </p>
                            </div>

                            {/* Live ₹ total (styled like Fine Payable) */}
                            <div className="md:col-span-2">
                              <Label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2 block">
                                Total (₹)
                              </Label>
                              <div className="flex items-center px-4 py-3 rounded-lg border-2 border-[hsl(var(--success)/0.3)] dark:border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)]">
                                <span className="text-[hsl(var(--success))] font-bold text-lg">
                                  {nangPcs(item)} pcs × ₹{parseFloat(item.rate_per_pc) || 0} + ₹{parseFloat(item.pota_amount) || 0} pota = ₹{calcNangTotal(item)}
                                </span>
                              </div>
                              <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                                Auto-calculated (saved as extra charges)
                              </p>
                            </div>
                          </>
                        )}
                      </>
                    ) : (
                      <>
                    {/* Purity */}
                    <div>
                      <Label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2 block">
                        Purity <span className="text-destructive">*</span>
                        <span className="text-xs text-stone-500 dark:text-stone-400 ml-1">(% or parts/1000)</span>
                      </Label>
                      <select
                        value={item.purity}
                        onChange={(e) => handleItemChange(index, "purity", e.target.value)}
                        onBlur={() => {
                          markFieldTouched("purity", index);
                          validateField("purity", item.purity, index);
                        }}
                        className={`
                          w-full px-4 py-2 rounded-lg border-2 transition-colors bg-white dark:bg-stone-700 dark:text-white
                          ${hasFieldError("purity", index) ? 'border-[hsl(var(--destructive)/0.3)] focus:border-[hsl(var(--destructive)/0.3)]' : ''}
                          ${isFieldValid("purity", index) ? 'border-[hsl(var(--success)/0.3)]' : ''}
                          ${!hasFieldError("purity", index) && !isFieldValid("purity", index) ? 'border-stone-300 dark:border-stone-600 focus:border-[hsl(var(--success)/0.3)]' : ''}
                          focus:outline-none focus:ring-2 focus:ring-ring dark:focus:ring-ring
                        `}
                      >
                        <option value="">Select Purity</option>
                        <option value="999">999 - Pure Gold (24K)</option>
                        <option value="92">92% - ~22K Gold</option>
                        <option value="84">84% - ~20K Gold</option>
                        <option value="76">76% - ~18K Gold</option>
                      </select>

                      {hasFieldError("purity", index) && (
                        <div className="flex items-center mt-1 text-destructive text-xs">
                          <AlertCircle className="w-3 h-3 mr-1" />
                          <span>{getFieldError("purity", index)}</span>
                        </div>
                      )}
                      {isFieldValid("purity", index) && (
                        <div className="flex items-center mt-1 text-[hsl(var(--success))] text-xs">
                          <CheckCircle className="w-3 h-3 mr-1" />
                          <span>Valid</span>
                        </div>
                      )}
                    </div>

                    {/* Gross Weight */}
                    <div>
                      <Label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2 block">
                        Gross Weight (g) <span className="text-destructive">*</span>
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
                          ${hasFieldError("gross_weight", index) ? 'border-[hsl(var(--destructive)/0.3)] focus:border-[hsl(var(--destructive)/0.3)]' : ''}
                          ${isFieldValid("gross_weight", index) ? 'border-[hsl(var(--success)/0.3)]' : ''}
                        `}
                        placeholder="0.00"
                      />

                      {hasFieldError("gross_weight", index) && (
                        <div className="flex items-center mt-1 text-destructive text-xs">
                          <AlertCircle className="w-3 h-3 mr-1" />
                          <span>{getFieldError("gross_weight", index)}</span>
                        </div>
                      )}
                      {isFieldValid("gross_weight", index) && (
                        <div className="flex items-center mt-1 text-[hsl(var(--success))] text-xs">
                          <CheckCircle className="w-3 h-3 mr-1" />
                          <span>Valid</span>
                        </div>
                      )}
                    </div>

                    {/* Net Weight */}
                    <div>
                      <Label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2 block">
                        Net Weight (g) <span className="text-destructive">*</span>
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
                          ${hasFieldError("net_weight", index) ? 'border-[hsl(var(--destructive)/0.3)] focus:border-[hsl(var(--destructive)/0.3)]' : ''}
                          ${isFieldValid("net_weight", index) ? 'border-[hsl(var(--success)/0.3)]' : ''}
                        `}
                        placeholder="0.00"
                      />

                      {hasFieldError("net_weight", index) && (
                        <div className="flex items-center mt-1 text-destructive text-xs">
                          <AlertCircle className="w-3 h-3 mr-1" />
                          <span>{getFieldError("net_weight", index)}</span>
                        </div>
                      )}
                      {isFieldValid("net_weight", index) && (
                        <div className="flex items-center mt-1 text-[hsl(var(--success))] text-xs">
                          <CheckCircle className="w-3 h-3 mr-1" />
                          <span>Valid</span>
                        </div>
                      )}
                    </div>

                    {/* Wastage % */}
                    <div>
                      <Label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2 block">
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
                        <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                          Disabled for 999 purity
                        </p>
                      )}
                    </div>

                    {/* Ghat Weight */}
                    <div>
                      <Label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2 block">
                        Ghat/Rhodium (g)
                      </Label>
                      <Input
                        type="number"
                        step="0.001"
                        value={item.ghat_weight}
                        onChange={(e) => handleItemChange(index, "ghat_weight", e.target.value)}
                        placeholder="0.000"
                      />
                      <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                        999 fine gold charge
                      </p>
                    </div>

                    {/* Fine Payable */}
                    <div>
                      <Label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2 block">
                        Fine Payable (999 eqv)
                      </Label>
                      <div className="flex items-center px-4 py-3 rounded-lg border-2 border-[hsl(var(--success)/0.3)] dark:border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)]">
                        <span className="text-[hsl(var(--success))] font-bold text-lg">
                          {item.fine_payable} g
                        </span>
                      </div>
                      <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                        Auto-calculated
                      </p>
                    </div>

                    {/* Extra Charges (Cash) */}
                    <div>
                      <Label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2 block">
                        Extra Charges (₹)
                      </Label>
                      <Input
                        type="number"
                        step="0.01"
                        value={item.extra_charges}
                        onChange={(e) => handleItemChange(index, "extra_charges", e.target.value)}
                        placeholder="0.00"
                      />
                      <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                        Additional cash amount
                      </p>
                    </div>

                    {/* Item Description */}
                    <div className="md:col-span-2">
                      <Label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2 block">
                        Item Description (Optional)
                      </Label>
                      <Input
                        type="text"
                        value={item.item_description}
                        onChange={(e) => handleItemChange(index, "item_description", e.target.value)}
                        placeholder="e.g. Gold necklace, Diamond ring..."
                      />
                    </div>
                      </>
                    )}

                    {/* Jewellery Image */}
                    <div className="md:col-span-2">
                      <Label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2 block">
                        Item Images (Optional)
                        <span className="text-xs text-stone-500 dark:text-stone-400 ml-2">
                          ({item.jewellery_images?.length || 0}/10)
                        </span>
                      </Label>
                      <div className="flex flex-col gap-3">
                        <div className="grid grid-cols-2 gap-3">
                          <label className="cursor-pointer">
                            <div className="flex items-center justify-center px-4 py-3 border-2 border-dashed border-stone-300 dark:border-stone-600 rounded-lg hover:border-[hsl(var(--success)/0.3)] dark:hover:border-[hsl(var(--success)/0.3)] transition-colors">
                              <Upload className="w-5 h-5 text-stone-500 dark:text-stone-400 mr-2" />
                              <span className="text-sm text-stone-600 dark:text-stone-400">Upload New</span>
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
                            className="flex items-center justify-center px-4 py-3 border-2 border-dashed border-border rounded-lg hover:border-border bg-muted hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] transition-colors"
                          >
                            <FolderOpen className="w-5 h-5 text-[#5C4A3F] dark:text-[#CBBBA9] mr-2" />
                            <span className="text-sm text-[#5C4A3F] dark:text-[#CBBBA9]">Browse Gallery</span>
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
                                  className="w-full h-24 object-cover rounded-lg border-2 border-[hsl(var(--success)/0.3)] shadow-sm"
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
                                  className="absolute -top-2 -right-2 bg-destructive text-white rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity"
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
                className="w-full py-3 border-2 border-dashed border-[hsl(var(--success)/0.3)] dark:border-[hsl(var(--success)/0.3)] rounded-xl text-[hsl(var(--success))] hover:bg-[hsl(var(--success)/0.08)] dark:hover:bg-[hsl(var(--success)/0.1)] transition-colors font-medium"
              >
                + Add Another Item
              </button>

              {/* Navigation - Mobile Optimized */}
              <div className="flex flex-col sm:flex-row gap-3 sm:gap-0 sm:justify-between mt-6 sm:mt-8">
                <Button
                  type="button"
                  onClick={prevStep}
                  className="w-full sm:w-auto bg-stone-200 dark:bg-stone-700 hover:bg-stone-300 dark:hover:bg-stone-600 text-stone-700 dark:text-stone-200 px-6 py-3 rounded-lg font-medium flex items-center justify-center transition-colors order-2 sm:order-1"
                >
                  <ChevronLeft className="w-5 h-5 mr-2" />
                  Back
                </Button>
                <Button
                  type="button"
                  onClick={nextStep}
                  className="w-full sm:w-auto bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white px-6 py-3 rounded-lg font-medium flex items-center justify-center transition-colors order-1 sm:order-2"
                >
                  Continue
                  <ChevronRight className="w-5 h-5 ml-2" />
                </Button>
              </div>
            </div>
          )}

          {/* Step 3: Voucher & Notes */}
          {currentStep === 3 && (
            <Card className="bg-white dark:bg-stone-800 rounded-card shadow-card border border-[#E7DCC6] dark:border-white/10 p-6 sm:p-8 animate-fade-in">
              <div className="flex items-center mb-6">
                <FileText className="w-8 h-8 text-[hsl(var(--success))] mr-3" />
                <h2 className="text-2xl font-bold text-stone-800 dark:text-stone-100">Voucher & Notes</h2>
              </div>

              <div className="space-y-6">
                {/* Voucher Images (Multi-upload) */}
                <div>
                  <Label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2 block">
                    Voucher Images <span className="text-destructive">*</span>
                    <span className="text-xs text-stone-500 dark:text-stone-400 ml-2">({voucherImages.length}/10 uploaded)</span>
                  </Label>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <label className="cursor-pointer block">
                      <div className={`
                        flex flex-col items-center justify-center px-6 py-8 border-2 border-dashed rounded-xl transition-colors
                        ${voucherImages.length === 0 ? 'border-[hsl(var(--destructive)/0.3)] dark:border-[hsl(var(--destructive)/0.3)] bg-[hsl(var(--destructive)/0.1)] dark:bg-[hsl(var(--destructive)/0.1)]' : 'border-[hsl(var(--success)/0.3)] dark:border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.1)] dark:bg-[hsl(var(--success)/0.1)]'}
                        hover:border-[hsl(var(--success)/0.3)] dark:hover:border-[hsl(var(--success)/0.3)] hover:bg-[hsl(var(--success)/0.08)] dark:hover:bg-[hsl(var(--success)/0.1)]
                      `}>
                        <Upload className="w-10 h-10 text-stone-500 dark:text-stone-400 mb-2" />
                        <span className="text-sm text-stone-600 dark:text-stone-400 font-medium">Upload New</span>
                        <span className="text-xs text-stone-500 dark:text-stone-400 mt-1">PNG, JPG (10MB)</span>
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
                      className={`flex flex-col items-center justify-center px-6 py-8 border-2 border-dashed rounded-xl transition-colors border-border dark:border-border bg-muted dark:bg-muted hover:border-border dark:hover:border-border hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] dark:hover:bg-muted`}
                    >
                      <FolderOpen className="w-10 h-10 text-[#5C4A3F] dark:text-[#CBBBA9] mb-2" />
                      <span className="text-sm text-[#5C4A3F] dark:text-[#CBBBA9] font-medium">Browse Gallery</span>
                      <span className="text-xs text-[#5C4A3F] dark:text-[#CBBBA9] mt-1">Reuse uploaded images</span>
                    </button>
                  </div>

                  {voucherImages.length === 0 && (
                    <div className="flex items-center mt-2 text-[#7A591D] dark:text-[#C89B4B] text-sm">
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
                            className="w-full h-40 object-cover rounded-lg border-2 border-[hsl(var(--success)/0.3)] shadow-md"
                          />
                          <div className="absolute -top-2 -left-2 bg-[hsl(var(--success))] text-white rounded-full w-6 h-6 flex items-center justify-center text-xs font-bold">
                            {index + 1}
                          </div>
                          <button
                            type="button"
                            onClick={() => removeVoucherImage(index)}
                            className="absolute -top-2 -right-2 bg-destructive hover:bg-destructive text-white rounded-full p-1.5 opacity-0 group-hover:opacity-100 transition-opacity"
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
                  <Label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2 block">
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
                  className="w-full sm:w-auto bg-stone-200 dark:bg-stone-700 hover:bg-stone-300 dark:hover:bg-stone-600 text-stone-700 dark:text-stone-200 px-6 py-3 rounded-lg font-medium flex items-center justify-center transition-colors order-2 sm:order-1"
                >
                  <ChevronLeft className="w-5 h-5 mr-2" />
                  Back
                </Button>
                <Button
                  type="button"
                  onClick={nextStep}
                  className="w-full sm:w-auto bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white px-6 py-3 rounded-lg font-medium flex items-center justify-center transition-colors order-1 sm:order-2"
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
                <Eye className="w-8 h-8 text-[hsl(var(--success))] mr-3" />
                <h2 className="text-2xl font-bold text-stone-800 dark:text-stone-100">{isNangMode ? "Review Nang Entry" : "Review Entry"}</h2>
              </div>

              {/* Supplier Summary */}
              <Card className="bg-white dark:bg-stone-800 rounded-card shadow-card border border-[#E7DCC6] dark:border-white/10 p-6">
                <h3 className="font-semibold text-stone-800 dark:text-stone-100 mb-3">Supplier</h3>
                <div className="flex items-center">
                  <CheckCircle className="w-5 h-5 text-[hsl(var(--success))] mr-2" />
                  <div>
                    <p className="font-medium text-stone-900 dark:text-white">{selectedSupplier?.name}</p>
                    {selectedSupplier?.contact && (
                      <p className="text-sm text-stone-600 dark:text-stone-400">{selectedSupplier.contact}</p>
                    )}
                  </div>
                </div>
              </Card>

              {/* Items Summary */}
              <Card className="bg-white dark:bg-stone-800 rounded-card shadow-card border border-[#E7DCC6] dark:border-white/10 p-6">
                <h3 className="font-semibold text-stone-800 dark:text-stone-100 mb-3">
                  Items ({items.length})
                </h3>
                <div className="space-y-4">
                  {items.map((item, index) => (
                    <div key={index} className="p-4 bg-stone-50 dark:bg-stone-700/50 rounded-lg">
                      <div className="flex justify-between items-start mb-2">
                        <span className="font-medium text-stone-700 dark:text-stone-300">Item #{index + 1}</span>
                        {item.jewellery_preview && (
                          <img src={item.jewellery_preview} alt="Item" className="w-12 h-12 rounded object-cover" />
                        )}
                      </div>
                      {isNangMode ? (
                        <div className="text-sm">
                          <p className="font-medium text-stone-900 dark:text-white">{item.item_description || `Item ${index + 1}`}</p>
                          {item.item_kind === 'goods' ? (
                            <p className="text-stone-600 dark:text-stone-400 mt-1">
                              {/* Show qty × rate only when it equals the saved amount;
                                  an overridden amount is sent as a free-amount line. */}
                              Goods{parseFloat(item.goods_qty) > 0 && parseFloat(item.goods_rate) > 0 && Math.abs(calcGoodsTotal({ ...item, extra_charges: '' }) - (parseFloat(item.extra_charges) || 0)) <= 1 ? ` · ${item.goods_qty} × ₹${item.goods_rate}` : ''}
                            </p>
                          ) : (
                            <p className="text-stone-600 dark:text-stone-400 mt-1">
                              C {parseFloat(item.c_pcs) || 0} · S {parseFloat(item.s_pcs) || 0} × ₹{parseFloat(item.rate_per_pc) || 0} + pota ₹{parseFloat(item.pota_amount) || 0}
                            </p>
                          )}
                          <p className="mt-1">
                            <span className="text-stone-600 dark:text-stone-400">Total:</span>
                            {/* extra_charges is kept live by handleNangChange and is what
                                toNangPayload submits; qty×rate recompute would ignore overrides. */}
                            <span className="font-bold text-[hsl(var(--success))] ml-2">₹{parseFloat(item.extra_charges) || calcNangItemTotal(item)}</span>
                          </p>
                        </div>
                      ) : (
                        <>
                      <div className="grid grid-cols-2 gap-2 text-sm">
                        <div>
                          <span className="text-stone-600 dark:text-stone-400">Purity:</span>
                          <span className="font-medium ml-2 text-stone-900 dark:text-white">{item.purity}</span>
                        </div>
                        <div>
                          <span className="text-stone-600 dark:text-stone-400">Gross:</span>
                          <span className="font-medium ml-2 text-stone-900 dark:text-white">{item.gross_weight}g</span>
                        </div>
                        <div>
                          <span className="text-stone-600 dark:text-stone-400">Net:</span>
                          <span className="font-medium ml-2 text-stone-900 dark:text-white">{item.net_weight}g</span>
                        </div>
                        <div>
                          <span className="text-stone-600 dark:text-stone-400">Fine:</span>
                          <span className="font-bold text-[hsl(var(--success))] ml-2">{item.fine_payable}g</span>
                        </div>
                      </div>
                      {item.item_description && (
                        <p className="text-sm text-stone-600 dark:text-stone-400 mt-2">{item.item_description}</p>
                      )}
                        </>
                      )}
                    </div>
                  ))}
                </div>
              </Card>

              {/* Voucher Summary */}
              <Card className="bg-white dark:bg-stone-800 rounded-card shadow-card border border-[#E7DCC6] dark:border-white/10 p-6">
                <h3 className="font-semibold text-stone-800 dark:text-stone-100 mb-3">
                  Voucher Images ({voucherPreviews.length} page{voucherPreviews.length !== 1 ? 's' : ''})
                </h3>
                {voucherPreviews.length > 0 && (
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                    {voucherPreviews.map((preview, index) => (
                      <div key={index} className="relative">
                        <img
                          src={preview}
                          alt={`Voucher Page ${index + 1}`}
                          className="w-full h-40 object-cover rounded-lg border-2 border-[hsl(var(--success)/0.3)] shadow-sm"
                        />
                        <div className="absolute top-2 left-2 bg-[hsl(var(--success))] text-white rounded-full w-6 h-6 flex items-center justify-center text-xs font-bold">
                          {index + 1}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {notes && (
                  <div className="mt-4">
                    <p className="text-sm text-stone-600 dark:text-stone-400 font-medium mb-1">Notes:</p>
                    <p className="text-sm text-stone-700 dark:text-stone-300">{notes}</p>
                  </div>
                )}
              </Card>

              {/* Navigation - Mobile Optimized */}
              <div className="flex flex-col sm:flex-row gap-3 sm:gap-0 sm:justify-between mt-6 sm:mt-8">
                <Button
                  type="button"
                  onClick={prevStep}
                  className="w-full sm:w-auto bg-stone-200 dark:bg-stone-700 hover:bg-stone-300 dark:hover:bg-stone-600 text-stone-700 dark:text-stone-200 px-6 py-3 rounded-lg font-medium flex items-center justify-center transition-colors order-2 sm:order-1"
                >
                  <ChevronLeft className="w-5 h-5 mr-2" />
                  Back
                </Button>
                <Button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full sm:w-auto bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white px-8 py-3 rounded-lg font-medium flex items-center justify-center transition-colors disabled:bg-stone-400 order-1 sm:order-2"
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
