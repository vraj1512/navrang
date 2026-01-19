/**
 * Installment Payment Modal Content
 * Used with ModalContext for recording installment plan payments
 */

import React from 'react';
import { DollarSign, Calendar, FileText } from 'lucide-react';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';

const InstallmentPaymentContent = ({ plan, paymentForm, onFormChange, onSubmit, onCancel }) => {
  const remainingAmount = (plan.total_amount || 0) - (plan.paid_amount || 0);

  const handleSubmit = (e) => {
    e.preventDefault();
    e.stopPropagation();
    console.log('💰 InstallmentPayment form submitted');
    onSubmit();
  };

  return (
    <div>
      {/* Plan Info Card */}
      <div className="mb-5 p-4 bg-blue-50 dark:bg-blue-900/20 rounded-lg border border-blue-200 dark:border-blue-700">
        <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
          Plan: ₹{plan.installment_amount?.toLocaleString('en-IN')} / {plan.frequency}
        </p>
        <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">
          Remaining: ₹{remainingAmount.toLocaleString('en-IN')}
        </p>
      </div>

      {/* Payment Form */}
      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Payment Amount */}
        <div>
          <Label htmlFor="paymentAmount" className="text-gray-700 dark:text-gray-300 font-semibold">
            Payment Amount *
          </Label>
          <div className="relative mt-2">
            <DollarSign className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-5 w-5" />
            <Input
              id="paymentAmount"
              type="number"
              step="0.01"
              max={remainingAmount}
              value={paymentForm.amount}
              onChange={(e) => onFormChange('amount', e.target.value)}
              className="pl-10 h-12 border-2"
              required
              autoFocus
            />
          </div>
        </div>

        {/* Payment Date */}
        <div>
          <Label htmlFor="paymentDate" className="text-gray-700 dark:text-gray-300 font-semibold">
            Payment Date *
          </Label>
          <div className="relative mt-2">
            <Calendar className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-5 w-5" />
            <Input
              id="paymentDate"
              type="date"
              value={paymentForm.payment_date}
              onChange={(e) => onFormChange('payment_date', e.target.value)}
              className="pl-10 h-12 border-2"
              required
            />
          </div>
        </div>

        {/* Notes */}
        <div>
          <Label htmlFor="notes" className="text-gray-700 dark:text-gray-300 font-semibold">
            Notes (Optional)
          </Label>
          <div className="relative mt-2">
            <FileText className="absolute left-3 top-3 text-gray-400 h-5 w-5" />
            <textarea
              id="notes"
              value={paymentForm.notes}
              onChange={(e) => onFormChange('notes', e.target.value)}
              placeholder="Payment method, check number, etc..."
              rows="3"
              className="w-full pl-10 px-4 py-3 border-2 border-gray-300 rounded-md dark:bg-gray-700 dark:border-gray-600 dark:text-gray-100"
            />
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex gap-3 pt-4">
          <Button
            type="submit"
            className="flex-1 bg-gradient-to-r from-green-600 to-green-700 hover:from-green-700 hover:to-green-800 text-white h-12 font-semibold"
          >
            💰 Record Payment
          </Button>
          <Button
            type="button"
            onClick={onCancel}
            className="bg-gray-300 hover:bg-gray-400 text-gray-800 h-12 px-6"
          >
            Cancel
          </Button>
        </div>
      </form>
    </div>
  );
};

export default InstallmentPaymentContent;
