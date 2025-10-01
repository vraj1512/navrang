import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import { API } from "../App";
import { Card } from "../components/ui/card";
import { toast } from "sonner";
import { Toaster } from "../components/ui/sonner";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;

const LedgerView = () => {
  const navigate = useNavigate();
  const [entries, setEntries] = useState([]);
  const [ledger, setLedger] = useState([]);
  const [selectedSupplier, setSelectedSupplier] = useState(null);
  const [supplierDetails, setSupplierDetails] = useState(null);

  useEffect(() => {
    fetchEntries();
    fetchLedger();
  }, []);

  const fetchEntries = async () => {
    try {
      const response = await axios.get(`${API}/jewellery-entries`);
      setEntries(response.data);
    } catch (error) {
      console.error("Error fetching entries:", error);
      toast.error("Failed to load entries");
    }
  };

  const fetchLedger = async () => {
    try {
      const response = await axios.get(`${API}/ledger`);
      setLedger(response.data);
    } catch (error) {
      console.error("Error fetching ledger:", error);
      toast.error("Failed to load ledger");
    }
  };

  const fetchSupplierDetails = async (supplierId) => {
    try {
      const response = await axios.get(`${API}/ledger/supplier/${supplierId}`);
      setSupplierDetails(response.data);
      setSelectedSupplier(supplierId);
    } catch (error) {
      console.error("Error fetching supplier details:", error);
      toast.error("Failed to load supplier details");
    }
  };

  const getStatusBadge = (status) => {
    const badges = {
      pending: <span className="status-pending">⏳ Pending</span>,
      settled: <span className="status-settled">✅ Settled</span>,
      dispute: <span className="status-dispute">⚠️ Dispute</span>
    };
    return badges[status] || badges.pending;
  };

  const handleDeleteEntry = async (entryId) => {
    if (window.confirm("Are you sure you want to delete this entry?")) {
      try {
        await axios.delete(`${API}/jewellery-entries/${entryId}`);
        toast.success("Entry deleted successfully");
        fetchEntries();
        fetchLedger();
      } catch (error) {
        console.error("Error deleting entry:", error);
        toast.error("Failed to delete entry");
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
          <p className="text-amber-100 mt-2">View all entries and supplier balances</p>
        </div>
      </div>

      <div className="container mx-auto px-4 py-8">
        {/* Ledger Summary */}
        <div className="mb-8">
          <h2 className="text-3xl font-bold text-amber-900 mb-6" style={{ fontFamily: "'Playfair Display', serif" }}>
            Supplier Ledger Summary
          </h2>
          
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {ledger.length === 0 ? (
              <div className="col-span-full text-center py-12">
                <p className="text-xl text-amber-700">No ledger data yet. Create some jewellery entries first.</p>
              </div>
            ) : (
              ledger.map((item) => (
                <Card
                  key={item.supplier_id}
                  className="bg-white p-6 rounded-2xl shadow-xl border-2 border-amber-200 hover:border-amber-400 cursor-pointer transition-all"
                  onClick={() => fetchSupplierDetails(item.supplier_id)}
                  data-testid={`ledger-card-${item.supplier_id}`}
                >
                  <div className="text-3xl mb-4">👤</div>
                  <h3 className="text-2xl font-bold text-amber-900 mb-4" style={{ fontFamily: "'Playfair Display', serif" }}>
                    {item.supplier_name}
                  </h3>
                  
                  <div className="space-y-2">
                    <div className="flex justify-between items-center py-2 border-b border-amber-200">
                      <span className="text-amber-700 font-semibold text-lg">Fine Pending:</span>
                      <span className="text-amber-900 font-bold text-xl">{item.total_fine_pending}g</span>
                    </div>
                    
                    <div className="flex justify-between items-center py-2">
                      <span className="text-amber-700 font-semibold text-lg">Cash Pending:</span>
                      <span className="text-amber-900 font-bold text-xl">₹{item.total_cash_pending}</span>
                    </div>
                  </div>
                  
                  <p className="text-sm text-amber-600 mt-4">Click to view details</p>
                </Card>
              ))
            )}
          </div>
        </div>

        {/* Supplier Details Modal */}
        {supplierDetails && (
          <div className="mb-8 fade-in">
            <Card className="bg-white p-8 rounded-2xl shadow-xl border-2 border-amber-400">
              <div className="flex justify-between items-start mb-6">
                <h2 className="text-3xl font-bold text-amber-900" style={{ fontFamily: "'Playfair Display', serif" }}>
                  {supplierDetails.supplier.name} - Detailed Ledger
                </h2>
                <button
                  onClick={() => setSupplierDetails(null)}
                  className="text-amber-600 hover:text-amber-800 font-bold text-xl"
                >
                  ✕
                </button>
              </div>

              {/* Summary */}
              <div className="grid grid-cols-2 gap-4 mb-6 p-6 bg-amber-50 rounded-xl">
                <div>
                  <p className="text-amber-700 font-semibold text-lg mb-2">Total Fine Pending:</p>
                  <p className="text-3xl font-bold text-amber-900">{supplierDetails.total_fine_pending}g</p>
                </div>
                <div>
                  <p className="text-amber-700 font-semibold text-lg mb-2">Total Cash Pending:</p>
                  <p className="text-3xl font-bold text-amber-900">₹{supplierDetails.total_cash_pending}</p>
                </div>
              </div>

              {/* Entries */}
              <div className="mb-6">
                <h3 className="text-xl font-bold text-amber-900 mb-4">Jewellery Entries:</h3>
                <div className="space-y-2">
                  {supplierDetails.entries.map((entry, idx) => (
                    <div key={idx} className="flex justify-between items-center p-4 bg-amber-50 rounded-lg">
                      <div>
                        <p className="font-semibold text-amber-900">
                          {new Date(entry.entry_date).toLocaleDateString()}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-amber-700">Fine: <span className="font-bold">{entry.fine_payable}g</span></p>
                        <p className="text-amber-700">Extra: <span className="font-bold">₹{entry.extra_charges}</span></p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Settlements */}
              {supplierDetails.settlements.length > 0 && (
                <div>
                  <h3 className="text-xl font-bold text-amber-900 mb-4">Settlements:</h3>
                  <div className="space-y-2">
                    {supplierDetails.settlements.map((settlement, idx) => (
                      <div key={idx} className="flex justify-between items-center p-4 bg-green-50 rounded-lg">
                        <div>
                          <p className="font-semibold text-green-900">{settlement.type}</p>
                          <p className="text-sm text-green-700">
                            {new Date(settlement.date).toLocaleDateString()}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="font-bold text-green-900">{settlement.amount}</p>
                          {settlement.notes && (
                            <p className="text-sm text-green-700">{settlement.notes}</p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </Card>
          </div>
        )}

        {/* All Entries */}
        <div>
          <h2 className="text-3xl font-bold text-amber-900 mb-6" style={{ fontFamily: "'Playfair Display', serif" }}>
            All Jewellery Entries
          </h2>
          
          <div className="space-y-6">
            {entries.length === 0 ? (
              <div className="text-center py-12">
                <p className="text-xl text-amber-700">No entries yet. Create your first entry!</p>
              </div>
            ) : (
              entries.map((entry) => (
                <Card
                  key={entry.id}
                  className="bg-white p-8 rounded-2xl shadow-xl border-2 border-amber-200 fade-in"
                  data-testid={`entry-card-${entry.id}`}
                >
                  {/* Entry Header */}
                  <div className="flex justify-between items-start mb-6">
                    <div>
                      <p className="text-sm text-amber-600 mb-2">
                        Entry Date: {new Date(entry.entry_date).toLocaleDateString()}
                      </p>
                      <div className="mb-2">{getStatusBadge(entry.status)}</div>
                    </div>
                    <button
                      onClick={() => handleDeleteEntry(entry.id)}
                      className="text-red-600 hover:text-red-800 font-bold text-xl px-4 py-2"
                      data-testid={`delete-entry-${entry.id}`}
                    >
                      🗑️ Delete
                    </button>
                  </div>

                  {/* Voucher Image */}
                  <div className="mb-6">
                    <p className="label-text mb-2">Voucher Image:</p>
                    <img
                      src={`${BACKEND_URL}/uploads/${entry.voucher_image}`}
                      alt="Voucher"
                      className="image-preview"
                      data-testid={`voucher-image-${entry.id}`}
                    />
                  </div>

                  {/* Items */}
                  <div className="space-y-4">
                    <h3 className="text-xl font-bold text-amber-900 mb-4">Items:</h3>
                    {entry.items.map((item, idx) => (
                      <div key={idx} className="p-6 bg-amber-50 rounded-xl border-2 border-amber-200">
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                          <div>
                            <p className="text-amber-600 text-sm mb-1">Supplier</p>
                            <p className="font-bold text-amber-900 text-lg">{item.supplier_name}</p>
                          </div>
                          <div>
                            <p className="text-amber-600 text-sm mb-1">Purity</p>
                            <p className="font-bold text-amber-900 text-lg">{item.purity}</p>
                          </div>
                          <div>
                            <p className="text-amber-600 text-sm mb-1">Gross Weight</p>
                            <p className="font-bold text-amber-900 text-lg">{item.gross_weight}g</p>
                          </div>
                          <div>
                            <p className="text-amber-600 text-sm mb-1">Net Weight</p>
                            <p className="font-bold text-amber-900 text-lg">{item.net_weight}g</p>
                          </div>
                          <div>
                            <p className="text-amber-600 text-sm mb-1">Wastage %</p>
                            <p className="font-bold text-amber-900 text-lg">{item.wastage_percent}%</p>
                          </div>
                          <div>
                            <p className="text-amber-600 text-sm mb-1">Fine Payable (999)</p>
                            <p className="font-bold text-amber-900 text-lg">{item.fine_payable}g</p>
                          </div>
                          <div>
                            <p className="text-amber-600 text-sm mb-1">Extra Charges</p>
                            <p className="font-bold text-amber-900 text-lg">₹{item.extra_charges}</p>
                          </div>
                        </div>

                        {/* Jewellery Image */}
                        {item.jewellery_image && (
                          <div className="mt-4">
                            <p className="text-amber-600 text-sm mb-2">Jewellery Image:</p>
                            <img
                              src={`${BACKEND_URL}/uploads/${item.jewellery_image}`}
                              alt="Jewellery"
                              className="image-preview"
                            />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Notes */}
                  {entry.notes && (
                    <div className="mt-6 p-4 bg-amber-50 rounded-lg">
                      <p className="text-amber-600 text-sm mb-1">Notes:</p>
                      <p className="text-amber-900">{entry.notes}</p>
                    </div>
                  )}
                </Card>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default LedgerView;