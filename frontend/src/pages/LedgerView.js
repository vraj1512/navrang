import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import { API } from "../App";
import { Card } from "../components/ui/card";
import { Label } from "../components/ui/label";
import { toast } from "sonner";
import { Toaster } from "../components/ui/sonner";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;

const LedgerView = () => {
  const navigate = useNavigate();
  const [suppliers, setSuppliers] = useState([]);
  const [selectedSupplierId, setSelectedSupplierId] = useState("");
  const [supplierDetails, setSupplierDetails] = useState(null);
  const [loading, setLoading] = useState(false);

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

  const fetchSupplierDetails = async (supplierId) => {
    if (!supplierId) {
      setSupplierDetails(null);
      return;
    }

    setLoading(true);
    try {
      const response = await axios.get(`${API}/ledger/supplier/${supplierId}`);
      setSupplierDetails(response.data);
    } catch (error) {
      console.error("Error fetching supplier details:", error);
      toast.error("Failed to load supplier details");
    } finally {
      setLoading(false);
    }
  };

  const handleSupplierChange = (supplierId) => {
    setSelectedSupplierId(supplierId);
    fetchSupplierDetails(supplierId);
  };

  const handleDeleteEntry = async (entryId) => {
    if (window.confirm("Are you sure you want to delete this entry?")) {
      try {
        await axios.delete(`${API}/jewellery-entries/${entryId}`);
        toast.success("Entry deleted successfully");
        // Refresh current supplier details
        if (selectedSupplierId) {
          fetchSupplierDetails(selectedSupplierId);
        }
      } catch (error) {
        console.error("Error deleting entry:", error);
        toast.error("Failed to delete entry");
      }
    }
  };

  const handleDeleteSettlement = async (settlementId) => {
    if (window.confirm("Are you sure you want to delete this settlement?")) {
      try {
        await axios.delete(`${API}/settlements/${settlementId}`);
        toast.success("Settlement deleted successfully");
        // Refresh current supplier details
        if (selectedSupplierId) {
          fetchSupplierDetails(selectedSupplierId);
        }
      } catch (error) {
        console.error("Error deleting settlement:", error);
        toast.error("Failed to delete settlement");
      }
    }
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
            Ledger View
          </h1>
          <p className="text-amber-100 mt-2">View supplier balances and transactions</p>
        </div>
      </div>

      <div className="container mx-auto px-4 py-8">
        {/* Supplier Selection */}
        <Card className="bg-white p-8 rounded-2xl shadow-xl border-2 border-amber-200 mb-8">
          <h2 className="text-2xl font-bold text-amber-900 mb-6" style={{ fontFamily: "'Playfair Display', serif" }}>
            Select Supplier
          </h2>
          
          <div>
            <Label className="label-text">Choose supplier to view ledger</Label>
            <select
              value={selectedSupplierId}
              onChange={(e) => handleSupplierChange(e.target.value)}
              className="input-field"
              data-testid="supplier-select"
            >
              <option value="">-- Select Supplier --</option>
              {suppliers.map(supplier => (
                <option key={supplier.id} value={supplier.id}>
                  {supplier.name}
                </option>
              ))}
            </select>
          </div>
        </Card>

        {/* Supplier Details */}
        {loading && (
          <div className="text-center py-12">
            <p className="text-xl text-amber-700">Loading...</p>
          </div>
        )}

        {!loading && selectedSupplierId && supplierDetails && (
          <div className="fade-in">
            {/* Balance Summary */}
            <Card className="bg-white p-8 rounded-2xl shadow-xl border-2 border-amber-400 mb-8">
              <h2 className="text-3xl font-bold text-amber-900 mb-6" style={{ fontFamily: "'Playfair Display', serif" }}>
                {supplierDetails.supplier.name} - Balance Summary
              </h2>

              <div className="grid grid-cols-2 gap-6 p-6 bg-amber-50 rounded-xl">
                <div>
                  <p className="text-amber-700 font-semibold text-lg mb-2">Fine Payable (999 eqv):</p>
                  <p className="text-4xl font-bold text-amber-900">{supplierDetails.total_fine_pending}g</p>
                </div>
                <div>
                  <p className="text-amber-700 font-semibold text-lg mb-2">Cash Payable:</p>
                  <p className="text-4xl font-bold text-amber-900">₹{supplierDetails.total_cash_pending}</p>
                </div>
              </div>

              {supplierDetails.supplier.contact && (
                <div className="mt-4">
                  <p className="text-amber-700">Contact: {supplierDetails.supplier.contact}</p>
                </div>
              )}
            </Card>

            {/* Jewellery Entries */}
            {supplierDetails.entries && supplierDetails.entries.length > 0 && (
              <div className="mb-8">
                <h3 className="text-2xl font-bold text-amber-900 mb-4" style={{ fontFamily: "'Playfair Display', serif" }}>
                  Jewellery Entries
                </h3>
                <div className="space-y-4">
                  {supplierDetails.entries.map((entry, idx) => (
                    <Card key={idx} className="bg-white p-6 rounded-xl shadow-lg border-2 border-amber-200">
                      <div className="flex justify-between items-start">
                        <div className="flex-1">
                          <p className="font-semibold text-amber-900 mb-2">
                            📅 {new Date(entry.entry_date).toLocaleDateString()}
                          </p>
                          <div className="grid grid-cols-2 gap-4">
                            <div>
                              <p className="text-amber-600 text-sm">Fine Payable:</p>
                              <p className="font-bold text-amber-900 text-lg">{entry.fine_payable}g</p>
                            </div>
                            <div>
                              <p className="text-amber-600 text-sm">Extra Charges:</p>
                              <p className="font-bold text-amber-900 text-lg">₹{entry.extra_charges}</p>
                            </div>
                          </div>
                        </div>
                        <button
                          onClick={() => handleDeleteEntry(entry.entry_id)}
                          className="text-red-600 hover:text-red-800 font-bold ml-4 px-3 py-1"
                          data-testid={`delete-entry-${entry.entry_id}`}
                        >
                          🗑️
                        </button>
                      </div>
                    </Card>
                  ))}
                </div>
              </div>
            )}

            {/* Settlements */}
            {supplierDetails.settlements && supplierDetails.settlements.length > 0 && (
              <div className="mb-8">
                <h3 className="text-2xl font-bold text-amber-900 mb-4" style={{ fontFamily: "'Playfair Display', serif" }}>
                  Settlements
                </h3>
                <div className="space-y-4">
                  {supplierDetails.settlements.map((settlement, idx) => (
                    <Card key={idx} className="bg-green-50 p-6 rounded-xl shadow-lg border-2 border-green-200">
                      <div className="flex justify-between items-start">
                        <div className="flex-1">
                          <p className="font-semibold text-green-900 mb-2">{settlement.type}</p>
                          <p className="text-sm text-green-700 mb-2">
                            📅 {new Date(settlement.date).toLocaleDateString()}
                          </p>
                          <p className="font-bold text-green-900 text-lg">{settlement.amount}</p>
                          {settlement.notes && (
                            <p className="text-sm text-green-700 mt-2">Note: {settlement.notes}</p>
                          )}
                        </div>
                        <button
                          onClick={() => handleDeleteSettlement(settlement.id)}
                          className="text-red-600 hover:text-red-800 font-bold ml-4 px-3 py-1"
                        >
                          🗑️
                        </button>
                      </div>
                    </Card>
                  ))}
                </div>
              </div>
            )}

            {/* No Data Messages */}
            {(!supplierDetails.entries || supplierDetails.entries.length === 0) && 
             (!supplierDetails.settlements || supplierDetails.settlements.length === 0) && (
              <Card className="bg-white p-8 rounded-2xl text-center">
                <p className="text-xl text-amber-700">No transactions found for this supplier yet.</p>
              </Card>
            )}
          </div>
        )}

        {!loading && !selectedSupplierId && (
          <div className="text-center py-12">
            <p className="text-xl text-amber-700">Please select a supplier to view their ledger</p>
          </div>
        )}

        {!loading && selectedSupplierId && !supplierDetails && (
          <div className="text-center py-12">
            <p className="text-xl text-amber-700">No data available for this supplier</p>
          </div>
        )}
      </div>
    </div>
  );
};

export default LedgerView;