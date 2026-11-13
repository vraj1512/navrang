/**
 * Payment Modals Component
 * All modal forms for customer installments with modern UI
 */
import React, { useEffect, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { X, User, CreditCard, DollarSign, FileText, Bell, Download, Share2, Copy } from 'lucide-react';
import { Card } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { toast } from 'sonner';

const ModalWrapper = ({ isOpen, onClose, title, children, maxWidth = 'max-w-md' }) => {
  const backdropRef = React.useRef(null);
  // 🔧 V1 FIX: Start with false and use ref to track the actual open time
  const [isInteractable, setIsInteractable] = React.useState(false);
  const openTimeRef = React.useRef(null);
  const prevIsOpenRef = React.useRef(false);

  // RESET interaction state immediately when opening (before paint)
  // This handles the case where React preserves state between unmounts/remounts
  useLayoutEffect(() => {
    if (isOpen && !prevIsOpenRef.current) {
      // 🔧 V1 FIX: Record when modal actually opened
      openTimeRef.current = Date.now();
      setIsInteractable(false);
    }
    if (!isOpen) {
      // Reset when closing
      openTimeRef.current = null;
    }
    prevIsOpenRef.current = isOpen;
  }, [isOpen]);

  // Handle timer to re-enable interactions
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';

      // 🛡️ CRITICAL FIX: Use a significant delay before allowing backdrop clicks
      // This allows any pending bubbling events from the trigger button to clear
      const timer = setTimeout(() => {
        setIsInteractable(true);
      }, 600); // 600ms safety window

      return () => {
        clearTimeout(timer);
        document.body.style.overflow = 'unset';
      };
    }
    return undefined;
  }, [isOpen]);

  if (!isOpen) return null;

  const handleBackdropClick = (e) => {
    // 🛡️ V1 FIX: Double-check with timestamp as a failsafe
    const timeSinceOpen = openTimeRef.current ? Date.now() - openTimeRef.current : 0;
    if (timeSinceOpen < 600) {
      e.stopPropagation();
      e.preventDefault();
      return;
    }

    // 🛡️ CRITICAL: Ignore all clicks during the safety window
    if (!isInteractable) {
      e.stopPropagation();
      e.preventDefault();
      return;
    }

    // Only close if clicking the backdrop itself, not its children
    if (e.target === backdropRef.current) {
      e.stopPropagation();
      onClose();
    }
  };

  // 🔧 V1 FIX: Handle mousedown with same protection
  const handleMouseDown = (e) => {
    // Double-check with timestamp as a failsafe
    const timeSinceOpen = openTimeRef.current ? Date.now() - openTimeRef.current : 0;
    if (timeSinceOpen < 600 || !isInteractable) {
      e.stopPropagation();
      e.preventDefault();
      return;
    }
    // Prevent default only if clicking the modal content, not backdrop
    if (e.target !== backdropRef.current) {
      e.stopPropagation();
    }
  };

  const modalContent = (
    <div
      ref={backdropRef}
      className={`fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn ${!isInteractable ? 'pointer-events-none' : ''}`}
      style={{ zIndex: 9999 }}
      onClick={handleBackdropClick}
      onMouseDown={handleMouseDown}
    >
      <Card
        className={`w-full ${maxWidth} bg-white dark:bg-stone-800 shadow-2xl animate-slideUp max-h-[90vh] overflow-y-auto`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 bg-[#B58A3A] p-5 flex justify-between items-center z-10">
          <h3 className="text-xl font-bold text-white">{title}</h3>
          <button
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onClose();
            }}
            type="button"
            className="p-2 rounded-lg bg-white/20 hover:bg-white/30 text-white transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="p-6" onClick={(e) => e.stopPropagation()}>
          {children}
        </div>
      </Card>
    </div>
  );

  // Use React Portal to render modal at document body level
  return createPortal(modalContent, document.body);
};

