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
import './AddPlanDialog.css';

const AddPlanDialog = ({ open, onOpenChange, customer }) => {
  const { createPlan, isLoading } = useInstallmentStore();

  const [formData, setFormData] = useState({
    total_amount: '',
    installment_amount: '',
    frequency: 'monthly',
    due_day: '1',
    start_date: new Date().toISOString().split('T')[0],
  });

  const [errors, setErrors] = useState({});

  const frequencyOptions = [
    { value: 'monthly', label: 'Monthly' },
    { value: 'weekly', label: 'Weekly' },
    { value: 'yearly', label: 'Yearly' },
  ];

  // 🔧 FIX: Extended from 28 to 31 days to support all months
  const dueDayOptions = Array.from({ length: 31 }, (_, i) => ({
    value: String(i + 1),
    label: String(i + 1),
  }));

  const handleChange = (field, value) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: null }));
    }
  };

  const validate = () => {
    const newErrors = {};

    if (!formData.total_amount || parseFloat(formData.total_amount) <= 0) {
      newErrors.total_amount = 'Total amount must be greater than 0';
    }

    if (!formData.installment_amount || parseFloat(formData.installment_amount) <= 0) {
      newErrors.installment_amount = 'Installment amount must be greater than 0';
    }

    if (parseFloat(formData.installment_amount) > parseFloat(formData.total_amount)) {
      newErrors.installment_amount = 'Installment amount cannot exceed total amount';
    }

    if (!formData.start_date) {
      newErrors.start_date = 'Start date is required';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!validate()) return;

    try {
      // 🛡️ BUG FIX: Safe number parsing with fallback and NaN checks
      const totalAmount = parseFloat(formData.total_amount) || 0;
      const installmentAmount = parseFloat(formData.installment_amount) || 0;
      const dueDay = parseInt(formData.due_day, 10) || 1;

      if (isNaN(totalAmount) || totalAmount <= 0) {
        setErrors((prev) => ({ ...prev, total_amount: 'Invalid total amount' }));
        return;
      }
      if (isNaN(installmentAmount) || installmentAmount <= 0) {
        setErrors((prev) => ({ ...prev, installment_amount: 'Invalid installment amount' }));
        return;
      }

      const planData = {
        customer_id: customer.id,
        customer_name: customer.name,
        total_amount: totalAmount,
        installment_amount: installmentAmount,
        frequency: formData.frequency,
        due_day: dueDay,
        start_date: formData.start_date,
      };

      await createPlan(planData);

      // Reset form
      setFormData({
        total_amount: '',
        installment_amount: '',
        frequency: 'monthly',
        due_day: '1',
        start_date: new Date().toISOString().split('T')[0],
      });
      setErrors({});

      onOpenChange(false);
    } catch (error) {
      console.error('Plan creation failed:', error);
    }
  };

  const handleClose = () => {
    setFormData({
      total_amount: '',
      installment_amount: '',
      frequency: 'monthly',
      due_day: '1',
      start_date: new Date().toISOString().split('T')[0],
    });
    setErrors({});
    onOpenChange(false);
  };

  if (!customer) return null;

  // Calculate estimated installments
  const estimatedInstallments = formData.total_amount && formData.installment_amount
    ? Math.ceil(parseFloat(formData.total_amount) / parseFloat(formData.installment_amount))
    : 0;

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent
        title="Create Installment Plan"
        description={`Customer: ${customer.name}`}
        size="md"
      >
        <form id="add-plan-form" onSubmit={handleSubmit} className="plan-form">
          {/* Total Amount */}
          <Input
            label="Total Amount"
            type="number"
            step="0.01"
            value={formData.total_amount}
            onChange={(e) => handleChange('total_amount', e.target.value)}
            error={errors.total_amount}
            placeholder="Enter total amount"
            required
            fullWidth
            autoFocus
          />

          {/* Installment Amount */}
          <Input
            label="Installment Amount"
            type="number"
            step="0.01"
            value={formData.installment_amount}
            onChange={(e) => handleChange('installment_amount', e.target.value)}
            error={errors.installment_amount}
            helperText={estimatedInstallments > 0 ? `Approximately ${estimatedInstallments} installments` : undefined}
            placeholder="Enter installment amount"
            required
            fullWidth
          />

          {/* Frequency */}
          <Select
            label="Frequency"
            options={frequencyOptions}
            value={formData.frequency}
            onChange={(e) => handleChange('frequency', e.target.value)}
            required
            fullWidth
          />

          {/* Due Day */}
          <Select
            label="Due Day of Month"
            options={dueDayOptions}
            value={formData.due_day}
            onChange={(e) => handleChange('due_day', e.target.value)}
            helperText="Day of the month for payment (29-31 will adjust for shorter months)"
            required
            fullWidth
          />

          {/* Start Date */}
          <Input
            label="Start Date"
            type="date"
            value={formData.start_date}
            onChange={(e) => handleChange('start_date', e.target.value)}
            error={errors.start_date}
            required
            fullWidth
          />

          {/* Summary */}
          {estimatedInstallments > 0 && (
            <div className="plan-summary">
              <h4 className="plan-summary-title">Plan Summary</h4>
              <div className="plan-summary-item">
                <span>Total Amount:</span>
                <span>₹{parseFloat(formData.total_amount || 0).toLocaleString('en-IN')}</span>
              </div>
              <div className="plan-summary-item">
                <span>Per Installment:</span>
                <span>₹{parseFloat(formData.installment_amount || 0).toLocaleString('en-IN')}</span>
              </div>
              <div className="plan-summary-item">
                <span>Frequency:</span>
                <span className="capitalize">{formData.frequency}</span>
              </div>
              <div className="plan-summary-item">
                <span>Estimated Duration:</span>
                <span>~{estimatedInstallments} payments</span>
              </div>
            </div>
          )}
        </form>

        {/* Footer Actions - MOVED OUTSIDE FORM */}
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
            form="add-plan-form"
            type="submit"
            variant="primary"
            loading={isLoading}
            disabled={isLoading}
          >
            Create Plan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default AddPlanDialog;
