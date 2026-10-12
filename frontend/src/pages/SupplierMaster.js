import React, { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import apiClient from "../utils/api";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Card } from "../components/ui/card";
import { toast } from "sonner";
import Pagination from "../components/Pagination";
import { Search } from "lucide-react";
import ConfirmDialog from "../components/ConfirmDialog";

const SupplierMaster = () => {
  const navigate = useNavigate();
  const [suppliers, setSuppliers] = useState([]);
  const reqIdRef = useRef(0); // Race-condition guard: pagination clicks fire multiple requests
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [formData, setFormData] = useState({
    name: "",
    contact: "",
    gst_number: "",
    address: "",
    city: "",
    state: "",
    pin_code: "",
    default_wastage: {}
  });
  const [wastageInput, setWastageInput] = useState({ purity: "", wastage: "" });

  // 🎨 Phase 3: Inline Validation State
  const [fieldErrors, setFieldErrors] = useState({});
  const [fieldValid, setFieldValid] = useState({});

  // 🎨 REDESIGN: Ledger data for balance display on cards
  const [ledgerData, setLedgerData] = useState({});

  // Pagination and search state
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const [pageSize] = useState(50);
  const [searchTerm, setSearchTerm] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [loading, setLoading] = useState(false);

  // Confirmation dialog state
  const [confirmDialog, setConfirmDialog] = useState({
    open: false,
    title: '',
    description: '',
    onConfirm: null,
    confirmText: 'Confirm',
    confirmVariant: 'default',
  });

  // 🎨 Phase 3: Inline Validation Functions
  const validateGST = (gst) => {
    if (!gst) return { valid: true, error: '' }; // Optional field
    const gstRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
    if (gst.length !== 15) {
      return { valid: false, error: 'GST number must be 15 characters' };
    }
    if (!gstRegex.test(gst)) {
      return { valid: false, error: 'Invalid GST format (e.g., 24AAKFN2459A1ZK)' };
    }
    return { valid: true, error: '' };
  };

  const validatePinCode = (pin) => {
    if (!pin) return { valid: true, error: '' }; // Optional field
    const pinRegex = /^[0-9]{6}$/;
    if (!pinRegex.test(pin)) {
      return { valid: false, error: 'PIN code must be exactly 6 digits' };
    }
    return { valid: true, error: '' };
  };

  const validateContact = (contact) => {
    if (!contact) return { valid: true, error: '' }; // Optional field
    // Remove spaces and special characters
    const cleaned = contact.replace(/[\s\-\(\)]/g, '');
    if (cleaned.length !== 10) {
      return { valid: false, error: 'Contact number should be 10 digits' };
    }
    if (!/^[0-9]{10}$/.test(cleaned)) {
      return { valid: false, error: 'Contact number should contain only digits' };
    }
    return { valid: true, error: '' };
  };

  const validateField = (fieldName, value) => {
    let result = { valid: true, error: '' };

    switch (fieldName) {
      case 'gst_number':
        result = validateGST(value);
        break;
      case 'pin_code':
        result = validatePinCode(value);
        break;
      case 'contact':
        result = validateContact(value);
        break;
      default:
        break;
    }

    setFieldErrors(prev => ({
      ...prev,
      [fieldName]: result.error
    }));
    setFieldValid(prev => ({
      ...prev,
      [fieldName]: result.valid && value !== ''
    }));

    return result.valid;
  };

  useEffect(() => {
    fetchSuppliers();
  }, [currentPage, searchTerm]);

  // 🎨 REDESIGN: Fetch ledger data for balance display
  const fetchLedgerData = async () => {
    try {
      const response = await apiClient.get('/ledger');
      const ledgerMap = {};
      response.data.forEach(item => {
        ledgerMap[item.supplier_id] = {
          finePending: item.total_fine_pending || 0,
          cashPending: item.total_cash_pending || 0
        };
      });
      setLedgerData(ledgerMap);
    } catch (error) {
      console.error("Error fetching ledger data:", error);
      // Don't show error toast - this is supplementary data
    }
  };

  const fetchSuppliers = async () => {
    const myReqId = ++reqIdRef.current;
    try {
      setLoading(true);
      const params = new URLSearchParams({
        page: currentPage.toString(),
        page_size: pageSize.toString(),
        ...(searchTerm && { search: searchTerm })
      });

      const response = await apiClient.get(`/suppliers?${params.toString()}`);
      
      // Discard stale responses: if user clicked page 3 before page 2 resolved, ignore page 2
      if (myReqId !== reqIdRef.current) return;

      // Handle paginated response
      if (response.data.items) {
        setSuppliers(response.data.items);
        setTotalPages(response.data.total_pages);
        setTotalItems(response.data.total);
      } else {
        // Fallback for old non-paginated response
        setSuppliers(response.data);
      }

      // 🎨 REDESIGN: Fetch ledger data after suppliers load
      await fetchLedgerData();
    } catch (error) {
      console.error("Error fetching suppliers:", error);
      const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || 'Unknown error';
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
      toast.error(`Failed to load suppliers: ${errorMsg}`);
    } finally {
      setLoading(false);
    }
  };

  const handleSearch = (e) => {
    e.preventDefault();
    setSearchTerm(searchInput);
    setCurrentPage(1); // Reset to first page on search
  };

  const handleClearSearch = () => {
    setSearchInput("");
    setSearchTerm("");
    setCurrentPage(1);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!formData.name.trim()) {
      toast.error("Supplier name is required");
      return;
    }

    try {
      if (editingId) {
        await apiClient.put(`/suppliers/${editingId}`, formData);
        toast.success("Supplier updated successfully");
      } else {
        await apiClient.post(`/suppliers`, formData);
        toast.success("Supplier added successfully");
      }

      setFormData({
        name: "",
        contact: "",
        gst_number: "",
        address: "",
        city: "",
        state: "",
        pin_code: "",
        default_wastage: {}
      });
      setWastageInput({ purity: "", wastage: "" });
      setShowForm(false);
      setEditingId(null);
      fetchSuppliers();
    } catch (error) {
      console.error("Error saving supplier:", error);
      const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || 'Unknown error';
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
      toast.error(`Failed to save supplier: ${errorMsg}`);
    }
  };

  const handleEdit = (supplier) => {
    setFormData({
      name: supplier.name,
      contact: supplier.contact || "",
      gst_number: supplier.gst_number || "",
      address: supplier.address || "",
      city: supplier.city || "",
      state: supplier.state || "",
      pin_code: supplier.pin_code || "",
      default_wastage: supplier.default_wastage || {}
    });
    setEditingId(supplier.id);
    setShowForm(true);
  };

  const handleDelete = (id) => {
    const supplier = suppliers.find(s => s.id === id);
    const supplierName = supplier?.name || 'this supplier';

    setConfirmDialog({
      open: true,
      title: 'Delete Supplier',
      description: `Are you sure you want to delete ${supplierName}?\n\nThis action cannot be undone.`,
      confirmText: 'Delete',
      confirmVariant: 'destructive',
      onConfirm: async () => {
        try {
          await apiClient.delete(`/suppliers/${id}`);
          toast.success("Supplier deleted successfully");
          fetchSuppliers();
        } catch (error) {
          console.error("Error deleting supplier:", error);
          const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || 'Unknown error';
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
          toast.error(`Failed to delete supplier: ${errorMsg}`);
        }
      },
    });
  };

  const handleCancel = () => {
    setFormData({
      name: "",
      contact: "",
      gst_number: "",
      address: "",
      city: "",
      state: "",
      pin_code: "",
      default_wastage: {}
    });
    setWastageInput({ purity: "", wastage: "" });
    setShowForm(false);
    setEditingId(null);
  };

  const addWastageDefault = () => {
    const { purity, wastage } = wastageInput;
    if (!purity || !wastage) {
      toast.error("Please enter both purity and wastage");
      return;
    }

    const purityVal = parseFloat(purity);
    const wastageVal = parseFloat(wastage);

    if (isNaN(purityVal) || purityVal < 0 || purityVal > 100) {
      toast.error("Purity must be between 0 and 100");
      return;
    }
    if (isNaN(wastageVal) || wastageVal < 0 || wastageVal > 50) {
      toast.error("Wastage must be between 0 and 50");
      return;
    }

    setFormData({
      ...formData,
      default_wastage: {
        ...formData.default_wastage,
        [purity]: parseFloat(wastage)
      }
    });
    setWastageInput({ purity: "", wastage: "" });
    toast.success(`Added wastage default: ${purity}% purity → ${wastage}% wastage`);
  };

  const removeWastageDefault = (purity) => {
    const newWastage = { ...formData.default_wastage };
    delete newWastage[purity];
    setFormData({ ...formData, default_wastage: newWastage });
    toast.success(`Removed wastage default for ${purity}% purity`);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 dark:from-gray-900 dark:via-gray-900 dark:to-gray-900 transition-colors">

      {/* 🎨 Modern Header */}
      <div className="bg-white/90 dark:bg-gray-800/90 backdrop-blur-xl border-b border-slate-200 dark:border-gray-700 sticky top-0 z-50 shadow-sm">
        <div className="max-w-[1800px] mx-auto px-4 md:px-6 py-3 md:py-4">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-xl md:text-3xl font-bold bg-gradient-to-r from-emerald-600 to-cyan-600 bg-clip-text text-transparent">
                Supplier Master Dashboard
              </h1>
              <p className="text-xs md:text-sm text-slate-600 dark:text-gray-400 mt-0.5">
                Manage suppliers, view balances, and track transactions
              </p>
            </div>
            <button
              onClick={() => navigate('/dashboard')}
              className="text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              ← Back to Dashboard
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-[1800px] mx-auto px-4 md:px-6 py-4 md:py-8">
        {/* Add Supplier Button */}
        {!showForm && (
          <div className="mb-6 md:mb-8 animate-fadeIn flex flex-wrap gap-3">
            <Button
              onClick={() => navigate('/supplier-card-capture')}
              className="bg-gradient-to-r from-amber-600 to-yellow-600 hover:from-amber-700 hover:to-yellow-700 text-white font-semibold px-6 py-6 text-lg rounded-2xl shadow-lg hover:shadow-xl transition-all duration-300 hover:scale-105"
              data-testid="capture-card-btn"
            >
              📷 Scan Exhibition Cards
            </Button>
            <Button
              onClick={() => setShowForm(true)}
              className="bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-700 hover:to-cyan-700 text-white font-semibold px-8 py-6 text-lg rounded-2xl shadow-lg hover:shadow-xl transition-all duration-300 hover:scale-105"
              data-testid="add-supplier-btn"
            >
              + Add New Supplier
            </Button>
          </div>
        )}

        {/* Add/Edit Form */}
        {showForm && (
          <div className="mb-8 animate-fadeIn">
            <Card className="bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm p-6 md:p-8 rounded-2xl shadow-xl border-2 border-slate-200 dark:border-gray-700">
              <h2 className="text-2xl md:text-3xl font-bold bg-gradient-to-r from-emerald-600 to-cyan-600 bg-clip-text text-transparent mb-6">
                {editingId ? "Edit Supplier" : "Add New Supplier"}
              </h2>
              
              <form onSubmit={handleSubmit} className="space-y-6">
                <div>
                  <Label className="label-text">Supplier Name *</Label>
                  <Input
                    type="text"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    className="input-field"
                    placeholder="Enter supplier name"
                    data-testid="supplier-name-input"
                    required
                  />
                </div>

                <div>
                  <Label className="label-text">Contact Number (Optional)</Label>
                  <div className="relative">
                    <Input
                      type="tel"
                      value={formData.contact}
                      onChange={(e) => {
                        const value = e.target.value;
                        setFormData({ ...formData, contact: value });
                        validateField('contact', value);
                      }}
                      onBlur={(e) => validateField('contact', e.target.value)}
                      className={`input-field pr-10 ${
                        fieldErrors.contact ? 'border-red-500 focus:border-red-500' : ''
                      } ${fieldValid.contact ? 'border-green-500' : ''}`}
                      placeholder="10-digit mobile number"
                      data-testid="supplier-contact-input"
                      inputMode="numeric"
                      pattern="[0-9]*"
                    />
                    {fieldValid.contact && (
                      <div className="absolute right-3 top-1/2 -translate-y-1/2 text-green-600">
                        <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
                          <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                        </svg>
                      </div>
                    )}
                  </div>
                  {fieldErrors.contact && (
                    <p className="text-sm text-red-600 mt-1">{fieldErrors.contact}</p>
                  )}
                </div>

                <div>
                  <Label className="label-text">GST Number (Optional)</Label>
                  <div className="relative">
                    <Input
                      type="text"
                      value={formData.gst_number}
                      onChange={(e) => {
                        const value = e.target.value.toUpperCase();
                        setFormData({ ...formData, gst_number: value });
                        validateField('gst_number', value);
                      }}
                      onBlur={(e) => validateField('gst_number', e.target.value)}
                      className={`input-field pr-10 ${
                        fieldErrors.gst_number ? 'border-red-500 focus:border-red-500' : ''
                      } ${fieldValid.gst_number ? 'border-green-500' : ''}`}
                      placeholder="e.g., 24AAKFN2459A1ZK"
                      data-testid="supplier-gst-input"
                      maxLength={15}
                    />
                    {fieldValid.gst_number && (
                      <div className="absolute right-3 top-1/2 -translate-y-1/2 text-green-600">
                        <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
                          <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                        </svg>
                      </div>
                    )}
                  </div>
                  {fieldErrors.gst_number && (
                    <p className="text-sm text-red-600 mt-1">{fieldErrors.gst_number}</p>
                  )}
                </div>

                <div>
                  <Label className="label-text">Address (Optional)</Label>
                  <Input
                    type="text"
                    value={formData.address}
                    onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                    className="input-field"
                    placeholder="Street address"
                    data-testid="supplier-address-input"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <Label className="label-text">City (Optional)</Label>
                    <Input
                      type="text"
                      value={formData.city}
                      onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                      className="input-field"
                      placeholder="City"
                      data-testid="supplier-city-input"
                    />
                  </div>
                  <div>
                    <Label className="label-text">State (Optional)</Label>
                    <Input
                      type="text"
                      value={formData.state}
                      onChange={(e) => setFormData({ ...formData, state: e.target.value })}
                      className="input-field"
                      placeholder="State"
                      data-testid="supplier-state-input"
                    />
                  </div>
                  <div>
                    <Label className="label-text">PIN Code (Optional)</Label>
                    <div className="relative">
                      <Input
                        type="tel"
                        value={formData.pin_code}
                        onChange={(e) => {
                          const value = e.target.value;
                          setFormData({ ...formData, pin_code: value });
                          validateField('pin_code', value);
                        }}
                        onBlur={(e) => validateField('pin_code', e.target.value)}
                        className={`input-field pr-10 ${
                          fieldErrors.pin_code ? 'border-red-500 focus:border-red-500' : ''
                        } ${fieldValid.pin_code ? 'border-green-500' : ''}`}
                        placeholder="6 digits"
                        data-testid="supplier-pin-input"
                        inputMode="numeric"
                        pattern="[0-9]{6}"
                        maxLength={6}
                      />
                      {fieldValid.pin_code && (
                        <div className="absolute right-3 top-1/2 -translate-y-1/2 text-green-600">
                          <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
                            <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                          </svg>
                        </div>
                      )}
                    </div>
                    {fieldErrors.pin_code && (
                      <p className="text-sm text-red-600 mt-1">{fieldErrors.pin_code}</p>
                    )}
                  </div>
                </div>

                {/* Default Wastage Settings */}
                <div className="border-t border-amber-200 dark:border-amber-800 pt-6">
                  <Label className="label-text text-lg font-semibold mb-3">Default Wastage Settings (Optional)</Label>
                  <p className="text-sm text-amber-700 dark:text-amber-300 mb-4">
                    Set default wastage % for each purity level. This will auto-fill when adding jewellery.
                  </p>

                  {/* Add New Wastage Default */}
                  <div className="grid grid-cols-3 gap-3 mb-4">
                    <div>
                      <Input
                        type="number"
                        step="0.1"
                        min="0"
                        max="100"
                        value={wastageInput.purity}
                        onChange={(e) => setWastageInput({ ...wastageInput, purity: e.target.value })}
                        className="input-field"
                        placeholder="Purity (e.g. 92)"
                      />
                    </div>
                    <div>
                      <Input
                        type="number"
                        step="0.1"
                        min="0"
                        max="50"
                        value={wastageInput.wastage}
                        onChange={(e) => setWastageInput({ ...wastageInput, wastage: e.target.value })}
                        className="input-field"
                        placeholder="Wastage % (e.g. 5)"
                      />
                    </div>
                    <Button type="button" onClick={addWastageDefault} className="btn-secondary">
                      + Add
                    </Button>
                  </div>

                  {/* Display Existing Wastage Defaults */}
                  {Object.keys(formData.default_wastage).length > 0 && (
                    <div className="bg-amber-50 dark:bg-gray-700 rounded-lg p-4">
                      <p className="text-sm font-semibold text-amber-900 dark:text-amber-100 mb-2">Configured Defaults:</p>
                      <div className="flex flex-wrap gap-2">
                        {Object.entries(formData.default_wastage).map(([purity, wastage]) => (
                          <div key={purity} className="bg-white dark:bg-gray-600 px-3 py-2 rounded-lg border border-amber-300 dark:border-amber-700 flex items-center gap-2">
                            <span className="text-amber-900 dark:text-amber-100 font-medium">
                              {purity}% → {wastage}%
                            </span>
                            <button
                              type="button"
                              onClick={() => removeWastageDefault(purity)}
                              className="text-red-500 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 font-bold"
                            >
                              ×
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row gap-3">
                  <Button
                    type="submit"
                    className="flex-1 bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-700 hover:to-cyan-700 text-white font-semibold py-6 rounded-xl shadow-lg hover:shadow-xl transition-all"
                    data-testid="save-supplier-btn"
                  >
                    {editingId ? "Update Supplier" : "Save Supplier"}
                  </Button>
                  <Button
                    type="button"
                    onClick={handleCancel}
                    variant="outline"
                    className="flex-1 border-2 py-6 rounded-xl font-semibold"
                    data-testid="cancel-supplier-btn"
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            </Card>
          </div>
        )}

        {/* Search Bar */}
        {!showForm && (
          <div className="mb-6 md:mb-8 animate-fadeIn" style={{ animationDelay: '0.1s' }}>
            <Card className="bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm border-2 border-slate-200 dark:border-gray-700 shadow-lg">
              <form onSubmit={handleSearch} className="p-4 flex flex-col sm:flex-row gap-3">
                <div className="flex-1 relative">
                  <Search className="absolute left-4 top-1/2 transform -translate-y-1/2 text-slate-400 h-5 w-5" />
                  <Input
                    type="text"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Search suppliers by name or contact..."
                    className="pl-12 py-6 rounded-xl bg-slate-50 dark:bg-gray-700 border-2 border-slate-200 dark:border-gray-600 focus:border-emerald-500 focus:ring-emerald-500 text-base"
                  />
                </div>
                <Button
                  type="submit"
                  disabled={loading}
                  className="bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-700 hover:to-cyan-700 text-white px-8 py-6 rounded-xl font-semibold"
                >
                  Search
                </Button>
                {searchTerm && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleClearSearch}
                    className="border-2 px-6 py-6 rounded-xl"
                  >
                    Clear
                  </Button>
                )}
              </form>
            </Card>
          </div>
        )}

        {/* Loading State */}
        {loading && (
          <div className="text-center py-12 animate-fadeIn">
            <div className="inline-block animate-spin rounded-full h-16 w-16 border-4 border-emerald-500 border-t-transparent shadow-lg"></div>
            <p className="mt-6 text-lg font-semibold text-slate-700 dark:text-gray-300">Loading suppliers...</p>
          </div>
        )}

        {/* Suppliers Grid */}
        {!loading && (
          <div className="animate-fadeIn" style={{ animationDelay: '0.2s' }}>
            {suppliers.length === 0 ? (
              <Card className="p-12 bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm border-2 border-slate-200 dark:border-gray-700 text-center">
                <div className="text-6xl mb-4">👥</div>
                <p className="text-xl font-semibold text-slate-700 dark:text-gray-300 mb-2">
                  {searchTerm ? "No suppliers found" : "No suppliers yet"}
                </p>
                <p className="text-sm text-slate-500 dark:text-gray-400">
                  {searchTerm ? "Try a different search term" : "Click \"Add New Supplier\" to get started"}
                </p>
              </Card>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 md:gap-6">
                {suppliers.map((supplier) => {
                  const balance = ledgerData[supplier.id] || { finePending: 0, cashPending: 0 };
                  const hasPending = balance.finePending !== 0 || balance.cashPending !== 0;

                  return (
                    <Card
                      key={supplier.id}
                      className="group relative overflow-hidden bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm border-2 border-slate-200 dark:border-gray-700 hover:border-emerald-400 dark:hover:border-emerald-600 transition-all duration-300 hover:scale-105 hover:shadow-2xl p-5"
                      data-testid={`supplier-card-${supplier.id}`}
                    >
                      {/* Edit/Delete Buttons */}
                      <div className="absolute top-3 right-3 flex gap-1 z-10">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleEdit(supplier);
                          }}
                          className="p-2 rounded-lg bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-900/40 transition-colors"
                          data-testid={`edit-supplier-${supplier.id}`}
                          title="Edit Supplier"
                        >
                          ✏️
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDelete(supplier.id);
                          }}
                          className="p-2 rounded-lg bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-900/40 transition-colors"
                          data-testid={`delete-supplier-${supplier.id}`}
                          title="Delete Supplier"
                        >
                          🗑️
                        </button>
                      </div>

                      {/* Avatar and Name */}
                      <div className="flex flex-col items-center mb-4 pt-2">
                        <div className="w-20 h-20 rounded-full bg-gradient-to-br from-emerald-500 to-cyan-500 flex items-center justify-center text-white text-3xl font-bold shadow-lg mb-3 group-hover:scale-110 transition-transform">
                          {supplier.name.charAt(0).toUpperCase()}
                        </div>
                        <h3 className="text-lg font-bold text-slate-800 dark:text-white text-center mb-1">
                          {supplier.name}
                        </h3>
                        {supplier.contact && (
                          <p className="text-sm text-slate-600 dark:text-gray-400 flex items-center gap-1">
                            📞 {supplier.contact}
                          </p>
                        )}
                        {supplier.city && (
                          <p className="text-xs text-slate-500 dark:text-gray-500 mt-1">
                            📍 {supplier.city}
                          </p>
                        )}
                      </div>

                      {/* Balance Cards */}
                      <div className="grid grid-cols-2 gap-2 mb-4">
                        <div className={`p-3 rounded-xl text-center ${
                          balance.finePending > 0
                            ? 'bg-orange-50 dark:bg-orange-900/20 border-2 border-orange-200 dark:border-orange-800'
                            : 'bg-green-50 dark:bg-green-900/20 border-2 border-green-200 dark:border-green-800'
                        }`}>
                          <p className="text-[10px] uppercase font-semibold text-slate-600 dark:text-gray-400 mb-1">
                            Fine Owed
                          </p>
                          <p className={`text-base font-bold ${
                            balance.finePending > 0
                              ? 'text-orange-700 dark:text-orange-400'
                              : 'text-green-700 dark:text-green-400'
                          }`}>
                            {balance.finePending.toFixed(3)}g
                          </p>
                        </div>
                        <div className={`p-3 rounded-xl text-center ${
                          balance.cashPending > 0
                            ? 'bg-red-50 dark:bg-red-900/20 border-2 border-red-200 dark:border-red-800'
                            : 'bg-green-50 dark:bg-green-900/20 border-2 border-green-200 dark:border-green-800'
                        }`}>
                          <p className="text-[10px] uppercase font-semibold text-slate-600 dark:text-gray-400 mb-1">
                            Cash Owed
                          </p>
                          <p className={`text-base font-bold ${
                            balance.cashPending > 0
                              ? 'text-red-700 dark:text-red-400'
                              : 'text-green-700 dark:text-green-400'
                          }`}>
                            ₹{balance.cashPending.toLocaleString('en-IN')}
                          </p>
                        </div>
                      </div>

                      {/* Action Buttons */}
                      <div className="flex flex-col gap-2">
                        <button
                          onClick={() => navigate(`/ledger?supplier=${supplier.id}`)}
                          className="w-full bg-gradient-to-r from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 text-white text-sm font-semibold py-3 px-4 rounded-xl transition-all shadow-md hover:shadow-lg flex items-center justify-center gap-2"
                        >
                          📊 View Ledger
                        </button>
                        <button
                          onClick={() => navigate(`/settlement?supplier=${supplier.id}`)}
                          className="w-full bg-gradient-to-r from-emerald-500 to-emerald-600 hover:from-emerald-600 hover:to-emerald-700 text-white text-sm font-semibold py-3 px-4 rounded-xl transition-all shadow-md hover:shadow-lg flex items-center justify-center gap-2"
                        >
                          💰 Settle Payment
                        </button>
                      </div>

                      {/* Hover Gradient Overlay */}
                      <div className="absolute inset-0 bg-gradient-to-br from-emerald-500/5 to-cyan-500/5 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none" />
                    </Card>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Pagination */}
        {!loading && totalPages > 1 && (
          <div className="mt-6">
            <Pagination
              currentPage={currentPage}
              totalPages={totalPages}
              totalItems={totalItems}
              pageSize={pageSize}
              onPageChange={setCurrentPage}
              loading={loading}
            />
          </div>
        )}
      </div>

      {/* Accessible Confirmation Dialog */}
      <ConfirmDialog
        open={confirmDialog.open}
        onOpenChange={(open) => setConfirmDialog({ ...confirmDialog, open })}
        title={confirmDialog.title}
        description={confirmDialog.description}
        onConfirm={confirmDialog.onConfirm}
        confirmText={confirmDialog.confirmText}
        confirmVariant={confirmDialog.confirmVariant}
      />
    </div>
  );
};

export default SupplierMaster;