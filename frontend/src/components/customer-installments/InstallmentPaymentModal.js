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
      // Mark modal as just opened
      justOpenedRef.current = true;
      // Clear the flag after 500ms (increased for slower clicks)
      const timer = setTimeout(() => {
        justOpenedRef.current = false;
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
      return;
    }

    // Only close if clicking backdrop directly
    if (e.target === backdropRef.current) {
      onClose();
    }
  };

  if (!isOpen || !plan) {
    return null;
  }


  const remainingAmount = (plan.total_amount || 0) - (plan.paid_amount || 0);

  const handleFormSubmit = (e) => {
    e.preventDefault();
    e.stopPropagation();
    onSubmit(e);
  };

  const handleCloseClick = (e) => {
    e.preventDefault();
    e.stopPropagation();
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
        className="w-full max-w-md bg-white dark:bg-stone-800 shadow-card-lg max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 bg-[#B58A3A] p-5 flex justify-between items-center z-10">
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
          <div className="mb-5 p-4 bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] rounded-lg border-2 border-[#D9C9A8] dark:border-[#6B5836]">
            <div className="flex items-start justify-between mb-2">
              <div>
                <p className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                  Installment Plan
                </p>
                <p className="text-xs text-stone-600 dark:text-stone-400">
                  ₹{plan.installment_amount?.toLocaleString('en-IN')} / {plan.frequency}
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs text-stone-500 dark:text-stone-400">Total</p>
                <p className="text-lg font-bold text-stone-900 dark:text-stone-100">
                  ₹{plan.total_amount?.toLocaleString('en-IN')}
                </p>
              </div>
            </div>
            <div className="mt-3 pt-3 border-t border-[#D9C9A8] dark:border-[#6B5836] grid grid-cols-2 gap-4">
              <div>
                <p className="text-xs text-[hsl(var(--success))] font-medium">Paid</p>
                <p className="text-sm font-bold text-[hsl(var(--success))]">
                  ₹{plan.paid_amount?.toLocaleString('en-IN')}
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
          <form onSubmit={handleFormSubmit} className="space-y-5" onClick={(e) => e.stopPropagation()}>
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
                  value={paymentForm?.amount || ''}
                  onChange={(e) => {
                    e.stopPropagation();
                    onFormChange('amount', e.target.value);
                  }}
                  onClick={(e) => e.stopPropagation()}
                  onFocus={(e) => e.stopPropagation()}
                  className="pl-10 h-12 border-2 dark:bg-stone-700 dark:border-stone-600 dark:text-white dark:placeholder-stone-400"
                  required
                  autoFocus
                  placeholder={`Suggested: ₹${plan.installment_amount?.toLocaleString('en-IN')}`}
                />
              </div>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                Suggested: ₹{plan.installment_amount?.toLocaleString('en-IN')} (or any amount)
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
                  value={paymentForm?.payment_date || ''}
                  onChange={(e) => {
                    e.stopPropagation();
                    onFormChange('payment_date', e.target.value);
                  }}
                  onClick={(e) => e.stopPropagation()}
                  onFocus={(e) => e.stopPropagation()}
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
                  value={paymentForm?.payment_method || 'cash'}
                  onChange={(e) => {
                    e.stopPropagation();
                    onFormChange('payment_method', e.target.value);
                  }}
                  onClick={(e) => e.stopPropagation()}
                  onFocus={(e) => e.stopPropagation()}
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
                  value={paymentForm?.notes || ''}
                  onChange={(e) => {
                    e.stopPropagation();
                    onFormChange('notes', e.target.value);
                  }}
                  onClick={(e) => e.stopPropagation()}
                  onFocus={(e) => e.stopPropagation()}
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
                className="flex-1 bg-[hsl(var(--success))] text-white h-12 font-semibold"
                onClick={(e) => e.stopPropagation()}
              >
                💰 Record Payment
              </Button>
              <Button
                type="button"
                onClick={handleCloseClick}
                className="bg-stone-300 dark:bg-stone-600 hover:bg-stone-400 dark:hover:bg-stone-500 text-stone-800 dark:text-stone-100 h-12 px-6"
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
