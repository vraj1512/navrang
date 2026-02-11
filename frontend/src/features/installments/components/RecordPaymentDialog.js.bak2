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
import useVoucherStore from '../../vouchers/store/voucherStore';
import { toast } from 'sonner';
import './RecordPaymentDialog.css';

const RecordPaymentDialog = ({ open, onOpenChange, plan, onSuccess }) => {
  const { recordPayment, isLoading } = useInstallmentStore();
  const { generateVoucher } = useVoucherStore();

  // 🔒 FIX: Safely get remaining amount with null checks
  const safeRemainingAmount = plan?.remaining_amount ?? plan?.total_amount ?? 0;

  const [formData, setFormData] = useState({
    amount: safeRemainingAmount,
    payment_date: new Date().toISOString().split('T')[0],
    payment_method: 'cash',
    payment_type: 'regular',
    notes: '',
  });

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

    if (formData.amount > plan.remaining_amount) {
      newErrors.amount = `Amount cannot exceed remaining balance of ₹${plan.remaining_amount}`;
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

      const paymentData = {
        plan_id: plan.id,
        amount: parsedAmount,
        payment_date: formData.payment_date,
        payment_method: formData.payment_method,
        payment_type: formData.payment_type,
        notes: formData.notes || null,
      };

      console.log('📝 Recording payment:', paymentData);

      // Record payment and get fresh plan data
      const result = await recordPayment(paymentData);
      console.log('✅ Payment recorded:', result);

      // 🔒 FIX: Guard clause for missing fresh plan data
      if (!result || !result.payment) {
        throw new Error('Payment recording failed - no result returned');
      }

      if (!result.freshPlan) {
        console.warn('⚠️ Fresh plan data not returned, using existing plan');
      }

      // Generate voucher with fresh data (or fall back to existing plan)
      console.log('🎫 Generating voucher...');
      const planForVoucher = result.freshPlan || {
        ...plan,
        remaining_amount: Math.max(0, (plan?.remaining_amount || 0) - paymentData.amount),
        paid_amount: (plan?.paid_amount || 0) + paymentData.amount
      };
      const voucher = await generateVoucher(result.payment, planForVoucher);
      console.log('✅ Voucher generated:', voucher);

      // Reset form
      setFormData({
        amount: 0,
        payment_date: new Date().toISOString().split('T')[0],
        payment_method: 'cash',
        payment_type: 'regular',
        notes: '',
      });

      // Close dialog
      onOpenChange(false);

      // Call success callback with voucher flag
      if (onSuccess) {
        console.log('🎉 Calling onSuccess to show voucher');
        onSuccess(true); // true means voucher should be shown
      }
    } catch (error) {
      console.error('❌ Payment recording failed:', error);
      toast.error(`Failed to record payment: ${error.message}`);
    }
  };

  const handleClose = () => {
    // 🔒 FIX: Use safe remaining amount on reset
    const resetAmount = plan?.remaining_amount ?? plan?.total_amount ?? 0;
    setFormData({
      amount: resetAmount,
      payment_date: new Date().toISOString().split('T')[0],
      payment_method: 'cash',
      payment_type: 'regular',
      notes: '',
    });
    setErrors({});
    onOpenChange(false);
  };

  // 🔒 FIX: Don't render if plan is missing critical data
  if (!plan || !plan.id) {
    console.warn('RecordPaymentDialog: Plan is missing or invalid');
    return null;
  }

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent
        title="Record Payment"
        description={`Customer: ${plan.customer_name}`}
        size="md"
      >
        <form onSubmit={handleSubmit} className="payment-form" id="payment-form">
          {/* Plan Summary */}
          <div className="payment-summary">
            <div className="summary-item">
              <span className="summary-label">Total Amount:</span>
              <span className="summary-value">₹{(plan.total_amount || 0).toLocaleString('en-IN')}</span>
            </div>
            <div className="summary-item">
              <span className="summary-label">Paid Amount:</span>
              <span className="summary-value summary-paid">₹{(plan.paid_amount || 0).toLocaleString('en-IN')}</span>
            </div>
            <div className="summary-item">
              <span className="summary-label">Remaining:</span>
              <span className="summary-value summary-remaining">₹{(plan.remaining_amount ?? plan.total_amount ?? 0).toLocaleString('en-IN')}</span>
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
            form="payment-form"
            variant="primary"
            loading={isLoading}
            disabled={isLoading}
          >
            Record Payment
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default RecordPaymentDialog;
