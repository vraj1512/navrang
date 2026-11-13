/**
 * Installment Plans View Component
 * Grid/Calendar toggle view for installment plans with modern UI
 */
import React, { useState } from 'react';
import { LayoutGrid, CalendarDays, TrendingUp, X, Edit, Trash2 } from 'lucide-react';
import { Card } from '../ui/card';
import { Button } from '../ui/button';
import ProgressCard from '../installments/ProgressCard';
import InstallmentCalendar from '../installments/InstallmentCalendar';
import { isOverdue, isToday } from '../../utils/notificationScheduler';

const InstallmentPlansView = ({
  installmentPlans,
  customerDebits,
  selectedPlan,
  installmentPayments,
  viewMode,
  onViewModeChange,
  onPlanSelect,
  onRecordPayment,
  onSetFollowUp,
  onEditPayment,
  onDeletePayment,
  onAddPlan,
  onDeletePlan,
  onDebitTabSwitch,
  formatDate,
}) => {
  return (
    <div className="space-y-6">
      {/* View Mode Toggle Header */}
      <Card className="overflow-hidden border-2 border-[hsl(var(--success)/0.3)] dark:border-[hsl(var(--success)/0.3)] shadow-lg">
        <div className="bg-[hsl(var(--success))] p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="bg-white/15 p-3 rounded-xl">
                <TrendingUp className="h-6 w-6 text-white" />
              </div>
              <div>
                <h4 className="text-2xl font-bold text-white">Installment Plans</h4>
                <p className="text-[hsl(var(--success))]">
                  {installmentPlans.length} {installmentPlans.length === 1 ? 'plan' : 'plans'} active
                </p>
              </div>
            </div>

            {/* View Toggle */}
            <div className="bg-white/10 backdrop-blur-sm rounded-xl p-1.5 border border-white/20 shadow-lg">
              <div className="flex gap-2">
                <Button
                  onClick={() => onViewModeChange('grid')}
                  className={`flex items-center gap-2 px-4 py-2.5 font-semibold transition-colors duration-300 ${
                    viewMode === 'grid'
                      ? 'bg-white text-[hsl(var(--success))] shadow-lg scale-105'
                      : 'bg-transparent text-white hover:bg-white/10'
                  }`}
                >
                  <LayoutGrid className="w-4 h-4" />
                  Cards
                </Button>
                <Button
                  onClick={() => onViewModeChange('calendar')}
                  className={`flex items-center gap-2 px-4 py-2.5 font-semibold transition-colors duration-300 ${
                    viewMode === 'calendar'
                      ? 'bg-white text-[hsl(var(--success))] shadow-lg scale-105'
                      : 'bg-transparent text-white hover:bg-white/10'
                  }`}
                >
                  <CalendarDays className="w-4 h-4" />
                  Calendar
                </Button>
              </div>
            </div>
          </div>
        </div>
      </Card>

      {/* Empty State */}
      {installmentPlans.length === 0 ? (
        <Card className="p-12 text-center border-2 border-dashed border-[hsl(var(--success)/0.3)] dark:border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.08)] shadow-lg">
          <div className="inline-flex items-center justify-center w-24 h-24 rounded-full bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)] mb-6">
            <TrendingUp className="h-12 w-12 text-[hsl(var(--success))]" />
          </div>
          <h3 className="text-2xl font-bold text-stone-900 dark:text-stone-100 mb-3">
            No Installment Plans Found
          </h3>
          <p className="text-stone-600 dark:text-stone-400 mb-8 text-lg max-w-md mx-auto">
            Create an installment plan to start tracking customer payments and due dates
          </p>
          <Button
            onClick={(e) => {
              // 🛡️ CRITICAL FIX V1: Prevent event propagation that could cause instant modal close
              e.preventDefault();
              e.stopPropagation();
              if (e.nativeEvent) e.nativeEvent.stopImmediatePropagation();
              onAddPlan();
            }}
            type="button"
            className="bg-[hsl(var(--success))] text-white px-8 py-4 text-lg font-semibold shadow-xl hover:shadow-2xl transition-colors duration-300"
          >
            <TrendingUp className="h-5 w-5 mr-2" />
            Create First Plan
          </Button>
        </Card>
      ) : (
        <>
          {/* Grid View - Progress Cards */}
          {viewMode === 'grid' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-6">
              {installmentPlans.map((plan) => (
                <ProgressCard
                  key={plan.id}
                  plan={plan}
                  onViewDetails={onPlanSelect}
                  onRecordPayment={(p) => onRecordPayment(p)}
                  onSetReminder={(p) => onSetFollowUp('plan', p)}
                  onDeletePlan={(p) => onDeletePlan(p)}
                  isOverdue={isOverdue(plan.follow_up_date || plan.next_due_date)}
                  isDueToday={isToday(plan.follow_up_date || plan.next_due_date)}
                />
              ))}
            </div>
          )}

          {/* Calendar View */}
          {viewMode === 'calendar' && (
            <InstallmentCalendar
              installmentPlans={installmentPlans}
              customerDebits={customerDebits}
              onSelectEvent={(resource) => {
                if (resource.type === 'installment-due' || resource.type === 'follow-up') {
                  onPlanSelect(resource.plan);
                } else if (resource.type === 'debit-due' || resource.type === 'debit-follow-up') {
                  onDebitTabSwitch();
                }
              }}
            />
          )}
        </>
      )}

      {/* Selected Plan Details */}
      {selectedPlan && (
        <Card className="overflow-hidden border-2 border-[hsl(var(--success)/0.3)] dark:border-[hsl(var(--success)/0.3)] shadow-2xl">
          {/* Header */}
          <div className="bg-[hsl(var(--success))] p-6">
            <div className="flex justify-between items-start">
              <div>
                <h4 className="text-2xl font-bold text-white mb-2">Plan Details</h4>
                <p className="text-[hsl(var(--success))] text-lg font-semibold">
                  Total: ₹{selectedPlan.total_amount?.toLocaleString('en-IN')}
                </p>
                <p className="text-[hsl(var(--success))] text-sm mt-1">
                  Installment: ₹{selectedPlan.installment_amount?.toLocaleString('en-IN')} / {selectedPlan.frequency}
                </p>
              </div>
              <Button
                onClick={() => onPlanSelect(null)}
                className="bg-white/20 hover:bg-white/30 text-white border-2 border-white/30 backdrop-blur-sm"
              >
                <X className="h-5 w-5" />
              </Button>
            </div>
          </div>

          {/* Payment History */}
          <div className="p-6 bg-muted">
            <div className="flex items-center gap-3 mb-4">
              <div className="bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)] p-2 rounded-lg">
                <TrendingUp className="h-5 w-5 text-[hsl(var(--success))]" />
              </div>
              <h5 className="text-xl font-bold text-stone-900 dark:text-stone-100">Payment History</h5>
            </div>

            {installmentPayments.length === 0 ? (
              <div className="text-center py-12 bg-white dark:bg-stone-800 rounded-xl border-2 border-dashed border-stone-300 dark:border-stone-600">
                <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-stone-100 dark:bg-stone-700 mb-4">
                  <TrendingUp className="h-8 w-8 text-stone-500 dark:text-stone-400" />
                </div>
                <p className="text-stone-600 dark:text-stone-400 font-medium">No payments recorded yet</p>
              </div>
            ) : (
              <div className="space-y-3 max-h-[500px] overflow-y-auto pr-2 custom-scrollbar">
                {installmentPayments.map((payment) => (
                  <div
                    key={payment.id}
                    className="group p-5 bg-white dark:bg-stone-800 rounded-xl border-2 border-stone-200 dark:border-stone-700 hover:border-[hsl(var(--success)/0.3)] dark:hover:border-[hsl(var(--success)/0.3)] hover:shadow-lg transition-colors duration-300"
                  >
                    <div className="flex justify-between items-start gap-4">
                      <div className="flex-1">
                        <p className="text-2xl font-bold text-stone-900 dark:text-stone-100 mb-1">
                          ₹{payment.amount?.toLocaleString('en-IN')}
                        </p>
                        <p className="text-sm text-stone-600 dark:text-stone-400 mb-2">
                          {formatDate(payment.payment_date)}
                        </p>
                        <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-bold bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)] text-[hsl(var(--success))] border border-[hsl(var(--success)/0.3)] dark:border-[hsl(var(--success)/0.3)]">
                          {payment.payment_method}
                        </span>
                        {payment.notes && (
                          <p className="text-sm text-stone-600 dark:text-stone-400 mt-2 italic">
                            Note: {payment.notes}
                          </p>
                        )}
                      </div>

                      {/* Action Buttons */}
                      <div className="flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                        <Button
                          onClick={() => onEditPayment(payment)}
                          className="bg-[#B58A3A] hover:bg-[#B58A3A] text-white px-3 py-2 h-auto"
                          title="Edit payment"
                        >
                          <Edit className="h-4 w-4" />
                        </Button>
                        <Button
                          onClick={() => onDeletePayment(payment.id, payment.amount)}
                          className="bg-destructive hover:bg-destructive text-white px-3 py-2 h-auto"
                          title="Delete payment"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>
      )}

      <style jsx>{`
        .custom-scrollbar::-webkit-scrollbar {
          width: 8px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: rgba(0, 0, 0, 0.05);
          border-radius: 10px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: linear-gradient(to bottom, #10b981, #059669);
          border-radius: 10px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: linear-gradient(to bottom, #059669, #047857);
        }
      `}</style>
    </div>
  );
};

export default InstallmentPlansView;
