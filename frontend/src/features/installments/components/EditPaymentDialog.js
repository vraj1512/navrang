import React, { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogFooter,
} from '../../../components/ui/DialogV2';
import Input from '../../../components/ui/InputV2';
import Select from '../../../components/ui/SelectV2';
import Button from '../../../components/ui/ButtonCustom';
import useInstallmentStore from '../store/installmentStore';
import { toast } from 'sonner';
import './RecordPaymentDialog.css'; // Reusing CSS

const EditPaymentDialog = ({ open, onOpenChange, plan, payment, onSuccess }) => {
  const { updatePayment, isLoading } = useInstallmentStore();

  const [formData, setFormData] = useState({
    amount: payment?.amount || 0,
    payment_date: payment?.payment_date ? new Date(payment.payment_date).toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
    payment_method: payment?.payment_method || 'cash',
    payment_type: payment?.payment_type || 'regular',
    notes: payment?.notes || '',
  });

  // 🔒 FIX: Update form data when payment prop changes with safe date parsing
  React.useEffect(() => {
    if (payment) {
      try {
        // Safe date parsing
        let paymentDate = new Date().toISOString().split('T')[0];
        if (payment.payment_date) {
          const parsed = new Date(payment.payment_date);
          if (!isNaN(parsed.getTime())) {
            paymentDate = parsed.toISOString().split('T')[0];
          }
        }

        setFormData({
          amount: parseFloat(payment.amount) || 0,
          payment_date: paymentDate,
          payment_method: payment.payment_method || 'cash',
          payment_type: payment.payment_type || 'regular',
          notes: payment.notes || '',
        });
      } catch (error) {
        console.error('Failed to parse payment data:', error);
        toast.error('Failed to load payment details');
      }
    }
  }, [payment]);

  const [errors, setErrors] = useState({});

  const paymentMethods = [
    { value: 'cash', label: 'Cash' },
    { value: 'card', label: 'Card' },
    { value: 'upi', label: 'UPI' },
    { value: 'bank_transfer', label: 'Bank Transfer' },
    { value: 'cheque', label: 'Cheque' },
  ];

  const paymentTypes = [
    { value: 'regular', label: 'Regular Payment' },
    { value: 'advance', label: 'Advance Payment' },
    { value: 'late', label: 'Late Payment' },
    { value: 'partial', label: 'Partial Payment' },
  ];

  const handleChange = (field, value) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    // Clear error for this field
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: null }));
    }
  };

  const validate = () => {
    const newErrors = {};

    if (!formData.amount || formData.amount <= 0) {
      newErrors.amount = 'Amount must be greater than 0';
    }

    // For edits, we need to consider the current amount being edited + remaining amount
    const maxAllowed = plan.remaining_amount + (payment?.amount || 0);
    if (formData.amount > maxAllowed) {
      newErrors.amount = `Amount cannot exceed max possible balance of ₹${maxAllowed}`;
    }

    if (!formData.payment_date) {
      newErrors.payment_date = 'Payment date is required';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!validate()) return;

    try {
      // 🛡️ BUG FIX: Safe number parsing with NaN check
      const parsedAmount = parseFloat(formData.amount);
      if (isNaN(parsedAmount) || parsedAmount <= 0) {
        setErrors((prev) => ({ ...prev, amount: 'Invalid payment amount' }));
        return;
      }

      const paymentUpdateData = {
        amount: parsedAmount,
        payment_date: formData.payment_date,
        payment_method: formData.payment_method,
        payment_type: formData.payment_type,
        notes: formData.notes || null,
      };

      console.log('📝 Updating payment:', paymentUpdateData);

      // Update payment
      await updatePayment(payment.id, paymentUpdateData);

      // Close dialog
      onOpenChange(false);

      if (onSuccess) {
        onSuccess(false); // No voucher generation for edit
      }
    } catch (error) {
      console.error('❌ Payment update failed:', error);
      toast.error(`Failed to update payment: ${error.message}`);
    }
  };

  const handleClose = () => {
    setErrors({});
    onOpenChange(false);
  };

  if (!plan || !payment) return null;

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent
        title="Edit Payment"
        description={`Customer: ${plan.customer_name}`}
        size="md"
      >
        <form onSubmit={handleSubmit} className="payment-form" id="edit-payment-form">
          {/* Plan Summary */}
          <div className="payment-summary">
            <div className="summary-item">
              <span className="summary-label">Plan Total:</span>
              <span className="summary-value">₹{(plan.total_amount || 0).toLocaleString('en-IN')}</span>
            </div>
            <div className="summary-item">
              <span className="summary-label">Original Payment:</span>
              <span className="summary-value">₹{(payment.amount || 0).toLocaleString('en-IN')}</span>
            </div>
          </div>

          {/* Amount Input */}
          <Input
            label="Payment Amount"
            type="number"
            step="0.01"
            value={formData.amount}
            onChange={(e) => handleChange('amount', e.target.value)}
            error={errors.amount}
            required
            fullWidth
          />

          {/* Payment Date */}
          <Input
            label="Payment Date"
            type="date"
            value={formData.payment_date}
            onChange={(e) => handleChange('payment_date', e.target.value)}
            error={errors.payment_date}
            required
            fullWidth
          />

          {/* Payment Method */}
          <Select
            label="Payment Method"
            options={paymentMethods}
            value={formData.payment_method}
            onChange={(e) => handleChange('payment_method', e.target.value)}
            required
            fullWidth
          />

          {/* Payment Type */}
          <Select
            label="Payment Type"
            options={paymentTypes}
            value={formData.payment_type}
            onChange={(e) => handleChange('payment_type', e.target.value)}
            required
            fullWidth
          />

          {/* Notes */}
          <div className="input-wrapper" style={{ width: '100%' }}>
            <label className="input-label">Notes (Optional)</label>
            <textarea
              value={formData.notes}
              onChange={(e) => handleChange('notes', e.target.value)}
              placeholder="Add any notes about this payment..."
              className="payment-notes-textarea"
              rows={3}
            />
          </div>
        </form>

        {/* Footer Actions - OUTSIDE form */}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={handleClose}
            disabled={isLoading}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form="edit-payment-form"
            variant="primary"
            loading={isLoading}
            disabled={isLoading}
          >
            Update Payment
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default EditPaymentDialog;
