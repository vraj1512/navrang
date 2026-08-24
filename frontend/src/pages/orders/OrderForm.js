import React, { useState, useEffect } from 'react';
import { useNavigate, useParams, useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import imageCompression from 'browser-image-compression';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Textarea } from '../../components/ui/textarea';
import { Badge } from '../../components/ui/badge';
import { get, post, put, del, postFormData } from '../../utils/api';
import VoiceRecorder from '../../components/ai/VoiceRecorder';
import OrderScanner from '../../components/ai/OrderScanner';
import useAutoDraft from '../../hooks/useAutoDraft';
import { useAuth } from '../../contexts/AuthContext';
import { makingBillableWeight } from '../../utils/makingWeight';
import { useSecondFirm } from '../../contexts/SecondFirmContext';
import AppLayout from '../../components/AppLayout';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  User,
  Package,
  IndianRupee,
  Calendar,
  Plus,
  X,
  CheckCircle2,
  Star,
  Upload,
  Image as ImageIcon,
  Sparkles,
  ChevronDown,
  ChevronUp,
  ClipboardList
} from 'lucide-react';

// HSN codes auto-filled by purity selection
const PURITY_HSN_MAP = {
  '22K': '7113', '22k': '7113',
  '18K': '7113', '18k': '7113',
  '14K': '7113', '14k': '7113',
  'Silver': '7114', 'silver': '7114',
  'Platinum': '7115', 'platinum': '7115',
};

/**
 * 🎨 MODERN EMERALD ORDER FORM - Multi-step order creation wizard
 *
 * Features:
 * - Customer Selection/Creation
 * - Multi-item order with live gold rates
 * - GST Support (1.5% CGST + 1.5% SGST) OR Hallmark Charges
 * - Discount management
 * - Advance payment recording
 * - Clean emerald green professional theme
 */
