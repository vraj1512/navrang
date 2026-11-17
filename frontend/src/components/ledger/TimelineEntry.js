import React, { useState, useEffect } from 'react';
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
  HandCoins,
  User,
  ImagePlus
} from 'lucide-react';
import { convertToApiUrl } from '../../utils/imageUtils';

/**
 * 🎨 MODERN LEDGER ENTRY DESIGN
 *
 * Shows ALL information in collapsed view:
 * - Unique IDs (E-, S-, RV-)
 * - Item count & purity badges
 * - Total fine & cash (large, prominent)
 * - Images & voucher buttons
 * - Notes preview
 * - Date & creator
 *
 * Expandable for detailed item breakdown
 */
const TimelineEntry = ({
  entry,
  type,
  entryNumber,
  highlighted = false,
  onEdit,
  onDelete,
  onDownloadPDF,
  onViewImage,
  onAttachImages,
  backendUrl
}) => {
  const [isExpanded, setIsExpanded] = useState(false);

  // 🎯 Auto-expand when highlighted from URL
  useEffect(() => {
    if (highlighted) {
      setIsExpanded(true);
    }
  }, [highlighted]);

  const isSettlement = type === 'settlement';
  const isSupplierReturn = type === 'return';
  const isPending = entry.status === 'pending';
  const canAttachImages = Boolean(onAttachImages) && !entry.isPendingApproval && !isPending;

  // Generate short ID from full ID
  const getShortId = () => {
    if (!entry.id) return '';

    if (isSupplierReturn) {
      return `RV-${entry.id.slice(-6)}`;
    } else if (isSettlement) {
      return `S-${entry.id.slice(-6)}`;
    } else {
      return `E-${entry.id.slice(-6)}`;
    }
  };

  // Format date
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
    return { date: dateStr, time: timeStr };
  };

  // Calculate summary
  const getSummary = () => {
    if (isSettlement) {
      // Parse settlement type and amounts correctly
      const settlementType = entry.settlement_type || entry.type || '';
      let totalFine = 0;
      let totalCash = 0;

      if (settlementType === 'money_to_fine') {
        // Cash paid, and the matching grams taken off fine payable.
        totalFine = parseFloat(entry.amount) || 0;
        totalCash = parseFloat(entry.cash_paid) || 0;
      } else if (settlementType.toLowerCase().includes('fine') || settlementType.toLowerCase().includes('metal')) {
        // Fine metal payment
        totalFine = parseFloat(entry.amount) || 0;
      } else if (settlementType.toLowerCase().includes('rate') || settlementType.toLowerCase().includes('cut')) {
        // Rate cut - shows fine metal converted, cash is in cash_paid
        totalFine = parseFloat(entry.amount) || 0;
        totalCash = parseFloat(entry.cash_paid) || 0;
      } else {
        // Cash payment
        totalCash = parseFloat(entry.cash_paid || entry.amount) || 0;
      }

      return {
        totalFine,
        totalCash,
        purities: [],
        itemCount: 0,
        notes: entry.notes || '',
        settlementType,
        ratePerGram: entry.rate_per_gram || null,
        paymentMethod: entry.payment_method || null
      };
    }

    if (isSupplierReturn) {
      const fineReturned = parseFloat(entry.amount) || parseFloat(entry.fine_metal_returned) || 0;
      return {
        totalFine: fineReturned,
        totalCash: 0,
        purities: entry.purity ? [entry.purity] : [],
        itemCount: 1,
        notes: entry.notes || entry.return_notes || '',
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

    const totalFine = entry.items.reduce((sum, item) =>
      sum + (parseFloat(item.fine_payable) || 0), 0
    );

    const totalCash = entry.items.reduce((sum, item) =>
      sum + (parseFloat(item.extra_charges) || 0), 0
    );

    const uniquePurities = [...new Set(
      entry.items.map(item => item.purity).filter(Boolean)
    )].sort((a, b) => b - a);

    return {
      totalFine,
      totalCash,
      purities: uniquePurities,
      itemCount: entry.items.length,
      notes: entry.notes || entry.items[0]?.notes || ''
    };
  };

  const summary = getSummary();
  const formattedDate = formatDate(entry.entry_date || entry.settlement_date || entry.return_date || entry.date);
  const shortId = getShortId();

  // Count images
  const jewelImageCount = !isSettlement && entry.items
    ? entry.items.filter(item => item.jewellery_image).length
    : 0;

  const voucherCount = !isSettlement
    ? (entry.voucher_images?.length || (entry.voucher_image ? 1 : 0))
    : (entry.voucher_image ? 1 : 0);

  // Card styling
  const getCardStyle = () => {
    if (isSupplierReturn) {
      return {
        gradient: 'bg-[hsl(var(--destructive)/0.08)]',
        border: 'border-l-4 border-[hsl(var(--destructive)/0.3)]',
        badgeColor: 'bg-destructive',
        icon: '📦',
        title: 'Supplier Return'
      };
    }

    if (isSettlement) {
      return {
        gradient: 'bg-[hsl(var(--success)/0.08)]',
        border: 'border-l-4 border-[hsl(var(--success)/0.3)]',
        badgeColor: 'bg-[hsl(var(--success))]',
        icon: '💰',
        title: 'Settlement'
      };
    }

    if (isPending) {
      return {
        gradient: 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D]',
        border: 'border-l-4 border-[#D9C9A8] dark:border-[#4A3D2A]',
        badgeColor: 'bg-[#B58A3A]',
        icon: '⏳',
        title: 'Jewellery Entry'
      };
    }

    return {
      gradient: 'bg-muted',
      border: 'border-l-4 border-border',
      badgeColor: 'bg-[#F1ECE3] dark:bg-[#2A231D]',
      icon: '💎',
      title: 'Jewellery Entry'
    };
  };

  const cardStyle = getCardStyle();

  return (
    <Card
      className={`
        ${cardStyle.gradient}
        ${cardStyle.border}
        rounded-2xl
        shadow-md
        hover:shadow-xl
        transition-colors
        duration-200
        border
        mb-4
        ${highlighted ? 'ring-2 ring-ring ring-offset-2 ring-offset-background shadow-card-lg' : ''}
      `}
    >
      {/* MAIN CONTENT - Always visible */}
      <div className="p-6">
        {/* Header Row */}
        <div className="flex items-start justify-between mb-4">
          <div className="flex items-center gap-3">
            {/* Entry Number Badge */}
            {entryNumber && (
              <div className="w-12 h-12 rounded-xl bg-primary text-white flex items-center justify-center shadow-lg">
                <span className="text-lg font-bold">#{entryNumber}</span>
              </div>
            )}

            {/* Icon & Title */}
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="text-2xl leading-none" aria-hidden="true">{cardStyle.icon}</span>
                <h3 className="text-xl font-bold text-stone-900 dark:text-stone-100">{cardStyle.title}</h3>
                {isPending && (
                  <Badge className="bg-[#B58A3A] text-white text-xs">PENDING</Badge>
                )}
                {isSupplierReturn && summary.returnReason && (
                  <Badge className="bg-destructive text-white text-xs">
                    {summary.returnReason.toUpperCase().replace('_', ' ')}
                  </Badge>
                )}
              </div>

              {/* Date & ID */}
              <div className="flex items-center gap-3 text-sm text-stone-600 dark:text-stone-300">
                <div className="flex items-center gap-1">
                  <Calendar className="w-4 h-4" />
                  <span className="font-medium">{formattedDate.date} • {formattedDate.time}</span>
                </div>
                {shortId && (
                  <Badge className={`${cardStyle.badgeColor} text-white font-mono text-xs`}>
                    {shortId}
                  </Badge>
                )}
              </div>

              {/* Creator */}
              {entry.created_by_name && (
                <div className="flex items-center gap-1 mt-1 text-xs text-[#5C4A3F] dark:text-[#CBBBA9] bg-[#F1ECE3] dark:bg-[#2A231D] rounded-full px-2 py-0.5 w-fit">
                  <User className="w-3 h-3" />
                  <span className="font-semibold">{entry.created_by_name}</span>
                </div>
              )}
            </div>
          </div>

          {/* Expand Button */}
          {!isSettlement && summary.itemCount > 0 && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setIsExpanded(!isExpanded)}
              className="hover:bg-muted"
            >
              {isExpanded ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
            </Button>
          )}
        </div>

        {/* Purity & Item Count Badges */}
        {!isSettlement && (summary.purities.length > 0 || summary.itemCount > 0) && (
          <div className="flex items-center gap-2 mb-4">
            {summary.purities.map((purity, idx) => (
              <Badge key={idx} className="bg-primary text-white font-bold px-3 py-1">
                {purity}%
              </Badge>
            ))}
            {summary.itemCount > 1 && (
              <Badge className="bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9] font-semibold px-3 py-1">
                {summary.itemCount} Items
              </Badge>
            )}
          </div>
        )}

        {/* TOTALS - Large & Prominent */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
          {/* Fine Payable/Returned/Settled */}
          {summary.totalFine > 0 && (
            <div className={`rounded-xl p-4 border-2 ${
              isSupplierReturn
                ? 'bg-[hsl(var(--destructive)/0.08)] border-[hsl(var(--destructive)/0.3)]'
                : isSettlement
                ? 'bg-[hsl(var(--success)/0.08)] border-[hsl(var(--success)/0.3)]'
                : 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] border-[#D9C9A8] dark:border-[#4A3D2A]'
            }`}>
              <div className="flex items-center gap-2 mb-1">
                <Scale className={`w-4 h-4 ${
                  isSupplierReturn ? 'text-destructive' : isSettlement ? 'text-[hsl(var(--success))]' : 'text-[#7A591D] dark:text-[#C89B4B]'
                }`} />
                <span className={`text-xs font-semibold uppercase ${
                  isSupplierReturn ? 'text-destructive' : isSettlement ? 'text-[hsl(var(--success))]' : 'text-[#7A591D] dark:text-[#C89B4B]'
                }`}>
                  {isSupplierReturn ? 'Fine Returned' : (isSettlement ? 'Fine Settled' : 'Fine Payable')}
                </span>
              </div>
              <p className={`text-3xl font-bold ${
                isSupplierReturn ? 'text-destructive' : isSettlement ? 'text-[hsl(var(--success))]' : 'text-[#7A591D] dark:text-[#C89B4B]'
              }`}>
                {isSupplierReturn || isSettlement ? '-' : '+'}{summary.totalFine.toFixed(3)}g
              </p>
            </div>
          )}

          {/* Cash */}
          {summary.totalCash > 0 && (
            <div className="bg-[hsl(var(--success)/0.08)] rounded-xl p-4 border-2 border-[hsl(var(--success)/0.3)]">
              <div className="flex items-center gap-2 mb-1">
                <HandCoins className="w-4 h-4 text-[hsl(var(--success))]" />
                <span className="text-xs font-semibold text-[hsl(var(--success))] uppercase">
                  {isSettlement ? 'Cash Paid' : 'Extra Charges'}
                </span>
              </div>
              <p className="text-3xl font-bold text-[hsl(var(--success))]">
                {isSettlement ? '-' : ''}₹{summary.totalCash.toLocaleString()}
              </p>
            </div>
          )}
        </div>

        {/* Settlement Details (Rate Cut Info) */}
        {isSettlement && summary.ratePerGram && (
          <div className="bg-[#F1ECE3] dark:bg-[#2A231D] rounded-lg p-3 border border-border mb-4">
            <div className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <span className="font-semibold text-[#5C4A3F] dark:text-[#CBBBA9]">Rate per Gram:</span>
                <span className="ml-2 text-stone-700 dark:text-stone-300 font-bold">₹{summary.ratePerGram.toLocaleString()}</span>
              </div>
              {summary.totalFine > 0 && summary.totalCash > 0 && (
                <div>
                  <span className="font-semibold text-[#5C4A3F] dark:text-[#CBBBA9]">Conversion:</span>
                  <span className="ml-2 text-stone-700 dark:text-stone-300 font-mono text-xs">
                    {summary.totalFine.toFixed(3)}g × ₹{summary.ratePerGram.toLocaleString()} = ₹{(summary.totalFine * summary.ratePerGram).toLocaleString()}
                  </span>
                </div>
              )}
              {summary.paymentMethod && (
                <div>
                  <span className="font-semibold text-[#5C4A3F] dark:text-[#CBBBA9]">Method:</span>
                  <span className="ml-2 text-stone-700 dark:text-stone-300">{summary.paymentMethod}</span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Link to Original Entry (for returns) */}
        {isSupplierReturn && entry.entry_short_id && (
          <div className="bg-[#F1ECE3] dark:bg-[#2A231D] rounded-lg p-3 border border-border mb-4">
            <div className="flex items-center gap-2 text-sm">
              <FileText className="w-4 h-4 text-[#5C4A3F] dark:text-[#CBBBA9]" />
              <span className="font-semibold text-[#5C4A3F] dark:text-[#CBBBA9]">From Entry:</span>
              <Badge className="bg-[#F1ECE3] dark:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] font-mono">
                {entry.entry_short_id}
              </Badge>
              {entry.item_id && (
                <>
                  <span className="text-stone-600 dark:text-stone-300">→</span>
                  <Badge className="bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9] font-mono text-xs">
                    {entry.item_id}
                  </Badge>
                </>
              )}
            </div>
            {entry.item_description && (
              <p className="text-sm text-stone-700 dark:text-stone-300 mt-2">{entry.item_description}</p>
            )}
          </div>
        )}

        {/* Shipping Details (for returns) */}
        {isSupplierReturn && (summary.courier || summary.trackingNumber) && (
          <div className="bg-[hsl(var(--destructive)/0.08)] rounded-lg p-3 border border-[hsl(var(--destructive)/0.3)] mb-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
              {summary.courier && (
                <div>
                  <span className="font-semibold text-destructive">Courier:</span>
                  <span className="ml-2 text-stone-700 dark:text-stone-300">{summary.courier}</span>
                </div>
              )}
              {summary.trackingNumber && summary.trackingNumber !== 'N/A' && (
                <div>
                  <span className="font-semibold text-destructive">Tracking:</span>
                  <span className="ml-2 text-stone-700 dark:text-stone-300 font-mono">{summary.trackingNumber}</span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Notes Preview */}
        {summary.notes && (
          <div className="bg-[#F1ECE3] dark:bg-[#2A231D] rounded-lg p-3 border border-border mb-4">
            <p className="text-sm text-stone-700 dark:text-stone-300 italic">
              📝 {summary.notes}
            </p>
          </div>
        )}

        {/* Images & Actions Row */}
        <div className="flex items-center justify-between flex-wrap gap-3">
          {/* Image & Voucher Buttons */}
          <div className="flex items-center gap-2 flex-wrap">
            {/* Jewellery Images — render ALL attached photos per item
                (jewellery_images[] list, falling back to legacy single
                jewellery_image for old entries) */}
            {!isSettlement && entry.items?.map((item, idx) => {
              const itemImages = (item.jewellery_images?.length ? item.jewellery_images : (item.jewellery_image ? [item.jewellery_image] : []));
              return itemImages.map((img, imgIdx) => (
                <Button
                  key={`img-${idx}-${imgIdx}`}
                  size="sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    const imgUrl = convertToApiUrl(img);
                    onViewImage && onViewImage(imgUrl, itemImages.length > 1 ? `Item ${idx + 1} · Photo ${imgIdx + 1}` : `Item ${idx + 1}`);
                  }}
                  className="bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#E9D9B4] dark:hover:bg-[#3A2F1D] text-[#5C4A3F] dark:text-[#CBBBA9] rounded-full px-3 py-1.5 text-xs font-semibold"
                >
                  <ImageIcon className="w-3 h-3 mr-1" />
                  {itemImages.length > 1 ? `Item ${idx + 1}·${imgIdx + 1}` : `Item ${idx + 1}`}
                </Button>
              ));
            })}

            {/* Voucher Images */}
            {!isSettlement && entry.voucher_images?.length > 0 ? (
              entry.voucher_images.map((img, idx) => (
                <div key={`voucher-${idx}`} className="flex gap-1">
                  <Button
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      const imgUrl = convertToApiUrl(img);
                      onViewImage && onViewImage(imgUrl, `Voucher Page ${idx + 1}`);
                    }}
                    className="bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#E9D9B4] dark:hover:bg-[#3A2F1D] text-[#5C4A3F] dark:text-[#CBBBA9] rounded-full px-3 py-1.5 text-xs font-semibold"
                  >
                    <FileText className="w-3 h-3 mr-1" />
                    Page {idx + 1}
                  </Button>
                  <Button
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      const imgUrl = convertToApiUrl(img);
                      const a = document.createElement('a');
                      a.href = imgUrl;
                      a.download = `voucher_page_${idx + 1}.jpg`;
                      a.target = '_blank';
                      a.click();
                    }}
                    className="bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#E9D9B4] dark:hover:bg-[#3A2F1D] text-[#5C4A3F] dark:text-[#CBBBA9] rounded-full px-2 py-1.5"
                    title="Download"
                  >
                    <Download className="w-3 h-3" />
                  </Button>
                </div>
              ))
            ) : !isSettlement && entry.voucher_image ? (
              <div className="flex gap-1">
                <Button
                  size="sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    const imgUrl = convertToApiUrl(entry.voucher_image);
                    onViewImage && onViewImage(imgUrl, 'Voucher');
                  }}
                  className="bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#E9D9B4] dark:hover:bg-[#3A2F1D] text-[#5C4A3F] dark:text-[#CBBBA9] rounded-full px-3 py-1.5 text-xs font-semibold"
                >
                  <FileText className="w-3 h-3 mr-1" />
                  Voucher
                </Button>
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
                  className="bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#E9D9B4] dark:hover:bg-[#3A2F1D] text-[#5C4A3F] dark:text-[#CBBBA9] rounded-full px-2 py-1.5"
                  title="Download"
                >
                  <Download className="w-3 h-3" />
                </Button>
              </div>
            ) : null}

            {/* Settlement Voucher/PDF — supports multiple voucher images
                (new settlements store voucher_images[]; older ones only
                voucher_image, so fall back to it) */}
            {isSettlement && (entry.voucher_images?.length > 0 || entry.voucher_image) && (
              (entry.voucher_images?.length > 0 ? entry.voucher_images : [entry.voucher_image]).map((img, idx, arr) => (
                <Button
                  key={`settlement-voucher-${idx}`}
                  size="sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    const imgUrl = convertToApiUrl(img);
                    onViewImage && onViewImage(imgUrl, arr.length > 1 ? `Settlement Voucher ${idx + 1}` : 'Settlement Voucher');
                  }}
                  className="bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#E9D9B4] dark:hover:bg-[#3A2F1D] text-[#5C4A3F] dark:text-[#CBBBA9] rounded-full px-3 py-1.5 text-xs font-semibold"
                >
                  <FileText className="w-3 h-3 mr-1" />
                  {arr.length > 1 ? `Voucher ${idx + 1}` : 'Voucher'}
                </Button>
              ))
            )}
            {isSettlement && (
              <Button
                size="sm"
                onClick={(e) => {
                  e.stopPropagation();
                  onDownloadPDF && onDownloadPDF(entry.id);
                }}
                className="bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#E9D9B4] dark:hover:bg-[#3A2F1D] text-[#5C4A3F] dark:text-[#CBBBA9] rounded-full px-3 py-1.5 text-xs font-semibold"
              >
                <Download className="w-3 h-3 mr-1" />
                PDF
              </Button>
            )}

            {/* Return PDF Download */}
            {isSupplierReturn && (
              <Button
                size="sm"
                onClick={async (e) => {
                  e.stopPropagation();
                  try {
                    const apiClient = (await import('../../utils/api')).default;
                    const response = await apiClient.get(`/supplier-returns/${entry.id}/pdf`, {
                      responseType: 'blob'
                    });
                    const blob = new Blob([response.data], { type: 'application/pdf' });
                    const url = window.URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `return_${entry.id.slice(-6)}_${new Date().toISOString().split('T')[0]}.pdf`;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    window.URL.revokeObjectURL(url);
                  } catch (error) {
                    console.error('Error downloading return PDF:', error);
                  }
                }}
                className="bg-[hsl(var(--destructive)/0.08)] hover:bg-[#F6E4E4] dark:hover:bg-[#400909] text-destructive rounded-full px-3 py-1.5 text-xs font-semibold"
              >
                <Download className="w-3 h-3 mr-1" />
                Return PDF
              </Button>
            )}
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-2">
            {canAttachImages && (
              <Button
                size="sm"
                onClick={(e) => {
                  e.stopPropagation();
                  onAttachImages && onAttachImages(entry, isSettlement ? 'settlement' : 'entry');
                }}
                className="bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] rounded-lg px-4 py-2 font-semibold"
                title="Upload voucher or jewellery photos onto this record"
              >
                <ImagePlus className="w-4 h-4 mr-1" />
                {isSettlement ? 'Voucher' : 'Photos'}
              </Button>
            )}
            {!isPending && !isSupplierReturn && (
              <Button
                size="sm"
                onClick={(e) => {
                  e.stopPropagation();
                  onEdit && onEdit(entry);
                }}
                className="bg-[#B58A3A] hover:bg-[#9C7530] text-white rounded-lg px-4 py-2 font-semibold"
              >
                <Edit2 className="w-4 h-4 mr-1" />
                Edit
              </Button>
            )}

            {((!isPending && !isSettlement && !isSupplierReturn) || isSettlement || isSupplierReturn) && (
              <Button
                size="sm"
                variant="destructive"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete && onDelete(
                    entry.id,
                    entry.settlement_type || entry.type,
                    entry.entry_date || entry.settlement_date || entry.return_date || entry.date
                  );
                }}
                className="bg-destructive hover:bg-destructive text-white rounded-lg px-4 py-2 font-semibold"
              >
                <Trash2 className="w-4 h-4 mr-1" />
                Delete
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* EXPANDED DETAILS */}
      {isExpanded && !isSettlement && entry.items && entry.items.length > 0 && (
        <div className="border-t border-stone-200 bg-card p-6 space-y-3">
          <h4 className="font-bold text-stone-900 dark:text-stone-100 mb-3">Item Details</h4>
          {entry.items.map((item, idx) => (
            <div key={idx} className="bg-card rounded-xl p-5 border-2 border-border shadow-sm">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-primary text-white flex items-center justify-center text-lg font-bold shadow-md">
                    I{idx + 1}
                  </div>
                  <div>
                    <h5 className="font-bold text-stone-900 dark:text-stone-100 text-lg">
                      {item.item_description || `Item ${idx + 1}`}
                    </h5>
                    {item.item_type && (
                      <p className="text-xs text-[#5C4A3F] dark:text-[#CBBBA9] font-semibold uppercase">
                        {item.item_type}
                      </p>
                    )}
                  </div>
                </div>
                {(item.jewellery_images?.length ? item.jewellery_images : (item.jewellery_image ? [item.jewellery_image] : [])).map((img, imgIdx, arr) => (
                  <Button
                    key={`detail-img-${imgIdx}`}
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      const imgUrl = convertToApiUrl(img);
                      onViewImage && onViewImage(imgUrl, arr.length > 1 ? `${item.item_description || `Item ${idx + 1}`} · Photo ${imgIdx + 1}` : (item.item_description || `Item ${idx + 1}`));
                    }}
                    className="bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] px-4 py-2 rounded-lg font-semibold mr-2"
                  >
                    <ImageIcon className="w-4 h-4 mr-2" />
                    {arr.length > 1 ? `Photo ${imgIdx + 1}` : 'View Image'}
                  </Button>
                ))}
              </div>

              {/* Main Weight & Purity Grid */}
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3 mb-3">
                {/* Purity */}
                <div className="bg-muted rounded-lg p-3 border-2 border-border">
                  <p className="text-xs text-[#5C4A3F] dark:text-[#CBBBA9] font-bold mb-1 uppercase tracking-wide">Purity</p>
                  <p className="text-2xl font-bold text-[#5C4A3F] dark:text-[#CBBBA9]">{item.purity}%</p>
                </div>

                {/* Gross Weight */}
                <div className="bg-muted rounded-lg p-3 border-2 border-border">
                  <p className="text-xs text-[#5C4A3F] dark:text-[#CBBBA9] font-bold mb-1 uppercase tracking-wide">Gross Wt.</p>
                  <p className="text-2xl font-bold text-[#5C4A3F] dark:text-[#CBBBA9]">{parseFloat(item.gross_weight || 0).toFixed(3)}g</p>
                </div>

                {/* Net Weight */}
                <div className="bg-[hsl(var(--success)/0.08)] rounded-lg p-3 border-2 border-[hsl(var(--success)/0.3)]">
                  <p className="text-xs text-[hsl(var(--success))] font-bold mb-1 uppercase tracking-wide">Net Wt.</p>
                  <p className="text-2xl font-bold text-[hsl(var(--success))]">{parseFloat(item.net_weight || 0).toFixed(3)}g</p>
                </div>

                {/* Wastage % */}
                <div className="bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] rounded-lg p-3 border-2 border-[#D9C9A8] dark:border-[#4A3D2A]">
                  <p className="text-xs text-[#7A591D] dark:text-[#C89B4B] font-bold mb-1 uppercase tracking-wide">Wastage %</p>
                  <p className="text-2xl font-bold text-[#7A591D] dark:text-[#C89B4B]">{parseFloat(item.wastage_percent || 0).toFixed(1)}%</p>
                </div>

                {/* Fine Payable */}
                <div className="bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] rounded-lg p-3 border-2 border-[#D9C9A8] dark:border-[#4A3D2A] shadow-md">
                  <p className="text-xs text-[#7A591D] dark:text-[#C89B4B] font-bold mb-1 uppercase tracking-wide">Fine Payable</p>
                  <p className="text-2xl font-bold text-[#7A591D] dark:text-[#C89B4B]">{parseFloat(item.fine_payable || 0).toFixed(3)}g</p>
                </div>
              </div>

              {/* Secondary Details Grid */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {/* Ghat/Rhodium Weight */}
                {(item.ghat_weight !== undefined && item.ghat_weight !== null && parseFloat(item.ghat_weight) !== 0) && (
                  <div className="bg-muted rounded-lg p-3 border-2 border-border">
                    <p className="text-xs text-[#5C4A3F] dark:text-[#CBBBA9] font-bold mb-1 uppercase tracking-wide">Ghat/Rhodium</p>
                    <p className="text-xl font-bold text-[#5C4A3F] dark:text-[#CBBBA9]">{parseFloat(item.ghat_weight).toFixed(3)}g</p>
                  </div>
                )}

                {/* Extra Charges */}
                {(item.extra_charges !== undefined && item.extra_charges !== null && parseFloat(item.extra_charges) !== 0) && (
                  <div className="bg-[hsl(var(--destructive)/0.08)] rounded-lg p-3 border-2 border-[hsl(var(--destructive)/0.3)]">
                    <p className="text-xs text-destructive font-bold mb-1 uppercase tracking-wide">Extra Charges</p>
                    <p className="text-xl font-bold text-destructive">₹{parseFloat(item.extra_charges).toLocaleString('en-IN')}</p>
                  </div>
                )}

                {/* Box Number */}
                {item.box_number && (
                  <div className="bg-muted rounded-lg p-3 border-2 border-stone-200">
                    <p className="text-xs text-stone-700 dark:text-stone-300 font-bold mb-1 uppercase tracking-wide">Box Number</p>
                    <p className="text-xl font-bold text-stone-900 dark:text-stone-100">{item.box_number}</p>
                  </div>
                )}

                {/* Melting % */}
                {(item.melting_percent !== undefined && item.melting_percent !== null && parseFloat(item.melting_percent) !== 0) && (
                  <div className="bg-muted rounded-lg p-3 border-2 border-border">
                    <p className="text-xs text-[#5C4A3F] dark:text-[#CBBBA9] font-bold mb-1 uppercase tracking-wide">Melting %</p>
                    <p className="text-xl font-bold text-[#5C4A3F] dark:text-[#CBBBA9]">{parseFloat(item.melting_percent).toFixed(2)}%</p>
                  </div>
                )}
              </div>

              {/* Formula Breakdown */}
              <div className="mt-4 bg-muted rounded-lg p-4 border-2 border-border">
                <p className="text-xs text-[#5C4A3F] dark:text-[#CBBBA9] font-bold mb-2 uppercase tracking-wide flex items-center gap-2">
                  <Scale className="w-4 h-4" />
                  Calculation Breakdown
                </p>
                <div className="font-mono text-sm text-stone-800 dark:text-stone-100 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[#5C4A3F] dark:text-[#CBBBA9] font-semibold">Fine = </span>
                    <span>
                      ({parseFloat(item.net_weight || 0).toFixed(3)}g Net × ({parseFloat(item.purity || 0).toFixed(1)}% + {parseFloat(item.wastage_percent || 0).toFixed(1)}% Wastage) / 100)
                    </span>
                  </div>
                  {(item.ghat_weight && parseFloat(item.ghat_weight) !== 0) && (
                    <div className="flex items-center gap-2 text-[#5C4A3F] dark:text-[#CBBBA9]">
                      <span className="font-semibold">+ Ghat:</span>
                      <span>{parseFloat(item.ghat_weight).toFixed(3)}g</span>
                    </div>
                  )}
                  <div className="flex items-center gap-2 border-t-2 border-border pt-2 mt-2">
                    <span className="text-[#7A591D] dark:text-[#C89B4B] font-bold">Total Fine Payable = </span>
                    <span className="text-[#7A591D] dark:text-[#C89B4B] font-bold text-lg">{parseFloat(item.fine_payable || 0).toFixed(3)}g</span>
                  </div>
                </div>
              </div>

              {/* Item Notes */}
              {item.notes && (
                <div className="mt-3 bg-muted rounded-lg p-3 border-2 border-stone-200">
                  <p className="text-xs text-stone-700 dark:text-stone-300 font-bold mb-1 uppercase tracking-wide">Notes</p>
                  <p className="text-sm text-stone-800 dark:text-stone-100 italic">{item.notes}</p>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
};

export default TimelineEntry;
