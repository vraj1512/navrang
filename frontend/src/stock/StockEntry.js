/**
 * Stock Entry Form - KARAT ERP
 * Form for adding new jewellery stock items with barcode generation
 * Uses Tailwind CSS (no MUI)
 */

import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Save, Package, Scale, IndianRupee, Hash } from 'lucide-react';
import Button from '../components/ui/ButtonCustom';
import Input from '../components/ui/InputV2';
import Select from '../components/ui/SelectV2';

const API_BASE = process.env.REACT_APP_API_URL || '';

const CATEGORIES = [
  { value: 'Necklace Set', label: 'Necklace Set' },
  { value: 'Necklace', label: 'Necklace' },
  { value: 'Ring', label: 'Ring' },
  { value: 'Bangles', label: 'Bangles' },
  { value: 'Earrings', label: 'Earrings' },
  { value: 'Pendant', label: 'Pendant' },
  { value: 'Pendant Set', label: 'Pendant Set' },
  { value: 'Mangalsutra', label: 'Mangalsutra' },
  { value: 'Bridal Set', label: 'Bridal Set' },
  { value: 'Anklet/Payal', label: 'Anklet/Payal' },
  { value: 'Maang Tikka', label: 'Maang Tikka' },
  { value: 'Chain', label: 'Chain' },
  { value: 'Other', label: 'Other' }
];

const PURITY_OPTIONS = [
  { value: '24K', label: '24K (999)' },
  { value: '22K', label: '22K (916)' },
  { value: '18K', label: '18K (750)' },
  { value: '14K', label: '14K (585)' }
];

const STATUS_OPTIONS = [
  { value: 'available', label: 'Available' },
  { value: 'sold', label: 'Sold' },
  { value: 'reserved', label: 'Reserved' },
  { value: 'in_making', label: 'In Making' }
];

const LOCATION_OPTIONS = [
  { value: 'showroom', label: 'Showroom' },
  { value: 'vault', label: 'Vault' },
  { value: 'workshop', label: 'Workshop' },
  { value: 'with_supplier', label: 'With Supplier' }
];

