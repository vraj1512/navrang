/**
 * STANDALONE REMINDER MODAL
 * For setting follow-up reminders on installment plans and debits
 * Completely isolated from parent event handling
 */
import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, Bell, Calendar, AlertCircle } from 'lucide-react';
import { Card } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';

const ReminderModal = ({
  isOpen,
  target, // { type: 'debit' | 'plan', data: {...} }
  followUpDate,
  onDateChange,
  onSave,
  onClose,
  formatDate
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

  if (!isOpen || !target) {
    return null;
  }


  const handleSaveClick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    onSave();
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
        <div className="sticky top-0 bg-primary p-5 flex justify-between items-center z-10">
          <h3 className="text-xl font-bold text-white">🔔 Set Follow-up Reminder</h3>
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
          {/* Info Message */}
          <div className="mb-5 p-4 bg-[#F1ECE3] dark:bg-muted rounded-lg border border-border">
            <p className="text-sm text-[#5C4A3F] dark:text-[#A08D7B]">
              Customer postponed payment? Set a follow-up date to call them again.
            </p>
          </div>

          {/* Target Details - Debit */}
          {target.type === 'debit' && (
            <div className="mb-5 p-4 bg-[#F1ECE3] dark:bg-muted rounded-lg border border-border">
              <p className="text-sm font-medium text-stone-900 dark:text-stone-100">
                {target.data.description || 'Pending Bill'}
              </p>
              <p className="text-sm text-stone-600 dark:text-stone-400 mt-1">
                Remaining: ₹{((target.data.debit_amount || 0) - (target.data.paid_amount || 0)).toLocaleString('en-IN')}
              </p>
              {target.data.due_date && (
                <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                  Original due: {formatDate ? formatDate(target.data.due_date) : target.data.due_date}
                </p>
              )}
            </div>
          )}

          {/* Target Details - Plan */}
          {target.type === 'plan' && (
            <div className="mb-5 p-4 bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] rounded-lg border border-[#D9C9A8] dark:border-[#6B5836]">
              <p className="text-sm font-medium text-stone-900 dark:text-stone-100">
                Installment Plan - ₹{target.data.installment_amount?.toLocaleString('en-IN')} / {target.data.frequency}
              </p>
              <p className="text-sm text-stone-600 dark:text-stone-400 mt-1">
                Remaining: ₹{((target.data.total_amount || 0) - (target.data.paid_amount || 0)).toLocaleString('en-IN')}
              </p>
              {target.data.next_due_date && (
                <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                  Original due: {formatDate ? formatDate(target.data.next_due_date) : target.data.next_due_date}
                </p>
              )}
            </div>
          )}

          {/* Follow-up Date Form */}
          <div className="space-y-5" onClick={(e) => e.stopPropagation()}>
            <div>
              <Label htmlFor="followUpDate" className="text-stone-700 dark:text-stone-300 font-semibold">
                Follow-up Date *
              </Label>
              <div className="relative mt-2">
                <Bell className="absolute left-3 top-1/2 transform -translate-y-1/2 text-stone-500 dark:text-stone-400 h-5 w-5" />
                <Input
                  id="followUpDate"
                  type="date"
                  value={followUpDate}
                  onChange={(e) => {
                    e.stopPropagation();
                    onDateChange(e.target.value);
                  }}
                  onClick={(e) => e.stopPropagation()}
                  onFocus={(e) => e.stopPropagation()}
                  min={new Date().toISOString().split('T')[0]}
                  className="pl-10 h-12 border-2 dark:bg-stone-700 dark:border-stone-600 dark:text-white dark:placeholder-stone-400"
                  required
                  autoFocus
                />
              </div>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                Example: Customer said "I'll pay on 5th" - select that date
              </p>
            </div>

            {/* Reminder Info */}
            <div className="bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] p-4 rounded-lg border border-[#D9C9A8] dark:border-[#6B5836]">
              <div className="flex items-start gap-3">
                <AlertCircle className="h-5 w-5 text-[#7A591D] dark:text-[#C89B4B] flex-shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-medium text-[#7A591D] dark:text-[#C89B4B]">
                    ⏰ Reminder Schedule
                  </p>
                  <p className="text-xs text-[#7A591D] dark:text-[#C89B4B] mt-1">
                    You'll get a notification on this date between 11am-8pm IST to call the customer
                  </p>
                </div>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex gap-3 pt-4">
              <Button
                onClick={handleSaveClick}
                className="flex-1 bg-primary text-white h-12 font-semibold"
              >
                🔔 Set Reminder
              </Button>
              <Button
                type="button"
                onClick={handleCloseClick}
                className="bg-stone-300 dark:bg-stone-600 hover:bg-stone-400 dark:hover:bg-stone-500 text-stone-800 dark:text-stone-100 h-12 px-6"
              >
                Cancel
              </Button>
            </div>
          </div>
        </div>
      </Card>
    </div>
  );

  return createPortal(modalContent, document.body);
};

export default ReminderModal;
