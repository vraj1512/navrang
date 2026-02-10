/**
 * STANDALONE INSTALLMENT PAYMENT MODAL
 * Completely isolated from parent event handling
 * Based on working DebitPaymentModal pattern
 */
import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, DollarSign, Calendar, CreditCard, FileText } from 'lucide-react';
import { Card } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';

const InstallmentPaymentModal = ({
  isOpen,
  plan,
  paymentForm,
  onFormChange,
  onSubmit,
  onClose
}) => {
  const modalRef = useRef(null);
  const backdropRef = useRef(null);
  const justOpenedRef = useRef(false);

  // Lock body scroll
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
      console.log('🟢 InstallmentPaymentModal opened, body scroll locked');
      // Mark modal as just opened
      justOpenedRef.current = true;
      // Clear the flag after 500ms (increased for slower clicks)
      const timer = setTimeout(() => {
        justOpenedRef.current = false;
        console.log('✅ InstallmentPaymentModal ready for backdrop clicks');
      }, 500);
      return () => clearTimeout(timer);
    } else {
      document.body.style.overflow = 'unset';
      justOpenedRef.current = false;
    }
  }, [isOpen]);

  // Handle backdrop clicks
  const handleBackdropClick = (e) => {
    // Ignore clicks if modal just opened
    if (justOpenedRef.current) {
      console.log('🚫 Ignoring click - modal just opened');
      return;
    }

    // Only close if clicking backdrop directly
    if (e.target === backdropRef.current) {
      console.log('🔴 Backdrop clicked - closing modal');
      onClose();
    }
  };

  if (!isOpen || !plan) {
    console.log('🔴 Modal not rendering - isOpen:', isOpen, 'plan:', !!plan);
    return null;
  }

  console.log('🟢 Modal rendering with plan:', plan);

  const remainingAmount = (plan.total_amount || 0) - (plan.paid_amount || 0);

  const handleFormSubmit = (e) => {
    e.preventDefault();
    e.stopPropagation();
    console.log('💰 Installment payment form submitted');
    onSubmit(e);
  };

  const handleCloseClick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    console.log('❌ Close button clicked');
    onClose();
  };

  const modalContent = (
    <div
      ref={backdropRef}
      className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      style={{ zIndex: 99999 }}
      onClick={handleBackdropClick}
      onMouseDown={(e) => {
        // Prevent default only if clicking the modal content, not backdrop
        if (e.target !== backdropRef.current) {
          e.stopPropagation();
        }
      }}
    >
      <Card
        ref={modalRef}
        className="w-full max-w-md bg-white dark:bg-gray-800 shadow-2xl max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 bg-gradient-to-r from-amber-500 to-orange-600 p-5 flex justify-between items-center z-10">
          <h3 className="text-xl font-bold text-white">💰 Record Installment Payment</h3>
          <button
            onClick={handleCloseClick}
            type="button"
            className="p-2 rounded-lg bg-white/20 hover:bg-white/30 text-white transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6" onClick={(e) => e.stopPropagation()}>
          {/* Plan Info Card */}
          <div className="mb-5 p-4 bg-gradient-to-br from-amber-50 to-orange-50 dark:from-amber-900/20 dark:to-orange-900/20 rounded-lg border-2 border-amber-200 dark:border-amber-700">
            <div className="flex items-start justify-between mb-2">
              <div>
                <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                  Installment Plan
                </p>
                <p className="text-xs text-gray-600 dark:text-gray-400">
                  ₹{plan.installment_amount?.toLocaleString('en-IN')} / {plan.frequency}
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs text-gray-500 dark:text-gray-400">Total</p>
                <p className="text-lg font-bold text-gray-900 dark:text-gray-100">
                  ₹{plan.total_amount?.toLocaleString('en-IN')}
                </p>
              </div>
            </div>
            <div className="mt-3 pt-3 border-t border-amber-200 dark:border-amber-700 grid grid-cols-2 gap-4">
              <div>
                <p className="text-xs text-green-600 dark:text-green-400 font-medium">Paid</p>
                <p className="text-sm font-bold text-green-700 dark:text-green-300">
                  ₹{plan.paid_amount?.toLocaleString('en-IN')}
                </p>
              </div>
              <div>
                <p className="text-xs text-orange-600 dark:text-orange-400 font-medium">Remaining</p>
                <p className="text-sm font-bold text-orange-700 dark:text-orange-300">
                  ₹{remainingAmount.toLocaleString('en-IN')}
                </p>
              </div>
            </div>
          </div>

          {/* Payment Form */}
          <form onSubmit={handleFormSubmit} className="space-y-5" onClick={(e) => e.stopPropagation()}>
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
                  value={paymentForm?.amount || ''}
                  onChange={(e) => {
                    e.stopPropagation();
                    onFormChange('amount', e.target.value);
                  }}
                  onClick={(e) => e.stopPropagation()}
                  onFocus={(e) => e.stopPropagation()}
                  className="pl-10 h-12 border-2 dark:bg-gray-700 dark:border-gray-600 dark:text-white dark:placeholder-gray-400"
                  required
                  autoFocus
                  placeholder={`Suggested: ₹${plan.installment_amount?.toLocaleString('en-IN')}`}
                />
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                Suggested: ₹{plan.installment_amount?.toLocaleString('en-IN')} (or any amount)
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
                  value={paymentForm?.payment_date || ''}
                  onChange={(e) => {
                    e.stopPropagation();
                    onFormChange('payment_date', e.target.value);
                  }}
                  onClick={(e) => e.stopPropagation()}
                  onFocus={(e) => e.stopPropagation()}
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
                  value={paymentForm?.payment_method || 'cash'}
                  onChange={(e) => {
                    e.stopPropagation();
                    onFormChange('payment_method', e.target.value);
                  }}
                  onClick={(e) => e.stopPropagation()}
                  onFocus={(e) => e.stopPropagation()}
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
                  value={paymentForm?.notes || ''}
                  onChange={(e) => {
                    e.stopPropagation();
                    onFormChange('notes', e.target.value);
                  }}
                  onClick={(e) => e.stopPropagation()}
                  onFocus={(e) => e.stopPropagation()}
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
                className="flex-1 bg-gradient-to-r from-green-600 to-green-700 hover:from-green-700 hover:to-green-800 text-white h-12 font-semibold"
                onClick={(e) => e.stopPropagation()}
              >
                💰 Record Payment
              </Button>
              <Button
                type="button"
                onClick={handleCloseClick}
                className="bg-gray-300 dark:bg-gray-600 hover:bg-gray-400 dark:hover:bg-gray-500 text-gray-800 dark:text-gray-100 h-12 px-6"
              >
                Cancel
              </Button>
            </div>
          </form>
        </div>
      </Card>
    </div>
  );

  return createPortal(modalContent, document.body);
};

export default InstallmentPaymentModal;
