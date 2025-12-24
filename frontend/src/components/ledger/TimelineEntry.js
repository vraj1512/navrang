import React, { useState } from 'react';
import { Card } from '../ui/card';
import { Button } from '../ui/button';
import { ChevronDown, ChevronUp, Download, Edit2, Trash2, Image as ImageIcon, FileText } from 'lucide-react';

/**
 * Timeline Entry Component - Collapsible Transaction Card
 *
 * Smart UX Features:
 * - Collapsed by default (reduces visual clutter)
 * - Expand to see details (user control)
 * - Quick actions visible always (efficiency)
 * - Color-coded dots (visual hierarchy)
 * - Relative timestamps (human-friendly)
 */
const TimelineEntry = ({ entry, type, onEdit, onDelete, onDownloadPDF, onViewImage, backendUrl }) => {
  const [isExpanded, setIsExpanded] = useState(false);

  // Smart timestamp formatting
  const getTimeAgo = (dateString) => {
    const date = new Date(dateString);
    const now = new Date();
    const diffMs = now - date;
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

    if (diffDays === 0) return 'Today';
    if (diffDays === 1) return 'Yesterday';
    if (diffDays < 7) return `${diffDays} days ago`;
    if (diffDays < 30) return `${Math.floor(diffDays / 7)} weeks ago`;
    if (diffDays < 365) return `${Math.floor(diffDays / 30)} months ago`;
    return date.toLocaleDateString();
  };

  const isSettlement = type === 'settlement';
  const isPending = entry.status === 'pending';

  // Color coding for visual hierarchy
  const dotColor = isSettlement
    ? 'bg-gradient-to-br from-green-400 to-green-600'
    : isPending
    ? 'bg-gradient-to-br from-yellow-400 to-yellow-600'
    : 'bg-gradient-to-br from-amber-400 to-amber-600';

  const bgColor = isSettlement
    ? 'bg-gradient-to-r from-green-50 to-emerald-50 hover:from-green-100 hover:to-emerald-100'
    : isPending
    ? 'bg-gradient-to-r from-yellow-50 to-amber-50 hover:from-yellow-100 hover:to-amber-100'
    : 'bg-white hover:bg-gray-50';

  return (
    <div className="relative pl-10 pb-8 group">
      {/* Timeline connector line */}
      <div className="absolute left-3 top-0 bottom-0 w-0.5 bg-gradient-to-b from-green-200 via-green-300 to-green-200 group-last:hidden"></div>

      {/* Timeline dot */}
      <div className={`absolute left-0 w-6 h-6 rounded-full border-4 border-white shadow-lg ${dotColor} z-10`}></div>

      {/* Entry card */}
      <Card className={`${bgColor} border-2 ${isSettlement ? 'border-green-200' : 'border-amber-200'} transition-all duration-200 cursor-pointer`}
        onClick={() => setIsExpanded(!isExpanded)}>

        {/* Collapsed view - Always visible */}
        <div className="p-3 sm:p-4">
          <div className="flex flex-col sm:flex-row items-start gap-3">
            <div className="flex-1 w-full">
              {/* Header with icon and title */}
              <div className="flex items-center gap-3 mb-2">
                <span className="text-2xl">
                  {isSettlement ? '💰' : '💎'}
                </span>
                <div className="flex-1">
                  <h4 className="font-bold text-base sm:text-lg text-gray-900">
                    {isSettlement ? 'Settlement Payment' : 'Jewellery Entry'}
                  </h4>
                  <p className="text-xs sm:text-sm text-gray-600">
                    {getTimeAgo(entry.entry_date || entry.settlement_date)}
                  </p>
                </div>
              </div>

              {/* Quick summary */}
              <div className="flex flex-wrap items-center gap-2 sm:gap-4 text-xs sm:text-sm">
                {!isSettlement && entry.items?.length > 0 && (
                  <>
                    <span className="font-semibold text-amber-700">
                      {/* 🎯 FIX: Show TOTAL fine payable for all items */}
                      {entry.items.reduce((sum, item) => sum + (parseFloat(item.fine_payable) || 0), 0).toFixed(3)}g fine
                    </span>
                    <span className="text-gray-500 hidden sm:inline">•</span>
                    <span className="text-gray-700">
                      {entry.items[0].purity}% purity
                    </span>
                    {entry.items.length > 1 && (
                      <span className="px-2 py-0.5 bg-purple-100 text-purple-700 rounded-full text-xs font-semibold">
                        {entry.items.length} items
                      </span>
                    )}
                  </>
                )}
                {isSettlement && (
                  <>
                    {entry.amount > 0 && (
                      <span className="font-semibold text-green-700">
                        -{entry.amount}g fine
                      </span>
                    )}
                    {entry.cash_paid > 0 && (
                      <>
                        {entry.amount > 0 && <span className="text-gray-500 hidden sm:inline">•</span>}
                        <span className="font-semibold text-green-700">
                          -₹{entry.cash_paid.toLocaleString()}
                        </span>
                      </>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Quick actions - Responsive layout */}
            <div className="flex flex-wrap items-center gap-1 sm:gap-2 w-full sm:w-auto">
              {/* 🎨 FIX: Show ALL jewelry images (not just first one) */}
              {!isSettlement && entry.items?.map((item, idx) => (
                item.jewellery_image && (
                  <Button
                    key={`jewel-${idx}`}
                    size="sm"
                    variant="ghost"
                    onClick={(e) => {
                      e.stopPropagation();
                      const imgUrl = item.jewellery_image.startsWith('http')
                        ? item.jewellery_image
                        : `${backendUrl}/uploads/${item.jewellery_image}`;
                      onViewImage && onViewImage(imgUrl, `Item ${idx + 1} - Jewellery Image`);
                    }}
                    className="text-purple-600 hover:text-purple-800 hover:bg-purple-50 relative"
                    title={`View Item ${idx + 1} Jewellery Image`}
                  >
                    <ImageIcon className="w-4 h-4" />
                    {entry.items.length > 1 && (
                      <span className="absolute -top-1 -right-1 bg-purple-600 text-white text-xs w-4 h-4 rounded-full flex items-center justify-center font-bold">
                        {idx + 1}
                      </span>
                    )}
                  </Button>
                )
              ))}

              {/* Voucher images - Multi-voucher support */}
              {!isSettlement && entry.voucher_images && entry.voucher_images.length > 0 ? (
                // Multiple voucher pages - show count badge
                entry.voucher_images.map((voucherImg, idx) => (
                  <Button
                    key={`voucher-${idx}`}
                    size="sm"
                    variant="ghost"
                    onClick={(e) => {
                      e.stopPropagation();
                      const imgUrl = voucherImg.startsWith('http')
                        ? voucherImg
                        : `${backendUrl}/uploads/${voucherImg}`;
                      onViewImage && onViewImage(imgUrl, `Voucher Page ${idx + 1}`);
                    }}
                    className="text-indigo-600 hover:text-indigo-800 hover:bg-indigo-50 relative"
                    title={`View Voucher Page ${idx + 1}`}
                  >
                    <FileText className="w-4 h-4" />
                    {entry.voucher_images.length > 1 && (
                      <span className="absolute -top-1 -right-1 bg-indigo-600 text-white text-xs w-4 h-4 rounded-full flex items-center justify-center font-bold">
                        {idx + 1}
                      </span>
                    )}
                  </Button>
                ))
              ) : (
                // Fallback: Single voucher image (legacy format)
                !isSettlement && entry.voucher_image && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={(e) => {
                      e.stopPropagation();
                      const imgUrl = entry.voucher_image.startsWith('http')
                        ? entry.voucher_image
                        : `${backendUrl}/uploads/${entry.voucher_image}`;
                      onViewImage && onViewImage(imgUrl, 'Voucher Image');
                    }}
                    className="text-indigo-600 hover:text-indigo-800 hover:bg-indigo-50"
                    title="View Voucher"
                  >
                    <FileText className="w-4 h-4" />
                  </Button>
                )
              )}

              {/* PDF download for settlements - Only show if has voucher data */}
              {isSettlement && entry.courier && entry.insurance_value && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDownloadPDF && onDownloadPDF(entry.id);
                  }}
                  className="text-blue-600 hover:text-blue-800 hover:bg-blue-50"
                  title="Download Settlement PDF"
                >
                  <Download className="w-4 h-4" />
                </Button>
              )}

              {/* Edit/Delete for entries */}
              {!isPending && !isSettlement && (
                <>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={(e) => {
                      e.stopPropagation();
                      onEdit && onEdit(entry);
                    }}
                    className="text-amber-600 hover:text-amber-800 hover:bg-amber-50"
                  >
                    <Edit2 className="w-4 h-4" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDelete && onDelete(entry.id);
                    }}
                    className="text-red-600 hover:text-red-800 hover:bg-red-50"
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </>
              )}

              {/* Expand/collapse button */}
              <Button size="sm" variant="ghost" className="text-gray-600">
                {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </Button>
            </div>
          </div>

          {/* Expanded details */}
          {isExpanded && (
            <div className="mt-4 pt-4 border-t border-gray-200 space-y-3">
              {/* DEBUG: Show voucher_images data */}
              {!isSettlement && (
                <div className="bg-yellow-50 border border-yellow-300 rounded-lg p-3 text-xs">
                  <strong>🔍 DEBUG for Entry {entry.id?.substring(0, 8)}...</strong>
                  <div className="mt-2 space-y-1">
                    <div>voucher_image: {entry.voucher_image ? 'YES' : 'NO'}</div>
                    <div>voucher_images: {entry.voucher_images ? `YES (${entry.voucher_images.length} items)` : 'NO'}</div>
                    <div>voucher_images type: {typeof entry.voucher_images}</div>
                    {entry.voucher_images && entry.voucher_images.length > 0 && (
                      <div className="mt-2">
                        <strong>Array contents:</strong>
                        <ul className="list-disc list-inside mt-1 ml-2">
                          {entry.voucher_images.map((img, idx) => (
                            <li key={idx} className="truncate">Page {idx + 1}: {img}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Jewellery Entry Details */}
              {!isSettlement && entry.items?.map((item, idx) => (
                <div key={idx} className="bg-white rounded-lg p-3 sm:p-4 border-2 border-gray-200">
                  {/* Item header with image */}
                  <div className="flex items-center justify-between mb-3">
                    <h5 className="font-bold text-gray-900 text-sm sm:text-base">
                      Item {idx + 1} {entry.items.length > 1 && `of ${entry.items.length}`}
                    </h5>
                    {item.jewellery_image && (
                      <Button
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          const imgUrl = item.jewellery_image.startsWith('http')
                            ? item.jewellery_image
                            : `${backendUrl}/uploads/${item.jewellery_image}`;
                          onViewImage && onViewImage(imgUrl, `Item ${idx + 1} - Jewellery Image`);
                        }}
                        className="bg-purple-600 hover:bg-purple-700 text-white"
                      >
                        <ImageIcon className="w-4 h-4 mr-1" />
                        <span className="hidden sm:inline">View Image</span>
                      </Button>
                    )}
                  </div>

                  {/* Item details grid - Mobile responsive */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 sm:gap-3 text-xs sm:text-sm">
                    <div>
                      <p className="text-gray-500 text-xs mb-1">Purity</p>
                      <p className="font-bold text-gray-900">{item.purity}%</p>
                    </div>
                    <div>
                      <p className="text-gray-500 text-xs mb-1">Gross Wt.</p>
                      <p className="font-bold text-gray-900">{item.gross_weight}g</p>
                    </div>
                    <div>
                      <p className="text-gray-500 text-xs mb-1">Net Wt.</p>
                      <p className="font-bold text-gray-900">{item.net_weight}g</p>
                    </div>
                    <div>
                      <p className="text-gray-500 text-xs mb-1">Wastage</p>
                      <p className="font-bold text-gray-900">{item.wastage_percent}%</p>
                    </div>
                    <div>
                      <p className="text-gray-500 text-xs mb-1">Fine Payable</p>
                      <p className="font-bold text-amber-700">{item.fine_payable}g</p>
                    </div>
                    <div>
                      <p className="text-gray-500 text-xs mb-1">Extra Charges</p>
                      <p className="font-bold text-amber-700">₹{item.extra_charges}</p>
                    </div>
                    {item.item_type && (
                      <div className="col-span-2">
                        <p className="text-gray-500 text-xs mb-1">Type</p>
                        <p className="font-bold text-gray-900">{item.item_type}</p>
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {/* Settlement Details */}
              {isSettlement && (
                <div className="bg-white rounded-lg p-3 sm:p-4 border-2 border-gray-200">
                  <h5 className="font-bold text-gray-900 text-sm sm:text-base mb-3">Settlement Details</h5>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-3 text-xs sm:text-sm">
                    <div>
                      <p className="text-gray-500 text-xs mb-1">Type</p>
                      <p className="font-bold text-gray-900">{entry.settlement_type || 'Payment'}</p>
                    </div>
                    {entry.amount > 0 && (
                      <div>
                        <p className="text-gray-500 text-xs mb-1">Fine Metal</p>
                        <p className="font-bold text-green-700">{entry.amount}g</p>
                      </div>
                    )}
                    {entry.cash_paid > 0 && (
                      <div>
                        <p className="text-gray-500 text-xs mb-1">Cash Paid</p>
                        <p className="font-bold text-green-700">₹{entry.cash_paid.toLocaleString()}</p>
                      </div>
                    )}
                    {entry.payment_method && (
                      <div>
                        <p className="text-gray-500 text-xs mb-1">Method</p>
                        <p className="font-bold text-gray-900">{entry.payment_method}</p>
                      </div>
                    )}
                    {entry.rate_per_gram && (
                      <div>
                        <p className="text-gray-500 text-xs mb-1">Rate/gram</p>
                        <p className="font-bold text-gray-900">₹{entry.rate_per_gram.toLocaleString()}</p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Notes */}
              {entry.notes && (
                <div className="bg-gray-50 rounded-lg p-3">
                  <p className="text-xs text-gray-500 mb-1 font-semibold">Notes:</p>
                  <p className="text-xs sm:text-sm text-gray-700 break-words">{entry.notes}</p>
                </div>
              )}
            </div>
          )}
        </div>
      </Card>
    </div>
  );
};

export default TimelineEntry;
