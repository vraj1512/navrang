/**
 * Installment Payment Modal Content
 * Used with ModalContext for recording installment plan payments
 * FIX: Uses internal state to properly track form changes
 */

import React, { useState, useEffect } from 'react';
import { DollarSign, Calendar, FileText, CreditCard } from 'lucide-react';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';

const InstallmentPaymentContent = ({ plan, paymentForm: initialPaymentForm, onFormChange, onSubmit, onCancel }) => {
  // FIX: Use internal state instead of relying on parent's mutable variable
  const [formData, setFormData] = useState({
    plan_id: plan?.id || '',
    amount: initialPaymentForm?.amount || plan?.installment_amount?.toString() || '',
    payment_date: initialPaymentForm?.payment_date || new Date().toISOString().split('T')[0],
    payment_type: initialPaymentForm?.payment_type || 'regular',
    payment_method: initialPaymentForm?.payment_method || 'cash',
    notes: initialPaymentForm?.notes || ''
  });

  const [isSubmitting, setIsSubmitting] = useState(false);
  const remainingAmount = (plan?.total_amount || 0) - (plan?.paid_amount || 0);

  // Update parent's form state when local state changes
  const handleFieldChange = (field, value) => {
    setFormData(prev => {
      const newData = { ...prev, [field]: value };
      // Also notify parent
      if (onFormChange) {
        onFormChange(field, value);
      }
      return newData;
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    
    if (isSubmitting) {
      return;
    }
    
    setIsSubmitting(true);
    
    try {
      // Pass the current form data to onSubmit
      await onSubmit(formData);
    } catch (error) {
      console.error('Submit error:', error);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div>
      {/* Plan Info Card */}
      <div className="mb-5 p-4 bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] rounded-lg border-2 border-[#D9C9A8] dark:border-amber-700">
        <div className="flex items-start justify-between mb-2">
          <div>
            <p className="text-sm font-semibold text-stone-900 dark:text-stone-100">
              Installment Plan
            </p>
            <p className="text-xs text-stone-600 dark:text-stone-400">
              ₹{plan?.installment_amount?.toLocaleString('en-IN')} / {plan?.frequency}
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs text-stone-500 dark:text-stone-400">Total</p>
            <p className="text-lg font-bold text-stone-900 dark:text-stone-100">
              ₹{plan?.total_amount?.toLocaleString('en-IN')}
            </p>
          </div>
        </div>
        <div className="mt-3 pt-3 border-t border-[#D9C9A8] dark:border-amber-700 grid grid-cols-2 gap-4">
          <div>
            <p className="text-xs text-[hsl(var(--success))] font-medium">Paid</p>
            <p className="text-sm font-bold text-[hsl(var(--success))]">
              ₹{(plan?.paid_amount || 0).toLocaleString('en-IN')}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#7A591D] dark:text-[#C89B4B] font-medium">Remaining</p>
            <p className="text-sm font-bold text-[#7A591D] dark:text-[#C89B4B]">
              ₹{remainingAmount.toLocaleString('en-IN')}
            </p>
          </div>
        </div>
      </div>

      {/* Payment Form */}
      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Payment Amount */}
        <div>
          <Label htmlFor="paymentAmount" className="text-stone-700 dark:text-stone-300 font-semibold">
            Payment Amount *
          </Label>
          <div className="relative mt-2">
            <DollarSign className="absolute left-3 top-1/2 transform -translate-y-1/2 text-stone-500 dark:text-stone-400 h-5 w-5" />
            <Input
              id="paymentAmount"
              type="number"
              step="0.01"
              max={remainingAmount}
              value={formData.amount}
              onChange={(e) => handleFieldChange('amount', e.target.value)}
              className="pl-10 h-12 border-2 dark:bg-stone-700 dark:border-stone-600 dark:text-white dark:placeholder-stone-400"
              placeholder={`Suggested: ₹${plan?.installment_amount?.toLocaleString('en-IN')}`}
              required
              autoFocus
            />
          </div>
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
            Suggested: ₹{plan?.installment_amount?.toLocaleString('en-IN')} (or any amount)
          </p>
        </div>

        {/* Payment Date */}
        <div>
          <Label htmlFor="paymentDate" className="text-stone-700 dark:text-stone-300 font-semibold">
            Payment Date *
          </Label>
          <div className="relative mt-2">
            <Calendar className="absolute left-3 top-1/2 transform -translate-y-1/2 text-stone-500 dark:text-stone-400 h-5 w-5" />
            <Input
              id="paymentDate"
              type="date"
              value={formData.payment_date}
              onChange={(e) => handleFieldChange('payment_date', e.target.value)}
              className="pl-10 h-12 border-2 dark:bg-stone-700 dark:border-stone-600 dark:text-white dark:placeholder-stone-400"
              required
            />
          </div>
        </div>

        {/* Payment Method */}
        <div>
          <Label htmlFor="paymentMethod" className="text-stone-700 dark:text-stone-300 font-semibold">
            Payment Method *
          </Label>
          <div className="relative mt-2">
            <CreditCard className="absolute left-3 top-1/2 transform -translate-y-1/2 text-stone-500 dark:text-stone-400 h-5 w-5" />
            <select
              id="paymentMethod"
              value={formData.payment_method}
              onChange={(e) => handleFieldChange('payment_method', e.target.value)}
              className="w-full pl-10 px-4 py-3 border-2 border-stone-300 rounded-md h-12 dark:bg-stone-700 dark:border-stone-600 dark:text-stone-100"
            >
              <option value="cash">💵 Cash</option>
              <option value="card">💳 Card</option>
              <option value="upi">📱 UPI</option>
              <option value="bank_transfer">🏦 Bank Transfer</option>
              <option value="cheque">📝 Cheque</option>
            </select>
          </div>
        </div>

        {/* Notes */}
        <div>
          <Label htmlFor="notes" className="text-stone-700 dark:text-stone-300 font-semibold">
            Notes (Optional)
          </Label>
          <div className="relative mt-2">
            <FileText className="absolute left-3 top-3 text-stone-500 dark:text-stone-400 h-5 w-5" />
            <textarea
              id="notes"
              value={formData.notes}
              onChange={(e) => handleFieldChange('notes', e.target.value)}
              placeholder="Transaction ID, reference number, etc..."
              rows="3"
              className="w-full pl-10 px-4 py-3 border-2 border-stone-300 rounded-md dark:bg-stone-700 dark:border-stone-600 dark:text-stone-100"
            />
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex gap-3 pt-4">
          <Button
            type="submit"
            disabled={isSubmitting}
            className="flex-1 bg-[hsl(var(--success))] text-white h-12 font-semibold disabled:opacity-50"
          >
            {isSubmitting ? '⏳ Recording...' : '💰 Record Payment'}
          </Button>
          <Button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            className="bg-stone-300 dark:bg-stone-600 hover:bg-stone-400 dark:hover:bg-stone-500 text-stone-800 dark:text-stone-100 h-12 px-6"
          >
            Cancel
          </Button>
        </div>
      </form>
    </div>
  );
};

export default InstallmentPaymentContent;
