import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { get, del } from "../utils/api";
import { Card } from "../components/ui/card";
import { Button } from "../components/ui/button";
import { toast } from "sonner";
import {
  Trash2,
  AlertTriangle,
  CheckCircle,
  Database,
  FileX,
  Image as ImageIcon,
  Archive,
  ShieldAlert,
  Eye,
} from "lucide-react";

/**
 * Supplier Hard Purge — admin-only.
 *
 * Two-step flow:
 *  1. Pick a supplier → PREVIEW shows exactly what will be deleted, archived,
 *     copied to the permanent gallery folder, and kept.
 *  2. Type the supplier's exact name, then confirm in a second dialog.
 *
 * What the backend does (in order):
 *  - Uploads a permanent JSON archive of everything (R2: supplier-purge-archives/)
 *  - Copies every jewellery image to the permanent gallery (R2: supplier-galleries/{id}/)
 *  - Hard-deletes entries/settlements/returns/approvals in ONE Mongo transaction
 *    (shared entries keep other suppliers' items — only this supplier's rows vanish)
 *  - Deletes all voucher images/PDFs from R2 (jewellery images are kept)
 *  - Balance becomes 0 by construction. Undo = restore from the archive JSON.
 */
const SupplierPurge = () => {
  const navigate = useNavigate();
  const [suppliers, setSuppliers] = useState([]);
  const [supplierId, setSupplierId] = useState("");
  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [confirmName, setConfirmName] = useState("");
  const [passcode, setPasscode] = useState("");
  const [finalConfirmOpen, setFinalConfirmOpen] = useState(false);
  const [dataLoading, setDataLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const response = await get("/suppliers?include_deleted=true&page_size=500");
        setSuppliers(response.data?.items || []);
      } catch (error) {
        toast.error("Failed to load suppliers");
      } finally {
        setDataLoading(false);
      }
    })();
  }, []);

  const selectedSupplier = suppliers.find((s) => s.id === supplierId);

  useEffect(() => {
    setPreview(null);
    setConfirmName("");
    setFinalConfirmOpen(false);
    if (!supplierId) return;
    setPreviewLoading(true);
    (async () => {
      try {
        const response = await get(`/suppliers/${supplierId}/purge-preview`);
        setPreview(response.data);
      } catch (error) {
        toast.error(
          error.response?.data?.detail || "Failed to load purge preview"
        );
        setPreview(null);
      } finally {
        setPreviewLoading(false);
      }
    })();
  }, [supplierId]);

  const passcodeOk = passcode.trim().length >= 4;

  const handleFinalPurge = async () => {
    setLoading(true);
    try {
      const response = await del(
        `/suppliers/${supplierId}/hard-purge?passcode=${encodeURIComponent(passcode.trim())}`
      );
      setResult(response.data);
      toast.success(`${preview.supplier.name} hard-purged. Ledger is now 0g / ₹0.`);
      setPreview(null);
      setConfirmName("");
      setPasscode("");
      setFinalConfirmOpen(false);
      setSupplierId("");
    } catch (error) {
      toast.error(error.response?.data?.detail || "Purge failed");
    } finally {
      setLoading(false);
    }
  };

  const startConfirm = () => {
    if (!preview) return;
    setConfirmName("");
    setFinalConfirmOpen(true);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-stone-50 to-neutral-100 dark:from-gray-900 dark:via-gray-800 dark:to-gray-900">
      {/* Header */}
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
              <ShieldAlert className="w-8 h-8" />
            </div>
            <div>
              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight">
                Supplier Hard Purge
              </h1>
              <p className="text-red-100 mt-1 text-sm sm:text-base">
                Force zero → gallery images saved → everything else deleted forever.
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="container mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {/* Warning */}
        <Card className="bg-gradient-to-br from-amber-50 to-orange-50 dark:from-amber-900/20 dark:to-orange-900/20 border-2 border-amber-300 dark:border-amber-700">
          <div className="p-4 sm:p-6">
            <div className="flex items-start gap-3 sm:gap-4">
              <AlertTriangle className="w-6 h-6 sm:w-8 sm:h-8 text-amber-600 flex-shrink-0 mt-1" />
              <div className="text-sm sm:text-base text-amber-800 space-y-1">
                <p className="font-bold text-lg">Read this first</p>
                <p>
                  Hard purge <strong>permanently deletes</strong> the supplier's
                  entire ledger: jewellery entries, settlements, supplier
                  returns, pending approvals. <strong>NOT undoable.</strong>
                </p>
                <p>
                  Before deleting, the system automatically copies every
                  jewellery photo to the permanent{" "}
                  <code className="text-xs bg-black/5 px-1 rounded">
                    supplier-galleries/
                  </code>{" "}
                  folder in cloud storage — <strong>images only, nothing else</strong>{" "}
                  survives. Then everything is deleted: ledger records from the
                  database, voucher images/PDFs from cloud storage.
                </p>
              </div>
            </div>
          </div>
        </Card>

        {/* Supplier picker */}
        <Card className="bg-white dark:bg-gray-800 shadow-xl">
          <div className="p-4 sm:p-6 space-y-4">
            <div className="flex items-center gap-3">
              <Database className="w-6 h-6 text-red-600" />
              <h2 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-gray-100">
                Step 1 — Choose supplier
              </h2>
            </div>
            {dataLoading ? (
              <div className="text-center py-8">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-red-600 mx-auto" />
              </div>
            ) : (
              <select
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
                disabled={loading}
                className="w-full px-4 py-3 border-2 border-gray-300 rounded-lg bg-white focus:border-red-500 focus:ring-2 focus:ring-red-200 transition-colors"
              >
                <option value="">
                  -- Select a supplier ({suppliers.length} total) --
                </option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {s.deleted_at ? " [deleted]" : ""}
                  </option>
                ))}
              </select>
            )}
          </div>
        </Card>

        {/* Preview */}
        {supplierId && (
          <Card className="bg-white shadow-xl">
            <div className="p-4 sm:p-6 space-y-4">
              <div className="flex items-center gap-3">
                <Eye className="w-6 h-6 text-blue-600" />
                <h2 className="text-xl sm:text-2xl font-bold text-gray-900">
                  Step 2 — Review exactly what happens
                </h2>
              </div>
              {previewLoading ? (
                <div className="text-center py-8">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mx-auto" />
                </div>
              ) : preview ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                    <div className="p-3 bg-red-50 rounded-lg border border-red-200">
                      <div className="text-2xl font-bold text-red-700">
                        {preview.hard_delete.jewellery_entries}
                      </div>
                      <div className="text-xs text-gray-600 mt-1">
                        Jewellery entries
                      </div>
                    </div>
                    <div className="p-3 bg-red-50 rounded-lg border border-red-200">
                      <div className="text-2xl font-bold text-red-700">
                        {preview.hard_delete.settlements}
                      </div>
                      <div className="text-xs text-gray-600 mt-1">
                        Settlements
                      </div>
                    </div>
                    <div className="p-3 bg-red-50 rounded-lg border border-red-200">
                      <div className="text-2xl font-bold text-red-700">
                        {preview.hard_delete.supplier_returns}
                      </div>
                      <div className="text-xs text-gray-600 mt-1">
                        Supplier returns
                      </div>
                    </div>
                    <div className="p-3 bg-red-50 rounded-lg border border-red-200">
                      <div className="text-2xl font-bold text-red-700">
                        {preview.hard_delete.pending_approvals}
                      </div>
                      <div className="text-xs text-gray-600 mt-1">
                        Pending approvals
                      </div>
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3 text-sm">
                    <div className="p-3 bg-blue-50 rounded-lg border border-blue-200">
                      <div className="flex items-center gap-2 font-semibold text-blue-900">
                        <Archive className="w-4 h-4" /> Gallery (only survivor)
                      </div>
                      <p className="text-blue-800 mt-1">
                        {preview.r2.jewellery_images_to_copy_to_gallery}{" "}
                        jewellery photo(s) copied to{" "}
                        <span className="font-mono text-xs">
                          {preview.kept.gallery_folder}
                        </span>{" "}
                        — nothing else is saved
                      </p>
                    </div>
                    <div className="p-3 bg-green-50 rounded-lg border border-green-200">
                      <div className="flex items-center gap-2 font-semibold text-green-900">
                        <ImageIcon className="w-4 h-4" /> Gallery (permanent)
                      </div>
                      <p className="text-green-800 mt-1">
                        {preview.r2.jewellery_images_to_copy_to_gallery}{" "}
                        jewellery photo(s) copied to{" "}
                        <span className="font-mono text-xs">
                          {preview.kept.gallery_folder}
                        </span>
                      </p>
                    </div>
                    <div className="p-3 bg-orange-50 rounded-lg border border-orange-200">
                      <div className="flex items-center gap-2 font-semibold text-orange-900">
                        <FileX className="w-4 h-4" /> Vouchers deleted from R2
                      </div>
                      <p className="text-orange-800 mt-1">
                        {preview.r2.voucher_files_to_delete} voucher image(s)/PDF(s)
                        removed from cloud storage
                      </p>
                    </div>
                    <div className="p-3 bg-gray-50 rounded-lg border border-gray-200">
                      <div className="font-semibold text-gray-900">
                        Kept untouched
                      </div>
                      <p className="text-gray-700 mt-1">
                        Audit logs forever
                        {preview.kept.stock_items > 0 &&
                          `, ${preview.kept.stock_items} stock item(s) referencing this supplier (live inventory)`}
                        {preview.hard_delete.shared_entries_rebalanced > 0 &&
                          `, ${preview.hard_delete.shared_entries_rebalanced} shared entry(ies) rebalanced (other suppliers' items preserved)`}
                      </p>
                    </div>
                  </div>

                  <div className="p-3 bg-yellow-50 border border-yellow-300 rounded-lg text-sm text-yellow-900">
                    <strong>Balance after purge:</strong>{" "}
                    {preview.balance_if_purged_now.total_fine_pending}g fine / ₹
                    {preview.balance_if_purged_now.total_cash_pending} cash —
                    zero by construction because the books themselves are
                    removed.
                  </div>

                  {/* Step 3: typed confirmation */}
                  <div className="border-t pt-4 space-y-3">
                    <h3 className="font-bold text-gray-900">
                      Step 3 — Enter the purge passcode to unlock the button
                    </h3>
                    <input
                      type="password"
                      inputMode="numeric"
                      value={passcode}
                      onChange={(e) => setPasscode(e.target.value)}
                      placeholder="Purge passcode"
                      disabled={loading}
                      className="w-full px-4 py-3 border-2 border-gray-300 rounded-lg focus:border-red-500 focus:ring-2 focus:ring-red-200"
                    />
                    {preview.balance_if_purged_now &&
                      (preview.balance_if_purged_now.total_fine_pending !== 0 ||
                        preview.balance_if_purged_now.total_cash_pending !== 0) && (
                        <div className="p-3 bg-orange-50 border border-orange-300 rounded-lg text-sm text-orange-900">
                          <strong>Force mode:</strong> current balance is{" "}
                          {preview.balance_if_purged_now.total_fine_pending}g / ₹
                          {preview.balance_if_purged_now.total_cash_pending}.
                          The passcode forces the purge anyway — final values
                          become 0g / ₹0 (anything owed or overpaid disappears
                          with the ledger).
                        </div>
                      )}
                    <Button
                      onClick={startConfirm}
                      disabled={!passcodeOk || loading}
                      className="w-full bg-gradient-to-r from-red-600 to-red-700 hover:from-red-700 hover:to-red-800 text-white font-semibold py-3 shadow-lg"
                    >
                      <Trash2 className="w-5 h-5 mr-2" />
                      {loading
                        ? "Purging..."
                        : `Force Purge ${preview.supplier.name} Forever`}
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          </Card>
        )}

        {/* Final confirm modal */}
        {finalConfirmOpen && preview && (
          <div
            className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4"
            onClick={() => !loading && setFinalConfirmOpen(false)}
          >
            <div
              className="bg-white rounded-xl shadow-2xl max-w-md w-full p-6 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-3">
                <ShieldAlert className="w-8 h-8 text-red-600" />
                <h3 className="text-xl font-bold text-gray-900">
                  Final confirmation
                </h3>
              </div>
              <p className="text-sm text-gray-700">
                This will <strong>permanently delete</strong> {preview.hard_delete.jewellery_entries}{" "}
                entries, {preview.hard_delete.settlements} settlements,{" "}
                {preview.hard_delete.supplier_returns} returns for{" "}
                <strong>{preview.supplier.name}</strong> and force the ledger to{" "}
                <strong>0g / ₹0</strong>. Only the jewellery photos survive in
                the gallery folder.
              </p>
              <p className="text-sm font-semibold text-red-700">
                Are you absolutely sure? This cannot be undone.
              </p>
              <div className="flex gap-3 justify-end">
                <Button
                  variant="outline"
                  onClick={() => setFinalConfirmOpen(false)}
                  disabled={loading}
                >
                  Cancel
                </Button>
                <Button
                  onClick={handleFinalPurge}
                  disabled={loading}
                  className="bg-red-600 hover:bg-red-700 text-white"
                >
                  {loading ? "Purging..." : "Yes, purge forever"}
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Result */}
        {result && (
          <Card className="bg-gradient-to-br from-green-50 to-emerald-50 border-2 border-green-300 shadow-xl">
            <div className="p-4 sm:p-6">
              <div className="flex items-start gap-3 sm:gap-4">
                <CheckCircle className="w-8 h-8 text-green-600 flex-shrink-0 mt-1" />
                <div className="flex-1">
                  <h3 className="text-lg sm:text-xl font-bold text-green-900 mb-3">
                    ✅ Purge complete
                  </h3>
                  <div className="bg-white rounded-lg p-4 text-sm space-y-1">
                    <div>
                      <strong>Deleted:</strong> {result.deleted.entries}{" "}
                      entries ({result.deleted.shared_entries_rebalanced}{" "}
                      shared entries rebalanced), {result.deleted.settlements}{" "}
                      settlements, {result.deleted.returns} returns,{" "}
                      {result.deleted.approvals} approvals
                    </div>
                    <div>
                      <strong>Gallery:</strong> {result.gallery_images} photo(s)
                      saved to{" "}
                      <span className="font-mono text-xs">
                        {result.gallery_prefix}
                      </span>
                    </div>
                    <div>
                      <strong>Vouchers deleted from R2:</strong>{" "}
                      {result.r2_voucher_files_deleted}
                      {result.r2_voucher_files_failed > 0 && (
                        <span className="text-orange-700">
                          {" "}
                          ({result.r2_voucher_files_failed} failed — retry-safe,
                          see logs)
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
};

export default SupplierPurge;