const PaymentModals = ({
  // Customer modals
  showAddCustomer,
  showEditCustomer,
  customerForm,
  editingCustomer,
  onCustomerFormChange,
  onAddCustomer,
  onUpdateCustomer,
  onCloseCustomerModals,

  // Plan modals
  showAddPlan,
  planForm,
  onPlanFormChange,
  onAddPlan,
  onCloseAddPlan,
  isSubmittingPlan,

  // Payment modals
  showRecordPayment,
  showEditPayment,
  paymentForm,
  editPaymentForm,
  editingPayment,
  selectedPlan,
  onPaymentFormChange,
  onEditPaymentFormChange,
  onRecordPayment,
  onUpdatePayment,
  onClosePaymentModals,

  // Debit modals
  showAddDebit,
  showDebitPayment,
  debitForm,
  debitPaymentForm,
  selectedDebit,
  selectedCustomer,
  onDebitFormChange,
  onDebitPaymentFormChange,
  onAddDebit,
  onDebitPayment,
  onCloseDebitModals,

  // Voucher modal
  showVoucherModal,
  generatedVoucher,
  voucherData,
  onCloseVoucherModal,
  onShareVoucherWhatsApp,

  // Follow-up modal
  showFollowUpModal,
  followUpTarget,
  followUpDate,
  onFollowUpDateChange,
  onSaveFollowUp,
  onCloseFollowUpModal,
  formatDate,
}) => {
  return (
    <>
      {/* Add Customer Modal */}
      <ModalWrapper
        isOpen={showAddCustomer}
        onClose={onCloseCustomerModals}
        title="Add New Customer"
      >
        <form onSubmit={onAddCustomer} className="space-y-5">
          <div>
            <Label htmlFor="customerName" className="text-stone-700 dark:text-stone-300 font-semibold">
              Customer Name *
            </Label>
            <div className="relative mt-2">
              <User className="absolute left-3 top-1/2 transform -translate-y-1/2 text-stone-500 dark:text-stone-400 h-5 w-5" />
              <Input
                id="customerName"
                value={customerForm.name}
                onChange={(e) => onCustomerFormChange('name', e.target.value)}
                className="pl-10 h-12 border-2 dark:bg-stone-700 dark:border-stone-600 dark:text-white dark:placeholder-stone-400"
                required
              />
            </div>
          </div>
          <div>
            <Label htmlFor="customerContact" className="text-stone-700 dark:text-stone-300 font-semibold">
              Contact Number
            </Label>
            <Input
              id="customerContact"
              type="tel"
              value={customerForm.contact}
              onChange={(e) => onCustomerFormChange('contact', e.target.value)}
              placeholder="+91 9876543210"
              inputMode="numeric"
              pattern="[0-9+\s-]*"
              className="mt-2 h-12 border-2 dark:bg-stone-700 dark:border-stone-600 dark:text-white dark:placeholder-stone-400"
            />
          </div>
          <div>
            <Label htmlFor="customerAddress" className="text-stone-700 dark:text-stone-300 font-semibold">
              Address
            </Label>
            <Input
              id="customerAddress"
              value={customerForm.address}
              onChange={(e) => onCustomerFormChange('address', e.target.value)}
              className="mt-2 h-12 border-2 dark:bg-stone-700 dark:border-stone-600 dark:text-white dark:placeholder-stone-400"
            />
          </div>
          <div className="flex gap-3 pt-4">
            <Button type="submit" className="flex-1 bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white h-12 font-semibold">
              Add Customer
            </Button>
            <Button
              type="button"
              onClick={onCloseCustomerModals}
              className="flex-1 bg-stone-500 dark:bg-stone-600 hover:bg-stone-600 dark:hover:bg-stone-500 text-white h-12 font-semibold"
            >
              Cancel
            </Button>
          </div>
        </form>
      </ModalWrapper>

      {/* Edit Customer Modal */}
      <ModalWrapper
        isOpen={showEditCustomer && editingCustomer}
        onClose={onCloseCustomerModals}
        title="Edit Customer"
      >
        <form onSubmit={onUpdateCustomer} className="space-y-5">
          <div>
            <Label htmlFor="editCustomerName" className="text-stone-700 dark:text-stone-300 font-semibold">
              Customer Name *
            </Label>
            <div className="relative mt-2">
              <User className="absolute left-3 top-1/2 transform -translate-y-1/2 text-stone-500 dark:text-stone-400 h-5 w-5" />
              <Input
                id="editCustomerName"
                value={customerForm.name}
                onChange={(e) => onCustomerFormChange('name', e.target.value)}
                className="pl-10 h-12 border-2 dark:bg-stone-700 dark:border-stone-600 dark:text-white dark:placeholder-stone-400"
                required
              />
            </div>
          </div>
          <div>
            <Label htmlFor="editCustomerContact" className="text-stone-700 dark:text-stone-300 font-semibold">
              Contact Number
            </Label>
            <Input
              id="editCustomerContact"
              type="tel"
              value={customerForm.contact}
              onChange={(e) => onCustomerFormChange('contact', e.target.value)}
              placeholder="+91 9876543210"
              inputMode="numeric"
              pattern="[0-9+\s-]*"
              className="mt-2 h-12 border-2 dark:bg-stone-700 dark:border-stone-600 dark:text-white dark:placeholder-stone-400"
            />
          </div>
          <div>
            <Label htmlFor="editCustomerAddress" className="text-stone-700 dark:text-stone-300 font-semibold">
              Address
            </Label>
            <Input
              id="editCustomerAddress"
              value={customerForm.address}
              onChange={(e) => onCustomerFormChange('address', e.target.value)}
              className="mt-2 h-12 border-2 dark:bg-stone-700 dark:border-stone-600 dark:text-white dark:placeholder-stone-400"
            />
          </div>
          <div className="flex gap-3 pt-4">
            <Button type="submit" className="flex-1 bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] h-12 font-semibold">
              Update Customer
            </Button>
            <Button
              type="button"
              onClick={onCloseCustomerModals}
              className="flex-1 bg-stone-500 dark:bg-stone-600 hover:bg-stone-600 dark:hover:bg-stone-500 text-white h-12 font-semibold"
            >
              Cancel
            </Button>
          </div>
        </form>
      </ModalWrapper>

      {/* Add Plan Modal */}
      <ModalWrapper
        isOpen={showAddPlan}
        onClose={onCloseAddPlan}
        title="Create Installment Plan"
      >
        <form onSubmit={onAddPlan} className="space-y-5">
          <div>
            <Label htmlFor="totalAmount" className="text-stone-700 dark:text-stone-300 font-semibold">
              Total Amount *
            </Label>
            <div className="relative mt-2">
              <DollarSign className="absolute left-3 top-1/2 transform -translate-y-1/2 text-stone-500 dark:text-stone-400 h-5 w-5" />
              <Input
                id="totalAmount"
                type="number"
                value={planForm.total_amount}
                onChange={(e) => onPlanFormChange('total_amount', e.target.value)}
                className="pl-10 h-12 border-2 dark:bg-stone-700 dark:border-stone-600 dark:text-white dark:placeholder-stone-400"
                required
              />
            </div>
          </div>
          <div>
            <Label htmlFor="installmentAmount" className="text-stone-700 dark:text-stone-300 font-semibold">
              Installment Amount *
            </Label>
            <div className="relative mt-2">
              <CreditCard className="absolute left-3 top-1/2 transform -translate-y-1/2 text-stone-500 dark:text-stone-400 h-5 w-5" />
              <Input
                id="installmentAmount"
                type="number"
                value={planForm.installment_amount}
                onChange={(e) => onPlanFormChange('installment_amount', e.target.value)}
                className="pl-10 h-12 border-2 dark:bg-stone-700 dark:border-stone-600 dark:text-white dark:placeholder-stone-400"
                required
              />
            </div>
          </div>
          <div>
            <Label htmlFor="frequency" className="text-stone-700 dark:text-stone-300 font-semibold">
              Frequency
            </Label>
            <select
              id="frequency"
              value={planForm.frequency}
              onChange={(e) => onPlanFormChange('frequency', e.target.value)}
              className="w-full px-4 py-3 border-2 border-stone-300 rounded-md mt-2 h-12 dark:bg-stone-700 dark:border-stone-600 dark:text-stone-100"
            >
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
            </select>
          </div>
          <div>
            <Label htmlFor="dueDay" className="text-stone-700 dark:text-stone-300 font-semibold">
              Due Day (1-31)
            </Label>
            <Input
              id="dueDay"
              type="number"
              min="1"
              max="31"
              value={planForm.due_day}
              onChange={(e) => onPlanFormChange('due_day', e.target.value)}
              className="mt-2 h-12 border-2 dark:bg-stone-700 dark:border-stone-600 dark:text-white dark:placeholder-stone-400"
            />
          </div>
          <div>
            <Label htmlFor="startDate" className="text-stone-700 dark:text-stone-300 font-semibold">
              Start Date
            </Label>
            <Input
              id="startDate"
              type="date"
              value={planForm.start_date}
              onChange={(e) => onPlanFormChange('start_date', e.target.value)}
              className="mt-2 h-12 border-2 dark:bg-stone-700 dark:border-stone-600 dark:text-white dark:placeholder-stone-400"
            />
          </div>
          <div className="flex gap-3 pt-4">
            <Button type="submit" disabled={isSubmittingPlan} className="flex-1 bg-[#B58A3A] hover:bg-amber-700 text-white h-12 font-semibold">
              {isSubmittingPlan ? 'Creating...' : 'Create Plan'}
            </Button>
            <Button
              type="button"
              onClick={onCloseAddPlan}
              className="flex-1 bg-stone-500 dark:bg-stone-600 hover:bg-stone-600 dark:hover:bg-stone-500 text-white h-12 font-semibold"
            >
              Cancel
            </Button>
          </div>
        </form>
      </ModalWrapper>

      {/* Record Payment Modal */}
      <ModalWrapper
        isOpen={showRecordPayment}
        onClose={onClosePaymentModals}
        title="Record Payment"
      >
        <form onSubmit={onRecordPayment} className="space-y-5">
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
                onChange={(e) => onPaymentFormChange('amount', e.target.value)}
                className="pl-10 h-12 border-2 dark:bg-stone-700 dark:border-stone-600 dark:text-white dark:placeholder-stone-400"
                required
              />
            </div>
          </div>
          <div>
            <Label htmlFor="paymentDate" className="text-stone-700 dark:text-stone-300 font-semibold">
              Payment Date *
            </Label>
            <Input
              id="paymentDate"
              type="date"
              value={paymentForm?.payment_date || ''}
              onChange={(e) => onPaymentFormChange('payment_date', e.target.value)}
              className="mt-2 h-12 border-2 dark:bg-stone-700 dark:border-stone-600 dark:text-white dark:placeholder-stone-400"
              required
            />
          </div>
          <div>
            <Label htmlFor="paymentMethod" className="text-stone-700 dark:text-stone-300 font-semibold">
              Payment Method
            </Label>
            <select
              id="paymentMethod"
              value={paymentForm?.payment_method || 'cash'}
              onChange={(e) => onPaymentFormChange('payment_method', e.target.value)}
              className="w-full px-4 py-3 border-2 border-stone-300 rounded-md mt-2 h-12 dark:bg-stone-700 dark:border-stone-600 dark:text-stone-100"
            >
              <option value="cash">Cash</option>
              <option value="card">Card</option>
              <option value="upi">UPI</option>
              <option value="bank_transfer">Bank Transfer</option>
              <option value="cheque">Cheque</option>
            </select>
          </div>
          <div>
            <Label htmlFor="paymentNotes" className="text-stone-700 dark:text-stone-300 font-semibold">
              Notes
            </Label>
            <Input
              id="paymentNotes"
              value={paymentForm?.notes || ''}
              onChange={(e) => onPaymentFormChange('notes', e.target.value)}
              className="mt-2 h-12 border-2 dark:bg-stone-700 dark:border-stone-600 dark:text-white dark:placeholder-stone-400"
            />
          </div>
          <div className="flex gap-3 pt-4">
            <Button type="submit" className="flex-1 bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white h-12 font-semibold">
              Record Payment
            </Button>
            <Button
              type="button"
              onClick={onClosePaymentModals}
              className="flex-1 bg-stone-500 dark:bg-stone-600 hover:bg-stone-600 dark:hover:bg-stone-500 text-white h-12 font-semibold"
            >
              Cancel
            </Button>
          </div>
        </form>
      </ModalWrapper>

      {/* Edit Payment Modal */}
      <ModalWrapper
        isOpen={showEditPayment && editingPayment}
        onClose={onClosePaymentModals}
        title="Edit Payment"
      >
        <form onSubmit={onUpdatePayment} className="space-y-5">
          <div>
            <Label htmlFor="editPaymentAmount" className="text-stone-700 dark:text-stone-300 font-semibold">
              Payment Amount *
            </Label>
            <div className="relative mt-2">
              <DollarSign className="absolute left-3 top-1/2 transform -translate-y-1/2 text-stone-500 dark:text-stone-400 h-5 w-5" />
              <Input
                id="editPaymentAmount"
                type="number"
                step="0.01"
                value={editPaymentForm?.amount || ''}
                onChange={(e) => onEditPaymentFormChange('amount', e.target.value)}
                className="pl-10 h-12 border-2 dark:bg-stone-700 dark:border-stone-600 dark:text-white dark:placeholder-stone-400"
                required
              />
            </div>
          </div>
          <div>
            <Label htmlFor="editPaymentDate" className="text-stone-700 dark:text-stone-300 font-semibold">
              Payment Date *
            </Label>
            <Input
              id="editPaymentDate"
              type="date"
              value={editPaymentForm?.payment_date || ''}
              onChange={(e) => onEditPaymentFormChange('payment_date', e.target.value)}
              className="mt-2 h-12 border-2 dark:bg-stone-700 dark:border-stone-600 dark:text-white dark:placeholder-stone-400"
              required
            />
          </div>
          <div>
            <Label htmlFor="editPaymentMethod" className="text-stone-700 dark:text-stone-300 font-semibold">
              Payment Method
            </Label>
            <select
              id="editPaymentMethod"
              value={editPaymentForm?.payment_method || 'cash'}
              onChange={(e) => onEditPaymentFormChange('payment_method', e.target.value)}
              className="w-full px-4 py-3 border-2 border-stone-300 rounded-md mt-2 h-12 dark:bg-stone-700 dark:border-stone-600 dark:text-stone-100"
            >
              <option value="cash">Cash</option>
              <option value="card">Card</option>
              <option value="upi">UPI</option>
              <option value="bank_transfer">Bank Transfer</option>
              <option value="cheque">Cheque</option>
            </select>
          </div>
          <div>
            <Label htmlFor="editPaymentNotes" className="text-stone-700 dark:text-stone-300 font-semibold">
              Notes
            </Label>
            <Input
              id="editPaymentNotes"
              value={editPaymentForm?.notes || ''}
              onChange={(e) => onEditPaymentFormChange('notes', e.target.value)}
              className="mt-2 h-12 border-2 dark:bg-stone-700 dark:border-stone-600 dark:text-white dark:placeholder-stone-400"
            />
          </div>
          <div className="flex gap-3 pt-4">
            <Button type="submit" className="flex-1 bg-[#B58A3A] hover:bg-amber-700 text-white h-12 font-semibold">
              Update Payment
            </Button>
            <Button
              type="button"
              onClick={onClosePaymentModals}
              className="flex-1 bg-stone-500 dark:bg-stone-600 hover:bg-stone-600 dark:hover:bg-stone-500 text-white h-12 font-semibold"
            >
              Cancel
            </Button>
          </div>
        </form>
      </ModalWrapper>

      {/* Add Debit Modal */}
      <ModalWrapper
        isOpen={showAddDebit}
        onClose={onCloseDebitModals}
        title="Add Pending Bill"
      >
        <p className="text-sm text-stone-600 dark:text-stone-400 mb-5">
          Track customers who owe you money
        </p>
        <form onSubmit={onAddDebit} className="space-y-5">
          <div>
            <Label htmlFor="totalAmount" className="text-stone-700 dark:text-stone-300 font-semibold">
              Total Bill Amount *
            </Label>
            <div className="relative mt-2">
              <DollarSign className="absolute left-3 top-1/2 transform -translate-y-1/2 text-stone-500 dark:text-stone-400 h-5 w-5" />
              <Input
                id="totalAmount"
                type="number"
                step="0.01"
                value={debitForm?.total_amount || ''}
                onChange={(e) => onDebitFormChange('total_amount', e.target.value)}
                placeholder="200000"
                className="pl-10 h-12 border-2 dark:bg-stone-700 dark:border-stone-600 dark:text-white dark:placeholder-stone-400"
                required
              />
            </div>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">Example: ₹2,00,000</p>
          </div>

          <div>
            <Label htmlFor="owedAmount" className="text-stone-700 dark:text-stone-300 font-semibold">
              How Much They Still Owe *
            </Label>
            <div className="relative mt-2">
              <DollarSign className="absolute left-3 top-1/2 transform -translate-y-1/2 text-stone-500 dark:text-stone-400 h-5 w-5" />
              <Input
                id="owedAmount"
                type="number"
                step="0.01"
                value={debitForm?.owed_amount || ''}
                onChange={(e) => onDebitFormChange('owed_amount', e.target.value)}
                placeholder="10000"
                className="pl-10 h-12 border-2 dark:bg-stone-700 dark:border-stone-600 dark:text-white dark:placeholder-stone-400"
                required
              />
            </div>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">Example: ₹10,000</p>
          </div>

          {/* Auto-calculated display */}
          {debitForm?.total_amount && debitForm?.owed_amount && (
            <div className="bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)] border border-[hsl(var(--success)/0.3)] dark:border-[hsl(var(--success)/0.3)] rounded-lg p-4">
              <p className="text-sm text-[hsl(var(--success))] font-semibold">
                <strong>Already Paid:</strong> ₹{(parseFloat(debitForm.total_amount) - parseFloat(debitForm.owed_amount)).toLocaleString('en-IN')}
              </p>
            </div>
          )}

          <div>
            <Label htmlFor="dueDate" className="text-stone-700 dark:text-stone-300 font-semibold">
              When Will They Pay? *
            </Label>
            <Input
              id="dueDate"
              type="date"
              value={debitForm?.due_date || ''}
              onChange={(e) => onDebitFormChange('due_date', e.target.value)}
              className="mt-2 h-12 border-2 dark:bg-stone-700 dark:border-stone-600 dark:text-white dark:placeholder-stone-400"
              required
            />
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">Set reminder to call customer</p>
          </div>

          <div>
            <Label htmlFor="description" className="text-stone-700 dark:text-stone-300 font-semibold">
              Bill Details (Optional)
            </Label>
            <textarea
              id="description"
              value={debitForm?.description || ''}
              onChange={(e) => onDebitFormChange('description', e.target.value)}
              placeholder="Gold necklace, earrings..."
              rows="3"
              className="w-full px-4 py-3 border-2 border-stone-300 rounded-md mt-2 dark:bg-stone-700 dark:border-stone-600 dark:text-stone-100"
            />
          </div>

          <div className="flex gap-3 pt-4">
            <Button type="submit" className="flex-1 bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] h-12 font-semibold">
              Save
            </Button>
            <Button
              type="button"
              onClick={onCloseDebitModals}
              className="flex-1 bg-stone-500 dark:bg-stone-600 hover:bg-stone-600 dark:hover:bg-stone-500 text-white h-12 font-semibold"
            >
              Cancel
            </Button>
          </div>
        </form>
      </ModalWrapper>

      {/* Debit Payment Modal */}
      <ModalWrapper
        isOpen={showDebitPayment && !!selectedDebit}
        onClose={(e) => {
          if (e) {
            e.preventDefault();
            e.stopPropagation();
          }
          onCloseDebitModals();
        }}
        title="Record Debit Payment"
      >
        {selectedDebit && (
          <>
            <div className="mb-5 p-4 bg-[#F1ECE3] dark:bg-muted rounded-lg border border-border">
              <p className="text-sm font-medium text-stone-900 dark:text-stone-100">{selectedDebit.description || 'Pending Bill'}</p>
              <p className="text-sm text-stone-600 dark:text-stone-400 mt-1">
                Remaining: ₹{((selectedDebit.debit_amount || 0) - (selectedDebit.paid_amount || 0)).toLocaleString('en-IN')}
              </p>
            </div>
            <form onSubmit={onDebitPayment} className="space-y-5">
              <div>
                <Label htmlFor="debitPaymentAmount" className="text-stone-700 dark:text-stone-300 font-semibold">
                  Payment Amount *
                </Label>
                <div className="relative mt-2">
                  <DollarSign className="absolute left-3 top-1/2 transform -translate-y-1/2 text-stone-500 dark:text-stone-400 h-5 w-5" />
                  <Input
                    id="debitPaymentAmount"
                    type="number"
                    step="0.01"
                    max={(selectedDebit?.debit_amount || 0) - (selectedDebit?.paid_amount || 0)}
                    value={debitPaymentForm?.payment_amount || ''}
                    onChange={(e) => onDebitPaymentFormChange('payment_amount', e.target.value)}
                    className="pl-10 h-12 border-2 dark:bg-stone-700 dark:border-stone-600 dark:text-white dark:placeholder-stone-400"
                    required
                  />
                </div>
              </div>
              <div>
                <Label htmlFor="debitPaymentDate" className="text-stone-700 dark:text-stone-300 font-semibold">
                  Payment Date *
                </Label>
                <Input
                  id="debitPaymentDate"
                  type="date"
                  value={debitPaymentForm?.payment_date || ''}
                  onChange={(e) => onDebitPaymentFormChange('payment_date', e.target.value)}
                  className="mt-2 h-12 border-2 dark:bg-stone-700 dark:border-stone-600 dark:text-white dark:placeholder-stone-400"
                  required
                />
              </div>
              <div>
                <Label htmlFor="debitPaymentMethod" className="text-stone-700 dark:text-stone-300 font-semibold">
                  Payment Method
                </Label>
                <select
                  id="debitPaymentMethod"
                  value={debitPaymentForm?.payment_method || 'cash'}
                  onChange={(e) => onDebitPaymentFormChange('payment_method', e.target.value)}
                  className="w-full px-4 py-3 border-2 border-stone-300 rounded-md mt-2 h-12 dark:bg-stone-700 dark:border-stone-600 dark:text-stone-100"
                >
                  <option value="cash">Cash</option>
                  <option value="card">Card</option>
                  <option value="upi">UPI</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="cheque">Cheque</option>
                </select>
              </div>
              <div>
                <Label htmlFor="debitPaymentNotes" className="text-stone-700 dark:text-stone-300 font-semibold">
                  Notes
                </Label>
                <Input
                  id="debitPaymentNotes"
                  value={debitPaymentForm?.notes || ''}
                  onChange={(e) => onDebitPaymentFormChange('notes', e.target.value)}
                  className="mt-2 h-12 border-2 dark:bg-stone-700 dark:border-stone-600 dark:text-white dark:placeholder-stone-400"
                />
              </div>
              <div className="flex gap-3 pt-4">
                <Button type="submit" className="flex-1 bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white h-12 font-semibold">
                  Record Payment
                </Button>
                <Button
                  type="button"
                  onClick={onCloseDebitModals}
                  className="flex-1 bg-stone-500 dark:bg-stone-600 hover:bg-stone-600 dark:hover:bg-stone-500 text-white h-12 font-semibold"
                >
                  Cancel
                </Button>
              </div>
            </form>
          </>
        )}
      </ModalWrapper>

      {/* Voucher Modal */}
      <ModalWrapper
        isOpen={showVoucherModal && generatedVoucher && voucherData}
        onClose={onCloseVoucherModal}
        title="Payment Voucher Generated! 🎉"
        maxWidth="max-w-2xl"
      >
        <div className="space-y-6">
          <div className="bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] p-4 rounded-xl border-2 border-[#D9C9A8] dark:border-amber-700">
            <img
              src={generatedVoucher}
              alt="Payment Voucher"
              className="w-full rounded-lg shadow-lg"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {selectedCustomer?.contact && (
              <Button
                onClick={onShareVoucherWhatsApp}
                className="bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white font-medium h-12"
              >
                <Share2 className="h-5 w-5 mr-2" />
                Share on WhatsApp
              </Button>
            )}

            <Button
              onClick={() => {
                if (navigator.clipboard && navigator.clipboard.write) {
                  fetch(generatedVoucher)
                    .then(res => res.blob())
                    .then(blob => {
                      const item = new ClipboardItem({ 'image/png': blob });
                      navigator.clipboard.write([item]);
                      toast.success('Voucher copied to clipboard!');
                    })
                    .catch(() => {
                      const link = document.createElement('a');
                      link.download = `${selectedCustomer.name}_receipt_${voucherData.receiptNo}.png`;
                      link.href = generatedVoucher;
                      link.click();
                      toast.success('Copy not supported. Image downloaded instead!');
                    });
                } else {
                  const link = document.createElement('a');
                  link.download = `${selectedCustomer.name}_receipt_${voucherData.receiptNo}.png`;
                  link.href = generatedVoucher;
                  link.click();
                  toast.success('Copy not supported. Image downloaded instead!');
                }
              }}
              className="bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] font-medium h-12"
            >
              <Copy className="h-5 w-5 mr-2" />
              Copy & Paste
            </Button>

            <Button
              onClick={() => {
                const link = document.createElement('a');
                link.download = `${selectedCustomer.name}_receipt_${voucherData.receiptNo}.png`;
                link.href = generatedVoucher;
                link.click();
                toast.success('Voucher downloaded!');
              }}
              className="bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] font-medium h-12"
            >
              <Download className="h-5 w-5 mr-2" />
              Download
            </Button>
          </div>

          {!selectedCustomer?.contact && (
            <p className="text-destructive text-sm text-center bg-[hsl(var(--destructive)/0.08)] dark:bg-[hsl(var(--destructive)/0.1)] p-3 rounded-lg">
              ⚠️ Add customer contact number to enable WhatsApp sharing
            </p>
          )}
        </div>
      </ModalWrapper>

      {/* Follow-up Date Modal */}
      <ModalWrapper
        isOpen={showFollowUpModal && followUpTarget}
        onClose={onCloseFollowUpModal}
        title="Set Follow-up Reminder"
      >
        <p className="text-sm text-stone-600 dark:text-stone-400 mb-5">
          Customer postponed payment? Set a follow-up date to call them again.
        </p>

        {followUpTarget?.type === 'debit' && (
          <div className="mb-5 p-4 bg-[#F1ECE3] dark:bg-muted rounded-lg border border-border">
            <p className="text-sm font-medium text-stone-900 dark:text-stone-100">
              {followUpTarget.data.description || 'Pending Bill'}
            </p>
            <p className="text-sm text-stone-600 dark:text-stone-400 mt-1">
              Remaining: ₹{((followUpTarget.data.debit_amount || 0) - (followUpTarget.data.paid_amount || 0)).toLocaleString('en-IN')}
            </p>
            {followUpTarget.data.due_date && (
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                Original due: {formatDate(followUpTarget.data.due_date)}
              </p>
            )}
          </div>
        )}

        {followUpTarget?.type === 'plan' && (
          <div className="mb-5 p-4 bg-[#E9D9B4]/40 dark:bg-amber-900/20 rounded-lg border border-[#D9C9A8] dark:border-amber-700">
            <p className="text-sm font-medium text-stone-900 dark:text-stone-100">
              Installment Plan - ₹{followUpTarget.data.installment_amount?.toLocaleString('en-IN')} / {followUpTarget.data.frequency}
            </p>
            <p className="text-sm text-stone-600 dark:text-stone-400 mt-1">
              Remaining: ₹{followUpTarget.data.remaining_amount?.toLocaleString('en-IN')}
            </p>
            {followUpTarget.data.next_due_date && (
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                Original due: {formatDate(followUpTarget.data.next_due_date)}
              </p>
            )}
          </div>
        )}

        <div className="space-y-5">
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
                onChange={(e) => onFollowUpDateChange(e.target.value)}
                min={new Date().toISOString().split('T')[0]}
                className="pl-10 h-12 border-2 dark:bg-stone-700 dark:border-stone-600 dark:text-white dark:placeholder-stone-400"
                required
              />
            </div>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
              Example: Customer said "I'll pay on 5th" - select that date
            </p>
          </div>

          <div className="bg-[#F1ECE3] dark:bg-muted p-4 rounded-lg border border-border">
            <p className="text-sm text-[#5C4A3F] dark:text-[#A08D7B]">
              <strong>⏰ Reminder:</strong> You'll get a notification on this date between 11am-8pm IST to call the customer.
            </p>
          </div>

          <div className="flex gap-3 pt-4">
            <Button
              onClick={onSaveFollowUp}
              className="flex-1 bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] h-12 font-semibold"
            >
              Set Reminder
            </Button>
            <Button
              type="button"
              onClick={onCloseFollowUpModal}
              className="flex-1 bg-stone-500 dark:bg-stone-600 hover:bg-stone-600 dark:hover:bg-stone-500 text-white h-12 font-semibold"
            >
              Cancel
            </Button>
          </div>
        </div>
      </ModalWrapper>

      <style jsx>{`
        /* Namespaced: bare fadeIn/slideUp were overridden by index.css and
           BottomNavigation.css, which define the same names differently. */
        @keyframes pm-fade-in {
          from {
            opacity: 0;
          }
          to {
            opacity: 1;
          }
        }

        @keyframes pm-slide-up {
          from {
            transform: translateY(20px);
            opacity: 0;
          }
          to {
            transform: translateY(0);
            opacity: 1;
          }
        }

        .animate-fadeIn {
          animation: pm-fade-in 0.2s ease-out;
        }

        .animate-slideUp {
          animation: pm-slide-up 0.3s ease-out;
        }
      `}</style>
    </>
  );
};

export default PaymentModals;
