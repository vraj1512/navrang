import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { get, del } from "../utils/api";
import { Card } from "../components/ui/card";
import { Label } from "../components/ui/label";
import { Button } from "../components/ui/button";
import { toast } from "sonner";
import ConfirmDialog from "../components/ConfirmDialog";
import { Trash2, AlertTriangle, CheckCircle, Database, FileX, UserX } from "lucide-react";

const PurgeModule = () => {
  const navigate = useNavigate();
  const [settledSuppliers, setSettledSuppliers] = useState([]);
  const [selectedSupplier, setSelectedSupplier] = useState("");
  const [loading, setLoading] = useState(false);
  const [purgeResult, setPurgeResult] = useState(null);
  const [dataLoading, setDataLoading] = useState(true);
  const [rejectedBusy, setRejectedBusy] = useState(false);
  const [rejectedResult, setRejectedResult] = useState(null);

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

  const handlePurgeRejected = () => {
    setConfirmDialog({
      open: true,
      title: '⚠️ Delete ALL rejected approvals',
      description: 'This permanently deletes every REJECTED pending approval and its voucher/jewellery/settlement images from cloud storage.\n\n⚠️ THIS ACTION CANNOT BE UNDONE!\n\nApproved and pending approvals are not touched. Continue?',
      confirmText: 'Delete rejected approvals',
      confirmVariant: 'destructive',
      onConfirm: async () => {
        setConfirmDialog((d) => ({ ...d, open: false }));
        setRejectedBusy(true);
        try {
          const res = await del('/purge/rejected-approvals');
          const data = res.data || res;
          setRejectedResult(data);
          toast.success(`Cleaned ${data.deleted_approvals ?? 0} rejected approvals · ${data.deleted_images ?? 0} images removed`);
        } catch (error) {
          toast.error(error?.response?.data?.detail || 'Failed to purge rejected approvals');
        } finally {
          setRejectedBusy(false);
        }
      },
    });
  };

  const handlePurge = () => {
    if (!selectedSupplier) {
      toast.error("Please select a supplier to purge");
      return;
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
    <div className="min-h-screen bg-muted">
      <ConfirmDialog {...confirmDialog} onClose={() => setConfirmDialog({ ...confirmDialog, open: false })} />

      {/* Modern Header */}
      <div className="bg-destructive text-white shadow-card-lg">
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
              <p className="text-destructive mt-1 text-sm sm:text-base">
                Permanent deletion for settled supplier accounts
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="container mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {/* Warning Card */}
        <Card className="bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] border-2 border-[#D9C9A8] dark:border-[#6B5836]">
          <div className="p-4 sm:p-6">
            <div className="flex items-start gap-3 sm:gap-4">
              <AlertTriangle className="w-6 h-6 sm:w-8 sm:h-8 text-[#7A591D] dark:text-[#C89B4B] flex-shrink-0 mt-1" />
              <div className="flex-1 min-w-0">
                <h3 className="text-lg sm:text-xl font-bold text-[#7A591D] dark:text-[#E9D9B4] mb-2">
                  ⚠️ Critical Warning
                </h3>
                <div className="text-sm sm:text-base text-[#7A591D] dark:text-[#C89B4B] space-y-2">
                  <p>
                    This module <strong>permanently deletes ALL transaction data</strong> for suppliers with <strong className="text-[#7A591D] dark:text-[#E9D9B4]">zero balance</strong> (0g fine and ₹0 cash).
                  </p>
                  <ul className="list-disc list-inside space-y-1 ml-2">
                    <li>Deletes <strong>ALL</strong> jewellery entries (no pagination limits)</li>
                    <li>Deletes <strong>ALL</strong> settlements</li>
                    <li>Deletes <strong>ALL</strong> images from cloud storage</li>
                  </ul>
                  <p className="font-bold text-destructive mt-3">
                    ⛔ THIS ACTION CANNOT BE UNDONE!
                  </p>
                </div>
              </div>
            </div>
          </div>
        </Card>

        {/* Main Selection Card */}
        <Card className="bg-white dark:bg-stone-800 shadow-card-lg">
          <div className="p-4 sm:p-6">
            <div className="flex items-center gap-3 mb-6">
              <Database className="w-6 h-6 text-destructive" />
              <h2 className="text-xl sm:text-2xl font-bold text-stone-900 dark:text-stone-100">
                Select Settled Supplier
              </h2>
            </div>

            {dataLoading ? (
              <div className="text-center py-12">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[hsl(var(--destructive)/0.3)] mx-auto mb-4"></div>
                <p className="text-stone-500 dark:text-stone-400">Checking for eligible suppliers...</p>
              </div>
            ) : settledSuppliers.length === 0 ? (
              <div className="text-center py-12">
                <CheckCircle className="w-16 h-16 text-[hsl(var(--success))] mx-auto mb-4" />
                <p className="text-xl font-semibold text-stone-700 dark:text-stone-300 mb-2">
                  All Caught Up!
                </p>
                <p className="text-stone-500 dark:text-stone-400">
                  No settled suppliers found. Only suppliers with 0g fine and ₹0 cash can be purged.
                </p>
              </div>
            ) : (
              <div className="space-y-6">
                <div>
                  <Label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2 block">
                    Choose Supplier (showing {settledSuppliers.length} settled account{settledSuppliers.length !== 1 ? 's' : ''})
                  </Label>
                  <select
                    value={selectedSupplier}
                    onChange={(e) => setSelectedSupplier(e.target.value)}
                    className="w-full px-4 py-3 border-2 border-stone-300 dark:border-stone-600 rounded-lg bg-white dark:bg-stone-700 text-stone-900 dark:text-stone-100 focus:border-[hsl(var(--destructive)/0.3)] focus:ring-2 focus:ring-red-200 dark:focus:ring-red-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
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
                  <div className="p-3 bg-stone-50 dark:bg-stone-700/50 rounded-lg">
                    {(() => {
                      const supp = settledSuppliers.find(s => s.supplier_id === selectedSupplier);
                      if (!supp) return null;
                      return (
                        <div className="text-sm text-stone-600 dark:text-stone-400 space-y-1">
                          <div className="flex justify-between">
                            <span>Entries to delete:</span>
                            <span className="font-medium text-stone-900 dark:text-white">{supp.entry_count}</span>
                          </div>
                          <div className="flex justify-between">
                            <span>Settlements to delete:</span>
                            <span className="font-medium text-stone-900 dark:text-white">{supp.settlement_count}</span>
                          </div>
                          {supp.is_deleted && (
                            <div className="flex items-center gap-1 text-[#7A591D] dark:text-[#C89B4B] mt-2">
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
                  className="w-full bg-destructive text-white font-semibold py-3 px-6 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 text-base shadow-lg"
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
          <Card className="bg-[hsl(var(--success)/0.08)] border-2 border-[hsl(var(--success)/0.3)] dark:border-[hsl(var(--success)/0.3)] shadow-card-lg animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div className="p-4 sm:p-6">
              <div className="flex items-start gap-3 sm:gap-4">
                <CheckCircle className="w-6 h-6 sm:w-8 sm:h-8 text-[hsl(var(--success))] flex-shrink-0 mt-1" />
                <div className="flex-1 min-w-0">
                  <h3 className="text-lg sm:text-xl font-bold text-[hsl(var(--success))] mb-3">
                    ✅ Purge Successful!
                  </h3>
                  <div className="bg-white dark:bg-stone-800 rounded-lg p-4 space-y-2">
                    <div className="flex items-center justify-between text-sm sm:text-base">
                      <span className="text-stone-600 dark:text-stone-400">Supplier:</span>
                      <span className="font-semibold text-stone-900 dark:text-stone-100">
                        {purgeResult.supplier_name}
                      </span>
                    </div>
                    <div className="border-t border-stone-200 dark:border-stone-700 my-2"></div>
                    <div className="grid grid-cols-3 gap-4 text-center">
                      <div>
                        <div className="text-2xl font-bold text-[#5C4A3F] dark:text-[#CBBBA9]">
                          {purgeResult.deleted_entries}
                        </div>
                        <div className="text-xs text-stone-600 dark:text-stone-400 mt-1">Entries</div>
                      </div>
                      <div>
                        <div className="text-2xl font-bold text-[#5C4A3F] dark:text-[#CBBBA9]">
                          {purgeResult.deleted_settlements}
                        </div>
                        <div className="text-xs text-stone-600 dark:text-stone-400 mt-1">Settlements</div>
                      </div>
                      <div>
                        <div className="text-2xl font-bold text-[#7A591D] dark:text-[#C89B4B]">
                          {purgeResult.deleted_images}
                        </div>
                        <div className="text-xs text-stone-600 dark:text-stone-400 mt-1">Images</div>
                      </div>
                    </div>
                  </div>
                  <p className="text-sm text-[hsl(var(--success))] mt-3 text-center">
                    ✨ Form refreshed and ready for next purge
                  </p>
                </div>
              </div>
            </div>
          </Card>
        )}

        {/* Rejected approvals cleanup */}
        <Card className="border-2 border-[#D9C9A8] dark:border-[#4A3D2A]">
          <div className="p-4 sm:p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <UserX className="w-6 h-6 text-[#7A591D] dark:text-[#C89B4B] flex-shrink-0 mt-0.5" />
                <div>
                  <h3 className="font-display text-base sm:text-lg font-semibold text-stone-900 dark:text-stone-100">Rejected approvals cleanup</h3>
                  <p className="text-xs sm:text-sm text-stone-500 dark:text-stone-400 mt-1">
                    Rejected entries keep their voucher and jewellery images in cloud storage. Remove them all in one go — approved and pending approvals stay untouched.
                  </p>
                  {rejectedResult && (
                    <p className="text-xs font-semibold text-[hsl(var(--success))] mt-2">
                      ✅ Last run: {rejectedResult.deleted_approvals ?? 0} approvals · {rejectedResult.deleted_images ?? 0} images
                      {rejectedResult.breakdown ? ` (vouchers ${rejectedResult.breakdown.voucher_images ?? 0}, jewellery ${rejectedResult.breakdown.jewellery_images ?? 0}, settlements ${rejectedResult.breakdown.settlement_images ?? 0})` : ''}
                    </p>
                  )}
                </div>
              </div>
              <Button
                variant="outline"
                onClick={handlePurgeRejected}
                disabled={rejectedBusy}
                className="border-destructive text-destructive hover:bg-[hsl(var(--destructive)/0.08)] flex-shrink-0"
              >
                <Trash2 className="w-4 h-4 mr-2" />
                {rejectedBusy ? 'Cleaning…' : 'Purge rejected'}
              </Button>
            </div>
          </div>
        </Card>

        {/* Info Card */}
        <Card className="bg-muted border border-border">
          <div className="p-4 sm:p-6">
            <div className="flex items-start gap-3">
              <FileX className="w-6 h-6 text-[#5C4A3F] dark:text-[#CBBBA9] flex-shrink-0 mt-1" />
              <div className="text-sm sm:text-base text-[#5C4A3F] dark:text-[#A08D7B]">
                <p className="font-semibold mb-2">What gets deleted:</p>
                <ul className="list-disc list-inside space-y-1 ml-2">
                  <li>All jewellery entry records (regardless of pagination)</li>
                  <li>All settlement transaction records</li>
                  <li>All voucher and jewellery images from cloud</li>
                  <li>All cached ledger data for the supplier</li>
                </ul>
                <p className="mt-3 text-xs sm:text-sm text-[#5C4A3F] dark:text-[#A08D7B]">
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
