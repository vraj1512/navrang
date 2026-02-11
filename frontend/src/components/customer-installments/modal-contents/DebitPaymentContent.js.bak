/**
 * Debit Payment Modal Content
 * Used with ModalContext for recording payments on pending bills
 * FIX: Uses internal state to properly track form changes
 */

import React, { useState } from 'react';
import { DollarSign, Calendar, FileText, CreditCard } from 'lucide-react';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';

const DebitPaymentContent = ({ debit, paymentForm: initialPaymentForm, onFormChange, onSubmit, onCancel }) => {
  // FIX: Use internal state instead of relying on parent's mutable variable
  const [formData, setFormData] = useState({
    payment_amount: initialPaymentForm?.payment_amount || '',
    payment_date: initialPaymentForm?.payment_date || new Date().toISOString().split('T')[0],
    payment_method: initialPaymentForm?.payment_method || 'cash',
    notes: initialPaymentForm?.notes || ''
  });

  const [isSubmitting, setIsSubmitting] = useState(false);
  const remainingAmount = (debit?.debit_amount || 0) - (debit?.paid_amount || 0);

  // Update local state and notify parent
  const handleFieldChange = (field, value) => {
    setFormData(prev => {
      const newData = { ...prev, [field]: value };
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
      console.log('⚠️ Already submitting, ignoring');
      return;
    }
    
    console.log('💰 DebitPayment form submitted with data:', formData);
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
      {/* Debit Info Card */}
      <div className="mb-5 p-4 bg-gradient-to-br from-purple-50 to-pink-50 dark:from-purple-900/20 dark:to-pink-900/20 rounded-lg border-2 border-purple-200 dark:border-purple-700">
        <div className="flex items-start justify-between mb-2">
          <div>
            <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
              {debit?.description || 'Pending Bill'}
            </p>
            <p className="text-xs text-gray-600 dark:text-gray-400">
              Due: {debit?.due_date ? new Date(debit.due_date).toLocaleDateString('en-IN') : 'Not set'}
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs text-gray-500 dark:text-gray-400">Total Bill</p>
            <p className="text-lg font-bold text-gray-900 dark:text-gray-100">
              ₹{(debit?.debit_amount || 0).toLocaleString('en-IN')}
            </p>
          </div>
        </div>
        <div className="mt-3 pt-3 border-t border-purple-200 dark:border-purple-700 grid grid-cols-2 gap-4">
          <div>
            <p className="text-xs text-green-600 dark:text-green-400 font-medium">Paid</p>
            <p className="text-sm font-bold text-green-700 dark:text-green-300">
              ₹{(debit?.paid_amount || 0).toLocaleString('en-IN')}
            </p>
          </div>
          <div>
            <p className="text-xs text-red-600 dark:text-red-400 font-medium">Remaining</p>
            <p className="text-sm font-bold text-red-700 dark:text-red-300">
              ₹{remainingAmount.toLocaleString('en-IN')}
            </p>
          </div>
        </div>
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
              value={formData.payment_amount}
              onChange={(e) => handleFieldChange('payment_amount', e.target.value)}
              className="pl-10 h-12 border-2 dark:bg-gray-700 dark:border-gray-600 dark:text-white dark:placeholder-gray-400"
              placeholder={`Max: ₹${remainingAmount.toLocaleString('en-IN')}`}
              required
              autoFocus
            />
          </div>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
            Maximum payable: ₹{remainingAmount.toLocaleString('en-IN')}
          </p>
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
              value={formData.payment_date}
              onChange={(e) => handleFieldChange('payment_date', e.target.value)}
              className="pl-10 h-12 border-2 dark:bg-gray-700 dark:border-gray-600 dark:text-white dark:placeholder-gray-400"
              required
            />
          </div>
        </div>

        {/* Payment Method */}
        <div>
          <Label htmlFor="paymentMethod" className="text-gray-700 dark:text-gray-300 font-semibold">
            Payment Method *
          </Label>
          <div className="relative mt-2">
            <CreditCard className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-5 w-5" />
            <select
              id="paymentMethod"
              value={formData.payment_method}
              onChange={(e) => handleFieldChange('payment_method', e.target.value)}
              className="w-full pl-10 px-4 py-3 border-2 border-gray-300 rounded-md h-12 dark:bg-gray-700 dark:border-gray-600 dark:text-gray-100"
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
          <Label htmlFor="notes" className="text-gray-700 dark:text-gray-300 font-semibold">
            Notes (Optional)
          </Label>
          <div className="relative mt-2">
            <FileText className="absolute left-3 top-3 text-gray-400 h-5 w-5" />
            <textarea
              id="notes"
              value={formData.notes}
              onChange={(e) => handleFieldChange('notes', e.target.value)}
              placeholder="Transaction ID, reference number, etc..."
              rows="3"
              className="w-full pl-10 px-4 py-3 border-2 border-gray-300 rounded-md dark:bg-gray-700 dark:border-gray-600 dark:text-gray-100"
            />
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex gap-3 pt-4">
          <Button
            type="submit"
            disabled={isSubmitting}
            className="flex-1 bg-gradient-to-r from-green-600 to-green-700 hover:from-green-700 hover:to-green-800 text-white h-12 font-semibold disabled:opacity-50"
          >
            {isSubmitting ? '⏳ Recording...' : '💰 Record Payment'}
          </Button>
          <Button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            className="bg-gray-300 dark:bg-gray-600 hover:bg-gray-400 dark:hover:bg-gray-500 text-gray-800 dark:text-gray-100 h-12 px-6"
          >
            Cancel
          </Button>
        </div>
      </form>
    </div>
  );
};

export default DebitPaymentContent;