const OrderForm = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const isEditMode = Boolean(id);
  const { user } = useAuth();
  const { currentFirmId } = useSecondFirm();

  // Step management
  const [currentStep, setCurrentStep] = useState(1);
  const totalSteps = 5;

  // Customer data
  const [searchQuery, setSearchQuery] = useState('');
  const [customers, setCustomers] = useState([]);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [newCustomer, setNewCustomer] = useState({
    name: '',
    phone: '',
    whatsapp: '',
    address: ''
  });

  // Active orders for selected customer (shown as read-only context in step 1)
  const [customerActiveOrders, setCustomerActiveOrders] = useState(null);

  // Gold rate
  const [todayRate, setTodayRate] = useState(null);

  // Order items
  const [items, setItems] = useState([]);
  const [currentItem, setCurrentItem] = useState({
    item_type: '',
    description: '',
    purity: '22K',
    hsn_code: PURITY_HSN_MAP['22K'] || '',
    estimated_weight_grams: '',
    locked_gold_rate: '',
    making_charge_type: 'per_gram',
    making_rate_per_gram: '',
    making_charges: '',
    stone_charges: '',
    design_images: []
  });

  // Order details
  const [orderData, setOrderData] = useState({
    expected_delivery_date: '',
    discount_percent: 0,
    discount_amount: 0,
    special_instructions: '',
    // 🏆 GST and Hallmark Charges Support
    gst_applicable: false,  // Toggle for GST
    hallmark_charges: 0     // Flat charges when GST not applicable
  });

  // Payment
  const [advancePayment, setAdvancePayment] = useState({
    amount: '',
    payment_method: 'cash',
    notes: ''
  });

  const [loading, setLoading] = useState(false);
  const [showR2Browser, setShowR2Browser] = useState(false);
  const [r2Images, setR2Images] = useState([]);
  const [r2Loading, setR2Loading] = useState(false);

  // Auto-draft: restore previous form state on page load, save every 10 seconds
  const { clearDraft } = useAutoDraft(
    'order_form',
    user?.id,
    { currentStep, selectedCustomer, newCustomer, items, orderData, advancePayment },
    (saved) => {
      if (saved.currentStep) setCurrentStep(saved.currentStep);
      if (saved.selectedCustomer) setSelectedCustomer(saved.selectedCustomer);
      if (saved.newCustomer) setNewCustomer(saved.newCustomer);
      if (saved.items?.length) setItems(saved.items);
      if (saved.orderData) setOrderData(saved.orderData);
      if (saved.advancePayment) setAdvancePayment(saved.advancePayment);
    },
    {
      enabled: !isEditMode,
      serialize: (state) => ({
        currentStep: state.currentStep,
        items: state.items,
        orderData: {
          expected_delivery_date: state.orderData.expected_delivery_date,
          discount_percent: state.orderData.discount_percent,
          discount_amount: state.orderData.discount_amount,
          gst_applicable: state.orderData.gst_applicable,
          hallmark_charges: state.orderData.hallmark_charges,
        },
      }),
    }
  );

  // AI Services state
  const [showAIPanel, setShowAIPanel] = useState(false);
  const [aiLanguage, setAiLanguage] = useState('gujarati');

  // Tax configuration from backend (GST rates)
  const [taxConfig, setTaxConfig] = useState({
    cgst: 0.015,  // Default 1.5%
    sgst: 0.015,  // Default 1.5%
    total: 0.03   // Default 3%
  });

  useEffect(() => {
    fetchTodayRate();
    fetchTaxConfig();
    if (isEditMode) {
      fetchOrderForEdit();
    }
  }, [id]);

  // Fetch active orders for selected customer (step 1 context panel)
  useEffect(() => {
    if (!selectedCustomer?.id) {
      setCustomerActiveOrders(null);
      return;
    }
    let cancelled = false;
    const fetchActiveOrders = async () => {
      try {
        const response = await get(`/orders?customer_id=${selectedCustomer.id}&page_size=3&status=in_progress,booked&firm_id=${currentFirmId}`);
        if (!cancelled) {
          const orders = response.data?.orders || response.data || [];
          setCustomerActiveOrders(Array.isArray(orders) ? orders : []);
        }
      } catch (err) {
        // Silently fail — this is context-only
        if (!cancelled) setCustomerActiveOrders([]);
      }
    };
    fetchActiveOrders();
    return (
    <AppLayout></AppLayout>
  ) => { cancelled = true; };
  }, [selectedCustomer?.id]);

  const fetchTaxConfig = async () => {
    try {
      const response = await get('/config/tax-rates');
      if (response.data?.gst) {
        setTaxConfig({
          cgst: response.data.gst.cgst_rate || 0.015,
          sgst: response.data.gst.sgst_rate || 0.015,
          total: response.data.gst.total_rate || 0.03
        });
      }
    } catch (error) {
      console.error('Error fetching tax config, using defaults:', error);
    }
  };

  const fetchTodayRate = async () => {
    try {
      // 🎯 PRODUCTION FIX: Use rates from Settings page (localStorage) first
      const savedRates = localStorage.getItem('navrang_rates');
      if (savedRates) {
        try {
          const rates = JSON.parse(savedRates);
          const rateData = {
            rate_22k: rates.gold_22k || null,
            rate_20k: rates.gold_20k || null,
            rate_24k: rates.gold_24k || null,
            rate_18k: rates.gold_18k || null,
            date: new Date().toISOString().split('T')[0]
          };
          setTodayRate(rateData);
          setCurrentItem(prev => ({
            ...prev,
            locked_gold_rate: rateData.rate_22k || ''
          }));
          return;
        } catch (e) {
          console.error('Error parsing saved rates:', e);
        }
      }

      // Fallback: Try to fetch from API (if backend implements it later)
      try {
        const response = await get('/gold-rates/today');
        setTodayRate(response.data);
        setCurrentItem(prev => ({
          ...prev,
          locked_gold_rate: response.data.rate_22k || ''
        }));
      } catch (apiError) {
        console.error('API Error fetching gold rate:', apiError);
        toast.error('Unable to fetch live gold rates. Please enter rates manually.');
        setTodayRate(null);
      }
    } catch (error) {
      console.error('Error fetching gold rate:', error);
      toast.error('Unable to fetch live gold rates. Please enter rates manually.');
      setTodayRate(null);
    }
  };

  const fetchOrderForEdit = async () => {
    try {
      const response = await get(`/orders/${id}`);
      const order = response.data;

      // Populate customer data
      if (order.customer_id) {
        try {
          const customerResponse = await get(`/customers/${order.customer_id}`);
          setSelectedCustomer(customerResponse.data);
        } catch (err) {
          // Customer might not exist, use order data
          setNewCustomer({
            name: order.customer_name || '',
            phone: order.customer_phone || '',
            whatsapp: order.customer_whatsapp || '',
            address: order.customer_address || ''
          });
        }
      } else {
        setNewCustomer({
          name: order.customer_name || '',
          phone: order.customer_phone || '',
          whatsapp: order.customer_whatsapp || '',
          address: order.customer_address || ''
        });
      }

      // Populate items
      if (order.items && order.items.length > 0) {
        setItems(order.items.map(item => ({
          ...item,
          id: item.id || `temp_${Date.now()}_${Math.random()}`
        })));
      }

      // Populate order details
      setOrderData({
        expected_delivery_date: order.expected_delivery_date?.split('T')[0] || '',
        discount_percent: order.discount_percent || 0,
        discount_amount: order.discount_amount || 0,
        special_instructions: order.special_instructions || '',
        gst_applicable: false, // Can't determine from saved order
        hallmark_charges: 0
      });

      // Populate advance payment if exists
      if (order.total_paid > 0 && order.payments && order.payments.length > 0) {
        const firstPayment = order.payments[0];
        setAdvancePayment({
          amount: firstPayment.amount || '',
          payment_method: firstPayment.payment_method || 'cash',
          notes: firstPayment.notes || ''
        });
      }

      toast.success('Order loaded for editing');
    } catch (error) {
      console.error('Error fetching order:', error);
      toast.error('Failed to load order');
      navigate('/');
    }
  };

  const searchCustomers = async (query) => {
    if (!query || query.length < 2) {
      setCustomers([]);
      return;
    }
    try {
      const response = await get(`/customers?search=${encodeURIComponent(query)}`);
      setCustomers(response.data.customers || []);
    } catch (error) {
      console.error('Error searching customers:', error);
    }
  };

  const handleSearchChange = (value) => {
    setSearchQuery(value);
    searchCustomers(value);
  };

  const handleSelectCustomer = (customer) => {
    setSelectedCustomer(customer);
    setCustomers([]);
    setSearchQuery('');
  };

  // 📸 IMAGE COMPRESSION AND UPLOAD
  const compressImage = async (file) => {
    const options = {
      maxSizeMB: 1,
      maxWidthOrHeight: 1920,
      useWebWorker: true,
      quality: 0.85,  // 85% compression as requested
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

  const handleImageUpload = async (file) => {
    if (!file) return null;
    if (currentItem.design_images && currentItem.design_images.length >= 10) {
      toast.error('Maximum 10 images per item');
      return null;
    }
    let compressed = file;
    const loadingToastId = toast.loading("Compressing...");
    try {
      compressed = await compressImage(file);
    } catch { /* use original if compression fails */ }
    try {
      toast.loading("Uploading to cloud...", { id: loadingToastId });
      const formData = new FormData();
      formData.append("file", new File([compressed], file.name, { type: file.type }));
      // postFormData uses native fetch — no Content-Type header, browser sets boundary automatically
      const res = await postFormData('/upload', formData);
      const imageUrl = (res.data || res).url;
      setCurrentItem(prev => ({
        ...prev,
        design_images: [...(prev.design_images || []), imageUrl]
      }));
      toast.success(`Image ${(currentItem.design_images?.length || 0) + 1} uploaded ✓`, { id: loadingToastId });
      return imageUrl;
    } catch (error) {
      toast.error(error?.sanitizedMessage || "Upload failed", { id: loadingToastId });
      return null;
    }
  };

  const openR2Browser = async () => {
    if (currentItem.design_images?.length >= 10) { toast.error('Max 10 images per item'); return; }
    setShowR2Browser(true);
    setR2Loading(true);
    try {
      const res = await get('/images');
      const data = res.data || res;
      // Images can be array or {items:[...]}
      setR2Images(Array.isArray(data) ? data : (data.items || data.images || []));
    } catch { toast.error('Failed to load R2 images'); }
    finally { setR2Loading(false); }
  };

  const pickR2Image = (imageKey) => {
    const url = `/api/images/${imageKey}`;
    setCurrentItem(prev => ({ ...prev, design_images: [...(prev.design_images || []), url] }));
    setShowR2Browser(false);
    toast.success('Image added from R2');
  };

  // Fix delete: replace apiClient with del from utils/api

  const removeItemImage = async (indexToRemove) => {
    const imageToDelete = currentItem.design_images[indexToRemove];

    if (imageToDelete) {
      try {
        // Extract filename from "/api/images/filename.jpg"
        const imageKey = imageToDelete.split('/').pop();

        // Delete from R2 storage
        await del(`/upload/${imageKey}`);
      } catch (error) {
        console.error('Failed to delete image from R2:', error);
        // Continue with removal even if R2 deletion fails (best effort)
      }
    }

    setCurrentItem(prev => ({
      ...prev,
      design_images: prev.design_images.filter((_, i) => i !== indexToRemove)
    }));
    toast.success(`Removed image ${indexToRemove + 1}`);
  };

  const handleAddItem = () => {
    if (!currentItem.item_type || !currentItem.estimated_weight_grams) {
      toast.error('Please fill in item type and weight');
      return;
    }
    // Zero-weight check: "0" string is truthy and passes the above check, but creates ₹0 line items.
    // Karigars receive orders with no weight target → requires manual correction at delivery.
    if (parseFloat(currentItem.estimated_weight_grams) <= 0) {
      toast.error('Weight must be greater than zero');
      return;
    }

    if (!currentItem.locked_gold_rate || parseFloat(currentItem.locked_gold_rate) <= 0) {
      toast.error('Please enter a valid gold rate');
      return;
    }

    // Calculate item total
    const weight = parseFloat(currentItem.estimated_weight_grams) || 0;
    const rate = parseFloat(currentItem.locked_gold_rate) || 0;
    const makingCharges = currentItem.making_charge_type === 'per_gram'
      ? makingBillableWeight(weight) * (parseFloat(currentItem.making_rate_per_gram) || 0)
      : parseFloat(currentItem.making_charges) || 0;
    const stoneCharges = parseFloat(currentItem.stone_charges) || 0;
    const itemTotal = (weight * rate) + makingCharges + stoneCharges;

    const newItem = {
      ...currentItem,
      id: `temp_${Date.now()}`,
      making_charges: makingCharges,
      item_total: itemTotal,
      item_status: 'pending'
    };

    setItems([...items, newItem]);

    // Reset current item
    setCurrentItem({
      item_type: '',
      description: '',
      purity: '22K',
      hsn_code: PURITY_HSN_MAP['22K'] || '',
      estimated_weight_grams: '',
      locked_gold_rate: todayRate?.rate_22k || '',
      making_charge_type: 'per_gram',
      making_rate_per_gram: '',
      making_charges: '',
      stone_charges: '',
      design_images: []
    });

    toast.success('Item added');
  };

  const handleRemoveItem = (itemId) => {
    setItems(items.filter(item => item.id !== itemId));
  };

  const calculateOrderTotals = () => {
    const subtotal = items.reduce((sum, item) => sum + (item.item_total || 0), 0);
    const discountAmount = orderData.discount_percent
      ? subtotal * (orderData.discount_percent / 100)
      : orderData.discount_amount || 0;
    const afterDiscount = subtotal - discountAmount;

    // GST or Hallmark Charges - using dynamic rates from backend config
    const cgst = orderData.gst_applicable ? afterDiscount * taxConfig.cgst : 0;
    const sgst = orderData.gst_applicable ? afterDiscount * taxConfig.sgst : 0;
    const totalGst = cgst + sgst;
    const hallmarkCharges = !orderData.gst_applicable ? (parseFloat(orderData.hallmark_charges) || 0) : 0;

    const grandTotal = afterDiscount + totalGst + hallmarkCharges;
    const totalWeight = items.reduce((sum, item) => sum + (parseFloat(item.estimated_weight_grams) || 0), 0);

    return {
      subtotal,
      discountAmount,
      afterDiscount,
      cgst,
      sgst,
      totalGst,
      hallmarkCharges,
      grandTotal,
      totalWeight,
      itemsCount: items.length,
      gstPercent: taxConfig.total * 100
    };
  };

  // ========== AI HANDLERS ==========

  const handleVoiceExtract = (extractedData) => {

    // Auto-fill customer if provided
    if (extractedData.customer_name || extractedData.customer_phone) {
      setNewCustomer({
        name: extractedData.customer_name || '',
        phone: extractedData.customer_phone || '',
        whatsapp: extractedData.customer_phone || '',
        address: ''
      });
      toast.success('✅ Customer details auto-filled from voice!');
    }

    // Auto-fill items if provided
    if (extractedData.items && extractedData.items.length > 0) {
      const newItems = extractedData.items.map(item => ({
        item_type: item.item_type || 'custom',
        description: item.description || '',
        purity: item.purity || '22K',
        estimated_weight_grams: item.estimated_weight_grams || '',
        locked_gold_rate: todayRate?.[item.purity] || '',
        making_charge_type: 'per_gram',
        making_rate_per_gram: '',
        making_charges: '',
        stone_charges: '',
        design_images: []
      }));
      setItems(prev => [...prev, ...newItems]);
      toast.success(`✅ ${newItems.length} item(s) added from voice!`);
    }

    // Auto-fill delivery date if provided
    if (extractedData.delivery_date) {
      setOrderData(prev => ({
        ...prev,
        expected_delivery_date: extractedData.delivery_date
      }));
      toast.success('✅ Delivery date set from voice!');
    }

    // Auto-fill special instructions
    if (extractedData.special_instructions) {
      setOrderData(prev => ({
        ...prev,
        special_instructions: extractedData.special_instructions
      }));
    }

    // Move to next step
    if (currentStep === 1) {
      setCurrentStep(2);
    }
  };

  const handleFormScan = (scannedData) => {

    // Auto-fill customer
    if (scannedData.customer_name || scannedData.customer_phone) {
      setNewCustomer({
        name: scannedData.customer_name || '',
        phone: scannedData.customer_phone || '',
        whatsapp: scannedData.customer_whatsapp || scannedData.customer_phone || '',
        address: scannedData.customer_address || ''
      });
      toast.success('✅ Customer details auto-filled from scanned form!');
    }

    // Auto-fill items
    if (scannedData.items && scannedData.items.length > 0) {
      const newItems = scannedData.items.map(item => ({
        item_type: item.item_type || 'custom',
        description: item.description || '',
        purity: item.purity || '22K',
        estimated_weight_grams: item.estimated_weight_grams || '',
        locked_gold_rate: todayRate?.[item.purity] || '',
        making_charge_type: 'per_gram',
        making_rate_per_gram: '',
        making_charges: '',
        stone_charges: item.stone_charges || '',
        design_images: [],
        size: item.size || '',
        has_stones: item.has_stones || false,
        stone_details: item.stone_details || ''
      }));
      setItems(prev => [...prev, ...newItems]);
      toast.success(`✅ ${newItems.length} item(s) added from scanned form!`);
    }

    // Auto-fill delivery date
    if (scannedData.delivery_date) {
      setOrderData(prev => ({
        ...prev,
        expected_delivery_date: scannedData.delivery_date
      }));
    }

    // Auto-fill special instructions
    if (scannedData.special_instructions) {
      setOrderData(prev => ({
        ...prev,
        special_instructions: scannedData.special_instructions
      }));
    }

    // Auto-fill advance payment
    if (scannedData.advance_paid) {
      setAdvancePayment(prev => ({
        ...prev,
        amount: scannedData.advance_paid.toString()
      }));
    }

    // Move to next step
    if (currentStep === 1) {
      setCurrentStep(2);
    }
  };

  const handleJewelryDetect = (jewelryData) => {

    // Auto-fill current item with detected data
    setCurrentItem(prev => ({
      ...prev,
      item_type: jewelryData.item_type || prev.item_type,
      description: jewelryData.description || prev.description,
      purity: jewelryData.purity_estimate || prev.purity,
      estimated_weight_grams: jewelryData.estimated_weight_grams?.toString() || prev.estimated_weight_grams,
      locked_gold_rate: todayRate?.[jewelryData.purity_estimate] || prev.locked_gold_rate,
      has_stones: jewelryData.has_stones || false
    }));

    toast.success('✅ Item details auto-filled from jewelry photo!', {
      description: `Detected: ${jewelryData.item_type} | Style: ${jewelryData.design_style}`
    });
  };

  // ========== END AI HANDLERS ==========

  const handleSubmitOrder = async () => {
    try {
      setLoading(true);

      const totals = calculateOrderTotals();

      // 🎯 PRODUCTION FIX: Match backend OrderCreate schema exactly
      const orderPayload = {
        // Customer info (Required)
        customer_id: selectedCustomer?.id || null,
        customer_name: selectedCustomer?.name || newCustomer.name,
        customer_phone: selectedCustomer?.contact || newCustomer.phone,
        customer_whatsapp: selectedCustomer?.whatsapp || newCustomer.whatsapp || '',
        customer_address: selectedCustomer?.address || newCustomer.address || '',
        create_customer_record: !selectedCustomer, // Create if new customer

        // Items (Required - array of OrderItemCreate)
        items: items.map(item => ({
          item_type: (item.item_type || 'custom').toLowerCase().replace(/\s+/g, '_'), // Convert to lowercase enum format
          description: item.description,
          purity: item.purity,
          estimated_weight_grams: parseFloat(item.estimated_weight_grams),
          locked_gold_rate: parseFloat(item.locked_gold_rate),
          making_charge_type: item.making_charge_type || 'per_gram',
          making_rate_per_gram: item.making_charge_type === 'per_gram' ? parseFloat(item.making_rate_per_gram || 0) : null,
          making_charges_fixed: item.making_charge_type === 'fixed' ? parseFloat(item.making_charges || 0) : null,
          stone_charges: parseFloat(item.stone_charges || 0),
          hallmark_charges: parseFloat(item.hallmark_charges || 0) + (orderData.gst_applicable ? totals.totalGst / items.length : totals.hallmarkCharges / items.length),
          other_charges: parseFloat(item.other_charges || 0),
          design_images: item.design_images || [],
          quantity: 1,
          has_stones: (item.stone_charges || 0) > 0
        })),

        // Discount (Optional)
        discount_percent: orderData.discount_percent || null,
        discount_amount: totals.discountAmount || null,
        discount_reason: orderData.discount_percent > 0 ? 'Customer discount' : null,

        // Timeline (Required)
        expected_delivery_date: orderData.expected_delivery_date,

        // Additional info (Optional)
        special_instructions: orderData.special_instructions || null,
        occasion: null,
        order_notes: orderData.gst_applicable
          ? `GST Applicable (${totals.gstPercent}% total) - CGST: ₹${totals.cgst.toFixed(2)}, SGST: ₹${totals.sgst.toFixed(2)} | Total GST: ₹${totals.totalGst.toFixed(2)}`
          : (totals.hallmarkCharges > 0 ? `Hallmark Charges: ₹${totals.hallmarkCharges.toFixed(2)}` : null),

        // Advance payment (Optional but recommended)
        advance_amount: parseFloat(advancePayment.amount) || null,
        advance_payment_method: advancePayment.payment_method || 'cash',
        advance_notes: advancePayment.notes || null,

        // Source
        source: 'manual',
        reference_images: [],

        // Firm scoping — use firm_id from navigation state (scan/voice) or current context
        firm_id: location.state?.firm_id || currentFirmId
      };

      // Validate required fields
      // If existing customer selected, only validate that we have customer_id
      // If new customer, validate name and phone
      if (selectedCustomer) {
        if (!selectedCustomer.id) {
          toast.error('Selected customer is invalid');
          setLoading(false);
          return;
        }
      } else {
        // New customer validation
        if (!newCustomer.name || !newCustomer.phone) {
          toast.error('Customer name and phone are required for new customers');
          setLoading(false);
          return;
        }
      }

      if (!orderPayload.items || orderPayload.items.length === 0) {
        toast.error('At least one item is required');
        setLoading(false);
        return;
      }

      if (!orderPayload.expected_delivery_date) {
        toast.error('Expected delivery date is required');
        setLoading(false);
        return;
      }


      const response = isEditMode
        ? await put(`/orders/${id}`, orderPayload)
        : await post('/orders', orderPayload);

      const orderId = response.data.id;

      clearDraft();
      toast.success(isEditMode ? 'Order updated successfully!' : 'Order created successfully!');
      navigate(`/orders/${orderId}`);

    } catch (error) {
      console.error('❌ Error saving order:', error);
      console.error('Response:', error.response?.data);

      // Parse validation errors from FastAPI/Pydantic
      if (error.response?.data?.detail) {
        const detail = error.response.data.detail;

        if (Array.isArray(detail)) {
          // FastAPI validation errors
          const errors = detail.map(err => {
            const field = err.loc ? err.loc.join('.') : 'unknown';
            return `${field}: ${err.msg}`;
          }).join('\n');

          console.error('🚨 VALIDATION ERRORS:\n', errors);
          toast.error(`Validation failed:\n${errors}`, { duration: 10000 });
        } else if (typeof detail === 'string') {
          toast.error(detail);
        } else {
          toast.error('Failed to save order. Check console for details.');
        }
      } else {
        toast.error('Failed to save order. Check console for details.');
      }
    } finally {
      setLoading(false);
    }
  };

  const nextStep = () => {
    // Validation before moving to next step
    if (currentStep === 1 && !selectedCustomer && !newCustomer.name) {
      toast.error('Please select or create a customer');
      return;
    }
    if (currentStep === 2 && items.length === 0) {
      toast.error('Please add at least one item');
      return;
    }
    if (currentStep === 4 && !orderData.expected_delivery_date) {
      toast.error('Please select expected delivery date');
      return;
    }

    setCurrentStep(Math.min(currentStep + 1, totalSteps));
  };

  const prevStep = () => {
    setCurrentStep(Math.max(currentStep - 1, 1));
  };

  const formatCurrency = (amount) => {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0
    }).format(amount);
  };

  const itemTypes = [
    'Necklace', 'Ring', 'Earrings', 'Bangles', 'Bracelet',
    'Chain', 'Pendant', 'Anklet', 'Nose Pin', 'Mangalsutra',
    'Half Set', 'Full Set', 'Other'
  ];

  const purityOptions = ['24K', '22K', '20K', '18K', '14K'];
  const paymentMethods = [
    { value: 'cash', label: 'Cash' },
    { value: 'upi', label: 'UPI' },
    { value: 'bank_transfer', label: 'Bank Transfer' },
    { value: 'cheque', label: 'Cheque' },
    { value: 'gold_exchange', label: 'Gold Exchange' }
  ];

  const totals = calculateOrderTotals();

  return (
    <div className="min-h-screen bg-gradient-to-br bg-gray-50 dark:from-gray-900 dark:to-gray-950 pb-24 md:pb-0">
      {/* 🏆 LUXURY GOLD HEADER */}
      <div className="bg-gradient-to-r from-emerald-600 to-emerald-700 shadow-2xl sticky top-0 z-10">
        <div className="p-3 md:p-4">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2 md:gap-3">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => navigate('/')}
                className="text-white hover:bg-white/20 backdrop-blur-sm p-2"
              >
                <ArrowLeft className="h-4 w-4 md:h-5 md:w-5" />
              </Button>
              <div className="flex items-center gap-2 md:gap-3">
                <div className="bg-white/20 backdrop-blur-sm p-1.5 md:p-2 rounded-lg md:rounded-xl">
                  <CheckCircle2 className="h-5 w-5 md:h-6 md:w-6 text-white animate-pulse" />
                </div>
                <div>
                  <h1 className="text-base sm:text-lg md:text-xl font-bold text-white drop-shadow-lg flex items-center gap-2">
                    {isEditMode ? 'Edit Order' : 'Create New Order'}
                    <Star className="h-3 w-3 md:h-4 md:w-4 text-emerald-200 animate-pulse" />
                  </h1>
                  <p className="text-[10px] md:text-xs text-emerald-100">Manual Entry - Premium Jewellery</p>
                </div>
              </div>
            </div>
            <Badge className="bg-white/90 text-emerald-700 border-0 font-bold text-xs md:text-sm px-2 md:px-3 py-1">
              Step {currentStep} of {totalSteps}
            </Badge>
          </div>

          {/* Progress Bar */}
          <div className="w-full bg-white/30 backdrop-blur-sm rounded-full h-2 md:h-3 overflow-hidden">
            <div
              className="bg-gradient-to-r bg-emerald-500 h-2 md:h-3 rounded-full transition-all duration-500 shadow-lg"
              style={{ width: `${(currentStep / totalSteps) * 100}%` }}
            ></div>
          </div>
        </div>
      </div>

      {/* 🤖 AI SMART ENTRY PANEL */}
      <div className="p-3 md:p-4">
        <Card className="overflow-hidden border-2 border-gradient-to-r from-purple-300 to-blue-300 dark:border-purple-700 shadow-xl bg-white dark:bg-gray-800">
          <button
            onClick={() => setShowAIPanel(!showAIPanel)}
            className="w-full p-3 md:p-4 bg-gradient-to-r from-purple-600 to-blue-600 text-white flex items-center justify-between hover:from-purple-700 hover:to-blue-700 transition-all"
          >
            <div className="flex items-center gap-2 md:gap-3">
              <Sparkles className="h-5 w-5 md:h-6 md:w-6 animate-pulse" />
              <div className="text-left">
                <h3 className="font-bold text-sm md:text-base lg:text-lg">AI Smart Order Entry</h3>
                <p className="text-[10px] md:text-xs text-purple-100 hidden sm:block">Voice recording or scan order forms to auto-fill</p>
              </div>
            </div>
            {showAIPanel ? (
              <ChevronUp className="h-5 w-5 md:h-6 md:w-6" />
            ) : (
              <ChevronDown className="h-5 w-5 md:h-6 md:w-6" />
            )}
          </button>

          {showAIPanel && (
            <div className="p-4 md:p-6 bg-gradient-to-br from-purple-50 to-blue-50 dark:from-purple-900/20 dark:to-blue-900/20 space-y-4 md:space-y-6">
              {/* Language Selector */}
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-center gap-2 sm:gap-4">
                <label className="text-xs md:text-sm font-semibold text-gray-700 dark:text-gray-300">Language:</label>
                <select
                  value={aiLanguage}
                  onChange={(e) => setAiLanguage(e.target.value)}
                  className="w-full sm:w-auto px-3 md:px-4 py-1.5 md:py-2 border-2 border-purple-300 dark:border-purple-600 rounded-lg text-sm md:text-base font-semibold text-purple-900 dark:text-purple-100 bg-white dark:bg-gray-700 focus:ring-2 focus:ring-purple-500"
                >
                  <option value="gujarati">Gujarati (ગુજરાતી)</option>
                  <option value="hindi">Hindi (हिन्दी)</option>
                  <option value="english">English</option>
                </select>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6">
                {/* Voice Recorder */}
                <VoiceRecorder
                  onExtract={handleVoiceExtract}
                  language={aiLanguage}
                />

                {/* Order Scanner */}
                <OrderScanner
                  onScan={handleFormScan}
                  onJewelryDetect={handleJewelryDetect}
                />
              </div>

              <div className="text-center p-3 md:p-4 bg-white dark:bg-gray-700 rounded-lg border-2 border-purple-200 dark:border-purple-800">
                <p className="text-xs md:text-sm text-purple-900 dark:text-purple-100 font-semibold mb-2">
                  ✨ How it works:
                </p>
                <p className="text-[10px] md:text-xs text-gray-700 dark:text-gray-300">
                  <strong>Voice:</strong> Speak order details and AI will transcribe & extract data •
                  <strong> Scan:</strong> Upload handwritten/printed forms or jewelry photos for automatic data entry
                </p>
              </div>
            </div>
          )}
        </Card>
      </div>

      <div className="p-3 md:p-4 space-y-3 md:space-y-4">
        {/* STEP 1: Customer Selection */}
        {currentStep === 1 && (
          <Card className="p-4 md:p-6 bg-white/80 dark:bg-gray-800/90 backdrop-blur-sm border-gray-200 dark:border-gray-700 shadow-xl">
            <h2 className="text-base md:text-lg font-bold mb-3 md:mb-4 flex items-center gap-2 text-emerald-900 dark:text-emerald-100">
              <User className="h-4 w-4 md:h-5 md:w-5 text-emerald-600 dark:text-emerald-400" />
              Customer Information
            </h2>

            {!selectedCustomer ? (
              <>
                <div className="mb-4">
                  <Label className="text-emerald-900 dark:text-emerald-100">Search Existing Customer</Label>
                  <Input
                    type="text"
                    placeholder="Search by name or phone..."
                    value={searchQuery}
                    onChange={(e) => handleSearchChange(e.target.value)}
                    className="mt-1 border-gray-300 dark:border-gray-600 focus:border-emerald-500 focus:ring-emerald-500 dark:bg-gray-700 dark:text-white"
                  />
                  {customers.length > 0 && (
                    <div className="mt-2 border border-gray-200 dark:border-gray-600 rounded-lg max-h-48 overflow-y-auto bg-white dark:bg-gray-700 shadow-lg">
                      {customers.map(customer => (
                        <div
                          key={customer.id}
                          onClick={() => handleSelectCustomer(customer)}
                          className="p-3 hover:bg-emerald-50 dark:hover:bg-emerald-900/30 cursor-pointer border-b border-amber-100 dark:border-gray-600 last:border-b-0 transition-colors"
                        >
                          <p className="font-semibold text-emerald-900 dark:text-emerald-100">{customer.name}</p>
                          <p className="text-sm text-emerald-700 dark:text-emerald-300">{customer.contact}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="text-center my-4">
                  <span className="text-emerald-600 dark:text-emerald-400 font-semibold">OR</span>
                </div>

                <div className="space-y-3">
                  <div>
                    <Label className="text-emerald-900 dark:text-emerald-100">New Customer Name *</Label>
                    <Input
                      type="text"
                      placeholder="Enter customer name (Gujarati supported)"
                      value={newCustomer.name}
                      onChange={(e) => setNewCustomer({...newCustomer, name: e.target.value})}
                      className="mt-1 border-gray-300 dark:border-gray-600 focus:border-emerald-500 focus:ring-emerald-500 dark:bg-gray-700 dark:text-white"
                    />
                  </div>
                  <div>
                    <Label className="text-emerald-900 dark:text-emerald-100">Phone *</Label>
                    <Input
                      type="tel"
                      placeholder="9876543210"
                      value={newCustomer.phone}
                      onChange={(e) => setNewCustomer({...newCustomer, phone: e.target.value})}
                      className="mt-1 border-gray-300 dark:border-gray-600 focus:border-emerald-500 focus:ring-emerald-500 dark:bg-gray-700 dark:text-white"
                    />
                  </div>
                  <div>
                    <Label className="text-emerald-900 dark:text-emerald-100">WhatsApp (Optional)</Label>
                    <Input
                      type="tel"
                      placeholder="WhatsApp number"
                      value={newCustomer.whatsapp}
                      onChange={(e) => setNewCustomer({...newCustomer, whatsapp: e.target.value})}
                      className="mt-1 border-gray-300 dark:border-gray-600 focus:border-emerald-500 focus:ring-emerald-500 dark:bg-gray-700 dark:text-white"
                    />
                  </div>
                  <div>
                    <Label className="text-emerald-900 dark:text-emerald-100">Address (Optional)</Label>
                    <Textarea
                      placeholder="Customer address"
                      value={newCustomer.address}
                      onChange={(e) => setNewCustomer({...newCustomer, address: e.target.value})}
                      className="mt-1 border-gray-300 dark:border-gray-600 focus:border-emerald-500 focus:ring-emerald-500 dark:bg-gray-700 dark:text-white"
                      rows={2}
                    />
                  </div>
                </div>
              </>
            ) : (
              <>
                <Card className="p-4 bg-gradient-to-br from-gray-50 to-gray-100 dark:from-gray-800 dark:to-gray-900 border-gray-200 dark:border-gray-700">
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="font-bold text-lg text-emerald-900 dark:text-emerald-100">{selectedCustomer.name}</p>
                      <p className="text-sm text-emerald-700 dark:text-emerald-300">{selectedCustomer.contact}</p>
                      {selectedCustomer.address && (
                        <p className="text-sm text-emerald-600 dark:text-emerald-400 mt-1">{selectedCustomer.address}</p>
                      )}
                    </div>
                    <Button variant="ghost" size="sm" onClick={() => { setSelectedCustomer(null); setCustomerActiveOrders(null); }} className="text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-900">
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                </Card>

                {/* Active orders context panel */}
                {customerActiveOrders !== null && customerActiveOrders.length > 0 && (
                  <div className="mt-3 p-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg">
                    <div className="flex items-center gap-2 mb-2">
                      <ClipboardList className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                      <span className="text-sm font-semibold text-amber-800 dark:text-amber-200">
                        {customerActiveOrders.length} active order{customerActiveOrders.length !== 1 ? 's' : ''} in progress
                      </span>
                    </div>
                    <div className="space-y-1">
                      {customerActiveOrders.map((ord) => (
                        <div key={ord.id} className="flex items-center justify-between text-xs text-amber-700 dark:text-amber-300">
                          <span className="font-medium">{ord.order_number || ord.id?.slice(-6)}</span>
                          {ord.expected_delivery_date && (
                            <span className="text-amber-600 dark:text-amber-400">
                              Due {new Date(ord.expected_delivery_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </Card>
        )}

        {/* STEP 2: Add Items */}
        {currentStep === 2 && (
          <div className="space-y-3 md:space-y-4">
            {/* Gold Rate Display */}
            {todayRate && (
              <Card className="p-3 md:p-4 bg-gradient-to-r from-emerald-500 to-emerald-600 border-0 shadow-2xl">
                <p className="text-xs md:text-sm font-semibold mb-2 text-white drop-shadow">Today's Gold Rate:</p>
                <div className="grid grid-cols-3 gap-2">
                  <div className="bg-white/20 backdrop-blur-sm p-2 rounded-lg">
                    <p className="text-[10px] text-emerald-100">24K</p>
                    <p className="font-bold text-white text-xs sm:text-sm md:text-base truncate">₹{todayRate.rate_24k}/g</p>
                  </div>
                  <div className="bg-white/20 backdrop-blur-sm p-2 rounded-lg">
                    <p className="text-[10px] text-emerald-100">22K</p>
                    <p className="font-bold text-white text-xs sm:text-sm md:text-base truncate">₹{todayRate.rate_22k}/g</p>
                  </div>
                  <div className="bg-white/20 backdrop-blur-sm p-2 rounded-lg">
                    <p className="text-[10px] text-emerald-100">18K</p>
                    <p className="font-bold text-white text-xs sm:text-sm md:text-base truncate">₹{todayRate.rate_18k || 'N/A'}/g</p>
                  </div>
                </div>
              </Card>
            )}

            {/* Current Item Form */}
            <Card className="p-4 md:p-6 bg-white/80 dark:bg-gray-800/90 backdrop-blur-sm border-gray-200 dark:border-gray-700 shadow-xl">
              <h3 className="text-base md:text-lg font-bold mb-3 md:mb-4 flex items-center gap-2 text-emerald-900 dark:text-emerald-100">
                <Package className="h-4 w-4 md:h-5 md:w-5 text-emerald-600 dark:text-emerald-400" />
                Add Order Item
              </h3>
              <div className="space-y-3">
                <div>
                  <Label className="text-emerald-900 dark:text-emerald-100">Item Type *</Label>
                  <select
                    value={currentItem.item_type}
                    onChange={(e) => setCurrentItem({...currentItem, item_type: e.target.value})}
                    className="w-full mt-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 dark:text-white focus:border-emerald-500 focus:ring-emerald-500"
                  >
                    <option value="">Select item type</option>
                    {itemTypes.map(type => (
                      <option key={type} value={type}>{type}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label className="text-emerald-900 dark:text-emerald-100">Description (Gujarati supported)</Label>
                  <Textarea
                    placeholder="Describe the item..."
                    value={currentItem.description}
                    onChange={(e) => setCurrentItem({...currentItem, description: e.target.value})}
                    className="mt-1 border-gray-300 dark:border-gray-600 focus:border-emerald-500 focus:ring-emerald-500 dark:bg-gray-700 dark:text-white"
                    rows={2}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="text-emerald-900 dark:text-emerald-100">Purity *</Label>
                    <select
                      value={currentItem.purity}
                      onChange={(e) => {
                        const purity = e.target.value;
                        const getRate = (p) => {
                          if (!todayRate) return '';
                          if (p === '22K') return todayRate.rate_22k || '';
                          if (p === '24K') return todayRate.rate_24k || '';
                          if (p === '18K') return todayRate.rate_18k || '';
                          return '';
                        };
                        // Auto-fill HSN if empty or was previously auto-filled
                        const knownHSNValues = Object.values(PURITY_HSN_MAP);
                        const currentHSN = currentItem.hsn_code || '';
                        const shouldAutoFillHSN = !currentHSN || knownHSNValues.includes(currentHSN);
                        const newHSN = shouldAutoFillHSN ? (PURITY_HSN_MAP[purity] || currentHSN) : currentHSN;
                        setCurrentItem({
                          ...currentItem,
                          purity,
                          locked_gold_rate: getRate(purity),
                          hsn_code: newHSN
                        });
                      }}
                      className="w-full mt-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 dark:text-white focus:border-emerald-500 focus:ring-emerald-500"
                    >
                      {purityOptions.map(p => (
                        <option key={p} value={p}>{p}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <Label className="text-emerald-900 dark:text-emerald-100">Weight (grams) *</Label>
                    <Input
                      type="number"
                      step="0.01"
                      placeholder="0.00"
                      value={currentItem.estimated_weight_grams}
                      onChange={(e) => setCurrentItem({...currentItem, estimated_weight_grams: e.target.value})}
                      className="mt-1 border-gray-300 dark:border-gray-600 focus:border-emerald-500 focus:ring-emerald-500 dark:bg-gray-700 dark:text-white"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="text-emerald-900 dark:text-emerald-100">Gold Rate (₹/g)</Label>
                    <Input
                      type="number"
                      placeholder="Enter Rate"
                      value={currentItem.locked_gold_rate}
                      onChange={(e) => setCurrentItem({...currentItem, locked_gold_rate: e.target.value})}
                      className="mt-1 border-gray-300 dark:border-gray-600 focus:border-emerald-500 focus:ring-emerald-500 dark:bg-gray-700 dark:text-white"
                    />
                  </div>
                  <div>
                    <Label className="text-emerald-900 dark:text-emerald-100">Making Charges (₹/g)</Label>
                    <Input
                      type="number"
                      placeholder="500"
                      value={currentItem.making_rate_per_gram}
                      onChange={(e) => setCurrentItem({...currentItem, making_rate_per_gram: e.target.value})}
                      className="mt-1 border-gray-300 dark:border-gray-600 focus:border-emerald-500 focus:ring-emerald-500 dark:bg-gray-700 dark:text-white"
                    />
                  </div>
                </div>
                <div>
                  <Label className="text-emerald-900 dark:text-emerald-100">Stone Charges (₹)</Label>
                  <Input
                    type="number"
                    placeholder="0"
                    value={currentItem.stone_charges}
                    onChange={(e) => setCurrentItem({...currentItem, stone_charges: e.target.value})}
                    className="mt-1 border-gray-300 dark:border-gray-600 focus:border-emerald-500 focus:ring-emerald-500 dark:bg-gray-700 dark:text-white"
                  />
                </div>
                <div>
                  <Label className="text-emerald-900 dark:text-emerald-100">HSN Code</Label>
                  <Input
                    type="text"
                    placeholder="Auto-filled by purity"
                    value={currentItem.hsn_code}
                    onChange={(e) => setCurrentItem({...currentItem, hsn_code: e.target.value})}
                    className="mt-1 border-gray-300 dark:border-gray-600 focus:border-emerald-500 focus:ring-emerald-500 dark:bg-gray-700 dark:text-white"
                  />
                  <p className="text-xs text-emerald-600 dark:text-emerald-400 mt-0.5">Auto-filled from purity — editable</p>
                </div>

                {/* 📸 MULTI-IMAGE UPLOAD SECTION */}
                <div className="border-t border-gray-200 dark:border-gray-700 pt-4 mt-4">
                  <Label className="text-emerald-900 dark:text-emerald-100 flex items-center gap-2 mb-3">
                    <ImageIcon className="h-4 w-4" />
                    Item Images (Optional - Up to 10 images)
                  </Label>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <label
                      htmlFor="item-image-upload"
                      className="touch-manipulation flex-1 flex items-center justify-center px-4 py-3 border-2 border-dashed border-emerald-300 dark:border-emerald-700 rounded-lg hover:border-emerald-500 bg-emerald-50/30 hover:bg-emerald-50 transition-colors cursor-pointer"
                    >