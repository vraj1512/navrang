import React, { useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogFooter,
} from '../../../components/ui/DialogV2';
import Button from '../../../components/ui/ButtonCustom';
import useInstallmentStore from '../store/installmentStore';
import { Calendar, CreditCard, TrendingUp, Clock } from 'lucide-react';
import './PlanDetailsDialog.css';

const PlanDetailsDialog = ({ open, onOpenChange, plan, onPay, onSetReminder }) => {
  const { fetchPlanDetails, isLoading } = useInstallmentStore();
  const [planDetails, setPlanDetails] = useState(null);

  useEffect(() => {
    if (open && plan?.id) {
      // Fetch full details when modal opens
      fetchPlanDetails(plan.id)
        .then((details) => {
          setPlanDetails(details);
        })
        .catch((error) => {
          console.error('Failed to fetch plan details:', error);
        });
    } else {
      setPlanDetails(null);
    }
  }, [open, plan, fetchPlanDetails]);

  if (!plan) return null;

  const { schedules = [], payments = [] } = planDetails || {};

  // Calculate stats
  const totalPaid = payments.reduce((sum, p) => sum + (p.amount || 0), 0);
  const remaining = plan.total_amount - totalPaid;
  const progressPercent = plan.total_amount > 0 ? (totalPaid / plan.total_amount) * 100 : 0;

  const overdueSchedules = schedules.filter(s => s.status === 'overdue').length;
  const upcomingSchedules = schedules.filter(s => s.status === 'pending').length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={`Installment Plan Details`}
        description={`Customer: ${plan.customer_name}`}
        size="xl"
      >
        <div className="plan-details-content">
          {/* Summary Cards */}
          <div className="details-summary-grid">
            <div className="summary-card">
              <div className="summary-card-icon summary-icon-total">
                <TrendingUp className="w-5 h-5" />
              </div>
              <div className="summary-card-content">
                <div className="summary-card-label">Total Amount</div>
                <div className="summary-card-value">₹{plan.total_amount.toLocaleString('en-IN')}</div>
              </div>
            </div>

            <div className="summary-card">
              <div className="summary-card-icon summary-icon-paid">
                <CreditCard className="w-5 h-5" />
              </div>
              <div className="summary-card-content">
                <div className="summary-card-label">Paid Amount</div>
                <div className="summary-card-value">₹{totalPaid.toLocaleString('en-IN')}</div>
                <div className="summary-card-meta">{progressPercent.toFixed(0)}% complete</div>
              </div>
            </div>

            <div className="summary-card">
              <div className="summary-card-icon summary-icon-remaining">
                <TrendingUp className="w-5 h-5" />
              </div>
              <div className="summary-card-content">
                <div className="summary-card-label">Remaining</div>
                <div className="summary-card-value">₹{remaining.toLocaleString('en-IN')}</div>
              </div>
            </div>

            <div className="summary-card">
              <div className="summary-card-icon summary-icon-schedule">
                <Calendar className="w-5 h-5" />
              </div>
              <div className="summary-card-content">
                <div className="summary-card-label">Schedule Status</div>
                <div className="summary-card-value">{upcomingSchedules} upcoming</div>
                {overdueSchedules > 0 && (
                  <div className="summary-card-meta overdue">{overdueSchedules} overdue</div>
                )}
              </div>
            </div>
          </div>

          {/* Progress Bar */}
          <div className="progress-section">
            <div className="progress-bar-wrapper">
              <div className="progress-bar-track">
                <div
                  className="progress-bar-fill"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
              <div className="progress-bar-label">
                {progressPercent.toFixed(1)}% Complete
              </div>
            </div>
          </div>

          {/* Tabs for Payment History and Schedule */}
          <div className="details-tabs">
            <div className="details-tab-content">
              {/* Payment History Section */}
              <div className="details-section">
                <h3 className="details-section-title">
                  <CreditCard className="w-5 h-5" />
                  Payment History ({payments.length})
                </h3>

                {isLoading ? (
                  <div className="details-loading">Loading payment history...</div>
                ) : payments.length === 0 ? (
                  <div className="details-empty">No payments recorded yet</div>
                ) : (
                  <div className="payment-history-table">
                    <table>
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>Amount</th>
                          <th>Method</th>
                          <th>Type</th>
                          <th>Notes</th>
                        </tr>
                      </thead>
                      <tbody>
                        {payments.map((payment) => (
                          <tr key={payment.id}>
                            <td>{new Date(payment.payment_date).toLocaleDateString('en-IN')}</td>
                            <td className="amount-cell">₹{payment.amount.toLocaleString('en-IN')}</td>
                            <td>
                              <span className="payment-method-badge">
                                {payment.payment_method || 'cash'}
                              </span>
                            </td>
                            <td>
                              <span className="payment-type-badge">
                                {payment.payment_type || 'regular'}
                              </span>
                            </td>
                            <td className="notes-cell">{payment.notes || '-'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Schedule Section */}
              <div className="details-section">
                <h3 className="details-section-title">
                  <Calendar className="w-5 h-5" />
                  Payment Schedule ({schedules.length})
                </h3>

                {isLoading ? (
                  <div className="details-loading">Loading schedule...</div>
                ) : schedules.length === 0 ? (
                  <div className="details-empty">No schedule available</div>
                ) : (
                  <div className="schedule-table">
                    <table>
                      <thead>
                        <tr>
                          <th>#</th>
                          <th>Due Date</th>
                          <th>Due Amount</th>
                          <th>Paid Amount</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {schedules.map((schedule, index) => (
                          <tr key={schedule.id} className={`schedule-row-${schedule.status}`}>
                            <td>{index + 1}</td>
                            <td>{new Date(schedule.due_date).toLocaleDateString('en-IN')}</td>
                            <td className="amount-cell">₹{schedule.due_amount.toLocaleString('en-IN')}</td>
                            <td className="amount-cell">₹{(schedule.paid_amount || 0).toLocaleString('en-IN')}</td>
                            <td>
                              <span className={`status-badge status-${schedule.status}`}>
                                {schedule.status}
                                {schedule.days_overdue > 0 && ` (${schedule.days_overdue}d)`}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onSetReminder && onSetReminder(plan)}
          >
            <Clock className="w-4 h-4" />
            Set Reminder
          </Button>
          <Button
            type="button"
            variant="primary"
            onClick={() => {
              onOpenChange(false);
              onPay && onPay(plan);
            }}
            disabled={remaining <= 0}
          >
            <CreditCard className="w-4 h-4" />
            Record Payment
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default PlanDetailsDialog;
