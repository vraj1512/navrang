import React from 'react';
import { Card } from '../ui/card';
import { Button } from '../ui/button';
import { Calendar, AlertCircle, Clock, DollarSign } from 'lucide-react';

/**
 * Debit Progress Card Component - Visual Pending Bill Display
 *
 * Smart UX Features:
 * - Horizontal progress bar (simpler than circular for bills)
 * - Color-coded urgency (green=paid, yellow=pending, red=overdue)
 * - Remaining amount prominently displayed
 * - Quick pay and reminder actions
 */
const DebitProgressCard = ({
  debit,
  onRecordPayment,
  onSetReminder,
  onDelete,
  isOverdue,
  isDueToday,
  className = ''
}) => {
  const totalAmount = debit.debit_amount || 0;
  const paidAmount = debit.paid_amount || 0;
  const remainingAmount = totalAmount - paidAmount;
  const progressPercent = totalAmount > 0 ? Math.min((paidAmount / totalAmount) * 100, 100) : 0;
  const isPaid = remainingAmount <= 0;

  // Determine card status color
  const getStatusColor = () => {
    if (isPaid) return {
      bg: 'bg-muted',
      border: 'border-stone-300',
      accent: 'text-stone-600 dark:text-stone-300',
      progress: 'bg-stone-400'
    };

    if (isOverdue) return {
      bg: 'bg-[hsl(var(--destructive)/0.08)]',
      border: 'border-[hsl(var(--destructive)/0.3)]',
      accent: 'text-destructive',
      progress: 'bg-destructive',
      badge: 'bg-[hsl(var(--destructive)/0.08)] text-destructive border-[hsl(var(--destructive)/0.3)]'
    };

    if (isDueToday) return {
      bg: 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D]',
      border: 'border-[#D9C9A8] dark:border-[#4A3D2A]',
      accent: 'text-[#9C7530] dark:text-[#C89B4B]',
      progress: 'bg-[#B58A3A]',
      badge: 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#9C7530] dark:text-[#C89B4B] border-[#D9C9A8] dark:border-[#4A3D2A]'
    };

    return {
      bg: 'bg-muted',
      border: 'border-border',
      accent: 'text-[#5C4A3F] dark:text-[#CBBBA9]',
      progress: 'bg-[#F1ECE3] dark:bg-[#2A231D]',
      badge: 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9] border-border'
    };
  };

  const colors = getStatusColor();

  return (
    <Card className={`${colors.bg} border-2 ${colors.border} transition-colors duration-200 hover:shadow-xl ${className}`}>
      <div className="p-5">
        {/* Header with Status Badge */}
        <div className="flex items-start justify-between mb-4">
          <div className="flex-1">
            <h3 className="text-lg font-bold text-stone-900 dark:text-stone-100 mb-1">
              {debit.description || 'Pending Bill'}
            </h3>
            <p className="text-sm text-stone-600 dark:text-stone-300 flex items-center gap-1">
              <DollarSign className="w-4 h-4" />
              Total: ₹{totalAmount.toLocaleString('en-IN')}
            </p>
          </div>

          {/* Status Badges */}
          <div className="flex flex-col gap-2 items-end">
            {isOverdue && (
              <span className="flex items-center gap-1 px-3 py-1 bg-[hsl(var(--destructive)/0.08)] text-destructive border border-[hsl(var(--destructive)/0.3)] rounded-full text-xs font-bold">
                <AlertCircle className="w-3 h-3" />
                OVERDUE
              </span>
            )}
            {isDueToday && !isOverdue && (
              <span className="flex items-center gap-1 px-3 py-1 bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#9C7530] dark:text-[#C89B4B] border border-[#D9C9A8] dark:border-[#4A3D2A] rounded-full text-xs font-bold">
                <Clock className="w-3 h-3" />
                DUE TODAY
              </span>
            )}
            {isPaid && (
              <span className="px-3 py-1 bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))] border border-[hsl(var(--success)/0.3)] rounded-full text-xs font-semibold">
                ✓ Paid
              </span>
            )}
            {!isPaid && !isOverdue && !isDueToday && (
              <span className={`px-3 py-1 ${colors.badge} border rounded-full text-xs font-semibold`}>
                Pending
              </span>
            )}
          </div>
        </div>

        {/* Payment Summary */}
        <div className="grid grid-cols-3 gap-3 mb-4">
          <div className="text-center p-3 bg-white rounded-lg border border-stone-200">
            <p className="text-xs text-stone-500 dark:text-stone-400 uppercase tracking-wide mb-1">Paid</p>
            <p className="text-sm font-bold text-[hsl(var(--success))]">
              ₹{paidAmount.toLocaleString('en-IN')}
            </p>
          </div>
          <div className="text-center p-3 bg-white rounded-lg border border-stone-200">
            <p className="text-xs text-stone-500 dark:text-stone-400 uppercase tracking-wide mb-1">Remaining</p>
            <p className={`text-sm font-bold ${isPaid ? 'text-stone-600 dark:text-stone-300' : colors.accent}`}>
              ₹{Math.max(0, remainingAmount).toLocaleString('en-IN')}
            </p>
          </div>
          <div className="text-center p-3 bg-white rounded-lg border border-stone-200">
            <p className="text-xs text-stone-500 dark:text-stone-400 uppercase tracking-wide mb-1">Progress</p>
            <p className="text-sm font-bold text-[#5C4A3F] dark:text-[#CBBBA9]">
              {Math.round(progressPercent)}%
            </p>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="mb-4">
          <div className="w-full bg-stone-200 rounded-full h-3 overflow-hidden">
            <div
              className={`${colors.progress} h-3 rounded-full transition-colors duration-500`}
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>

        {/* Due Date Info */}
        <div className="mb-4 p-3 bg-white rounded-lg border border-stone-200">
          <div className="space-y-2">
            {debit.due_date && (
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-stone-600 dark:text-stone-300" />
                  <span className="text-xs font-semibold text-stone-700 dark:text-stone-300 uppercase tracking-wide">
                    Due Date
                  </span>
                </div>
                <span className={`text-sm font-bold ${isOverdue ? 'text-destructive' : 'text-stone-900 dark:text-stone-100'}`}>
                  {new Date(debit.due_date).toLocaleDateString('en-IN', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric'
                  })}
                  {isOverdue && !debit.follow_up_date && (
                    <span className="ml-2 text-xs text-destructive">(Overdue)</span>
                  )}
                </span>
              </div>
            )}

            {/* Follow-up reminder */}
            {debit.follow_up_date && (
              <div className="flex items-center justify-between pt-2 border-t border-stone-200">
                <span className="text-xs font-medium text-[#5C4A3F] dark:text-[#CBBBA9]">
                  🔔 Reminder
                </span>
                <span className="text-sm font-bold text-[#5C4A3F] dark:text-[#CBBBA9]">
                  {new Date(debit.follow_up_date).toLocaleDateString('en-IN', {
                    day: 'numeric',
                    month: 'short'
                  })}
                  {isDueToday && (
                    <span className="ml-2 text-xs text-[#9C7530] dark:text-[#C89B4B] font-bold">(Call today!)</span>
                  )}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Action Buttons */}
        <div className="grid grid-cols-2 gap-2">
          {!isPaid ? (
            <>
              <Button
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  e.nativeEvent.stopImmediatePropagation();  // CRITICAL FIX: Stop ALL propagation including capture phase
                  onRecordPayment(debit);
                }}
                type="button"
                className="bg-[hsl(var(--success))] text-white text-sm"
              >
                💰 Pay
              </Button>
              <Button
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  e.nativeEvent.stopImmediatePropagation();  // CRITICAL FIX: Stop ALL propagation
                  onSetReminder(debit);
                }}
                type="button"
                className="bg-primary text-white text-sm"
              >
                <Calendar className="w-4 h-4 mr-1" />
                Remind
              </Button>
              <Button
                onClick={() => onDelete(debit)}
                className="col-span-2 bg-white hover:bg-[hsl(var(--destructive)/0.08)] text-destructive border-2 border-[hsl(var(--destructive)/0.3)] hover:border-[hsl(var(--destructive)/0.3)] text-sm"
              >
                🗑️ Delete
              </Button>
            </>
          ) : (
            <>
              <Button
                disabled
                className="bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))] cursor-not-allowed text-sm"
              >
                ✓ Paid in Full
              </Button>
              <Button
                onClick={() => onDelete(debit)}
                className="bg-white hover:bg-[hsl(var(--destructive)/0.08)] text-destructive border-2 border-[hsl(var(--destructive)/0.3)] hover:border-[hsl(var(--destructive)/0.3)] text-sm"
              >
                🗑️ Delete
              </Button>
            </>
          )}
        </div>
      </div>
    </Card>
  );
};

export default DebitProgressCard;
