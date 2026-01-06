import React, { useState } from 'react';
import { Card } from '../ui/card';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../ui/dialog';
import { toast } from 'sonner';
import apiClient from '../../utils/api';
import {
  ChevronDown,
  ChevronUp,
  Download,
  Calculator,
  Package,
  DollarSign,
  Scale,
  FileText,
  ExternalLink,
  CheckCircle,
  Image as ImageIcon,
  Eye,
  Trash2
} from 'lucide-react';
import { convertToApiUrl } from '../../utils/imageUtils';

/**
 * 🎨 IMPROVED LEDGER DISPLAY
 *
 * Features:
 * - Expandable entries with grouped items
 * - Unique IDs for everything (E-abc123, S-xyz789, RV-def456)
 * - Verify Calculation button with breakdown
 * - PDF downloads for returns
 * - Links from returns to original entries
 */
const ImprovedLedgerDisplay = ({ ledgerData, onRefresh }) => {
  const [expandedEntries, setExpandedEntries] = useState(new Set());
  const [showCalculation, setShowCalculation] = useState(false);
  const [imageModal, setImageModal] = useState({ open: false, url: '', title: '' });

  if (!ledgerData) return null;

  // View image in modal
  const viewImage = (url, title) => {
    setImageModal({ open: true, url: convertToApiUrl(url), title });
  };

  const { entries = [], settlements = [], returns = [], calculation_breakdown } = ledgerData;

  // Toggle entry expansion
  const toggleEntry = (entryId) => {
    const newExpanded = new Set(expandedEntries);
    if (newExpanded.has(entryId)) {
      newExpanded.delete(entryId);
    } else {
      newExpanded.add(entryId);
    }
    setExpandedEntries(newExpanded);
  };

  // Download return PDF
  const downloadReturnPDF = async (returnId) => {
    try {
      const response = await apiClient.get(`/supplier-returns/${returnId}/pdf`, {
        responseType: 'blob'
      });

      const blob = new Blob([response.data], { type: 'application/pdf' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `return_${returnId.slice(-6)}_${new Date().toISOString().split('T')[0]}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);

      toast.success('Return voucher PDF downloaded successfully!');
    } catch (error) {
      console.error('Error downloading return PDF:', error);
      toast.error('Failed to download PDF. Please try again.');
    }
  };

  // Delete return
  const deleteReturn = async (returnId, returnShortId) => {
    if (!window.confirm(`Are you sure you want to delete return ${returnShortId}? This will recalculate the ledger balance.`)) {
      return;
    }

    try {
      await apiClient.delete(`/supplier-returns/${returnId}`);
      toast.success(`Return ${returnShortId} deleted successfully! Refreshing ledger...`);

      // Refresh ledger data
      setTimeout(() => {
        onRefresh();
      }, 500);
    } catch (error) {
      console.error('Error deleting return:', error);
      toast.error('Failed to delete return. Please try again.');
    }
  };

  // Scroll to entry
  const scrollToEntry = (entryId) => {
    const element = document.getElementById(`entry-${entryId}`);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'center' });
      element.classList.add('ring-4', 'ring-blue-400');
      setTimeout(() => {
        element.classList.remove('ring-4', 'ring-blue-400');
      }, 2000);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header with Verify Button */}
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-bold text-gray-900">Transaction Details</h2>
        <Button
          onClick={() => setShowCalculation(true)}
          className="bg-gradient-to-r from-blue-600 to-indigo-600 text-white hover:from-blue-700 hover:to-indigo-700"
        >
          <Calculator className="w-4 h-4 mr-2" />
          Verify Calculation
        </Button>
      </div>

      {/* JEWELLERY ENTRIES */}
      {entries.length > 0 && (
        <div>
          <h3 className="text-xl font-bold text-purple-700 mb-4 flex items-center gap-2">
            <Package className="w-5 h-5" />
            Jewellery Entries ({entries.length})
          </h3>
          <div className="space-y-3">
            {entries.map((entry) => {
              const isExpanded = expandedEntries.has(entry.entry_id);
              return (
                <Card
                  key={entry.entry_id}
                  id={`entry-${entry.entry_id}`}
                  className="bg-gradient-to-br from-purple-50 to-pink-50 border-2 border-purple-200 transition-all"
                >
                  {/* Entry Header */}
                  <div
                    className="p-4 cursor-pointer hover:bg-white/50 transition-colors"
                    onClick={() => toggleEntry(entry.entry_id)}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-4">
                        <div className="w-12 h-12 bg-gradient-to-br from-purple-500 to-pink-500 rounded-xl flex items-center justify-center text-white text-2xl shadow-lg">
                          📦
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <Badge className="bg-purple-600 text-white font-mono">
                              {entry.entry_short_id}
                            </Badge>
                            <span className="text-sm text-gray-600">
                              {new Date(entry.entry_date).toLocaleDateString('en-IN', {
                                day: 'numeric',
                                month: 'short',
                                year: 'numeric'
                              })}
                            </span>
                          </div>
                          <div className="flex items-center gap-4 mt-1">
                            <div className="flex items-center gap-1 text-amber-700">
                              <Scale className="w-4 h-4" />
                              <span className="font-bold">+{entry.entry_fine_total.toFixed(3)}g</span>
                            </div>
                            {entry.entry_cash_total > 0 && (
                              <div className="flex items-center gap-1 text-green-700">
                                <DollarSign className="w-4 h-4" />
                                <span className="font-bold">+₹{entry.entry_cash_total.toLocaleString()}</span>
                              </div>
                            )}
                            <Badge variant="outline" className="text-xs">
                              {entry.items.length} {entry.items.length === 1 ? 'item' : 'items'}
                            </Badge>
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {entry.created_by_name && (
                          <span className="text-xs text-gray-500">by {entry.created_by_name}</span>
                        )}
                        {isExpanded ? (
                          <ChevronUp className="w-5 h-5 text-gray-600" />
                        ) : (
                          <ChevronDown className="w-5 h-5 text-gray-600" />
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Expanded Items */}
                  {isExpanded && (
                    <div className="px-4 pb-4 space-y-2 border-t border-purple-200">
                      {entry.items.map((item, idx) => (
                        <div
                          key={idx}
                          className="bg-white rounded-lg p-3 border border-purple-100"
                        >
                          <div className="flex items-start justify-between mb-2">
                            <div>
                              <Badge className="bg-purple-100 text-purple-800 font-mono text-xs">
                                {item.item_id}
                              </Badge>
                              {item.item_description && (
                                <p className="text-sm text-gray-700 mt-1">{item.item_description}</p>
                              )}
                            </div>
                          </div>
                          <div className="grid grid-cols-2 md:grid-cols-5 gap-2 text-sm">
                            <div>
                              <p className="text-gray-500 text-xs">Purity</p>
                              <p className="font-bold">{item.purity}%</p>
                            </div>
                            <div>
                              <p className="text-gray-500 text-xs">Gross Wt.</p>
                              <p className="font-bold">{item.gross_weight}g</p>
                            </div>
                            <div>
                              <p className="text-gray-500 text-xs">Net Wt.</p>
                              <p className="font-bold">{item.net_weight}g</p>
                            </div>
                            <div>
                              <p className="text-gray-500 text-xs">Fine Payable</p>
                              <p className="font-bold text-amber-700">{item.fine_payable.toFixed(3)}g</p>
                            </div>
                            {item.extra_charges > 0 && (
                              <div>
                                <p className="text-gray-500 text-xs">Extra Charges</p>
                                <p className="font-bold text-green-700">₹{item.extra_charges}</p>
                              </div>
                            )}
                          </div>

                          {/* Item Image Button */}
                          {item.jewellery_image && (
                            <div className="mt-2">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  viewImage(item.jewellery_image, `${item.item_id} - Image`);
                                }}
                                className="text-xs"
                              >
                                <ImageIcon className="w-3 h-3 mr-1" />
                                View Item Image
                              </Button>
                            </div>
                          )}
                        </div>
                      ))}

                      {/* Entry Voucher Images */}
                      {(entry.voucher_image || (entry.voucher_images && entry.voucher_images.length > 0)) && (
                        <div className="bg-blue-50 rounded p-3 border border-blue-200">
                          <p className="text-xs font-semibold text-blue-800 mb-2">Voucher Images:</p>
                          <div className="flex flex-wrap gap-2">
                            {entry.voucher_image && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  viewImage(entry.voucher_image, `${entry.entry_short_id} - Voucher`);
                                }}
                                className="text-xs bg-white"
                              >
                                <Eye className="w-3 h-3 mr-1" />
                                View Voucher
                              </Button>
                            )}
                            {entry.voucher_images && entry.voucher_images.map((img, idx) => (
                              <Button
                                key={idx}
                                size="sm"
                                variant="outline"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  viewImage(img, `${entry.entry_short_id} - Voucher ${idx + 1}`);
                                }}
                                className="text-xs bg-white"
                              >
                                <Eye className="w-3 h-3 mr-1" />
                                Voucher {idx + 1}
                              </Button>
                            ))}
                          </div>
                        </div>
                      )}

                      {entry.notes && (
                        <div className="bg-blue-50 rounded p-2 text-sm text-gray-700 italic">
                          📝 {entry.notes}
                        </div>
                      )}
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {/* SETTLEMENTS */}
      {settlements.length > 0 && (
        <div>
          <h3 className="text-xl font-bold text-green-700 mb-4 flex items-center gap-2">
            <CheckCircle className="w-5 h-5" />
            Settlements ({settlements.length})
          </h3>
          <div className="space-y-3">
            {settlements.map((settlement) => (
              <Card
                key={settlement.id}
                className="bg-gradient-to-br from-green-50 to-emerald-50 border-2 border-green-200 p-4"
              >
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 bg-gradient-to-br from-green-500 to-emerald-500 rounded-xl flex items-center justify-center text-white text-2xl shadow-lg">
                      💰
                    </div>
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <Badge className="bg-green-600 text-white font-mono">
                          {settlement.short_id}
                        </Badge>
                        <Badge variant="outline">{settlement.type}</Badge>
                        <span className="text-sm text-gray-600">
                          {new Date(settlement.date).toLocaleDateString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric'
                          })}
                        </span>
                      </div>
                      <p className="font-bold text-lg text-green-800">
                        -{settlement.amount_display}
                      </p>
                      {settlement.notes && (
                        <p className="text-sm text-gray-600 mt-1 italic">📝 {settlement.notes}</p>
                      )}
                    </div>
                  </div>
                  {settlement.created_by_name && (
                    <span className="text-xs text-gray-500">by {settlement.created_by_name}</span>
                  )}
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* SUPPLIER RETURNS */}
      {returns.length > 0 && (
        <div>
          <h3 className="text-xl font-bold text-red-700 mb-4 flex items-center gap-2">
            <Package className="w-5 h-5" />
            Supplier Returns ({returns.length})
          </h3>
          <div className="space-y-3">
            {returns.map((returnItem) => (
              <Card
                key={returnItem.id}
                className="bg-gradient-to-br from-red-50 to-orange-50 border-2 border-red-200 p-4"
              >
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-4 flex-1">
                    <div className="w-12 h-12 bg-gradient-to-br from-red-500 to-orange-500 rounded-xl flex items-center justify-center text-white text-2xl shadow-lg">
                      📦
                    </div>
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        <Badge className="bg-red-600 text-white font-mono">
                          {returnItem.short_id}
                        </Badge>
                        <Badge variant="outline" className="bg-red-100 text-red-800">
                          {returnItem.reason}
                        </Badge>
                        <span className="text-sm text-gray-600">
                          {new Date(returnItem.date).toLocaleDateString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric'
                          })}
                        </span>
                      </div>
                      <p className="font-bold text-lg text-red-800 mb-2">
                        -{returnItem.amount.toFixed(3)}g (Returned)
                      </p>

                      {/* Link to original entry */}
                      {returnItem.entry_short_id && (
                        <div className="flex items-center gap-2 text-sm text-blue-600 mb-2">
                          <FileText className="w-4 h-4" />
                          <span>From Entry:</span>
                          <button
                            onClick={() => scrollToEntry(returnItem.entry_id)}
                            className="font-mono font-bold hover:underline flex items-center gap-1"
                          >
                            {returnItem.entry_short_id}
                            <ExternalLink className="w-3 h-3" />
                          </button>
                          {returnItem.item_id && (
                            <>
                              <span>→ Item:</span>
                              <span className="font-mono font-bold">{returnItem.item_id}</span>
                            </>
                          )}
                        </div>
                      )}

                      {/* Item details */}
                      {returnItem.item_description && (
                        <p className="text-sm text-gray-700 mb-2">{returnItem.item_description}</p>
                      )}

                      <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-sm bg-white rounded p-2 border border-red-100">
                        <div>
                          <p className="text-gray-500 text-xs">Purity</p>
                          <p className="font-bold">{returnItem.purity}%</p>
                        </div>
                        <div>
                          <p className="text-gray-500 text-xs">Gross Wt.</p>
                          <p className="font-bold">{returnItem.gross_weight}g</p>
                        </div>
                        <div>
                          <p className="text-gray-500 text-xs">Net Wt.</p>
                          <p className="font-bold">{returnItem.net_weight}g</p>
                        </div>
                        <div>
                          <p className="text-gray-500 text-xs">Insurance</p>
                          <p className="font-bold">₹{returnItem.insurance_value.toLocaleString()}</p>
                        </div>
                      </div>

                      {/* Shipping details */}
                      <div className="flex items-center gap-4 mt-2 text-sm text-gray-600">
                        <div>
                          <span className="font-semibold">Courier:</span> {returnItem.courier}
                        </div>
                        {returnItem.tracking_number && returnItem.tracking_number !== 'N/A' && (
                          <div>
                            <span className="font-semibold">Tracking:</span>{' '}
                            <span className="font-mono">{returnItem.tracking_number}</span>
                          </div>
                        )}
                      </div>

                      {returnItem.notes && (
                        <p className="text-sm text-gray-600 mt-2 italic">📝 {returnItem.notes}</p>
                      )}
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex flex-col gap-2 items-end">
                    <Button
                      size="sm"
                      onClick={() => downloadReturnPDF(returnItem.id)}
                      className="bg-red-600 hover:bg-red-700 text-white"
                    >
                      <Download className="w-4 h-4 mr-1" />
                      PDF
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => deleteReturn(returnItem.id, returnItem.short_id)}
                      className="bg-red-800 hover:bg-red-900 text-white"
                    >
                      <Trash2 className="w-4 h-4 mr-1" />
                      Delete
                    </Button>
                    {returnItem.created_by_name && (
                      <span className="text-xs text-gray-500">by {returnItem.created_by_name}</span>
                    )}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* Calculation Breakdown Modal */}
      <Dialog open={showCalculation} onOpenChange={setShowCalculation}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="text-2xl flex items-center gap-2">
              <Calculator className="w-6 h-6 text-blue-600" />
              Calculation Verification
            </DialogTitle>
          </DialogHeader>

          {calculation_breakdown && (
            <div className="space-y-6">
              {/* Fine Metal Calculation */}
              <div className="bg-gradient-to-br from-amber-50 to-yellow-50 rounded-xl p-4 border-2 border-amber-200">
                <h3 className="text-lg font-bold text-amber-800 mb-3 flex items-center gap-2">
                  <Scale className="w-5 h-5" />
                  Fine Metal Balance
                </h3>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-gray-700">Total from Entries:</span>
                    <span className="font-bold text-amber-700">
                      +{calculation_breakdown.fine_calculation.total_from_entries.toFixed(3)}g
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-700">Total Settled:</span>
                    <span className="font-bold text-green-700">
                      -{calculation_breakdown.fine_calculation.total_settled.toFixed(3)}g
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-700">Total Returned:</span>
                    <span className="font-bold text-red-700">
                      -{calculation_breakdown.fine_calculation.total_returned.toFixed(3)}g
                    </span>
                  </div>
                  <hr className="border-amber-300" />
                  <div className="flex justify-between text-lg font-bold">
                    <span className="text-amber-900">BALANCE:</span>
                    <span className="text-amber-900">
                      {calculation_breakdown.fine_calculation.balance.toFixed(3)}g
                    </span>
                  </div>
                </div>
                <div className="mt-3 p-2 bg-white rounded text-xs font-mono text-gray-600">
                  {calculation_breakdown.fine_calculation.formula}
                </div>
              </div>

              {/* Cash Calculation */}
              <div className="bg-gradient-to-br from-green-50 to-emerald-50 rounded-xl p-4 border-2 border-green-200">
                <h3 className="text-lg font-bold text-green-800 mb-3 flex items-center gap-2">
                  <DollarSign className="w-5 h-5" />
                  Cash Balance
                </h3>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-gray-700">Total from Entries:</span>
                    <span className="font-bold text-green-700">
                      +₹{calculation_breakdown.cash_calculation.total_from_entries.toLocaleString()}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-700">Rate Cut Conversions:</span>
                    <span className="font-bold text-amber-700">
                      +₹{calculation_breakdown.cash_calculation.total_rate_cut_added.toLocaleString()}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-700">Total Cash Paid:</span>
                    <span className="font-bold text-red-700">
                      -₹{calculation_breakdown.cash_calculation.total_cash_paid.toLocaleString()}
                    </span>
                  </div>
                  <hr className="border-green-300" />
                  <div className="flex justify-between text-lg font-bold">
                    <span className="text-green-900">BALANCE:</span>
                    <span className="text-green-900">
                      ₹{calculation_breakdown.cash_calculation.balance.toLocaleString()}
                    </span>
                  </div>
                </div>
                <div className="mt-3 p-2 bg-white rounded text-xs font-mono text-gray-600">
                  {calculation_breakdown.cash_calculation.formula}
                </div>
              </div>

              {/* Summary */}
              <div className="bg-gray-50 rounded-xl p-4">
                <h4 className="font-bold text-gray-800 mb-2">Transaction Summary</h4>
                <div className="grid grid-cols-3 gap-4 text-center text-sm">
                  <div>
                    <p className="text-gray-600">Entries</p>
                    <p className="text-2xl font-bold text-purple-600">
                      {calculation_breakdown.counts.entries}
                    </p>
                  </div>
                  <div>
                    <p className="text-gray-600">Settlements</p>
                    <p className="text-2xl font-bold text-green-600">
                      {calculation_breakdown.counts.settlements}
                    </p>
                  </div>
                  <div>
                    <p className="text-gray-600">Returns</p>
                    <p className="text-2xl font-bold text-red-600">
                      {calculation_breakdown.counts.returns}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Image Viewer Modal */}
      <Dialog open={imageModal.open} onOpenChange={(open) => setImageModal({ ...imageModal, open })}>
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle>{imageModal.title}</DialogTitle>
          </DialogHeader>
          <div className="flex items-center justify-center">
            <img
              src={imageModal.url}
              alt={imageModal.title}
              className="max-w-full max-h-[70vh] object-contain rounded-lg"
              onError={(e) => {
                e.target.src = '/placeholder-image.png';
                toast.error('Failed to load image');
              }}
            />
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default ImprovedLedgerDisplay;
