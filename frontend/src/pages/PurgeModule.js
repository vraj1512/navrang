import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { get, del } from "../utils/api";
import { Card } from "../components/ui/card";
import { Label } from "../components/ui/label";
import { Button } from "../components/ui/button";
import { toast } from "sonner";
import { Toaster } from "../components/ui/sonner";
import ConfirmDialog from "../components/ConfirmDialog";

const PurgeModule = () => {
  const navigate = useNavigate();
  const [suppliers, setSuppliers] = useState([]);
  const [ledger, setLedger] = useState([]);
  const [settledSuppliers, setSettledSuppliers] = useState([]);
  const [selectedSupplier, setSelectedSupplier] = useState("");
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

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    try {
      const [suppliersRes, ledgerRes] = await Promise.all([
        get('/suppliers'),
        get('/ledger')
      ]);

      // Handle paginated responses
      const suppliersData = suppliersRes.data?.items || suppliersRes.data || [];
      const ledgerData = ledgerRes.data?.items || ledgerRes.data || [];

      setSuppliers(suppliersData);
      setLedger(ledgerData);

      // Filter suppliers with 0 balance
      const settled = ledgerData.filter(
        l => l.total_fine_pending === 0 && l.total_cash_pending === 0
      );
      setSettledSuppliers(settled);
    } catch (error) {
      console.error("Error fetching data:", error);
      toast.error("Failed to load data");
    }
  };

  const handlePurge = () => {
    if (!selectedSupplier) {
      toast.error("Please select a supplier to purge");
      return;
    }

    const supplier = settledSuppliers.find(s => s.supplier_id === selectedSupplier);

    setConfirmDialog({
      open: true,
      title: 'Purge Supplier Data',
      description: `Are you sure you want to purge all data for ${supplier.supplier_name}?\n\nThis will permanently delete:\n• All jewellery entries\n• All settlements\n• All images from cloud storage\n\nThis action cannot be undone!`,
      confirmText: 'Purge Data',
      confirmVariant: 'destructive',
      onConfirm: async () => {
        setLoading(true);
        let deletedEntries = 0;
        let deletedSettlements = 0;
        let deletedImages = 0;

        try {
          // Get all settlements for this supplier
          const settlementsRes = await get(`/settlements/supplier/${selectedSupplier}`);
          const settlements = settlementsRes.data?.items || settlementsRes.data || [];

          // Delete all settlements
          for (const settlement of settlements) {
            try {
              await del(`/settlements/${settlement.id}`);
              deletedSettlements++;
            } catch (error) {
              console.error(`Failed to delete settlement ${settlement.id}:`, error);
            }
          }

          // Get all jewellery entries
          const entriesRes = await get('/jewellery-entries');
          const entriesData = entriesRes.data?.items || entriesRes.data || [];

          // Delete all entries related to this supplier
          for (const entry of entriesData) {
            const hasSupplierItems = entry.items.some(item => item.supplier_id === selectedSupplier);
            if (hasSupplierItems) {
              try {
                const deleteRes = await del(`/jewellery-entries/${entry.id}`);
                deletedEntries++;
                // Track images deleted (if backend returns the count)
                if (deleteRes.data?.images_deleted) {
                  deletedImages += deleteRes.data.images_deleted;
                }
              } catch (error) {
                console.error(`Failed to delete entry ${entry.id}:`, error);
              }
            }
          }

          toast.success(
            `Successfully purged ${supplier.supplier_name}!\n` +
            `Deleted: ${deletedEntries} entries, ${deletedSettlements} settlements${deletedImages > 0 ? `, ${deletedImages} images` : ''}`
          );
          setSelectedSupplier("");
          fetchData();
        } catch (error) {
          console.error("Error purging data:", error);
          const errorMessage = error.response?.data?.detail || error.message || "Unknown error";
          toast.error(`Failed to purge data: ${errorMessage}`);
        } finally {
          setLoading(false);
        }
      },
    });
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-stone-50 to-neutral-100 dark:from-gray-900 dark:via-gray-800 dark:to-gray-900 transition-colors">
      <Toaster position="top-right" />
      
      {/* Header */}
      <div className="relative bg-gradient-to-r from-purple-900 via-pink-800 to-rose-900 text-white shadow-2xl">
        <div className="absolute inset-0 bg-black/10"></div>
        <div className="relative container mx-auto px-6 py-8">
          <button
            onClick={() => navigate("/")}
            className="back-button mb-4"
            data-testid="back-to-dashboard-btn"
          >
            ← Back to Dashboard
          </button>
          <h1 className="text-4xl font-bold tracking-tight" style={{ fontFamily: "'Playfair Display', serif" }}>
            Purge Module
          </h1>
          <p className="text-purple-100 mt-2 text-lg">Clear settled supplier accounts</p>
        </div>
        <div className="absolute bottom-0 left-0 right-0 h-1 bg-gradient-to-r from-purple-400 via-pink-300 to-rose-400"></div>
      </div>

      <div className="container mx-auto px-6 py-12">
        {/* Info Card */}
        <Card className="bg-gradient-to-br from-purple-50 to-pink-50 p-8 rounded-3xl shadow-xl border-2 border-purple-200 mb-8">
          <div className="flex items-start gap-4">
            <div className="text-4xl">⚠️</div>
            <div>
              <h3 className="text-2xl font-bold text-purple-900 mb-2" style={{ fontFamily: "'Playfair Display', serif" }}>
                Important Information
              </h3>
              <p className="text-purple-800 text-lg">
                This module allows you to permanently delete all transaction data for suppliers who have <strong>zero balance</strong> (0g fine and ₹0 cash).
                This includes jewellery entries, settlements, and all associated images from cloud storage.
                Use this to archive old, settled accounts and keep your system clean. <strong>This action cannot be undone!</strong>
              </p>
            </div>
          </div>
        </Card>

        {/* Settled Suppliers Selection */}
        <Card className="bg-white dark:bg-gray-800 p-8 rounded-3xl shadow-xl border border-stone-200 mb-8">
          <h2 className="text-3xl font-bold text-stone-800 mb-6" style={{ fontFamily: "'Playfair Display', serif" }}>
            Select Settled Supplier to Purge
          </h2>
          
          {settledSuppliers.length === 0 ? (
            <div className="text-center py-12">
              <div className="text-6xl mb-4">✅</div>
              <p className="text-2xl text-stone-600 mb-2">No settled suppliers found</p>
              <p className="text-stone-500">Only suppliers with 0g fine and ₹0 cash balance can be purged</p>
            </div>
          ) : (
            <>
              <div className="mb-6">
                <Label className="label-text">Choose supplier (only showing settled accounts)</Label>
                <select
                  value={selectedSupplier}
                  onChange={(e) => setSelectedSupplier(e.target.value)}
                  className="input-field"
                  data-testid="supplier-select"
                  disabled={loading}
                >
                  <option value="">-- Select Supplier --</option>
                  {settledSuppliers.map(supplier => (
                    <option key={supplier.supplier_id} value={supplier.supplier_id}>
                      {supplier.supplier_name} (0g / ₹0)
                    </option>
                  ))}
                </select>
              </div>

              {selectedSupplier && (
                <div className="p-6 bg-red-50 rounded-2xl border-2 border-red-200 mb-6">
                  <h4 className="text-xl font-bold text-red-900 mb-3">Warning!</h4>
                  <p className="text-red-800 mb-4">
                    This will permanently delete:
                  </p>
                  <ul className="list-disc list-inside text-red-700 space-y-2 mb-4">
                    <li>All jewellery entries for this supplier</li>
                    <li>All settlements for this supplier</li>
                    <li>All images (voucher & jewellery photos) from cloud storage</li>
                    <li>All related transaction history</li>
                  </ul>
                  <p className="text-red-900 font-semibold">
                    The supplier profile will remain, but all transaction data will be permanently deleted.
                  </p>
                </div>
              )}

              <div className="flex gap-4">
                <Button
                  onClick={handlePurge}
                  disabled={!selectedSupplier || loading}
                  className="btn-danger flex-1 text-xl py-6"
                  data-testid="purge-btn"
                >
                  {loading ? "Purging..." : "🗑️ Purge Supplier Data"}
                </Button>
                <Button
                  onClick={() => setSelectedSupplier("")}
                  className="btn-secondary flex-1 text-xl py-6"
                  data-testid="cancel-btn"
                >
                  Cancel
                </Button>
              </div>
            </>
          )}
        </Card>

        {/* All Suppliers Status */}
        <Card className="bg-white dark:bg-gray-800 p-8 rounded-3xl shadow-xl border border-stone-200">
          <h2 className="text-3xl font-bold text-stone-800 mb-6" style={{ fontFamily: "'Playfair Display', serif" }}>
            All Suppliers Status
          </h2>
          
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {ledger.map(supplier => {
              const isSettled = supplier.total_fine_pending === 0 && supplier.total_cash_pending === 0;
              
              return (
                <div
                  key={supplier.supplier_id}
                  className={`p-6 rounded-2xl border-2 ${
                    isSettled 
                      ? 'bg-green-50 border-green-300' 
                      : 'bg-amber-50 border-amber-300'
                  }`}
                >
                  <div className="flex items-center justify-between mb-3">
                    <h4 className="text-xl font-bold text-stone-800">{supplier.supplier_name}</h4>
                    {isSettled && <span className="text-2xl">✅</span>}
                  </div>
                  <div className="space-y-2 text-stone-700">
                    <p>Fine: <strong>{supplier.total_fine_pending}g</strong></p>
                    <p>Cash: <strong>₹{supplier.total_cash_pending}</strong></p>
                  </div>
                  {isSettled && (
                    <p className="mt-3 text-sm text-green-700 font-semibold">Ready to purge</p>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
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

export default PurgeModule;