import { create } from 'zustand';
import { devtools } from 'zustand/middleware';
import { toast } from 'react-toastify';

const useVoucherStore = create(
  devtools(
    (set, get) => ({
      // State
      currentVoucher: null,
      isGenerating: false,
      error: null,

      // Actions
      generateVoucher: async (payment, plan) => {
        set({ isGenerating: true, error: null });

        try {
          const voucher = {
            payment,
            plan,
            receiptNumber: payment.id || `RCP-${Date.now()}`,
            generatedAt: new Date().toISOString(),
            customerName: plan.customer_name,
            amount: payment.amount,
            paymentMethod: payment.payment_method || 'cash',
            paymentDate: payment.payment_date,
            remainingBalance: plan.remaining_amount,
            totalAmount: plan.total_amount,
            paidAmount: plan.paid_amount,
          };

          set({ currentVoucher: voucher, isGenerating: false });
          return voucher;
        } catch (error) {
          const errorMsg = error.message || 'Failed to generate voucher';
          set({ error: errorMsg, isGenerating: false });
          toast.error(`Error: ${errorMsg}`);
          throw error;
        }
      },

      clearVoucher: () => set({ currentVoucher: null }),

      // Utility
      reset: () =>
        set({
          currentVoucher: null,
          isGenerating: false,
          error: null,
        }),
    }),
    { name: 'VoucherStore' }
  )
);

export default useVoucherStore;
