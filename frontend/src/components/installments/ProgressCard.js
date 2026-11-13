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
      bg: 'bg-muted',
      border: 'border-stone-300',
      accent: 'text-stone-600 dark:text-stone-300',
      progress: 'stroke-stone-400'
    };

    if (isOverdue) return {
      bg: 'bg-[hsl(var(--destructive)/0.08)]',
      border: 'border-[hsl(var(--destructive)/0.3)]',
      accent: 'text-destructive',
      progress: 'stroke-red-500',
      badge: 'bg-[hsl(var(--destructive)/0.08)] text-destructive border-[hsl(var(--destructive)/0.3)]'
    };

    if (isDueToday) return {
      bg: 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D]',
      border: 'border-[#D9C9A8] dark:border-[#4A3D2A]',
      accent: 'text-[#7A591D] dark:text-[#C89B4B]',
      progress: 'stroke-amber-500',
      badge: 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B] border-[#D9C9A8] dark:border-[#4A3D2A]'
    };

    return {
      bg: 'bg-[hsl(var(--success)/0.08)]',
      border: 'border-[hsl(var(--success)/0.3)]',
      accent: 'text-[hsl(var(--success))]',
      progress: 'stroke-green-500',
      badge: 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))] border-[hsl(var(--success)/0.3)]'
    };
  };

  const colors = getStatusColor();

  // Calculate remaining installments
  const remainingAmount = plan.total_amount - plan.paid_amount;
  const estimatedInstallmentsLeft = Math.ceil(remainingAmount / plan.installment_amount);

  return (
    <Card className={`${colors.bg} border-2 ${colors.border} transition-colors duration-200 hover:shadow-xl ${className}`}>
      <div className="p-6">
        {/* Header with Status Badge */}
        <div className="flex items-start justify-between mb-4">
          <div className="flex-1">
            <h3 className="text-2xl font-bold text-stone-900 dark:text-stone-100 mb-1">
              ₹{plan.total_amount.toLocaleString('en-IN')}
            </h3>
            <p className="text-sm text-stone-600 dark:text-stone-300">
              ₹{plan.installment_amount.toLocaleString('en-IN')} / {plan.frequency}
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
              <span className="flex items-center gap-1 px-3 py-1 bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B] border border-[#D9C9A8] dark:border-[#4A3D2A] rounded-full text-xs font-bold">
                <Clock className="w-3 h-3" />
                DUE TODAY
              </span>
            )}
            {plan.is_active && !isOverdue && !isDueToday && (
              <span className="flex items-center gap-1 px-3 py-1 bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))] border border-[hsl(var(--success)/0.3)] rounded-full text-xs font-semibold">
                <CheckCircle className="w-3 h-3" />
                Active
              </span>
            )}
            {!plan.is_active && (
              <span className="px-3 py-1 bg-stone-100 text-stone-800 dark:text-stone-100 border border-stone-300 rounded-full text-xs font-semibold">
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
                className="text-stone-200"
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
              <span className="text-xs text-stone-600 dark:text-stone-300 mt-1">Completed</span>
            </div>
          </div>
        </div>

        {/* Payment Summary */}
        <div className="grid grid-cols-2 gap-4 mb-4 pb-4 border-b border-stone-200">
          <div>
            <p className="text-xs text-stone-500 dark:text-stone-400 uppercase tracking-wide mb-1">Paid</p>
            <p className="text-lg font-bold text-[hsl(var(--success))]">
              ₹{plan.paid_amount.toLocaleString('en-IN')}
            </p>
            {plan.paid_amount > 0 && (
              <div className="flex items-center gap-1 text-xs text-[hsl(var(--success))] mt-1">
                <TrendingUp className="w-3 h-3" />
                <span>On track</span>
              </div>
            )}
          </div>
          <div>
            <p className="text-xs text-stone-500 dark:text-stone-400 uppercase tracking-wide mb-1">Remaining</p>
            <p className="text-lg font-bold text-[#7A591D] dark:text-[#C89B4B]">
              ₹{remainingAmount.toLocaleString('en-IN')}
            </p>
            {estimatedInstallmentsLeft > 0 && (
              <p className="text-xs text-stone-600 dark:text-stone-300 mt-1">
                ~{estimatedInstallmentsLeft} payments left
              </p>
            )}
          </div>
        </div>

        {/* Next Payment Info */}
        {plan.is_active && (
          <div className="mb-4 p-3 bg-white rounded-lg border border-stone-200">
            <div className="flex items-center gap-2 mb-2">
              <Calendar className="w-4 h-4 text-[#5C4A3F] dark:text-[#CBBBA9]" />
              <p className="text-xs font-semibold text-stone-700 dark:text-stone-300 uppercase tracking-wide">
                Next Payment
              </p>
            </div>
            {plan.next_due_date ? (
              <div>
                <p className="text-sm font-bold text-stone-900 dark:text-stone-100">
                  {new Date(plan.next_due_date).toLocaleDateString('en-IN', {
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric'
                  })}
                </p>
                <p className="text-xs text-stone-600 dark:text-stone-300 mt-1">
                  Expected: ₹{plan.installment_amount.toLocaleString('en-IN')}
                </p>
              </div>
            ) : (
              <p className="text-sm text-stone-600 dark:text-stone-300">No upcoming payment</p>
            )}

            {/* Follow-up reminder */}
            {plan.follow_up_date && (
              <div className="mt-2 pt-2 border-t border-stone-200">
                <p className="text-xs font-medium text-[#5C4A3F] dark:text-[#CBBBA9]">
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
            className="bg-primary text-white text-sm"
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
                className="bg-[hsl(var(--success))] text-white text-sm"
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
                className="col-span-2 bg-white hover:bg-stone-50 text-stone-700 dark:text-stone-300 border-2 border-stone-300 text-sm"
              >
                <Calendar className="w-4 h-4 mr-2" />
                Set Reminder
              </Button>
            </>
          )}
          {!plan.is_active && (
            <Button
              disabled
              className="bg-stone-200 text-stone-500 dark:text-stone-400 cursor-not-allowed text-sm"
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
