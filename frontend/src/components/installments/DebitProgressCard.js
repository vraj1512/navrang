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
      bg: 'bg-gradient-to-br from-gray-50 to-slate-50',
      border: 'border-gray-300',
      accent: 'text-gray-600',
      progress: 'bg-gray-400'
    };

    if (isOverdue) return {
      bg: 'bg-gradient-to-br from-red-50 to-rose-50',
      border: 'border-red-300',
      accent: 'text-red-700',
      progress: 'bg-red-500',
      badge: 'bg-red-100 text-red-800 border-red-300'
    };

    if (isDueToday) return {
      bg: 'bg-gradient-to-br from-amber-50 to-yellow-50',
      border: 'border-amber-300',
      accent: 'text-amber-700',
      progress: 'bg-amber-500',
      badge: 'bg-amber-100 text-amber-800 border-amber-300'
    };

    return {
      bg: 'bg-gradient-to-br from-purple-50 to-violet-50',
      border: 'border-purple-300',
      accent: 'text-purple-700',
      progress: 'bg-purple-500',
      badge: 'bg-purple-100 text-purple-800 border-purple-300'
    };
  };

  const colors = getStatusColor();

  return (
    <Card className={`${colors.bg} border-2 ${colors.border} transition-all duration-200 hover:shadow-xl ${className}`}>
      <div className="p-5">
        {/* Header with Status Badge */}
        <div className="flex items-start justify-between mb-4">
          <div className="flex-1">
            <h3 className="text-lg font-bold text-gray-900 mb-1">
              {debit.description || 'Pending Bill'}
            </h3>
            <p className="text-sm text-gray-600 flex items-center gap-1">
              <DollarSign className="w-4 h-4" />
              Total: ₹{totalAmount.toLocaleString('en-IN')}
            </p>
          </div>

          {/* Status Badges */}
          <div className="flex flex-col gap-2 items-end">
            {isOverdue && (
              <span className="flex items-center gap-1 px-3 py-1 bg-red-100 text-red-800 border border-red-300 rounded-full text-xs font-bold">
                <AlertCircle className="w-3 h-3" />
                OVERDUE
              </span>
            )}
            {isDueToday && !isOverdue && (
              <span className="flex items-center gap-1 px-3 py-1 bg-amber-100 text-amber-800 border border-amber-300 rounded-full text-xs font-bold">
                <Clock className="w-3 h-3" />
                DUE TODAY
              </span>
            )}
            {isPaid && (
              <span className="px-3 py-1 bg-green-100 text-green-800 border border-green-300 rounded-full text-xs font-semibold">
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
          <div className="text-center p-3 bg-white rounded-lg border border-gray-200">
            <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">Paid</p>
            <p className="text-sm font-bold text-green-700">
              ₹{paidAmount.toLocaleString('en-IN')}
            </p>
          </div>
          <div className="text-center p-3 bg-white rounded-lg border border-gray-200">
            <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">Remaining</p>
            <p className={`text-sm font-bold ${isPaid ? 'text-gray-600' : colors.accent}`}>
              ₹{Math.max(0, remainingAmount).toLocaleString('en-IN')}
            </p>
          </div>
          <div className="text-center p-3 bg-white rounded-lg border border-gray-200">
            <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">Progress</p>
            <p className="text-sm font-bold text-blue-700">
              {Math.round(progressPercent)}%
            </p>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="mb-4">
          <div className="w-full bg-gray-200 rounded-full h-3 overflow-hidden">
            <div
              className={`${colors.progress} h-3 rounded-full transition-all duration-500`}
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>

        {/* Due Date Info */}
        <div className="mb-4 p-3 bg-white rounded-lg border border-gray-200">
          <div className="space-y-2">
            {debit.due_date && (
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-gray-600" />
                  <span className="text-xs font-semibold text-gray-700 uppercase tracking-wide">
                    Due Date
                  </span>
                </div>
                <span className={`text-sm font-bold ${isOverdue ? 'text-red-700' : 'text-gray-900'}`}>
                  {new Date(debit.due_date).toLocaleDateString('en-IN', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric'
                  })}
                  {isOverdue && !debit.follow_up_date && (
                    <span className="ml-2 text-xs text-red-600">(Overdue)</span>
                  )}
                </span>
              </div>
            )}

            {/* Follow-up reminder */}
            {debit.follow_up_date && (
              <div className="flex items-center justify-between pt-2 border-t border-gray-200">
                <span className="text-xs font-medium text-blue-600">
                  🔔 Reminder
                </span>
                <span className="text-sm font-bold text-blue-700">
                  {new Date(debit.follow_up_date).toLocaleDateString('en-IN', {
                    day: 'numeric',
                    month: 'short'
                  })}
                  {isDueToday && (
                    <span className="ml-2 text-xs text-amber-600 font-bold">(Call today!)</span>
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
                className="bg-gradient-to-r from-green-600 to-green-700 hover:from-green-700 hover:to-green-800 text-white text-sm"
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
                className="bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 text-white text-sm"
              >
                <Calendar className="w-4 h-4 mr-1" />
                Remind
              </Button>
              <Button
                onClick={() => onDelete(debit)}
                className="col-span-2 bg-white hover:bg-red-50 text-red-600 border-2 border-red-300 hover:border-red-400 text-sm"
              >
                🗑️ Delete
              </Button>
            </>
          ) : (
            <>
              <Button
                disabled
                className="bg-green-100 text-green-700 cursor-not-allowed text-sm"
              >
                ✓ Paid in Full
              </Button>
              <Button
                onClick={() => onDelete(debit)}
                className="bg-white hover:bg-red-50 text-red-600 border-2 border-red-300 hover:border-red-400 text-sm"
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
