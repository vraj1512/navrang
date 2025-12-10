import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import apiClient from "../utils/api";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Card } from "../components/ui/card";
import { toast } from "sonner";
import { Toaster } from "../components/ui/sonner";
import Header from "../components/Header";
import Pagination from "../components/Pagination";
import { Search } from "lucide-react";
import ConfirmDialog from "../components/ConfirmDialog";

const SupplierMaster = () => {
  const navigate = useNavigate();
  const [suppliers, setSuppliers] = useState([]);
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
    try {
      setLoading(true);
      const params = new URLSearchParams({
        page: currentPage.toString(),
        page_size: pageSize.toString(),
        ...(searchTerm && { search: searchTerm })
      });

      const response = await apiClient.get(`/suppliers?${params.toString()}`);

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
    <div className="min-h-screen bg-gradient-to-br from-amber-50 via-orange-50 to-yellow-50 dark:from-gray-900 dark:via-gray-800 dark:to-gray-900 transition-colors">
      <Toaster position="top-right" />
      
      {/* Header */}
      <Header 
        title="Supplier Master" 
        subtitle="Manage your suppliers and karigars" 
      />

      <div className="container mx-auto px-4 py-8">
        {/* Add Supplier Button */}
        {!showForm && (
          <div className="mb-8">
            <button
              onClick={() => setShowForm(true)}
              className="btn-primary text-xl py-4 px-8"
              data-testid="add-supplier-btn"
            >
              + Add New Supplier
            </button>
          </div>
        )}

        {/* Add/Edit Form */}
        {showForm && (
          <div className="mb-8 fade-in">
            <Card className="bg-white dark:bg-gray-800 p-8 rounded-2xl shadow-xl border-2 border-amber-200">
              <h2 className="text-2xl font-bold text-amber-900 mb-6" style={{ fontFamily: "'Playfair Display', serif" }}>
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
                <div className="border-t border-amber-200 pt-6">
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
                          <div key={purity} className="bg-white dark:bg-gray-600 px-3 py-2 rounded-lg border border-amber-300 flex items-center gap-2">
                            <span className="text-amber-900 dark:text-amber-100 font-medium">
                              {purity}% → {wastage}%
                            </span>
                            <button
                              type="button"
                              onClick={() => removeWastageDefault(purity)}
                              className="text-red-500 hover:text-red-700 font-bold"
                            >
                              ×
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex gap-4">
                  <Button
                    type="submit"
                    className="btn-primary flex-1"
                    data-testid="save-supplier-btn"
                  >
                    {editingId ? "Update Supplier" : "Save Supplier"}
                  </Button>
                  <Button
                    type="button"
                    onClick={handleCancel}
                    className="btn-secondary flex-1"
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
          <div className="mb-6">
            <Card className="bg-white dark:bg-gray-800 p-4 rounded-lg shadow">
              <form onSubmit={handleSearch} className="flex gap-2">
                <div className="flex-1 relative">
                  <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-5 w-5" />
                  <Input
                    type="text"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Search suppliers by name or contact..."
                    className="pl-10"
                  />
                </div>
                <Button type="submit" disabled={loading}>
                  Search
                </Button>
                {searchTerm && (
                  <Button type="button" variant="outline" onClick={handleClearSearch}>
                    Clear
                  </Button>
                )}
              </form>
            </Card>
          </div>
        )}

        {/* Loading State */}
        {loading && (
          <div className="text-center py-12">
            <div className="inline-block animate-spin rounded-full h-12 w-12 border-4 border-amber-500 border-t-transparent"></div>
            <p className="mt-4 text-amber-700">Loading suppliers...</p>
          </div>
        )}

        {/* Suppliers List */}
        {!loading && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {suppliers.length === 0 ? (
              <div className="col-span-full text-center py-12">
                <p className="text-xl text-amber-700">
                  {searchTerm ? "No suppliers found matching your search." : "No suppliers added yet. Click \"Add New Supplier\" to get started."}
                </p>
              </div>
            ) : (
            suppliers.map((supplier) => {
              const balance = ledgerData[supplier.id] || { finePending: 0, cashPending: 0 };
              const hasPending = balance.finePending !== 0 || balance.cashPending !== 0;

              return (
                <div
                  key={supplier.id}
                  className="jewellery-card fade-in hover:shadow-2xl transition-all duration-300"
                  data-testid={`supplier-card-${supplier.id}`}
                >
                  {/* Header with Avatar and Actions */}
                  <div className="flex items-start justify-between mb-4">
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-full bg-gradient-to-br from-amber-400 to-amber-600 flex items-center justify-center text-white text-xl font-bold">
                        {supplier.name.charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <h3 className="text-lg font-bold text-amber-900 dark:text-amber-100" style={{ fontFamily: "'Playfair Display', serif" }}>
                          {supplier.name}
                        </h3>
                        {supplier.contact && (
                          <p className="text-sm text-amber-600 dark:text-amber-400">
                            📞 {supplier.contact}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex gap-1">
                      <button
                        onClick={() => handleEdit(supplier)}
                        className="text-amber-600 dark:text-amber-400 hover:text-amber-800 dark:hover:text-amber-300 text-sm px-2 py-1"
                        data-testid={`edit-supplier-${supplier.id}`}
                        title="Edit Supplier"
                      >
                        ✏️
                      </button>
                      <button
                        onClick={() => handleDelete(supplier.id)}
                        className="text-red-600 dark:text-red-400 hover:text-red-800 dark:hover:text-red-300 text-sm px-2 py-1"
                        data-testid={`delete-supplier-${supplier.id}`}
                        title="Delete Supplier"
                      >
                        🗑️
                      </button>
                    </div>
                  </div>

                  {/* Balance Indicators */}
                  <div className="border-t border-amber-200 dark:border-amber-700 pt-3 mb-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div className={`p-3 rounded-lg ${balance.finePending > 0 ? 'bg-orange-50 dark:bg-orange-900/20' : 'bg-green-50 dark:bg-green-900/20'}`}>
                        <p className="text-xs text-gray-600 dark:text-gray-400 mb-1">Fine Owed</p>
                        <p className={`text-lg font-bold ${balance.finePending > 0 ? 'text-orange-700 dark:text-orange-400' : 'text-green-700 dark:text-green-400'}`}>
                          {balance.finePending.toFixed(3)}g
                        </p>
                      </div>
                      <div className={`p-3 rounded-lg ${balance.cashPending > 0 ? 'bg-red-50 dark:bg-red-900/20' : 'bg-green-50 dark:bg-green-900/20'}`}>
                        <p className="text-xs text-gray-600 dark:text-gray-400 mb-1">Cash Owed</p>
                        <p className={`text-lg font-bold ${balance.cashPending > 0 ? 'text-red-700 dark:text-red-400' : 'text-green-700 dark:text-green-400'}`}>
                          ₹{balance.cashPending.toLocaleString('en-IN')}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Quick Actions */}
                  <div className="flex gap-2 mt-4">
                    <button
                      onClick={() => navigate(`/ledger?supplier=${supplier.id}`)}
                      className="flex-1 bg-gradient-to-r from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 text-white text-sm font-medium py-2 px-3 rounded-lg transition-all shadow-sm"
                    >
                      📊 View Ledger
                    </button>
                    <button
                      onClick={() => navigate(`/settlement?supplier=${supplier.id}`)}
                      className="flex-1 bg-gradient-to-r from-green-500 to-green-600 hover:from-green-600 hover:to-green-700 text-white text-sm font-medium py-2 px-3 rounded-lg transition-all shadow-sm"
                    >
                      💰 Add Entry
                    </button>
                  </div>
                </div>
              );
            })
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