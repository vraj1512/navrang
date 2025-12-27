import React, { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Textarea } from '../../components/ui/textarea';
import { Badge } from '../../components/ui/badge';
import { get, post, put } from '../../utils/api';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  User,
  Package,
  IndianRupee,
  Calendar,
  Plus,
  X
} from 'lucide-react';

/**
 * 🏆 MANUAL ORDER FORM - Multi-step order creation wizard
 *
 * Steps:
 * 1. Customer Selection/Creation
 * 2. Add Order Items (with live gold rate)
 * 3. Apply Discount
 * 4. Add Advance Payment
 * 5. Review & Confirm
 */
const OrderForm = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const isEditMode = Boolean(id);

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

  // Gold rate
  const [todayRate, setTodayRate] = useState(null);

  // Order items
  const [items, setItems] = useState([]);
  const [currentItem, setCurrentItem] = useState({
    item_type: '',
    description: '',
    purity: '22K',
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
    special_instructions: ''
  });

  // Payment
  const [advancePayment, setAdvancePayment] = useState({
    amount: '',
    payment_method: 'cash',
    notes: ''
  });

  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetchTodayRate();
    if (isEditMode) {
      fetchOrderForEdit();
    }
  }, [id]);

  const fetchTodayRate = async () => {
    try {
      const response = await get('/gold-rates/today');
      setTodayRate(response.data);
      // Set default rate for current item
      setCurrentItem(prev => ({
        ...prev,
        locked_gold_rate: response.data.rate_22k || ''
      }));
    } catch (error) {
      console.error('Error fetching gold rate:', error);
      toast.error('Failed to fetch today\'s gold rate');
    }
  };

  const fetchOrderForEdit = async () => {
    try {
      const response = await get(`/orders/${id}`);
      const order = response.data;
      // Populate form with existing data
      // ... implementation for edit mode
    } catch (error) {
      console.error('Error fetching order:', error);
      toast.error('Failed to load order');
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

  const handleAddItem = () => {
    if (!currentItem.item_type || !currentItem.estimated_weight_grams) {
      toast.error('Please fill in item type and weight');
      return;
    }

    // Calculate item total
    const weight = parseFloat(currentItem.estimated_weight_grams) || 0;
    const rate = parseFloat(currentItem.locked_gold_rate) || 0;
    const makingCharges = currentItem.making_charge_type === 'per_gram'
      ? weight * (parseFloat(currentItem.making_rate_per_gram) || 0)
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
    const grandTotal = subtotal - discountAmount;
    const totalWeight = items.reduce((sum, item) => sum + (parseFloat(item.estimated_weight_grams) || 0), 0);

    return {
      subtotal,
      discountAmount,
      grandTotal,
      totalWeight,
      itemsCount: items.length
    };
  };

  const handleSubmitOrder = async () => {
    try {
      setLoading(true);

      const totals = calculateOrderTotals();

      const orderPayload = {
        customer_id: selectedCustomer?.id || null,
        customer_name: selectedCustomer?.name || newCustomer.name,
        customer_phone: selectedCustomer?.contact || newCustomer.phone,
        customer_whatsapp: selectedCustomer?.whatsapp || newCustomer.whatsapp,
        customer_address: selectedCustomer?.address || newCustomer.address,
        items: items,
        total_items_count: totals.itemsCount,
        total_weight_grams: totals.totalWeight,
        subtotal: totals.subtotal,
        discount_percent: orderData.discount_percent || 0,
        discount_amount: totals.discountAmount,
        grand_total: totals.grandTotal,
        expected_delivery_date: orderData.expected_delivery_date,
        special_instructions: orderData.special_instructions,
        source: 'manual'
      };

      const response = isEditMode
        ? await put(`/orders/${id}`, orderPayload)
        : await post('/orders', orderPayload);

      const orderId = response.data.id;

      // If advance payment is provided, record it
      if (advancePayment.amount && parseFloat(advancePayment.amount) > 0) {
        await post(`/orders/${orderId}/payments`, {
          amount: parseFloat(advancePayment.amount),
          payment_method: advancePayment.payment_method,
          payment_date: new Date().toISOString().split('T')[0],
          notes: advancePayment.notes
        });
      }

      toast.success(isEditMode ? 'Order updated successfully!' : 'Order created successfully!');
      navigate(`/orders/${orderId}`);

    } catch (error) {
      console.error('Error saving order:', error);
      toast.error(error.response?.data?.detail || 'Failed to save order');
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
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 pb-20">
      {/* Header */}
      <div className="bg-white dark:bg-gray-800 shadow-lg sticky top-0 z-10 p-4">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="sm" onClick={() => navigate('/orders/dashboard')}>
              <ArrowLeft className="h-5 w-5" />
            </Button>
            <div>
              <h1 className="text-xl font-bold text-gray-900 dark:text-white">
                {isEditMode ? 'Edit Order' : 'Create New Order'}
              </h1>
              <p className="text-xs text-gray-500">Manual Entry</p>
            </div>
          </div>
          <Badge variant="secondary">
            Step {currentStep} of {totalSteps}
          </Badge>
        </div>

        {/* Progress Bar */}
        <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2">
          <div
            className="bg-gradient-to-r from-blue-500 to-purple-500 h-2 rounded-full transition-all"
            style={{ width: `${(currentStep / totalSteps) * 100}%` }}
          ></div>
        </div>
      </div>

      <div className="p-4">
        {/* STEP 1: Customer Selection */}
        {currentStep === 1 && (
          <Card className="p-6">
            <h2 className="text-lg font-bold mb-4 flex items-center gap-2">
              <User className="h-5 w-5 text-blue-500" />
              Customer Information
            </h2>

            {!selectedCustomer ? (
              <>
                <div className="mb-4">
                  <Label>Search Existing Customer</Label>
                  <Input
                    type="text"
                    placeholder="Search by name or phone..."
                    value={searchQuery}
                    onChange={(e) => handleSearchChange(e.target.value)}
                    className="mt-1"
                  />
                  {customers.length > 0 && (
                    <div className="mt-2 border dark:border-gray-700 rounded-lg max-h-48 overflow-y-auto">
                      {customers.map(customer => (
                        <div
                          key={customer.id}
                          onClick={() => handleSelectCustomer(customer)}
                          className="p-3 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer border-b last:border-b-0"
                        >
                          <p className="font-semibold">{customer.name}</p>
                          <p className="text-sm text-gray-600">{customer.contact}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="text-center my-4">
                  <span className="text-gray-500">OR</span>
                </div>

                <div className="space-y-3">
                  <div>
                    <Label>New Customer Name *</Label>
                    <Input
                      type="text"
                      placeholder="Enter customer name (Gujarati supported)"
                      value={newCustomer.name}
                      onChange={(e) => setNewCustomer({...newCustomer, name: e.target.value})}
                      className="mt-1"
                    />
                  </div>
                  <div>
                    <Label>Phone *</Label>
                    <Input
                      type="tel"
                      placeholder="9876543210"
                      value={newCustomer.phone}
                      onChange={(e) => setNewCustomer({...newCustomer, phone: e.target.value})}
                      className="mt-1"
                    />
                  </div>
                  <div>
                    <Label>WhatsApp (Optional)</Label>
                    <Input
                      type="tel"
                      placeholder="WhatsApp number"
                      value={newCustomer.whatsapp}
                      onChange={(e) => setNewCustomer({...newCustomer, whatsapp: e.target.value})}
                      className="mt-1"
                    />
                  </div>
                  <div>
                    <Label>Address (Optional)</Label>
                    <Textarea
                      placeholder="Customer address"
                      value={newCustomer.address}
                      onChange={(e) => setNewCustomer({...newCustomer, address: e.target.value})}
                      className="mt-1"
                      rows={2}
                    />
                  </div>
                </div>
              </>
            ) : (
              <Card className="p-4 bg-blue-50 dark:bg-blue-900/20">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="font-bold text-lg">{selectedCustomer.name}</p>
                    <p className="text-sm text-gray-600 dark:text-gray-400">{selectedCustomer.contact}</p>
                    {selectedCustomer.address && (
                      <p className="text-sm text-gray-500 mt-1">{selectedCustomer.address}</p>
                    )}
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => setSelectedCustomer(null)}>
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              </Card>
            )}
          </Card>
        )}

        {/* STEP 2: Add Items */}
        {currentStep === 2 && (
          <div className="space-y-4">
            {/* Gold Rate Display */}
            {todayRate && (
              <Card className="p-4 bg-gradient-to-r from-yellow-50 to-amber-50 dark:from-yellow-900/20 dark:to-amber-900/20">
                <p className="text-sm font-semibold mb-2">Today's Gold Rate:</p>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <p className="text-gray-600 dark:text-gray-400">24K</p>
                    <p className="font-bold">₹{todayRate.rate_24k}/g</p>
                  </div>
                  <div>
                    <p className="text-gray-600 dark:text-gray-400">22K</p>
                    <p className="font-bold">₹{todayRate.rate_22k}/g</p>
                  </div>
                  <div>
                    <p className="text-gray-600 dark:text-gray-400">18K</p>
                    <p className="font-bold">₹{todayRate.rate_18k || 'N/A'}/g</p>
                  </div>
                </div>
              </Card>
            )}

            {/* Current Item Form */}
            <Card className="p-6">
              <h3 className="font-bold mb-4 flex items-center gap-2">
                <Package className="h-5 w-5 text-purple-500" />
                Add Order Item
              </h3>
              <div className="space-y-3">
                <div>
                  <Label>Item Type *</Label>
                  <select
                    value={currentItem.item_type}
                    onChange={(e) => setCurrentItem({...currentItem, item_type: e.target.value})}
                    className="w-full mt-1 px-3 py-2 border dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800"
                  >
                    <option value="">Select item type</option>
                    {itemTypes.map(type => (
                      <option key={type} value={type}>{type}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label>Description (Gujarati supported)</Label>
                  <Textarea
                    placeholder="Describe the item..."
                    value={currentItem.description}
                    onChange={(e) => setCurrentItem({...currentItem, description: e.target.value})}
                    className="mt-1"
                    rows={2}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label>Purity *</Label>
                    <select
                      value={currentItem.purity}
                      onChange={(e) => {
                        const purity = e.target.value;
                        setCurrentItem({
                          ...currentItem,
                          purity,
                          locked_gold_rate: purity === '22K' ? todayRate?.rate_22k :
                                           purity === '24K' ? todayRate?.rate_24k :
                                           purity === '18K' ? todayRate?.rate_18k : ''
                        });
                      }}
                      className="w-full mt-1 px-3 py-2 border dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800"
                    >
                      {purityOptions.map(p => (
                        <option key={p} value={p}>{p}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <Label>Weight (grams) *</Label>
                    <Input
                      type="number"
                      step="0.01"
                      placeholder="0.00"
                      value={currentItem.estimated_weight_grams}
                      onChange={(e) => setCurrentItem({...currentItem, estimated_weight_grams: e.target.value})}
                      className="mt-1"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label>Gold Rate (₹/g)</Label>
                    <Input
                      type="number"
                      placeholder="7200"
                      value={currentItem.locked_gold_rate}
                      onChange={(e) => setCurrentItem({...currentItem, locked_gold_rate: e.target.value})}
                      className="mt-1"
                    />
                  </div>
                  <div>
                    <Label>Making Charges (₹/g)</Label>
                    <Input
                      type="number"
                      placeholder="500"
                      value={currentItem.making_rate_per_gram}
                      onChange={(e) => setCurrentItem({...currentItem, making_rate_per_gram: e.target.value})}
                      className="mt-1"
                    />
                  </div>
                </div>
                <div>
                  <Label>Stone Charges (₹)</Label>
                  <Input
                    type="number"
                    placeholder="0"
                    value={currentItem.stone_charges}
                    onChange={(e) => setCurrentItem({...currentItem, stone_charges: e.target.value})}
                    className="mt-1"
                  />
                </div>
                <Button onClick={handleAddItem} className="w-full" variant="default">
                  <Plus className="h-4 w-4 mr-2" />
                  Add Item to Order
                </Button>
              </div>
            </Card>

            {/* Added Items List */}
            {items.length > 0 && (
              <Card className="p-4">
                <h3 className="font-bold mb-3">Added Items ({items.length})</h3>
                <div className="space-y-2">
                  {items.map(item => (
                    <div key={item.id} className="p-3 bg-gray-50 dark:bg-gray-800 rounded-lg flex items-start justify-between">
                      <div className="flex-1">
                        <p className="font-semibold">{item.item_type} ({item.purity})</p>
                        <p className="text-sm text-gray-600">{item.estimated_weight_grams}g × ₹{item.locked_gold_rate}/g</p>
                        <p className="font-bold text-purple-600 mt-1">{formatCurrency(item.item_total)}</p>
                      </div>
                      <Button variant="ghost" size="sm" onClick={() => handleRemoveItem(item.id)}>
                        <X className="h-4 w-4 text-red-500" />
                      </Button>
                    </div>
                  ))}
                  <div className="pt-3 border-t dark:border-gray-700">
                    <div className="flex justify-between font-bold text-lg">
                      <span>Subtotal:</span>
                      <span>{formatCurrency(totals.subtotal)}</span>
                    </div>
                  </div>
                </div>
              </Card>
            )}
          </div>
        )}

        {/* STEP 3: Discount */}
        {currentStep === 3 && (
          <Card className="p-6">
            <h3 className="font-bold mb-4 flex items-center gap-2">
              <IndianRupee className="h-5 w-5 text-green-500" />
              Apply Discount (Optional)
            </h3>
            <div className="space-y-4">
              <div>
                <Label>Discount Percentage (%)</Label>
                <Input
                  type="number"
                  min="0"
                  max="100"
                  step="0.1"
                  placeholder="0"
                  value={orderData.discount_percent}
                  onChange={(e) => setOrderData({
                    ...orderData,
                    discount_percent: parseFloat(e.target.value) || 0,
                    discount_amount: 0
                  })}
                  className="mt-1"
                />
              </div>
              <div className="text-center text-gray-500">OR</div>
              <div>
                <Label>Fixed Discount Amount (₹)</Label>
                <Input
                  type="number"
                  min="0"
                  placeholder="0"
                  value={orderData.discount_amount}
                  onChange={(e) => setOrderData({
                    ...orderData,
                    discount_amount: parseFloat(e.target.value) || 0,
                    discount_percent: 0
                  })}
                  className="mt-1"
                />
              </div>
              <Card className="p-4 bg-blue-50 dark:bg-blue-900/20 mt-4">
                <div className="space-y-2">
                  <div className="flex justify-between">
                    <span>Subtotal:</span>
                    <span className="font-semibold">{formatCurrency(totals.subtotal)}</span>
                  </div>
                  {totals.discountAmount > 0 && (
                    <div className="flex justify-between text-green-600">
                      <span>Discount:</span>
                      <span className="font-semibold">- {formatCurrency(totals.discountAmount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-xl font-bold pt-2 border-t dark:border-blue-800">
                    <span>Grand Total:</span>
                    <span>{formatCurrency(totals.grandTotal)}</span>
                  </div>
                </div>
              </Card>
            </div>
          </Card>
        )}

        {/* STEP 4: Delivery & Payment */}
        {currentStep === 4 && (
          <div className="space-y-4">
            <Card className="p-6">
              <h3 className="font-bold mb-4 flex items-center gap-2">
                <Calendar className="h-5 w-5 text-orange-500" />
                Delivery Details
              </h3>
              <div className="space-y-4">
                <div>
                  <Label>Expected Delivery Date *</Label>
                  <Input
                    type="date"
                    value={orderData.expected_delivery_date}
                    onChange={(e) => setOrderData({...orderData, expected_delivery_date: e.target.value})}
                    className="mt-1"
                    min={new Date().toISOString().split('T')[0]}
                  />
                </div>
                <div>
                  <Label>Special Instructions (Optional)</Label>
                  <Textarea
                    placeholder="Any special notes or instructions..."
                    value={orderData.special_instructions}
                    onChange={(e) => setOrderData({...orderData, special_instructions: e.target.value})}
                    className="mt-1"
                    rows={3}
                  />
                </div>
              </div>
            </Card>

            <Card className="p-6">
              <h3 className="font-bold mb-4 flex items-center gap-2">
                <IndianRupee className="h-5 w-5 text-green-500" />
                Advance Payment (Optional)
              </h3>
              <div className="space-y-4">
                <div>
                  <Label>Amount (₹)</Label>
                  <Input
                    type="number"
                    min="0"
                    placeholder="0"
                    value={advancePayment.amount}
                    onChange={(e) => setAdvancePayment({...advancePayment, amount: e.target.value})}
                    className="mt-1"
                  />
                </div>
                <div>
                  <Label>Payment Method</Label>
                  <select
                    value={advancePayment.payment_method}
                    onChange={(e) => setAdvancePayment({...advancePayment, payment_method: e.target.value})}
                    className="w-full mt-1 px-3 py-2 border dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800"
                  >
                    {paymentMethods.map(method => (
                      <option key={method.value} value={method.value}>{method.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label>Notes (Optional)</Label>
                  <Textarea
                    placeholder="Payment notes..."
                    value={advancePayment.notes}
                    onChange={(e) => setAdvancePayment({...advancePayment, notes: e.target.value})}
                    className="mt-1"
                    rows={2}
                  />
                </div>
              </div>
            </Card>
          </div>
        )}

        {/* STEP 5: Review & Confirm */}
        {currentStep === 5 && (
          <div className="space-y-4">
            <Card className="p-6">
              <h3 className="font-bold mb-4 flex items-center gap-2">
                <Check className="h-5 w-5 text-green-500" />
                Review Order
              </h3>

              {/* Customer */}
              <div className="mb-4 pb-4 border-b dark:border-gray-700">
                <p className="text-sm text-gray-500 mb-1">Customer</p>
                <p className="font-bold">{selectedCustomer?.name || newCustomer.name}</p>
                <p className="text-sm text-gray-600">{selectedCustomer?.contact || newCustomer.phone}</p>
              </div>

              {/* Items */}
              <div className="mb-4 pb-4 border-b dark:border-gray-700">
                <p className="text-sm text-gray-500 mb-2">Items ({items.length})</p>
                {items.map(item => (
                  <div key={item.id} className="mb-2 text-sm">
                    <span className="font-semibold">{item.item_type}</span> - {item.estimated_weight_grams}g × ₹{item.locked_gold_rate}/g = {formatCurrency(item.item_total)}
                  </div>
                ))}
              </div>

              {/* Financial Summary */}
              <div className="space-y-2">
                <div className="flex justify-between">
                  <span>Subtotal:</span>
                  <span className="font-semibold">{formatCurrency(totals.subtotal)}</span>
                </div>
                {totals.discountAmount > 0 && (
                  <div className="flex justify-between text-green-600">
                    <span>Discount:</span>
                    <span className="font-semibold">- {formatCurrency(totals.discountAmount)}</span>
                  </div>
                )}
                <div className="flex justify-between text-xl font-bold pt-2 border-t dark:border-gray-700">
                  <span>Grand Total:</span>
                  <span>{formatCurrency(totals.grandTotal)}</span>
                </div>
                {advancePayment.amount && parseFloat(advancePayment.amount) > 0 && (
                  <>
                    <div className="flex justify-between text-green-600">
                      <span>Advance Payment:</span>
                      <span className="font-semibold">{formatCurrency(parseFloat(advancePayment.amount))}</span>
                    </div>
                    <div className="flex justify-between text-orange-600 font-bold">
                      <span>Balance:</span>
                      <span>{formatCurrency(totals.grandTotal - parseFloat(advancePayment.amount))}</span>
                    </div>
                  </>
                )}
              </div>

              {/* Delivery Date */}
              <div className="mt-4 pt-4 border-t dark:border-gray-700">
                <p className="text-sm text-gray-500">Expected Delivery</p>
                <p className="font-semibold">{new Date(orderData.expected_delivery_date).toLocaleDateString('en-IN', {
                  day: '2-digit',
                  month: 'long',
                  year: 'numeric'
                })}</p>
              </div>
            </Card>
          </div>
        )}

        {/* Navigation Buttons */}
        <div className="flex gap-3 mt-6">
          {currentStep > 1 && (
            <Button variant="outline" onClick={prevStep} className="flex-1">
              <ArrowLeft className="h-4 w-4 mr-2" />
              Previous
            </Button>
          )}
          {currentStep < totalSteps ? (
            <Button onClick={nextStep} className="flex-1">
              Next
              <ArrowRight className="h-4 w-4 ml-2" />
            </Button>
          ) : (
            <Button
              onClick={handleSubmitOrder}
              disabled={loading}
              className="flex-1 bg-gradient-to-r from-green-500 to-emerald-500 hover:from-green-600 hover:to-emerald-600"
            >
              {loading ? 'Creating Order...' : (
                <>
                  <Check className="h-4 w-4 mr-2" />
                  {isEditMode ? 'Update Order' : 'Create Order'}
                </>
              )}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
};

export default OrderForm;
