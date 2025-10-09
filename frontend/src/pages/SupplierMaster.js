import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import { API } from "../App";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Card } from "../components/ui/card";
import { toast } from "sonner";
import { Toaster } from "../components/ui/sonner";
import Header from "../components/Header";

const SupplierMaster = () => {
  const navigate = useNavigate();
  const [suppliers, setSuppliers] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [formData, setFormData] = useState({
    name: "",
    contact: ""
  });

  useEffect(() => {
    fetchSuppliers();
  }, []);

  const fetchSuppliers = async () => {
    try {
      const response = await axios.get(`${API}/suppliers`);
      setSuppliers(response.data);
    } catch (error) {
      console.error("Error fetching suppliers:", error);
      toast.error("Failed to load suppliers");
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    
    if (!formData.name.trim()) {
      toast.error("Supplier name is required");
      return;
    }

    try {
      if (editingId) {
        await axios.put(`${API}/suppliers/${editingId}`, formData);
        toast.success("Supplier updated successfully");
      } else {
        await axios.post(`${API}/suppliers`, formData);
        toast.success("Supplier added successfully");
      }
      
      setFormData({ name: "", contact: "" });
      setShowForm(false);
      setEditingId(null);
      fetchSuppliers();
    } catch (error) {
      console.error("Error saving supplier:", error);
      toast.error("Failed to save supplier");
    }
  };

  const handleEdit = (supplier) => {
    setFormData({
      name: supplier.name,
      contact: supplier.contact || ""
    });
    setEditingId(supplier.id);
    setShowForm(true);
  };

  const handleDelete = async (id) => {
    if (window.confirm("Are you sure you want to delete this supplier?")) {
      try {
        await axios.delete(`${API}/suppliers/${id}`);
        toast.success("Supplier deleted successfully");
        fetchSuppliers();
      } catch (error) {
        console.error("Error deleting supplier:", error);
        toast.error("Failed to delete supplier");
      }
    }
  };

  const handleCancel = () => {
    setFormData({ name: "", contact: "" });
    setShowForm(false);
    setEditingId(null);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-amber-50 via-orange-50 to-yellow-50">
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
            Supplier Master
          </h1>
          <p className="text-amber-100 mt-2">Manage your suppliers and karigars</p>
        </div>
      </div>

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
            <Card className="bg-white p-8 rounded-2xl shadow-xl border-2 border-amber-200">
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
                  <Input
                    type="text"
                    value={formData.contact}
                    onChange={(e) => setFormData({ ...formData, contact: e.target.value })}
                    className="input-field"
                    placeholder="Enter contact number"
                    data-testid="supplier-contact-input"
                  />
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

        {/* Suppliers List */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {suppliers.length === 0 ? (
            <div className="col-span-full text-center py-12">
              <p className="text-xl text-amber-700">No suppliers added yet. Click "Add New Supplier" to get started.</p>
            </div>
          ) : (
            suppliers.map((supplier) => (
              <div
                key={supplier.id}
                className="jewellery-card fade-in"
                data-testid={`supplier-card-${supplier.id}`}
              >
                <div className="flex items-start justify-between mb-4">
                  <div className="text-3xl">👤</div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => handleEdit(supplier)}
                      className="text-amber-600 hover:text-amber-800 font-semibold text-lg px-3 py-1"
                      data-testid={`edit-supplier-${supplier.id}`}
                    >
                      ✏️
                    </button>
                    <button
                      onClick={() => handleDelete(supplier.id)}
                      className="text-red-600 hover:text-red-800 font-semibold text-lg px-3 py-1"
                      data-testid={`delete-supplier-${supplier.id}`}
                    >
                      🗑️
                    </button>
                  </div>
                </div>
                
                <h3 className="text-xl font-bold text-amber-900 mb-2" style={{ fontFamily: "'Playfair Display', serif" }}>
                  {supplier.name}
                </h3>
                
                {supplier.contact && (
                  <p className="text-amber-700 text-lg">
                    📞 {supplier.contact}
                  </p>
                )}
                
                <p className="text-sm text-amber-600 mt-4">
                  Added: {new Date(supplier.created_at).toLocaleDateString()}
                </p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

export default SupplierMaster;