import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Textarea } from '../components/ui/textarea';
import { Badge } from '../components/ui/badge';
import apiClient, { get, post } from '../utils/api';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Package,
  FileText,
  Truck,
  AlertCircle,
  Download
} from 'lucide-react';

/**
 * 📦 SUPPLIER RETURN FORM - 4-Step Wizard
 * Handle returns of faulty/damaged items to suppliers
 *
 * Steps:
 * 1. Select Supplier
 * 2. Select Entry from supplier
 * 3. Select Item from entry
 * 4. Enter shipping details (insurance, courier)
 */
const SupplierReturnForm = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [currentStep, setCurrentStep] = useState(1);
  const totalSteps = 4;

  // Form State
  const [suppliers, setSuppliers] = useState([]);
  const [selectedSupplier, setSelectedSupplier] = useState(null);
  const [entries, setEntries] = useState([]);
  const [selectedEntry, setSelectedEntry] = useState(null);
  const [selectedItem, setSelectedItem] = useState(null);
  const [selectedItemIndex, setSelectedItemIndex] = useState(null);

  // Return Details
  const [returnDetails, setReturnDetails] = useState({
    return_reason: 'faulty',
    insurance_value: '',
    courier: '',
    tracking_number: '',
    return_notes: ''
  });

  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [returnId, setReturnId] = useState(null);
  const [fetchError, setFetchError] = useState(null);

  useEffect(() => {
    if (currentStep === 1) {
      fetchSuppliers();
    }
  }, [currentStep]);

  useEffect(() => {
    if (selectedSupplier && currentStep === 2) {
      fetchSupplierEntries(selectedSupplier.id);
    }
  }, [selectedSupplier, currentStep]);

  // Deep link from the supplier ledger: /supplier-returns?supplier=<id>&entry=<id>
  // Jumps straight past the pickers the caller already resolved. Each step is
  // guarded so a resolved step never re-fires.
  useEffect(() => {
    const wanted = searchParams.get('supplier');
    if (!wanted || selectedSupplier || !suppliers.length) return;
    const match = suppliers.find((supplier) => supplier.id === wanted);
    if (match) handleSupplierSelect(match);
  }, [searchParams, suppliers, selectedSupplier]);

  useEffect(() => {
    const wantedEntry = searchParams.get('entry');
    if (!wantedEntry || selectedEntry || currentStep !== 2 || !entries.length) return;
    const match = entries.find((entry) => (entry.id || entry.entry_id) === wantedEntry);
    if (match) handleEntrySelect(match);
  }, [searchParams, entries, selectedEntry, currentStep]);

  const fetchSuppliers = async () => {
    try {
      setLoading(true);
      setFetchError(null);
      const response = await get('/suppliers?page_size=100');
      // ✅ FIX: Backend returns paginated response { items: [], total: X }
      setSuppliers(response.data.items || []);

      if (!response.data.items || response.data.items.length === 0) {
        setFetchError('No suppliers found. Please add suppliers first.');
      }
    } catch (error) {
      console.error('Error fetching suppliers:', error);
      const errorMsg = error.response?.data?.detail || 'Failed to fetch suppliers. Please try again.';
      setFetchError(errorMsg);
      toast.error(errorMsg);
    } finally {
      setLoading(false);
    }
  };

  const fetchSupplierEntries = async (supplierId) => {
    try {
      setLoading(true);
      // Backend caps page_size at 100; walk pages so all entries are returnable.
      const collected = [];
      let page = 1;
      let totalPages = 1;
      do {
        const response = await get(`/jewellery-entries?supplier_id=${supplierId}&page=${page}&page_size=100`);
        const data = response.data || response;
        const batch = data.items || [];
        collected.push(...batch);
        totalPages = data.total_pages || 1;
        if (batch.length === 0) break;
        page += 1;
      } while (page <= totalPages && page <= 20);
      const entries = collected;
      setEntries(entries);

      if (entries.length === 0) {
        toast.error('No entries found for this supplier');
      }
    } catch (error) {
      console.error('Error fetching entries:', error);
      toast.error('Failed to fetch jewellery entries');
    } finally {
      setLoading(false);
    }
  };

  const handleSupplierSelect = (supplier) => {
    setSelectedSupplier(supplier);
    setSelectedEntry(null);
    setSelectedItem(null);
    setSelectedItemIndex(null);
    setCurrentStep(2);
  };

  const handleEntrySelect = (entry) => {
    setSelectedEntry(entry);
    setSelectedItem(null);
    setSelectedItemIndex(null);
    setCurrentStep(3);
  };

  const handleItemSelect = (item, index) => {
    setSelectedItem(item);
    setSelectedItemIndex(index);

    // Auto-fill some fields from item
    setReturnDetails(prev => ({
      ...prev,
      insurance_value: (item.fine_payable * 7000).toFixed(2) // Estimate based on fine metal
    }));

    setCurrentStep(4);
  };

  const handleSubmit = async () => {
    // Validation
    if (!returnDetails.insurance_value || parseFloat(returnDetails.insurance_value) <= 0) {
      toast.error('Please enter a valid insurance value');
      return;
    }

    if (!returnDetails.courier || returnDetails.courier.trim() === '') {
      toast.error('Please enter courier name');
      return;
    }

    setSubmitting(true);

    try {
      const payload = {
        supplier_id: selectedSupplier.id,
        supplier_name: selectedSupplier.name,
        entry_id: selectedEntry.id,
        entry_date: selectedEntry.entry_date,
        item_index: selectedItemIndex,

        // Item details
        item_description: selectedItem.item_description || `${selectedItem.purity} purity item`,
        purity: selectedItem.purity,
        gross_weight: selectedItem.gross_weight,
        net_weight: selectedItem.net_weight,
        fine_metal_returned: selectedItem.fine_payable,

        // Return details
        return_reason: returnDetails.return_reason,
        return_notes: returnDetails.return_notes,

        // Shipping
        insurance_value: parseFloat(returnDetails.insurance_value),
        courier: returnDetails.courier,
        tracking_number: returnDetails.tracking_number || null
      };

      const response = await post('/supplier-returns', payload);

      if (response.data.id) {
        // Direct creation (admin)
        setReturnId(response.data.id);
        toast.success('Supplier return created successfully! PDF available for download.');
        // Don't navigate immediately - let user download PDF
      } else if (response.data.approval_id) {
        // Sent for approval (staff)
        toast.success('Return submitted for admin approval. PDF will be available after approval.', {
          duration: 4000
        });
        setTimeout(() => navigate('/'), 3000);
      }
    } catch (error) {
      console.error('Error creating supplier return:', error);
      toast.error(error.response?.data?.detail || 'Failed to create supplier return');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadPDF = async () => {
    if (!returnId) return;

    try {
      const response = await apiClient.get(`/supplier-returns/${returnId}/pdf`, {
        responseType: 'blob'
      });

      const blob = new Blob([response.data], { type: 'application/pdf' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `supplier_return_${returnId.slice(-6)}_${new Date().toISOString().split('T')[0]}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);

      toast.success('Return voucher PDF downloaded successfully!');
    } catch (error) {
      console.error('Error downloading return PDF:', error);
      toast.error('Failed to download PDF. Please try again.');
    }
  };

  const goBack = () => {
    if (currentStep > 1) {
      setCurrentStep(currentStep - 1);
    } else {
      navigate('/');
    }
  };

  // Step indicators
  const steps = [
    { num: 1, label: 'Select Supplier', icon: Package },
    { num: 2, label: 'Select Entry', icon: FileText },
    { num: 3, label: 'Select Item', icon: AlertCircle },
    { num: 4, label: 'Shipping Details', icon: Truck }
  ];

  return (
    <div className="min-h-screen bg-stone-50 dark:bg-stone-900 pb-24 md:pb-0">
      {/* Header */}
      <div className="bg-destructive shadow-lg sticky top-0 z-10">
        <div className="p-4">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <Button
                variant="ghost"
                size="sm"
                onClick={goBack}
                className="text-white hover:bg-white/20"
              >
                <ArrowLeft className="h-5 w-5" />
              </Button>
              <div>
                <h1 className="font-display text-xl font-bold text-white">Supplier Return</h1>
                <p className="text-sm text-destructive">Return faulty/damaged items</p>
              </div>
            </div>
            <Badge className="bg-destructive text-white border-0">
              Step {currentStep} of {totalSteps}
            </Badge>
          </div>

          {/* Step Indicators */}
          <div className="flex justify-between items-center">
            {steps.map((step, idx) => (
              <div key={step.num} className="flex items-center flex-1">
                <div className={`flex flex-col items-center ${idx < steps.length - 1 ? 'flex-1' : ''}`}>
                  <div className={`w-10 h-10 rounded-full flex items-center justify-center ${
                    currentStep >= step.num
                      ? 'bg-white text-destructive'
                      : 'bg-red-800 text-white'
                  }`}>
                    {currentStep > step.num ? (
                      <Check className="h-5 w-5" />
                    ) : (
                      <step.icon className="h-5 w-5" />
                    )}
                  </div>
                  <p className={`text-xs mt-1 text-center ${
                    currentStep >= step.num ? 'text-white font-semibold' : 'text-destructive'
                  }`}>
                    {step.label}
                  </p>
                </div>
                {idx < steps.length - 1 && (
                  <div className={`flex-1 h-1 mx-2 ${
                    currentStep > step.num ? 'bg-white' : 'bg-red-800'
                  }`} />
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="p-4 max-w-4xl mx-auto space-y-4">
        {/* Step 1: Select Supplier */}
        {currentStep === 1 && (
          <Card className="p-6">
            <h3 className="text-lg font-bold mb-4 text-stone-900 dark:text-white">
              Select Supplier
            </h3>

            {loading ? (
              <p className="text-stone-500 dark:text-stone-400">Loading suppliers...</p>
            ) : fetchError ? (
              <div className="text-center py-8">
                <AlertCircle className="h-12 w-12 text-destructive mx-auto mb-4" />
                <p className="text-destructive mb-4">{fetchError}</p>
                <Button
                  onClick={fetchSuppliers}
                  className="bg-destructive hover:bg-destructive text-white"
                >
                  Retry Loading Suppliers
                </Button>
              </div>
            ) : suppliers.length === 0 ? (
              <div className="text-center py-8">
                <Package className="h-12 w-12 text-stone-500 dark:text-stone-400 mx-auto mb-4" />
                <p className="text-stone-500 dark:text-stone-400 mb-4">No suppliers found. Please add suppliers first.</p>
                <Button
                  onClick={() => navigate('/suppliers')}
                  className="bg-destructive hover:bg-destructive text-white"
                >
                  Add Supplier
                </Button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {suppliers.filter(s => !s.deleted_at).map((supplier) => (
                  <Card
                    key={supplier.id}
                    onClick={() => handleSupplierSelect(supplier)}
                    className="p-4 cursor-pointer hover:border-[hsl(var(--destructive)/0.3)] hover:shadow-lg transition-colors"
                  >
                    <h4 className="font-bold text-stone-900 dark:text-white">{supplier.name}</h4>
                    <p className="text-sm text-stone-600 dark:text-stone-400">{supplier.contact}</p>
                    <p className="text-xs text-stone-500 dark:text-stone-400">{supplier.address}</p>
                  </Card>
                ))}
              </div>
            )}
          </Card>
        )}

        {/* Step 2: Select Entry */}
        {currentStep === 2 && selectedSupplier && (
          <Card className="p-6">
            <h3 className="text-lg font-bold mb-4 text-stone-900 dark:text-white">
              Select Entry from {selectedSupplier.name}
            </h3>

            {loading ? (
              <p className="text-stone-500 dark:text-stone-400">Loading entries...</p>
            ) : entries.length === 0 ? (
              <p className="text-stone-500 dark:text-stone-400">No entries found for this supplier</p>
            ) : (
              <div className="space-y-3">
                {entries.map((entry) => (
                  <Card
                    key={entry.id}
                    onClick={() => handleEntrySelect(entry)}
                    className="p-4 cursor-pointer hover:border-[hsl(var(--destructive)/0.3)] hover:shadow-lg transition-colors"
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <h4 className="font-bold text-stone-900 dark:text-white">
                          Entry Date: {new Date(entry.entry_date).toLocaleDateString()}
                        </h4>
                        <p className="text-sm text-stone-600 dark:text-stone-400">
                          {entry.items.length} item(s)
                        </p>
                        {entry.notes && (
                          <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">{entry.notes}</p>
                        )}
                      </div>
                      <ArrowRight className="h-5 w-5 text-stone-500 dark:text-stone-400" />
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </Card>
        )}

        {/* Step 3: Select Item */}
        {currentStep === 3 && selectedEntry && (
          <Card className="p-6">
            <h3 className="text-lg font-bold mb-4 text-stone-900 dark:text-white">
              Select Item to Return
            </h3>

            <div className="space-y-3">
              {selectedEntry.items.map((item, index) => {
                const isAlreadyReturned = item.already_returned;
                const itemIdx = (item.item_index !== undefined && item.item_index !== null) ? item.item_index : index;
                return (
                  <Card
                    key={itemIdx}
                    onClick={() => {
                      if (isAlreadyReturned) {
                        toast.error('This item has already been returned and cannot be returned again.');
                        return;
                      }
                      handleItemSelect(item, itemIdx);
                    }}
                    className={`p-4 transition-colors ${
                      isAlreadyReturned
                        ? 'opacity-50 cursor-not-allowed bg-stone-100 dark:bg-stone-800'
                        : 'cursor-pointer hover:border-[hsl(var(--destructive)/0.3)] hover:shadow-lg'
                    }`}
                  >
                    <div className="flex items-start justify-between mb-3">
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 flex-1">
                        <div>
                          <p className="text-xs text-stone-500 dark:text-stone-400">Purity</p>
                          <p className="font-bold text-stone-900 dark:text-white">{item.purity}</p>
                        </div>
                        <div>
                          <p className="text-xs text-stone-500 dark:text-stone-400">Gross Weight</p>
                          <p className="font-bold text-stone-900 dark:text-white">{item.gross_weight}g</p>
                        </div>
                        <div>
                          <p className="text-xs text-stone-500 dark:text-stone-400">Net Weight</p>
                          <p className="font-bold text-stone-900 dark:text-white">{item.net_weight}g</p>
                        </div>
                        <div>
                          <p className="text-xs text-stone-500 dark:text-stone-400">Fine Payable</p>
                          <p className={`font-bold ${isAlreadyReturned ? 'text-stone-500 dark:text-stone-400' : 'text-destructive'}`}>
                            {item.fine_payable}g
                          </p>
                        </div>
                      </div>
                      {isAlreadyReturned && (
                        <Badge className="bg-stone-500 text-white">Already Returned</Badge>
                      )}
                    </div>
                    {item.item_description && (
                      <p className="text-sm text-stone-600 dark:text-stone-400 mt-2">
                        {item.item_description}
                      </p>
                    )}
                    {isAlreadyReturned && (
                      <p className="text-xs text-stone-500 dark:text-stone-400 mt-2 italic">
                        ⚠️ This item has already been returned to the supplier
                      </p>
                    )}
                  </Card>
                );
              })}
            </div>
          </Card>
        )}

        {/* Step 4: Shipping Details */}
        {currentStep === 4 && selectedItem && (
          <Card className="p-6">
            <h3 className="text-lg font-bold mb-4 text-stone-900 dark:text-white">
              Shipping & Insurance Details
            </h3>

            <div className="space-y-4">
              {/* Selected Item Summary */}
              <Card className="p-4 bg-[hsl(var(--destructive)/0.08)] dark:bg-[hsl(var(--destructive)/0.1)] border-[hsl(var(--destructive)/0.3)] dark:border-[hsl(var(--destructive)/0.3)]">
                <h4 className="font-bold text-destructive mb-2">Item to Return:</h4>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-sm">
                  <div>
                    <p className="text-stone-600 dark:text-stone-400">Purity:</p>
                    <p className="font-bold text-stone-900 dark:text-white">{selectedItem.purity}</p>
                  </div>
                  <div>
                    <p className="text-stone-600 dark:text-stone-400">Net Weight:</p>
                    <p className="font-bold text-stone-900 dark:text-white">{selectedItem.net_weight}g</p>
                  </div>
                  <div>
                    <p className="text-stone-600 dark:text-stone-400">Fine Metal:</p>
                    <p className="font-bold text-destructive">{selectedItem.fine_payable}g</p>
                  </div>
                </div>
              </Card>

              {/* Return Reason */}
              <div>
                <Label>Return Reason</Label>
                <select
                  value={returnDetails.return_reason}
                  onChange={(e) => setReturnDetails({ ...returnDetails, return_reason: e.target.value })}
                  className="w-full p-2 border rounded dark:bg-stone-800 dark:border-stone-700"
                >
                  <option value="faulty">Faulty</option>
                  <option value="wrong_item">Wrong Item</option>
                  <option value="quality_issue">Quality Issue</option>
                  <option value="damage_in_transit">Damage in Transit</option>
                  <option value="other">Other</option>
                </select>
              </div>

              {/* Insurance Value */}
              <div>
                <Label>Insurance Value (₹) *</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={returnDetails.insurance_value}
                  onChange={(e) => setReturnDetails({ ...returnDetails, insurance_value: e.target.value })}
                  placeholder="Enter insurance amount"
                  required
                />
              </div>

              {/* Courier */}
              <div>
                <Label>Courier Service *</Label>
                <Input
                  type="text"
                  value={returnDetails.courier}
                  onChange={(e) => setReturnDetails({ ...returnDetails, courier: e.target.value })}
                  placeholder="e.g., Blue Dart, DTDC, FedEx"
                  required
                />
              </div>

              {/* Tracking Number (Optional) */}
              <div>
                <Label>Tracking Number (Optional)</Label>
                <Input
                  type="text"
                  value={returnDetails.tracking_number}
                  onChange={(e) => setReturnDetails({ ...returnDetails, tracking_number: e.target.value })}
                  placeholder="Enter tracking number if available"
                />
              </div>

              {/* Notes */}
              <div>
                <Label>Notes/Remarks</Label>
                <Textarea
                  value={returnDetails.return_notes}
                  onChange={(e) => setReturnDetails({ ...returnDetails, return_notes: e.target.value })}
                  placeholder="Additional notes about the return..."
                  rows={3}
                />
              </div>

              {/* Submit Button */}
              <Button
                onClick={handleSubmit}
                disabled={submitting}
                className="w-full bg-destructive hover:bg-destructive text-white"
              >
                {submitting ? 'Creating Return...' : 'Create Supplier Return'}
              </Button>

              {/* Download PDF (if created) */}
              {returnId && (
                <Button
                  onClick={handleDownloadPDF}
                  variant="outline"
                  className="w-full border-[hsl(var(--destructive)/0.3)] text-destructive hover:bg-[hsl(var(--destructive)/0.08)]"
                >
                  <Download className="h-4 w-4 mr-2" />
                  Download Return Voucher PDF
                </Button>
              )}
            </div>
          </Card>
        )}
      </div>
    </div>
  );
};

export default SupplierReturnForm;
