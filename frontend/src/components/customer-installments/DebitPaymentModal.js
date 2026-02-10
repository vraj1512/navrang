/**
 * STANDALONE DEBIT PAYMENT MODAL
 * Completely isolated from parent event handling
 */
import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, DollarSign, Calendar, FileText } from 'lucide-react';
import { Card } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';

const DebitPaymentModal = ({
  isOpen,
  debit,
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
    console.log('📊 Modal state changed - isOpen:', isOpen, 'debit:', debit?.id || 'null');

    if (isOpen) {
      document.body.style.overflow = 'hidden';
      console.log('🟢 DebitPaymentModal opened, body scroll locked');
      // Mark modal as just opened
      justOpenedRef.current = true;
      // Clear the flag after 500ms (increased for slower clicks)
      const timer = setTimeout(() => {
        justOpenedRef.current = false;
        console.log('✅ DebitPaymentModal ready for backdrop clicks');
      }, 500);
      return () => clearTimeout(timer);
    } else {
      document.body.style.overflow = 'unset';
      console.log('⚪ Modal closed, body scroll restored');
      justOpenedRef.current = false;
    }
  }, [isOpen, debit]);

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

  if (!isOpen || !debit) {
    console.log('🔴 Modal not rendering - isOpen:', isOpen, 'debit:', !!debit);
    return null;
  }

  console.log('🟢 Modal rendering with debit:', debit);

  const remainingAmount = (debit.debit_amount || 0) - (debit.paid_amount || 0);

  const handleFormSubmit = (e) => {
    e.preventDefault();
    e.stopPropagation();
    console.log('💰 Form submitted');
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
        <div className="sticky top-0 bg-gradient-to-r from-purple-600 to-purple-700 p-5 flex justify-between items-center z-10">
          <h3 className="text-xl font-bold text-white">💰 Record Debit Payment</h3>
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
          {/* Debit Info Card */}
          <div className="mb-5 p-4 bg-purple-50 dark:bg-purple-900/20 rounded-lg border border-purple-200 dark:border-purple-700">
            <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
              {debit.description || 'Pending Bill'}
            </p>
            <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">
              Remaining: ₹{remainingAmount.toLocaleString('en-IN')}
            </p>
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
                  max={remainingAmount}
                  value={paymentForm.payment_amount}
                  onChange={(e) => {
                    e.stopPropagation();
                    onFormChange('payment_amount', e.target.value);
                  }}
                  onClick={(e) => e.stopPropagation()}
                  onFocus={(e) => e.stopPropagation()}
                  className="pl-10 h-12 border-2 dark:bg-gray-700 dark:border-gray-600 dark:text-white dark:placeholder-gray-400"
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
                  onChange={(e) => {
                    e.stopPropagation();
                    onFormChange('notes', e.target.value);
                  }}
                  onClick={(e) => e.stopPropagation()}
                  onFocus={(e) => e.stopPropagation()}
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

export default DebitPaymentModal;
