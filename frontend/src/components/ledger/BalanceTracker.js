import React from 'react';
import { Card } from '../ui/card';
import { TrendingUp, TrendingDown, Minus } from 'lucide-react';

/**
 * Balance Tracker Component - Visual Financial Summary
 *
 * Smart UX Features:
 * - Color-coded status (Green = clear, Orange/Red = owed)
 * - Trend indicators (improving/worsening)
 * - Progress bars for quick visual scan
 * - Large numbers for at-a-glance reading
 */
const BalanceTracker = ({ supplierDetails, className = '' }) => {
  if (!supplierDetails) return null;

  const finePending = supplierDetails.total_fine_pending || 0;
  const cashPending = supplierDetails.total_cash_pending || 0;

  // Use threshold for "zero" to handle floating point precision
  const THRESHOLD = 0.01; // Consider anything less than 0.01 as zero
  const fineIsSettled = Math.abs(finePending) < THRESHOLD;
  const cashIsSettled = Math.abs(cashPending) < THRESHOLD;

  // Smart status determination
  const fineStatus = fineIsSettled ? 'clear' : finePending > 0 ? 'owed' : 'excess';
  const cashStatus = cashIsSettled ? 'clear' : cashPending > 0 ? 'owed' : 'excess';

  const getStatusColor = (status, type = 'bg') => {
    const colors = {
      clear: type === 'bg' ? 'bg-[hsl(var(--success)/0.08)]' : type === 'text' ? 'text-[hsl(var(--success))]' : 'border-[hsl(var(--success)/0.3)]',
      owed: type === 'bg' ? 'bg-[hsl(var(--destructive)/0.08)]' : type === 'text' ? 'text-destructive' : 'border-[hsl(var(--destructive)/0.3)]',
      excess: type === 'bg' ? 'bg-[#F1ECE3] dark:bg-[#2A231D]' : type === 'text' ? 'text-[#5C4A3F] dark:text-[#CBBBA9]' : 'border-border',
    };
    return colors[status] || colors.clear;
  };

  const getStatusIcon = (status) => {
    if (status === 'owed') return <TrendingUp className="w-5 h-5" />;
    if (status === 'excess') return <TrendingDown className="w-5 h-5" />;
    return <Minus className="w-5 h-5" />;
  };

  const getStatusLabel = (status) => {
    if (status === 'owed') return 'Amount Owed';
    if (status === 'excess') return 'Excess Paid';
    return 'Settled';
  };

  return (
    <Card className={`bg-background border-2 border-[hsl(var(--success)/0.3)] ${className}`}>
      <div className="p-6">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div>
            <h3 className="text-2xl font-bold text-stone-900 dark:text-stone-100">
              {supplierDetails.supplier?.name || 'Supplier'}
            </h3>
            <p className="text-sm text-stone-600 dark:text-stone-300 mt-1">
              {supplierDetails.supplier?.contact || 'No contact'}
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs text-stone-500 dark:text-stone-400 uppercase tracking-wide">Balance Status</p>
            <p className={`text-sm font-bold mt-1 ${
              fineIsSettled && cashIsSettled ? 'text-[hsl(var(--success))]' : 'text-destructive'
            }`}>
              {fineIsSettled && cashIsSettled ? '✓ All Clear' : '⚠ Pending'}
            </p>
          </div>
        </div>

        {/* Balance Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Fine Metal Balance */}
          <div className={`${getStatusColor(fineStatus, 'bg')} rounded-xl p-5 border-2 ${getStatusColor(fineStatus, 'border')} transition-colors hover:shadow-lg`}>
            <div className="flex items-start justify-between mb-3">
              <div>
                <p className="text-xs text-stone-600 dark:text-stone-300 uppercase tracking-wide mb-1">Fine Metal (999)</p>
                <p className={`text-3xl font-bold ${getStatusColor(fineStatus, 'text')}`}>
                  {Math.abs(finePending).toFixed(3)}g
                </p>
              </div>
              <div className={`${getStatusColor(fineStatus, 'text')}`}>
                {getStatusIcon(fineStatus)}
              </div>
            </div>
            <div className="flex items-center justify-between">
              <p className={`text-xs font-medium ${getStatusColor(fineStatus, 'text')}`}>
                {getStatusLabel(fineStatus)}
              </p>
              {fineStatus === 'clear' && (
                <span className="text-xs bg-[#E4EFE8] dark:bg-[#123F26] text-[hsl(var(--success))] px-2 py-1 rounded-full font-semibold">
                  Settled ✓
                </span>
              )}
            </div>

            {/* Visual progress bar for owed amounts */}
            {fineStatus === 'owed' && (
              <div className="mt-3">
                <div className="h-2 bg-card rounded-full overflow-hidden">
                  <div
                    className="h-full bg-destructive rounded-full transition-colors duration-500"
                    style={{
                      width: `${Math.min((finePending / 100) * 100, 100)}%`
                    }}
                  ></div>
                </div>
              </div>
            )}
          </div>

          {/* Cash Balance */}
          <div className={`${getStatusColor(cashStatus, 'bg')} rounded-xl p-5 border-2 ${getStatusColor(cashStatus, 'border')} transition-colors hover:shadow-lg`}>
            <div className="flex items-start justify-between mb-3">
              <div>
                <p className="text-xs text-stone-600 dark:text-stone-300 uppercase tracking-wide mb-1">Cash Amount</p>
                <p className={`text-3xl font-bold ${getStatusColor(cashStatus, 'text')}`}>
                  ₹{Math.abs(cashPending).toLocaleString('en-IN')}
                </p>
              </div>
              <div className={`${getStatusColor(cashStatus, 'text')}`}>
                {getStatusIcon(cashStatus)}
              </div>
            </div>
            <div className="flex items-center justify-between">
              <p className={`text-xs font-medium ${getStatusColor(cashStatus, 'text')}`}>
                {getStatusLabel(cashStatus)}
              </p>
              {cashStatus === 'clear' && (
                <span className="text-xs bg-[#E4EFE8] dark:bg-[#123F26] text-[hsl(var(--success))] px-2 py-1 rounded-full font-semibold">
                  Settled ✓
                </span>
              )}
            </div>

            {/* Visual progress bar for owed amounts */}
            {cashStatus === 'owed' && (
              <div className="mt-3">
                <div className="h-2 bg-card rounded-full overflow-hidden">
                  <div
                    className="h-full bg-destructive rounded-full transition-colors duration-500"
                    style={{
                      width: `${Math.min((cashPending / 10000) * 100, 100)}%`
                    }}
                  ></div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Quick action hint */}
        {(finePending > 0 || cashPending > 0) && (
          <div className="mt-4 p-3 bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] border border-[#D9C9A8] dark:border-[#4A3D2A] rounded-lg">
            <p className="text-xs text-[#7A591D] dark:text-[#C89B4B]">
              💡 <span className="font-semibold">Quick Tip:</span> Click "Record Settlement" below to clear pending amounts
            </p>
          </div>
        )}
      </div>
    </Card>
  );
};

export default BalanceTracker;
