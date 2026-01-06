import React, { useState } from 'react';
import { Card } from '../ui/card';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import {
  ChevronDown,
  ChevronUp,
  Download,
  Edit2,
  Trash2,
  Image as ImageIcon,
  FileText,
  Calendar,
  Scale,
  DollarSign,
  Sparkles,
  User
} from 'lucide-react';
import { convertToApiUrl } from '../../utils/imageUtils';

/**
 * 🎨 REDESIGNED Timeline Entry Component - Modern Card Design
 *
 * Revolutionary UX Features:
 * ✨ Rich Summary View - See everything at a glance without expanding
 * 🎯 Smart Purity Display - Shows all unique purities (e.g., "92% • 18K • 22K")
 * 💎 Total Fine Payable - Aggregated across all items
 * 📝 Notes Preview - First line visible in summary
 * 🖼️ Visual Badges - Image and voucher count badges
 * 🎨 Gradient Cards - Beautiful color-coded design
 * 📅 Exact Dates - No more "2 days ago" confusion
 * 🔢 Entry Numbers - Easy reference (#Entry 123)
 */
const TimelineEntry = ({
  entry,
  type,
  entryNumber,
  onEdit,
  onDelete,
  onDownloadPDF,
  onViewImage,
  backendUrl
}) => {
  const [isExpanded, setIsExpanded] = useState(false);

  const isSettlement = type === 'settlement';
  const isSupplierReturn = type === 'return';
  const isPending = entry.status === 'pending';

  // Format date beautifully - "23 Dec 2024 • 6:30 PM"
  const formatDate = (dateString) => {
    const date = new Date(dateString);
    const dateStr = date.toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
    const timeStr = date.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });
    return `${dateStr} • ${timeStr}`;
  };

  // Calculate summary for jewellery entries
  const getEntrySummary = () => {
    if (isSettlement) {
      return {
        totalFine: entry.amount || 0,
        totalCash: entry.cash_paid || 0,
        purities: [],
        itemCount: 0,
        notes: entry.notes || ''
      };
    }

    if (isSupplierReturn) {
      // Parse the fine metal returned from the amount string (e.g., "5.0g (Returned)")
      const fineReturned = parseFloat(entry.amount) || 0;
      return {
        totalFine: fineReturned,
        totalCash: 0,
        purities: [],
        itemCount: 1,
        notes: entry.notes || '',
        returnReason: entry.return_reason || entry.reason,
        courier: entry.courier,
        trackingNumber: entry.tracking_number
      };
    }

    if (!entry.items || entry.items.length === 0) {
      return {
        totalFine: 0,
        totalCash: 0,
        purities: [],
        itemCount: 0,
        notes: entry.notes || ''
      };
    }

    // Calculate totals and collect unique purities
    const totalFine = entry.items.reduce((sum, item) =>
      sum + (parseFloat(item.fine_payable) || 0), 0
    );

    const totalCash = entry.items.reduce((sum, item) =>
      sum + (parseFloat(item.extra_charges) || 0), 0
    );

    // Get unique purities
    const uniquePurities = [...new Set(
      entry.items.map(item => item.purity).filter(Boolean)
    )].sort((a, b) => b - a); // Descending order

    return {
      totalFine,
      totalCash,
      purities: uniquePurities,
      itemCount: entry.items.length,
      notes: entry.notes || entry.items[0]?.notes || ''
    };
  };

  const summary = getEntrySummary();

  // Count images and vouchers
  const jewelImageCount = !isSettlement
    ? entry.items?.filter(item => item.jewellery_image).length || 0
    : 0;

  const voucherCount = !isSettlement
    ? (entry.voucher_images?.length || (entry.voucher_image ? 1 : 0))
    : (entry.voucher_image ? 1 : 0);

  // Determine card styling based on type
  const getCardStyle = () => {
    if (isSupplierReturn) {
      return {
        gradient: 'bg-gradient-to-br from-red-50 via-orange-50 to-rose-50',
        border: 'border-l-4 border-red-500',
        accentColor: 'text-red-700',
        badgeColor: 'bg-red-100 text-red-800',
        icon: '📦',
        iconBg: 'bg-gradient-to-br from-red-400 to-orange-500'
      };
    }

    if (isSettlement) {
      return {
        gradient: 'bg-gradient-to-br from-emerald-50 via-green-50 to-teal-50',
        border: 'border-l-4 border-emerald-500',
        accentColor: 'text-emerald-700',
        badgeColor: 'bg-emerald-100 text-emerald-800',
        icon: '💰',
        iconBg: 'bg-gradient-to-br from-emerald-400 to-green-500'
      };
    }

    if (isPending) {
      return {
        gradient: 'bg-gradient-to-br from-amber-50 via-yellow-50 to-orange-50',
        border: 'border-l-4 border-amber-500',
        accentColor: 'text-amber-700',
        badgeColor: 'bg-amber-100 text-amber-800',
        icon: '⏳',
        iconBg: 'bg-gradient-to-br from-amber-400 to-yellow-500'
      };
    }

    return {
      gradient: 'bg-gradient-to-br from-purple-50 via-pink-50 to-rose-50',
      border: 'border-l-4 border-purple-500',
      accentColor: 'text-purple-700',
      badgeColor: 'bg-purple-100 text-purple-800',
      icon: '💎',
      iconBg: 'bg-gradient-to-br from-purple-400 to-pink-500'
    };
  };

  const cardStyle = getCardStyle();

  return (
    <Card
      className={`
        ${cardStyle.gradient}
        ${cardStyle.border}
        rounded-2xl
        shadow-lg
        hover:shadow-2xl
        transition-all
        duration-300
        overflow-hidden
        border-2
        border-opacity-20
        mb-4
        cursor-pointer
      `}
      onClick={() => setIsExpanded(!isExpanded)}
    >
      {/* COLLAPSED SUMMARY - Rich Information Display */}
      <div className="p-5 sm:p-6">
        {/* Header Row - Entry Number, Icon, Title, Actions */}
        <div className="flex items-start gap-4 mb-4">
          {/* Entry Icon with Number Badge */}
          <div className="relative flex-shrink-0">
            <div className={`
              w-14 h-14
              rounded-2xl
              ${cardStyle.iconBg}
              flex items-center justify-center
              shadow-lg
              text-3xl
            `}>
              {cardStyle.icon}
            </div>
            {entryNumber && (
              <div className="absolute -top-2 -right-2 bg-white text-xs font-bold text-gray-700 rounded-full w-6 h-6 flex items-center justify-center shadow-md border-2 border-gray-200">
                #{entryNumber}
              </div>
            )}
          </div>

          {/* Title & Date */}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap mb-1">
              <h3 className="text-xl font-bold text-gray-900">
                {isSupplierReturn ? 'Supplier Return' : (isSettlement ? 'Settlement' : 'Jewellery Entry')}
              </h3>
              {isPending && (
                <Badge className="bg-yellow-500 text-white text-xs px-2 py-0.5">
                  PENDING
                </Badge>
              )}
              {isSupplierReturn && summary.returnReason && (
                <Badge className="bg-red-500 text-white text-xs px-2 py-0.5">
                  {summary.returnReason.toUpperCase().replace('_', ' ')}
                </Badge>
              )}
            </div>

            {/* Date with Calendar Icon */}
            <div className="flex items-center gap-2 text-sm text-gray-600 mb-2">
              <Calendar className="w-4 h-4" />
              <span className="font-medium">
                {formatDate(entry.entry_date || entry.settlement_date)}
              </span>
            </div>

            {/* Creator Badge */}
            {entry.created_by_name && (
              <div className="flex items-center gap-1.5 text-xs text-blue-700 bg-blue-100 rounded-full px-3 py-1 w-fit">
                <User className="w-3 h-3" />
                <span className="font-semibold">{entry.created_by_name}</span>
              </div>
            )}
          </div>

          {/* Expand/Collapse Button - Top Right */}
          <Button
            size="sm"
            variant="ghost"
            onClick={(e) => {
              e.stopPropagation();
              setIsExpanded(!isExpanded);
            }}
            className="flex-shrink-0 hover:bg-white/60 rounded-xl"
          >
            {isExpanded ? (
              <ChevronUp className="w-5 h-5 text-gray-700" />
            ) : (
              <ChevronDown className="w-5 h-5 text-gray-700" />
            )}
          </Button>
        </div>

        {/* 🎯 RICH SUMMARY SECTION - The Heart of the Redesign */}
        <div className="bg-white/80 backdrop-blur-sm rounded-xl p-4 mb-4 border-2 border-white/50 shadow-sm">
          {/* Purity Badges (for jewellery) & Total Fine/Cash */}
          <div className="flex flex-wrap items-center gap-3 mb-3">
            {/* Purity Tags - Shows ALL unique purities */}
            {!isSettlement && summary.purities.length > 0 && (
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-purple-600" />
                <div className="flex flex-wrap gap-1.5">
                  {summary.purities.map((purity, idx) => (
                    <Badge
                      key={idx}
                      className="bg-gradient-to-r from-purple-600 to-pink-600 text-white text-sm px-3 py-1 font-bold shadow-md"
                    >
                      {purity}%
                    </Badge>
                  ))}
                </div>
              </div>
            )}

            {/* Item Count Badge */}
            {!isSettlement && summary.itemCount > 1 && (
              <Badge className="bg-indigo-100 text-indigo-800 text-sm px-3 py-1 font-semibold">
                {summary.itemCount} Items
              </Badge>
            )}
          </div>

          {/* Total Fine & Cash - Large, Prominent Display */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Total Fine Payable / Fine Returned */}
            {((!isSettlement && !isSupplierReturn && summary.totalFine > 0) || (isSettlement && summary.totalFine > 0) || (isSupplierReturn && summary.totalFine > 0)) && (
              <div className={`bg-gradient-to-br ${isSupplierReturn ? 'from-red-100 to-orange-100 border-red-200' : 'from-amber-100 to-yellow-100 border-amber-200'} rounded-xl p-3 border-2`}>
                <div className="flex items-center gap-2 mb-1">
                  <Scale className={`w-4 h-4 ${isSupplierReturn ? 'text-red-700' : 'text-amber-700'}`} />
                  <span className={`text-xs font-semibold ${isSupplierReturn ? 'text-red-700' : 'text-amber-700'} uppercase`}>
                    {isSupplierReturn ? 'Fine Returned' : (isSettlement ? 'Fine Settled' : 'Fine Payable')}
                  </span>
                </div>
                <p className={`text-2xl font-bold ${isSupplierReturn ? 'text-red-800' : 'text-amber-800'}`}>
                  {isSupplierReturn ? '-' : (isSettlement ? '-' : '+')}{summary.totalFine.toFixed(3)}g
                </p>
              </div>
            )}

            {/* Total Cash */}
            {summary.totalCash > 0 && (
              <div className="bg-gradient-to-br from-green-100 to-emerald-100 rounded-xl p-3 border-2 border-green-200">
                <div className="flex items-center gap-2 mb-1">
                  <DollarSign className="w-4 h-4 text-green-700" />
                  <span className="text-xs font-semibold text-green-700 uppercase">
                    {isSettlement ? 'Cash Paid' : 'Extra Charges'}
                  </span>
                </div>
                <p className="text-2xl font-bold text-green-800">
                  {isSettlement ? '-' : ''}₹{summary.totalCash.toLocaleString()}
                </p>
              </div>
            )}
          </div>

          {/* Shipping Details (for supplier returns) */}
          {isSupplierReturn && (summary.courier || summary.trackingNumber) && (
            <div className="mt-3 bg-red-50 rounded-lg p-3 border border-red-200">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
                {summary.courier && (
                  <div>
                    <span className="font-semibold text-red-900">Courier:</span>
                    <span className="ml-2 text-gray-700">{summary.courier}</span>
                  </div>
                )}
                {summary.trackingNumber && (
                  <div>
                    <span className="font-semibold text-red-900">Tracking:</span>
                    <span className="ml-2 text-gray-700 font-mono">{summary.trackingNumber}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Notes Preview - First Line */}
          {summary.notes && (
            <div className="mt-3 bg-blue-50 rounded-lg p-3 border border-blue-200">
              <p className="text-sm text-gray-700 line-clamp-2 italic">
                📝 {summary.notes}
              </p>
            </div>
          )}
        </div>

        {/* 🖼️ IMAGES & ACTIONS ROW */}
        <div className="flex items-center justify-between flex-wrap gap-3">
          {/* Left: Clickable Image & Voucher Buttons */}
          <div className="flex items-center gap-2 flex-wrap">
            {/* Jewellery Images - Clickable Buttons */}
            {!isSettlement && entry.items?.map((item, idx) => (
              item.jewellery_image && (
                <Button
                  key={`jewel-preview-${idx}`}
                  size="sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    const imgUrl = convertToApiUrl(item.jewellery_image);
                    onViewImage && onViewImage(imgUrl, `Item ${idx + 1} - Jewellery`);
                  }}
                  className="bg-purple-100 hover:bg-purple-200 text-purple-800 rounded-full px-3 py-1.5 shadow-sm border border-purple-200 transition-all hover:shadow-md"
                >
                  <ImageIcon className="w-4 h-4 mr-1" />
                  <span className="text-xs font-bold">
                    {entry.items.length > 1 ? `Item ${idx + 1}` : 'Image'}
                  </span>
                </Button>
              )
            ))}

            {/* Voucher Buttons - Clickable (View) + Downloadable */}
            {!isSettlement && entry.voucher_images && entry.voucher_images.length > 0 ? (
              // Multiple voucher pages
              entry.voucher_images.map((voucherImg, idx) => (
                <div key={`voucher-preview-${idx}`} className="flex gap-1">
                  <Button
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      const imgUrl = convertToApiUrl(voucherImg);
                      onViewImage && onViewImage(imgUrl, `Voucher Page ${idx + 1}`);
                    }}
                    className="bg-indigo-100 hover:bg-indigo-200 text-indigo-800 rounded-full px-3 py-1.5 shadow-sm border border-indigo-200 transition-all hover:shadow-md"
                  >
                    <FileText className="w-4 h-4 mr-1" />
                    <span className="text-xs font-bold">
                      {entry.voucher_images.length > 1 ? `Page ${idx + 1}` : 'Voucher'}
                    </span>
                  </Button>
                  {/* Download button for physical signatures */}
                  <Button
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      const imgUrl = convertToApiUrl(voucherImg);
                      const a = document.createElement('a');
                      a.href = imgUrl;
                      a.download = `voucher_page_${idx + 1}_${entry.id}.jpg`;
                      a.target = '_blank';
                      a.click();
                    }}
                    className="bg-blue-100 hover:bg-blue-200 text-blue-800 rounded-full px-2 py-1.5 shadow-sm border border-blue-200 transition-all hover:shadow-md"
                    title="Download for physical signature"
                  >
                    <Download className="w-3 h-3" />
                  </Button>
                </div>
              ))
            ) : (
              // Single voucher image (legacy)
              !isSettlement && entry.voucher_image && (
                <div className="flex gap-1">
                  <Button
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      const imgUrl = convertToApiUrl(entry.voucher_image);
                      onViewImage && onViewImage(imgUrl, 'Voucher');
                    }}
                    className="bg-indigo-100 hover:bg-indigo-200 text-indigo-800 rounded-full px-3 py-1.5 shadow-sm border border-indigo-200 transition-all hover:shadow-md"
                  >
                    <FileText className="w-4 h-4 mr-1" />
                    <span className="text-xs font-bold">Voucher</span>
                  </Button>
                  {/* Download button for physical signatures */}
                  <Button
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      const imgUrl = convertToApiUrl(entry.voucher_image);
                      const a = document.createElement('a');
                      a.href = imgUrl;
                      a.download = `voucher_${entry.id}.jpg`;
                      a.target = '_blank';
                      a.click();
                    }}
                    className="bg-blue-100 hover:bg-blue-200 text-blue-800 rounded-full px-2 py-1.5 shadow-sm border border-blue-200 transition-all hover:shadow-md"
                    title="Download for physical signature"
                  >
                    <Download className="w-3 h-3" />
                  </Button>
                </div>
              )
            )}

            {/* Settlement Voucher Button */}
            {isSettlement && entry.voucher_image && (
              <Button
                size="sm"
                onClick={(e) => {
                  e.stopPropagation();
                  const imgUrl = convertToApiUrl(entry.voucher_image);
                  onViewImage && onViewImage(imgUrl, 'Settlement Voucher');
                }}
                className="bg-indigo-100 hover:bg-indigo-200 text-indigo-800 rounded-full px-3 py-1.5 shadow-sm border border-indigo-200 transition-all hover:shadow-md"
              >
                <FileText className="w-4 h-4 mr-1" />
                <span className="text-xs font-bold">Voucher</span>
              </Button>
            )}

            {/* Settlement PDF Button - Show if has voucher OR courier+insurance */}
            {isSettlement && (entry.voucher_image || (entry.courier && entry.insurance_value)) && (
              <Button
                size="sm"
                onClick={(e) => {
                  e.stopPropagation();
                  onDownloadPDF && onDownloadPDF(entry.id);
                }}
                className="bg-blue-100 hover:bg-blue-200 text-blue-800 rounded-full px-3 py-1.5 shadow-sm border border-blue-200 transition-all hover:shadow-md"
              >
                <Download className="w-4 h-4 mr-1" />
                <span className="text-xs font-bold">PDF</span>
              </Button>
            )}
          </div>

          {/* Right: Quick Actions */}
          <div className="flex items-center gap-2">
            {!isPending && !isSettlement && (
              <>
                <Button
                  size="sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    onEdit && onEdit(entry);
                  }}
                  className="bg-amber-600 hover:bg-amber-700 text-white rounded-lg shadow-md hover:shadow-lg transition-all"
                >
                  <Edit2 className="w-4 h-4 mr-1" />
                  <span className="hidden sm:inline">Edit</span>
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDelete && onDelete(entry.id, entry.entry_date);
                  }}
                  className="rounded-lg shadow-md hover:shadow-lg transition-all"
                >
                  <Trash2 className="w-4 h-4 mr-1" />
                  <span className="hidden sm:inline">Delete</span>
                </Button>
              </>
            )}

            {isSettlement && (
              <Button
                size="sm"
                variant="destructive"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete && onDelete(entry.id, entry.settlement_date);
                }}
                className="rounded-lg shadow-md hover:shadow-lg transition-all"
              >
                <Trash2 className="w-4 h-4 mr-1" />
                <span className="hidden sm:inline">Delete</span>
              </Button>
            )}

            {/* 🚨 NEW: Delete button for supplier returns */}
            {isSupplierReturn && (
              <Button
                size="sm"
                variant="destructive"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete && onDelete(entry.id, entry.date);
                }}
                className="rounded-lg shadow-md hover:shadow-lg transition-all bg-red-600 hover:bg-red-700"
              >
                <Trash2 className="w-4 h-4 mr-1" />
                <span className="hidden sm:inline">Delete</span>
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* 📖 EXPANDED DETAILS - Full Information */}
      {isExpanded && (
        <div className="border-t-2 border-white/50 bg-white/40 backdrop-blur-sm p-5 sm:p-6 space-y-4">
          {/* Jewellery Entry - All Items */}
          {!isSettlement && entry.items?.map((item, idx) => (
            <div
              key={idx}
              className="bg-white rounded-xl p-4 border-2 border-purple-200 shadow-md"
            >
              {/* Item Header */}
              <div className="flex items-center justify-between mb-4">
                <h5 className="font-bold text-gray-900 text-lg flex items-center gap-2">
                  <div className="w-8 h-8 rounded-full bg-gradient-to-br from-purple-500 to-pink-500 text-white flex items-center justify-center text-sm font-bold">
                    {idx + 1}
                  </div>
                  Item {idx + 1} {entry.items.length > 1 && `of ${entry.items.length}`}
                </h5>

                {/* Item Actions */}
                <div className="flex gap-2">
                  {item.jewellery_image && (
                    <Button
                      size="sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        const imgUrl = convertToApiUrl(item.jewellery_image);
                        onViewImage && onViewImage(imgUrl, `Item ${idx + 1} - Jewellery`);
                      }}
                      className="bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-700 hover:to-pink-700 text-white shadow-md"
                    >
                      <ImageIcon className="w-4 h-4 mr-1" />
                      View Image
                    </Button>
                  )}
                </div>
              </div>

              {/* Item Details Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                <div className="bg-purple-50 rounded-lg p-3 border border-purple-200">
                  <p className="text-xs text-purple-600 font-semibold mb-1">PURITY</p>
                  <p className="text-lg font-bold text-purple-900">{item.purity}%</p>
                </div>
                <div className="bg-blue-50 rounded-lg p-3 border border-blue-200">
                  <p className="text-xs text-blue-600 font-semibold mb-1">GROSS WT</p>
                  <p className="text-lg font-bold text-blue-900">{item.gross_weight}g</p>
                </div>
                <div className="bg-green-50 rounded-lg p-3 border border-green-200">
                  <p className="text-xs text-green-600 font-semibold mb-1">NET WT</p>
                  <p className="text-lg font-bold text-green-900">{item.net_weight}g</p>
                </div>
                <div className="bg-amber-50 rounded-lg p-3 border border-amber-200">
                  <p className="text-xs text-amber-600 font-semibold mb-1">WASTAGE</p>
                  <p className="text-lg font-bold text-amber-900">{item.wastage_percent}%</p>
                </div>
                <div className="bg-orange-50 rounded-lg p-3 border border-orange-200">
                  <p className="text-xs text-orange-600 font-semibold mb-1">FINE PAYABLE</p>
                  <p className="text-lg font-bold text-orange-900">{item.fine_payable}g</p>
                </div>
                <div className="bg-rose-50 rounded-lg p-3 border border-rose-200">
                  <p className="text-xs text-rose-600 font-semibold mb-1">EXTRA CHARGES</p>
                  <p className="text-lg font-bold text-rose-900">₹{item.extra_charges}</p>
                </div>
                {item.item_type && (
                  <div className="col-span-2 bg-indigo-50 rounded-lg p-3 border border-indigo-200">
                    <p className="text-xs text-indigo-600 font-semibold mb-1">ITEM TYPE</p>
                    <p className="text-lg font-bold text-indigo-900">{item.item_type}</p>
                  </div>
                )}
              </div>

              {/* Item Notes */}
              {item.notes && (
                <div className="mt-3 bg-gray-50 rounded-lg p-3 border border-gray-200">
                  <p className="text-sm text-gray-700">
                    <span className="font-semibold">Notes:</span> {item.notes}
                  </p>
                </div>
              )}
            </div>
          ))}

          {/* Voucher Images - Grid Display */}
          {!isSettlement && entry.voucher_images && entry.voucher_images.length > 0 && (
            <div className="bg-white rounded-xl p-4 border-2 border-indigo-200">
              <h5 className="font-bold text-gray-900 mb-3 flex items-center gap-2">
                <FileText className="w-5 h-5 text-indigo-600" />
                Voucher Images ({entry.voucher_images.length})
              </h5>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {entry.voucher_images.map((voucherImg, idx) => (
                  <Button
                    key={idx}
                    onClick={(e) => {
                      e.stopPropagation();
                      const imgUrl = convertToApiUrl(voucherImg);
                      onViewImage && onViewImage(imgUrl, `Voucher Page ${idx + 1}`);
                    }}
                    className="h-24 bg-gradient-to-br from-indigo-100 to-purple-100 hover:from-indigo-200 hover:to-purple-200 border-2 border-indigo-300 rounded-lg flex flex-col items-center justify-center gap-2 shadow-md hover:shadow-lg transition-all"
                  >
                    <FileText className="w-8 h-8 text-indigo-700" />
                    <span className="text-xs font-semibold text-indigo-900">Page {idx + 1}</span>
                  </Button>
                ))}
              </div>
            </div>
          )}

          {/* Single Voucher Image (Legacy Support) */}
          {!isSettlement && entry.voucher_image && !entry.voucher_images && (
            <div className="bg-white rounded-xl p-4 border-2 border-indigo-200">
              <h5 className="font-bold text-gray-900 mb-3 flex items-center gap-2">
                <FileText className="w-5 h-5 text-indigo-600" />
                Voucher Image
              </h5>
              <Button
                onClick={(e) => {
                  e.stopPropagation();
                  const imgUrl = convertToApiUrl(entry.voucher_image);
                  onViewImage && onViewImage(imgUrl, 'Voucher');
                }}
                className="w-full h-24 bg-gradient-to-br from-indigo-100 to-purple-100 hover:from-indigo-200 hover:to-purple-200 border-2 border-indigo-300 rounded-lg flex flex-col items-center justify-center gap-2 shadow-md hover:shadow-lg transition-all"
              >
                <FileText className="w-8 h-8 text-indigo-700" />
                <span className="text-xs font-semibold text-indigo-900">View Voucher</span>
              </Button>
            </div>
          )}

          {/* Settlement Details */}
          {isSettlement && (
            <div className="bg-white rounded-xl p-4 border-2 border-green-200">
              <h5 className="font-bold text-gray-900 mb-3">Settlement Details</h5>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                <div className="bg-green-50 rounded-lg p-3 border border-green-200">
                  <p className="text-xs text-green-600 font-semibold mb-1">TYPE</p>
                  <p className="text-lg font-bold text-green-900">{entry.settlement_type || 'Payment'}</p>
                </div>
                {entry.amount > 0 && (
                  <div className="bg-emerald-50 rounded-lg p-3 border border-emerald-200">
                    <p className="text-xs text-emerald-600 font-semibold mb-1">FINE METAL</p>
                    <p className="text-lg font-bold text-emerald-900">{entry.amount}g</p>
                  </div>
                )}
                {entry.cash_paid > 0 && (
                  <div className="bg-teal-50 rounded-lg p-3 border border-teal-200">
                    <p className="text-xs text-teal-600 font-semibold mb-1">CASH PAID</p>
                    <p className="text-lg font-bold text-teal-900">₹{entry.cash_paid.toLocaleString()}</p>
                  </div>
                )}
                {entry.payment_method && (
                  <div className="bg-blue-50 rounded-lg p-3 border border-blue-200">
                    <p className="text-xs text-blue-600 font-semibold mb-1">METHOD</p>
                    <p className="text-lg font-bold text-blue-900">{entry.payment_method}</p>
                  </div>
                )}
                {entry.rate_per_gram && (
                  <div className="bg-purple-50 rounded-lg p-3 border border-purple-200">
                    <p className="text-xs text-purple-600 font-semibold mb-1">RATE/GRAM</p>
                    <p className="text-lg font-bold text-purple-900">₹{entry.rate_per_gram.toLocaleString()}</p>
                  </div>
                )}
              </div>

              {/* Settlement Voucher & PDF */}
              <div className="mt-4 flex gap-3">
                {entry.voucher_image && (
                  <Button
                    onClick={(e) => {
                      e.stopPropagation();
                      const imgUrl = convertToApiUrl(entry.voucher_image);
                      onViewImage && onViewImage(imgUrl, 'Settlement Voucher');
                    }}
                    className="bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white shadow-md flex-1"
                  >
                    <FileText className="w-4 h-4 mr-2" />
                    View Voucher
                  </Button>
                )}
                {/* Show PDF download if has voucher OR courier+insurance */}
                {(entry.voucher_image || (entry.courier && entry.insurance_value)) && (
                  <Button
                    onClick={(e) => {
                      e.stopPropagation();
                      onDownloadPDF && onDownloadPDF(entry.id);
                    }}
                    className="bg-gradient-to-r from-blue-600 to-cyan-600 hover:from-blue-700 hover:to-cyan-700 text-white shadow-md flex-1"
                  >
                    <Download className="w-4 h-4 mr-2" />
                    Download PDF
                  </Button>
                )}
              </div>

              {/* Settlement Notes */}
              {entry.notes && (
                <div className="mt-3 bg-gray-50 rounded-lg p-3 border border-gray-200">
                  <p className="text-sm text-gray-700">
                    <span className="font-semibold">Notes:</span> {entry.notes}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </Card>
  );
};

export default TimelineEntry;