const StockEntry = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [generatedBarcode, setGeneratedBarcode] = useState('');

  const [formData, setFormData] = useState({
    category: '',
    item_name: '',
    purity: '22K',
    gross_weight: '',
    net_weight: '',
    stone_weight: '',
    making_charge_code: '',
    making_charge_per_gram: '',
    hallmarked: false,
    hallmark_number: '',
    status: 'available',
    location: 'showroom',
    supplier_id: '',
    supplier_name: '',
    purchase_price: '',
    selling_price: '',
    notes: ''
  });

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_BASE}/api/stock/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          ...formData,
          gross_weight: parseFloat(formData.gross_weight) || 0,
          net_weight: parseFloat(formData.net_weight) || 0,
          stone_weight: parseFloat(formData.stone_weight) || 0,
          making_charge_per_gram: parseFloat(formData.making_charge_per_gram) || 0,
          purchase_price: parseFloat(formData.purchase_price) || 0,
          selling_price: parseFloat(formData.selling_price) || 0
        })
      });

      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.detail || 'Failed to create stock item');
      }

      const data = await response.json();
      setGeneratedBarcode(data.barcode);
      setSuccess(true);

      // Reset form after success
      setTimeout(() => {
        setFormData({
          category: '',
          item_name: '',
          purity: '22K',
          gross_weight: '',
          net_weight: '',
          stone_weight: '',
          making_charge_code: '',
          making_charge_per_gram: '',
          hallmarked: false,
          hallmark_number: '',
          status: 'available',
          location: 'showroom',
          supplier_id: '',
          supplier_name: '',
          purchase_price: '',
          selling_price: '',
          notes: ''
        });
        setSuccess(false);
        setGeneratedBarcode('');
      }, 3000);

    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-amber-50 to-orange-50 p-6">
      <div className="max-w-4xl mx-auto">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-4">
            <button
              onClick={() => navigate('/stock')}
              className="p-2 rounded-lg bg-white shadow hover:bg-gray-50 transition"
            >
              <ArrowLeft className="w-5 h-5 text-gray-600" />
            </button>
            <div>
              <h1 className="text-2xl font-bold text-gray-800">Add Stock Item</h1>
              <p className="text-gray-500 text-sm">Enter jewellery item details</p>
            </div>
          </div>
          <div className="flex items-center gap-2 text-amber-600">
            <Package className="w-5 h-5" />
            <span className="font-medium">Stock Entry</span>
          </div>
        </div>

        {/* Success Message */}
        {success && generatedBarcode && (
          <div className="mb-6 p-4 bg-green-50 border border-green-200 rounded-lg">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-green-100 rounded-full flex items-center justify-center">
                <span className="text-green-600 text-xl">✓</span>
              </div>
              <div>
                <p className="font-medium text-green-800">Stock item created successfully!</p>
                <p className="text-green-600 text-sm">Barcode: <span className="font-mono font-bold">{generatedBarcode}</span></p>
              </div>
            </div>
          </div>
        )}

        {/* Error Message */}
        {error && (
          <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-lg">
            <p className="text-red-700">{error}</p>
          </div>
        )}

        {/* Form */}
        <form onSubmit={handleSubmit} className="bg-white rounded-xl shadow-lg p-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Category & Item Name */}
            <Select
              label="Category"
              name="category"
              value={formData.category}
              onChange={handleChange}
              options={CATEGORIES}
              placeholder="Select category"
              required
              fullWidth
            />
            <Input
              label="Item Name"
              name="item_name"
              value={formData.item_name}
              onChange={handleChange}
              placeholder="e.g., Gold Chain Necklace"
              required
              fullWidth
            />

            {/* Purity & Hallmark */}
            <Select
              label="Purity"
              name="purity"
              value={formData.purity}
              onChange={handleChange}
              options={PURITY_OPTIONS}
              fullWidth
            />
            <div className="flex items-center gap-4">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  name="hallmarked"
                  checked={formData.hallmarked}
                  onChange={handleChange}
                  className="w-4 h-4 text-amber-600 rounded"
                />
                <span className="text-sm text-gray-700">Hallmarked</span>
              </label>
              {formData.hallmarked && (
                <Input
                  name="hallmark_number"
                  value={formData.hallmark_number}
                  onChange={handleChange}
                  placeholder="HUID Number"
                  className="flex-1"
                />
              )}
            </div>

            {/* Weights */}
            <div className="md:col-span-2">
              <h3 className="text-sm font-medium text-gray-700 mb-3 flex items-center gap-2">
                <Scale className="w-4 h-4" /> Weight Details
              </h3>
              <div className="grid grid-cols-3 gap-4">
                <Input
                  label="Gross Weight (g)"
                  name="gross_weight"
                  type="number"
                  step="0.001"
                  value={formData.gross_weight}
                  onChange={handleChange}
                  placeholder="0.000"
                  required
                  fullWidth
                />
                <Input
                  label="Net Weight (g)"
                  name="net_weight"
                  type="number"
                  step="0.001"
                  value={formData.net_weight}
                  onChange={handleChange}
                  placeholder="0.000"
                  fullWidth
                />
                <Input
                  label="Stone Weight (g)"
                  name="stone_weight"
                  type="number"
                  step="0.001"
                  value={formData.stone_weight}
                  onChange={handleChange}
                  placeholder="0.000"
                  fullWidth
                />
              </div>
            </div>

            {/* Making Charges */}
            <Input
              label="Making Charge Code"
              name="making_charge_code"
              value={formData.making_charge_code}
              onChange={handleChange}
              placeholder="e.g., AJ9.5, SK800"
              fullWidth
            />
            <Input
              label="Making Charge (₹/g)"
              name="making_charge_per_gram"
              type="number"
              step="0.01"
              value={formData.making_charge_per_gram}
              onChange={handleChange}
              placeholder="0.00"
              fullWidth
            />

            {/* Status & Location */}
            <Select
              label="Status"
              name="status"
              value={formData.status}
              onChange={handleChange}
              options={STATUS_OPTIONS}
              fullWidth
            />
            <Select
              label="Location"
              name="location"
              value={formData.location}
              onChange={handleChange}
              options={LOCATION_OPTIONS}
              fullWidth
            />

            {/* Supplier */}
            <Input
              label="Supplier Name"
              name="supplier_name"
              value={formData.supplier_name}
              onChange={handleChange}
              placeholder="Supplier name"
              fullWidth
            />
            <Input
              label="Supplier ID"
              name="supplier_id"
              value={formData.supplier_id}
              onChange={handleChange}
              placeholder="Supplier reference"
              fullWidth
            />

            {/* Pricing */}
            <div className="md:col-span-2">
              <h3 className="text-sm font-medium text-gray-700 mb-3 flex items-center gap-2">
                <IndianRupee className="w-4 h-4" /> Pricing
              </h3>
              <div className="grid grid-cols-2 gap-4">
                <Input
                  label="Purchase Price (₹)"
                  name="purchase_price"
                  type="number"
                  step="0.01"
                  value={formData.purchase_price}
                  onChange={handleChange}
                  placeholder="0.00"
                  fullWidth
                />
                <Input
                  label="Selling Price (₹)"
                  name="selling_price"
                  type="number"
                  step="0.01"
                  value={formData.selling_price}
                  onChange={handleChange}
                  placeholder="0.00"
                  fullWidth
                />
              </div>
            </div>

            {/* Notes */}
            <div className="md:col-span-2">
              <label className="block text-sm font-medium text-gray-700 mb-1">Notes</label>
              <textarea
                name="notes"
                value={formData.notes}
                onChange={handleChange}
                placeholder="Any additional notes..."
                rows={3}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-transparent"
              />
            </div>
          </div>

          {/* Submit Button */}
          <div className="mt-6 flex justify-end gap-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => navigate('/stock')}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={loading}
              disabled={loading}
            >
              <Save className="w-4 h-4 mr-2" />
              Save Stock Item
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default StockEntry;
