import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { get, del } from "../utils/api";
import { Card } from "../components/ui/card";
import { Label } from "../components/ui/label";
import { Button } from "../components/ui/button";
import { toast } from "sonner";
import ConfirmDialog from "../components/ConfirmDialog";
import { Trash2, AlertTriangle, CheckCircle, Database, FileX, UserX } from "lucide-react";
import AppLayout from '../components/AppLayout';

const PurgeModule = () => {
  const navigate = useNavigate();
  const [settledSuppliers, setSettledSuppliers] = useState([]);
  const [selectedSupplier, setSelectedSupplier] = useState("");
  const [loading, setLoading] = useState(false);
  const [purgeResult, setPurgeResult] = useState(null);
  const [dataLoading, setDataLoading] = useState(true);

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
    fetchEligibleSuppliers();
  }, []);

  const fetchEligibleSuppliers = async () => {
    setDataLoading(true);
    try {
      // Use the new endpoint that includes soft-deleted suppliers with 0 balance
      const response = await get('/purge/eligible-suppliers');
      setSettledSuppliers(response.data?.suppliers || []);
    } catch (error) {
      console.error("Error fetching eligible suppliers:", error);
      toast.error("Failed to load eligible suppliers");
      setSettledSuppliers([]);
    } finally {
      setDataLoading(false);
    }
  };

  const handlePurge = () => {
    if (!selectedSupplier) {
      toast.error("Please select a supplier to purge");
        <AppLayout>
      return;
        </AppLayout>
    }

    const supplier = settledSuppliers.find(s => s.supplier_id === selectedSupplier);
    const deletedWarning = supplier?.is_deleted ? "\n\n⚠️ NOTE: This supplier has been soft-deleted but still has data in the system." : "";

    setConfirmDialog({
      open: true,
      title: '⚠️ Permanent Data Deletion',
      description: `You are about to PERMANENTLY DELETE all data for:\n\n🏢 ${supplier?.supplier_name}${deletedWarning}\n\nThis will delete:\n✓ ALL jewellery entries (${supplier?.entry_count || 0} entries)\n✓ ALL settlements (${supplier?.settlement_count || 0} settlements)\n✓ ALL images from cloud storage\n\n⚠️ THIS ACTION CANNOT BE UNDONE!\n\nAre you absolutely sure?`,
      confirmText: 'Yes, Purge Everything',
      confirmVariant: 'destructive',
      onConfirm: async () => {
        setLoading(true);
        setPurgeResult(null);

        try {
          // Use backend endpoint that handles everything
          const response = await del(`/purge/supplier/${selectedSupplier}`);

          setPurgeResult(response.data);

          toast.success(
            `✅ Successfully purged ${supplier?.supplier_name}!\n` +
            `📊 ${response.data.deleted_entries} entries\n` +
            `📋 ${response.data.deleted_settlements} settlements\n` +
            `🖼️ ${response.data.deleted_images} images`,
            { duration: 5000 }
          );

          // Refresh data and reset form
          setSelectedSupplier("");
          await fetchEligibleSuppliers();

          // Auto-clear result card after 5 seconds
          setTimeout(() => {
            setPurgeResult(null);
          }, 5000);
        } catch (error) {
          console.error("Error purging data:", error);
          const errorMessage = error.response?.data?.detail || error.message || "Unknown error";
          toast.error(`❌ Failed to purge: ${errorMessage}`);
          setPurgeResult(null);
        } finally {
          setLoading(false);
        }
      },
    });
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-stone-50 to-neutral-100 dark:from-gray-900 dark:via-gray-800 dark:to-gray-900">
      <ConfirmDialog {...confirmDialog} onClose={() => setConfirmDialog({ ...confirmDialog, open: false })} />

      {/* Modern Header */}
      <div className="bg-gradient-to-r from-red-600 via-red-700 to-red-800 text-white shadow-2xl">
        <div className="container mx-auto px-4 sm:px-6 py-6 sm:py-8">
          <button
            onClick={() => navigate("/")}
            className="mb-4 px-4 py-2 bg-white/10 hover:bg-white/20 rounded-lg transition-colors text-sm font-medium backdrop-blur-sm"
          >
            ← Back to Dashboard
          </button>
          <div className="flex items-center gap-4">
            <div className="p-3 bg-white/10 rounded-xl backdrop-blur-sm">
              <Trash2 className="w-8 h-8" />
            </div>
            <div>
              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight">
                Data Purge Module
              </h1>
              <p className="text-red-100 mt-1 text-sm sm:text-base">
                Permanent deletion for settled supplier accounts
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="container mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {/* Warning Card */}
        <Card className="bg-gradient-to-br from-amber-50 to-orange-50 dark:from-amber-900/20 dark:to-orange-900/20 border-2 border-amber-300 dark:border-amber-700">
          <div className="p-4 sm:p-6">
            <div className="flex items-start gap-3 sm:gap-4">
              <AlertTriangle className="w-6 h-6 sm:w-8 sm:h-8 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-1" />
              <div className="flex-1 min-w-0">
                <h3 className="text-lg sm:text-xl font-bold text-amber-900 dark:text-amber-100 mb-2">
                  ⚠️ Critical Warning
                </h3>
                <div className="text-sm sm:text-base text-amber-800 dark:text-amber-200 space-y-2">
                  <p>
                    This module <strong>permanently deletes ALL transaction data</strong> for suppliers with <strong className="text-amber-900 dark:text-amber-100">zero balance</strong> (0g fine and ₹0 cash).
                  </p>
                  <ul className="list-disc list-inside space-y-1 ml-2">
                    <li>Deletes <strong>ALL</strong> jewellery entries (no pagination limits)</li>
                    <li>Deletes <strong>ALL</strong> settlements</li>
                    <li>Deletes <strong>ALL</strong> images from cloud storage</li>
                  </ul>
                  <p className="font-bold text-red-700 dark:text-red-400 mt-3">
                    ⛔ THIS ACTION CANNOT BE UNDONE!
                  </p>
                </div>
              </div>
            </div>
          </div>
        </Card>

        {/* Main Selection Card */}
        <Card className="bg-white dark:bg-gray-800 shadow-xl">
          <div className="p-4 sm:p-6">
            <div className="flex items-center gap-3 mb-6">
              <Database className="w-6 h-6 text-red-600 dark:text-red-400" />
              <h2 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-gray-100">
                Select Settled Supplier
              </h2>
            </div>

            {dataLoading ? (
              <div className="text-center py-12">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-red-600 mx-auto mb-4"></div>
                <p className="text-gray-500 dark:text-gray-400">Checking for eligible suppliers...</p>
              </div>
            ) : settledSuppliers.length === 0 ? (
              <div className="text-center py-12">
                <CheckCircle className="w-16 h-16 text-green-500 mx-auto mb-4" />
                <p className="text-xl font-semibold text-gray-700 dark:text-gray-300 mb-2">
                  All Caught Up!
                </p>
                <p className="text-gray-500 dark:text-gray-400">
                  No settled suppliers found. Only suppliers with 0g fine and ₹0 cash can be purged.
                </p>
              </div>
            ) : (
              <div className="space-y-6">
                <div>
                  <Label className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2 block">
                    Choose Supplier (showing {settledSuppliers.length} settled account{settledSuppliers.length !== 1 ? 's' : ''})
                  </Label>
                  <select
                    value={selectedSupplier}
                    onChange={(e) => setSelectedSupplier(e.target.value)}
                    className="w-full px-4 py-3 border-2 border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:border-red-500 focus:ring-2 focus:ring-red-200 dark:focus:ring-red-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    disabled={loading}
                  >
                    <option value="">-- Select a Supplier --</option>
                    {settledSuppliers.map(supplier => (
                      <option key={supplier.supplier_id} value={supplier.supplier_id}>
                        {supplier.supplier_name} ({supplier.entry_count} entries, {supplier.settlement_count} settlements){supplier.is_deleted ? ' [DELETED]' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Show selected supplier details */}
                {selectedSupplier && (
                  <div className="p-3 bg-gray-50 dark:bg-gray-700/50 rounded-lg">
                    {(() => {
                      const supp = settledSuppliers.find(s => s.supplier_id === selectedSupplier);
                      if (!supp) return null;
                      return (
                        <div className="text-sm text-gray-600 dark:text-gray-400 space-y-1">
                          <div className="flex justify-between">
                            <span>Entries to delete:</span>
                            <span className="font-medium text-gray-900 dark:text-white">{supp.entry_count}</span>
                          </div>
                          <div className="flex justify-between">
                            <span>Settlements to delete:</span>
                            <span className="font-medium text-gray-900 dark:text-white">{supp.settlement_count}</span>
                          </div>
                          {supp.is_deleted && (
                            <div className="flex items-center gap-1 text-amber-600 dark:text-amber-400 mt-2">
                              <UserX className="w-4 h-4" />
                              <span>Supplier was deleted but still has data</span>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                )}

                <Button
                  onClick={handlePurge}
                  disabled={!selectedSupplier || loading}
                  className="w-full bg-gradient-to-r from-red-600 to-red-700 hover:from-red-700 hover:to-red-800 text-white font-semibold py-3 px-6 rounded-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 text-base shadow-lg"
                >
                  {loading ? (
                    <>
                      <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white"></div>
                      <span>Purging Data...</span>
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-5 h-5" />
                      <span>Purge All Data</span>
                    </>
                  )}
                </Button>
              </div>
            )}
          </div>
        </Card>

        {/* Purge Result Card */}
        {purgeResult && (
          <Card className="bg-gradient-to-br from-green-50 to-emerald-50 dark:from-green-900/20 dark:to-emerald-900/20 border-2 border-green-300 dark:border-green-700 shadow-xl animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div className="p-4 sm:p-6">
              <div className="flex items-start gap-3 sm:gap-4">
                <CheckCircle className="w-6 h-6 sm:w-8 sm:h-8 text-green-600 dark:text-green-400 flex-shrink-0 mt-1" />
                <div className="flex-1 min-w-0">
                  <h3 className="text-lg sm:text-xl font-bold text-green-900 dark:text-green-100 mb-3">
                    ✅ Purge Successful!
                  </h3>
                  <div className="bg-white dark:bg-gray-800 rounded-lg p-4 space-y-2">
                    <div className="flex items-center justify-between text-sm sm:text-base">
                      <span className="text-gray-600 dark:text-gray-400">Supplier:</span>
                      <span className="font-semibold text-gray-900 dark:text-gray-100">
                        {purgeResult.supplier_name}
                      </span>
                    </div>
                    <div className="border-t border-gray-200 dark:border-gray-700 my-2"></div>
                    <div className="grid grid-cols-3 gap-4 text-center">
                      <div>
                        <div className="text-2xl font-bold text-blue-600 dark:text-blue-400">
                          {purgeResult.deleted_entries}
                        </div>
                        <div className="text-xs text-gray-600 dark:text-gray-400 mt-1">Entries</div>
                      </div>
                      <div>
                        <div className="text-2xl font-bold text-purple-600 dark:text-purple-400">
                          {purgeResult.deleted_settlements}
                        </div>
                        <div className="text-xs text-gray-600 dark:text-gray-400 mt-1">Settlements</div>
                      </div>
                      <div>
                        <div className="text-2xl font-bold text-amber-600 dark:text-amber-400">
                          {purgeResult.deleted_images}
                        </div>
                        <div className="text-xs text-gray-600 dark:text-gray-400 mt-1">Images</div>
                      </div>
                    </div>
                  </div>
                  <p className="text-sm text-green-700 dark:text-green-300 mt-3 text-center">
                    ✨ Form refreshed and ready for next purge
                  </p>
                </div>
              </div>
            </div>
          </Card>
        )}

        {/* Info Card */}
        <Card className="bg-gradient-to-br from-blue-50 to-indigo-50 dark:from-blue-900/20 dark:to-indigo-900/20 border border-blue-200 dark:border-blue-800">
          <div className="p-4 sm:p-6">
            <div className="flex items-start gap-3">
              <FileX className="w-6 h-6 text-blue-600 dark:text-blue-400 flex-shrink-0 mt-1" />
              <div className="text-sm sm:text-base text-blue-800 dark:text-blue-200">
                <p className="font-semibold mb-2">What gets deleted:</p>
                <ul className="list-disc list-inside space-y-1 ml-2">
                  <li>All jewellery entry records (regardless of pagination)</li>
                  <li>All settlement transaction records</li>
                  <li>All voucher and jewellery images from cloud</li>
                  <li>All cached ledger data for the supplier</li>
                </ul>
                <p className="mt-3 text-xs sm:text-sm text-blue-700 dark:text-blue-300">
                  💡 <strong>Tip:</strong> Use this to archive old accounts and keep your system clean and fast.
                </p>
              </div>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
};

export default PurgeModule;