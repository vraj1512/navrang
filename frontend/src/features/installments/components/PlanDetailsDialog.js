import React, { useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogFooter,
} from '../../../components/ui/DialogV2';
import Button from '../../../components/ui/ButtonCustom';
import useInstallmentStore from '../store/installmentStore';
import { Calendar, CreditCard, TrendingUp, Clock, Edit2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import RecordPaymentDialog from './RecordPaymentDialog';
import EditPaymentDialog from './EditPaymentDialog';
import './PlanDetailsDialog.css';

const PlanDetailsDialog = ({ open, onOpenChange, plan, onPay, onSetReminder }) => {
  const { fetchPlanDetails, deletePayment, deleteSchedule, isLoading } = useInstallmentStore();
  const [planDetails, setPlanDetails] = useState(null);

  // Edit Payment State
  const [editingPayment, setEditingPayment] = useState(null);
  const [showEditPaymentDialog, setShowEditPaymentDialog] = useState(false);

  const refreshDetails = () => {
    if (plan?.id) {
      fetchPlanDetails(plan.id)
        .then((details) => {
          setPlanDetails(details);
        })
        .catch((error) => {
          console.error('Failed to fetch plan details:', error);
          // 🔒 FIX: Show user-facing error message
          toast.error('Failed to load plan details. Showing cached data.');
        });
    }
  };

  useEffect(() => {
    if (open && plan?.id) {
      refreshDetails();
    } else {
      setPlanDetails(null);
    }
  }, [open, plan, fetchPlanDetails]);

  const handleDeletePayment = async (paymentId) => {
    if (window.confirm('Are you sure you want to delete this payment? This action cannot be undone.')) {
      try {
        await deletePayment(paymentId);
        toast.success('Payment deleted successfully');
        refreshDetails();
      } catch (error) {
        console.error('Failed to delete payment:', error);
        toast.error('Failed to delete payment');
      }
    }
  };

  const handleEditPayment = (payment) => {
    setEditingPayment(payment);
    setShowEditPaymentDialog(true);
  };

  const handleEditPaymentSuccess = (showVoucher) => {
    // Typically edits don't generate new vouchers, but if they did we'd handle it here
    refreshDetails();
  };

  const handleDeleteSchedule = async (scheduleId) => {
    if (window.confirm('Are you sure you want to delete this schedule item? This action cannot be undone.')) {
      try {
        await deleteSchedule(scheduleId);
        refreshDetails();
      } catch (error) {
        console.error('Failed to delete schedule:', error);
        // Toast handled in store
      }
    }
  };

  // 🔒 FIX: Don't render if plan is missing critical data
  if (!plan || !plan.id) {
    console.warn('PlanDetailsDialog: Plan is missing or invalid');
    return null;
  }

  const { schedules = [], payments = [] } = planDetails || {};

  // 🔒 FIX: Type coercion for numeric fields
  const totalAmount = parseFloat(plan.total_amount) || 0;
  const totalPaid = payments.reduce((sum, p) => sum + (parseFloat(p.amount) || 0), 0);
  const remaining = Math.max(0, totalAmount - totalPaid);
  const progressPercent = totalAmount > 0 ? (totalPaid / totalAmount) * 100 : 0;

  const overdueSchedules = schedules.filter(s => s.status === 'overdue').length;
  const upcomingSchedules = schedules.filter(s => s.status === 'pending').length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={`Installment Plan Details`}
        description={`Customer: ${plan.customer_name}`}
        size="lg"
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
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {payments.map((payment) => {
                          // 🔒 FIX: Safe date parsing with fallback
                          let formattedDate = '-';
                          try {
                            if (payment.payment_date) {
                              formattedDate = new Date(payment.payment_date).toLocaleDateString('en-IN');
                            }
                          } catch (e) {
                            console.warn('Invalid payment date:', payment.payment_date);
                          }

                          // 🔒 FIX: Safe amount formatting
                          const amount = parseFloat(payment.amount) || 0;

                          return (
                            <tr key={payment.id}>
                              <td>{formattedDate}</td>
                              <td className="amount-cell">₹{amount.toLocaleString('en-IN')}</td>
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
                              <td>
                                <div className="action-buttons">
                                  <button
                                    className="icon-button edit-button"
                                    onClick={() => handleEditPayment(payment)}
                                    title="Edit Payment"
                                  >
                                    <Edit2 className="w-4 h-4" />
                                  </button>
                                  <button
                                    className="icon-button delete-button"
                                    onClick={() => handleDeletePayment(payment.id)}
                                    title="Delete Payment"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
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
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {schedules.map((schedule, index) => {
                          // 🛡️ BUG FIX: Safe date formatting with fallback
                          let formattedDueDate = '-';
                          try {
                            if (schedule.due_date) {
                              const parsed = new Date(schedule.due_date);
                              if (!isNaN(parsed.getTime())) {
                                formattedDueDate = parsed.toLocaleDateString('en-IN');
                              }
                            }
                          } catch (e) {
                            console.warn('Invalid schedule due_date:', schedule.due_date);
                          }

                          return (
                          <tr key={schedule.id || index} className={`schedule-row-${schedule.status || 'pending'}`}>
                            <td>{index + 1}</td>
                            <td>{formattedDueDate}</td>
                            <td className="amount-cell">₹{(schedule.due_amount || 0).toLocaleString('en-IN')}</td>
                            <td className="amount-cell">₹{(schedule.paid_amount || 0).toLocaleString('en-IN')}</td>
                            <td>
                              <span className={`status-badge status-${schedule.status || 'pending'}`}>
                                {schedule.status || 'pending'}
                                {(schedule.days_overdue || 0) > 0 && ` (${schedule.days_overdue}d)`}
                              </span>
                            </td>
                            <td>
                              <div className="action-buttons">
                                {schedule.status !== 'paid' && (
                                  <button
                                    className="icon-button delete-button"
                                    onClick={() => handleDeleteSchedule(schedule.id)}
                                    title="Delete Schedule"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                          );
                        })}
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

      {/* Edit Payment Dialog */}
      {showEditPaymentDialog && (
        <EditPaymentDialog
          open={showEditPaymentDialog}
          onOpenChange={setShowEditPaymentDialog}
          plan={plan}
          payment={editingPayment}
          onSuccess={handleEditPaymentSuccess}
        />
      )}
    </Dialog>
  );
};

export default PlanDetailsDialog;
