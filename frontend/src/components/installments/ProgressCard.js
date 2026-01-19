import React from 'react';
import { Card } from '../ui/card';
import { Button } from '../ui/button';
import { TrendingUp, TrendingDown, Calendar, AlertCircle, CheckCircle, Clock } from 'lucide-react';

/**
 * Progress Card Component - Visual Installment Plan Display
 *
 * Smart UX Features:
 * - Circular progress indicator (visual at-a-glance)
 * - Color-coded status (green=on-track, yellow=due-soon, red=overdue)
 * - Next payment prominently displayed
 * - Quick action buttons
 * - Trend indicators for payment history
 */
const ProgressCard = ({
  plan,
  onViewDetails,
  onRecordPayment,
  onSetReminder,
  isOverdue,
  isDueToday,
  className = ''
}) => {
  // Calculate progress percentage
  const progressPercent = plan.total_amount > 0
    ? Math.min((plan.paid_amount / plan.total_amount) * 100, 100)
    : 0;

  // Determine card status color
  const getStatusColor = () => {
    if (!plan.is_active) return {
      bg: 'bg-gradient-to-br from-gray-50 to-slate-50',
      border: 'border-gray-300',
      accent: 'text-gray-600',
      progress: 'stroke-gray-400'
    };

    if (isOverdue) return {
      bg: 'bg-gradient-to-br from-red-50 to-rose-50',
      border: 'border-red-300',
      accent: 'text-red-700',
      progress: 'stroke-red-500',
      badge: 'bg-red-100 text-red-800 border-red-300'
    };

    if (isDueToday) return {
      bg: 'bg-gradient-to-br from-amber-50 to-yellow-50',
      border: 'border-amber-300',
      accent: 'text-amber-700',
      progress: 'stroke-amber-500',
      badge: 'bg-amber-100 text-amber-800 border-amber-300'
    };

    return {
      bg: 'bg-gradient-to-br from-green-50 to-emerald-50',
      border: 'border-green-300',
      accent: 'text-green-700',
      progress: 'stroke-green-500',
      badge: 'bg-green-100 text-green-800 border-green-300'
    };
  };

  const colors = getStatusColor();

  // Calculate remaining installments
  const remainingAmount = plan.total_amount - plan.paid_amount;
  const estimatedInstallmentsLeft = Math.ceil(remainingAmount / plan.installment_amount);

  return (
    <Card className={`${colors.bg} border-2 ${colors.border} transition-all duration-200 hover:shadow-xl ${className}`}>
      <div className="p-6">
        {/* Header with Status Badge */}
        <div className="flex items-start justify-between mb-4">
          <div className="flex-1">
            <h3 className="text-2xl font-bold text-gray-900 mb-1">
              ₹{plan.total_amount.toLocaleString('en-IN')}
            </h3>
            <p className="text-sm text-gray-600">
              ₹{plan.installment_amount.toLocaleString('en-IN')} / {plan.frequency}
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
            {plan.is_active && !isOverdue && !isDueToday && (
              <span className="flex items-center gap-1 px-3 py-1 bg-green-100 text-green-800 border border-green-300 rounded-full text-xs font-semibold">
                <CheckCircle className="w-3 h-3" />
                Active
              </span>
            )}
            {!plan.is_active && (
              <span className="px-3 py-1 bg-gray-100 text-gray-800 border border-gray-300 rounded-full text-xs font-semibold">
                Completed
              </span>
            )}
          </div>
        </div>

        {/* Circular Progress Indicator */}
        <div className="flex items-center justify-center mb-6">
          <div className="relative w-40 h-40">
            {/* Background circle */}
            <svg className="transform -rotate-90 w-40 h-40">
              <circle
                cx="80"
                cy="80"
                r="70"
                stroke="currentColor"
                strokeWidth="12"
                fill="transparent"
                className="text-gray-200"
              />
              {/* Progress circle */}
              <circle
                cx="80"
                cy="80"
                r="70"
                stroke="currentColor"
                strokeWidth="12"
                fill="transparent"
                strokeDasharray={`${2 * Math.PI * 70}`}
                strokeDashoffset={`${2 * Math.PI * 70 * (1 - progressPercent / 100)}`}
                className={colors.progress}
                strokeLinecap="round"
              />
            </svg>
            {/* Center text */}
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className={`text-3xl font-bold ${colors.accent}`}>
                {Math.round(progressPercent)}%
              </span>
              <span className="text-xs text-gray-600 mt-1">Completed</span>
            </div>
          </div>
        </div>

        {/* Payment Summary */}
        <div className="grid grid-cols-2 gap-4 mb-4 pb-4 border-b border-gray-200">
          <div>
            <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">Paid</p>
            <p className="text-lg font-bold text-green-700">
              ₹{plan.paid_amount.toLocaleString('en-IN')}
            </p>
            {plan.paid_amount > 0 && (
              <div className="flex items-center gap-1 text-xs text-green-600 mt-1">
                <TrendingUp className="w-3 h-3" />
                <span>On track</span>
              </div>
            )}
          </div>
          <div>
            <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">Remaining</p>
            <p className="text-lg font-bold text-amber-700">
              ₹{remainingAmount.toLocaleString('en-IN')}
            </p>
            {estimatedInstallmentsLeft > 0 && (
              <p className="text-xs text-gray-600 mt-1">
                ~{estimatedInstallmentsLeft} payments left
              </p>
            )}
          </div>
        </div>

        {/* Next Payment Info */}
        {plan.is_active && (
          <div className="mb-4 p-3 bg-white rounded-lg border border-gray-200">
            <div className="flex items-center gap-2 mb-2">
              <Calendar className="w-4 h-4 text-blue-600" />
              <p className="text-xs font-semibold text-gray-700 uppercase tracking-wide">
                Next Payment
              </p>
            </div>
            {plan.next_due_date ? (
              <div>
                <p className="text-sm font-bold text-gray-900">
                  {new Date(plan.next_due_date).toLocaleDateString('en-IN', {
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric'
                  })}
                </p>
                <p className="text-xs text-gray-600 mt-1">
                  Expected: ₹{plan.installment_amount.toLocaleString('en-IN')}
                </p>
              </div>
            ) : (
              <p className="text-sm text-gray-600">No upcoming payment</p>
            )}

            {/* Follow-up reminder */}
            {plan.follow_up_date && (
              <div className="mt-2 pt-2 border-t border-gray-200">
                <p className="text-xs font-medium text-blue-600">
                  🔔 Reminder: {new Date(plan.follow_up_date).toLocaleDateString('en-IN')}
                </p>
              </div>
            )}
          </div>
        )}

        {/* Action Buttons */}
        <div className="grid grid-cols-2 gap-2">
          <Button
            onClick={() => onViewDetails(plan)}
            className="bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 text-white text-sm"
          >
            View Details
          </Button>
          {plan.is_active && (
            <>
              <Button
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  e.nativeEvent.stopImmediatePropagation();  // CRITICAL FIX: Stop ALL propagation
                  onRecordPayment(plan);
                }}
                type="button"
                className="bg-gradient-to-r from-green-600 to-green-700 hover:from-green-700 hover:to-green-800 text-white text-sm"
              >
                💰 Pay Now
              </Button>
              <Button
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  e.nativeEvent.stopImmediatePropagation();  // CRITICAL FIX: Stop ALL propagation
                  onSetReminder(plan);
                }}
                type="button"
                className="col-span-2 bg-white hover:bg-gray-50 text-gray-700 border-2 border-gray-300 text-sm"
              >
                <Calendar className="w-4 h-4 mr-2" />
                Set Reminder
              </Button>
            </>
          )}
          {!plan.is_active && (
            <Button
              disabled
              className="bg-gray-200 text-gray-500 cursor-not-allowed text-sm"
            >
              ✓ Completed
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
};

export default ProgressCard;
