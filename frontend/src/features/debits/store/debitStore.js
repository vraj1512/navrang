import { create } from 'zustand';
import { devtools } from 'zustand/middleware';
import { get as apiGet, post as apiPost, put as apiPut, del as apiDel } from '../../../utils/api';
import { createCustomerDebit, getCustomerDebits, recordDebitPayment, updateCustomerDebit, deleteCustomerDebit } from '../../../utils/api';
import { toast } from 'sonner';

const useDebitStore = create(
  devtools(
    (set, get) => ({
      // State
      debits: [],
      selectedDebit: null,
      isLoading: false,
      error: null,

      // Actions
      selectDebit: (debit) => set({ selectedDebit: debit }),

      clearSelectedDebit: () => set({ selectedDebit: null }),

      fetchDebits: async (customerId) => {
        if (!customerId) {
          set({ debits: [], isLoading: false });
          return;
        }

        set({ isLoading: true, error: null });

        try {
          const response = await getCustomerDebits({ customer_id: customerId });

          set({
            debits: response.data || [],
            isLoading: false,
          });

          return response.data;
        } catch (error) {
          const errorMsg = error.response?.data?.detail || error.message || 'Failed to fetch debits';
          set({ error: errorMsg, isLoading: false });
          toast.error(`Error: ${errorMsg}`);
          throw error;
        }
      },

      createDebit: async (debitData) => {
        set({ isLoading: true, error: null });

        try {
          const response = await createCustomerDebit(debitData);

          toast.success('Debit created successfully!');

          // Refresh debits for this customer
          if (debitData.customer_id) {
            await get().fetchDebits(debitData.customer_id);
          }

          set({ isLoading: false });
          return response.data;
        } catch (error) {
          const errorMsg = error.response?.data?.detail || error.message || 'Failed to create debit';
          set({ error: errorMsg, isLoading: false });
          toast.error(`Error: ${errorMsg}`);
          throw error;
        }
      },

      updateDebit: async (debitId, debitData) => {
        set({ isLoading: true, error: null });

        try {
          const response = await updateCustomerDebit(debitId, debitData);

          toast.success('Debit updated successfully!');

          // Update in list
          set((state) => ({
            debits: state.debits.map((d) =>
              d.id === debitId ? response.data : d
            ),
            selectedDebit:
              state.selectedDebit?.id === debitId
                ? response.data
                : state.selectedDebit,
            isLoading: false,
          }));

          return response.data;
        } catch (error) {
          const errorMsg = error.response?.data?.detail || error.message || 'Failed to update debit';
          set({ error: errorMsg, isLoading: false });
          toast.error(`Error: ${errorMsg}`);
          throw error;
        }
      },

      deleteDebit: async (debitId, customerId) => {
        set({ isLoading: true, error: null });

        try {
          await deleteCustomerDebit(debitId);

          toast.success('Debit deleted successfully!');

          // Remove from list
          set((state) => ({
            debits: state.debits.filter((d) => d.id !== debitId),
            selectedDebit:
              state.selectedDebit?.id === debitId ? null : state.selectedDebit,
            isLoading: false,
          }));

          // Refresh if customer provided
          if (customerId) {
            await get().fetchDebits(customerId);
          }
        } catch (error) {
          const errorMsg = error.response?.data?.detail || error.message || 'Failed to delete debit';
          set({ error: errorMsg, isLoading: false });
          toast.error(`Error: ${errorMsg}`);
          throw error;
        }
      },

      recordPayment: async (debitId, paymentData) => {
        set({ isLoading: true, error: null });

        try {
          const response = await recordDebitPayment(debitId, paymentData);

          toast.success('Payment recorded successfully!');

          // Fetch fresh debit data to ensure correct balance
          const freshDebitResponse = await apiGet(`/customer-debits/${debitId}`);

          // Update debit in list
          set((state) => ({
            debits: state.debits.map((d) =>
              d.id === debitId ? freshDebitResponse.data : d
            ),
            selectedDebit:
              state.selectedDebit?.id === debitId
                ? freshDebitResponse.data
                : state.selectedDebit,
            isLoading: false,
          }));

          return { payment: response.data, freshDebit: freshDebitResponse.data };
        } catch (error) {
          const errorMsg = error.response?.data?.detail || error.message || 'Failed to record payment';
          set({ error: errorMsg, isLoading: false });
          toast.error(`Error: ${errorMsg}`);
          throw error;
        }
      },

      updateReminder: async (debitId, followUpDate) => {
        set({ isLoading: true, error: null });

        try {
          const response = await updateCustomerDebit(debitId, {
            follow_up_date: followUpDate,
          });

          toast.success('Reminder set successfully!');

          // Update in list
          set((state) => ({
            debits: state.debits.map((d) =>
              d.id === debitId ? response.data : d
            ),
            selectedDebit:
              state.selectedDebit?.id === debitId
                ? response.data
                : state.selectedDebit,
            isLoading: false,
          }));

          return response.data;
        } catch (error) {
          const errorMsg = error.response?.data?.detail || error.message || 'Failed to set reminder';
          set({ error: errorMsg, isLoading: false });
          toast.error(`Error: ${errorMsg}`);
          throw error;
        }
      },

      // Utility
      reset: () =>
        set({
          debits: [],
          selectedDebit: null,
          isLoading: false,
          error: null,
        }),
    }),
    { name: 'DebitStore' }
  )
);

export default useDebitStore;
