import { create } from 'zustand';
import { devtools } from 'zustand/middleware';
import { get as apiGet, post as apiPost, put as apiPut, del as apiDel } from '../../../utils/api';
import { toast } from 'sonner';

const useInstallmentStore = create(
  devtools(
    (set, get) => ({
      // State
      plans: [],
      selectedPlan: null,
      schedules: [],
      payments: [],
      viewMode: 'grid', // 'grid' | 'calendar'
      isLoading: false,
      error: null,

      // Actions
      setViewMode: (mode) => set({ viewMode: mode }),

      selectPlan: (plan) => set({ selectedPlan: plan }),

      clearSelectedPlan: () => set({ selectedPlan: null, schedules: [], payments: [] }),

      fetchPlans: async (customerId) => {
        if (!customerId) {
          set({ plans: [], isLoading: false });
          return;
        }

        set({ isLoading: true, error: null });

        try {
          const response = await apiGet(`/customers/${customerId}/installment-plans`);

          set({
            plans: response.data || [],
            isLoading: false,
          });

          return response.data;
        } catch (error) {
          const errorMsg = error.response?.data?.detail || error.message || 'Failed to fetch installment plans';
          set({ error: errorMsg, isLoading: false });
          toast.error(`Error: ${errorMsg}`);
          throw error;
        }
      },

      createPlan: async (planData) => {
        set({ isLoading: true, error: null });

        try {
          const response = await apiPost('/installment-plans', planData);

          toast.success('Installment plan created successfully!');

          // Refresh plans for this customer
          if (planData.customer_id) {
            await get().fetchPlans(planData.customer_id);
          }

          set({ isLoading: false });
          return response.data;
        } catch (error) {
          const errorMsg = error.response?.data?.detail || error.message || 'Failed to create installment plan';
          set({ error: errorMsg, isLoading: false });
          toast.error(`Error: ${errorMsg}`);
          throw error;
        }
      },

      updatePlan: async (planId, planData) => {
        set({ isLoading: true, error: null });

        try {
          const response = await apiPut(`/installment-plans/${planId}`, planData);

          toast.success('Installment plan updated successfully!');

          // Update in list
          set((state) => ({
            plans: state.plans.map((p) =>
              p.id === planId ? response.data : p
            ),
            selectedPlan:
              state.selectedPlan?.id === planId
                ? response.data
                : state.selectedPlan,
            isLoading: false,
          }));

          return response.data;
        } catch (error) {
          const errorMsg = error.response?.data?.detail || error.message || 'Failed to update installment plan';
          set({ error: errorMsg, isLoading: false });
          toast.error(`Error: ${errorMsg}`);
          throw error;
        }
      },

      deletePlan: async (planId, customerId) => {
        set({ isLoading: true, error: null });

        try {
          await apiDel(`/installment-plans/${planId}`);

          toast.success('Installment plan deleted successfully!');

          // Remove from list
          set((state) => ({
            plans: state.plans.filter((p) => p.id !== planId),
            selectedPlan:
              state.selectedPlan?.id === planId ? null : state.selectedPlan,
            isLoading: false,
          }));

          // Refresh if customer provided
          if (customerId) {
            await get().fetchPlans(customerId);
          }
        } catch (error) {
          const errorMsg = error.response?.data?.detail || error.message || 'Failed to delete installment plan';
          set({ error: errorMsg, isLoading: false });
          toast.error(`Error: ${errorMsg}`);
          throw error;
        }
      },

      fetchPlanDetails: async (planId) => {
        set({ isLoading: true, error: null });

        try {
          // Fetch plan, schedule, and payments in parallel
          const [planResponse, scheduleResponse, paymentsResponse] = await Promise.all([
            apiGet(`/installment-plans/${planId}`),
            apiGet(`/installment-plans/${planId}/schedule`),
            apiGet(`/installment-plans/${planId}/payments`),
          ]);

          set({
            selectedPlan: planResponse.data,
            schedules: scheduleResponse.data || [],
            payments: paymentsResponse.data || [],
            isLoading: false,
          });

          return {
            plan: planResponse.data,
            schedules: scheduleResponse.data,
            payments: paymentsResponse.data,
          };
        } catch (error) {
          const errorMsg = error.response?.data?.detail || error.message || 'Failed to fetch plan details';
          set({ error: errorMsg, isLoading: false });
          toast.error(`Error: ${errorMsg}`);
          throw error;
        }
      },

      recordPayment: async (paymentData) => {
        set({ isLoading: true, error: null });

        try {
          const response = await apiPost('/installment-payments', paymentData);

          toast.success('Payment recorded successfully!');

          // Fetch fresh plan data to ensure correct balance
          const freshPlanResponse = await apiGet(`/installment-plans/${paymentData.plan_id}`);

          // Update plan in list
          set((state) => ({
            plans: state.plans.map((p) =>
              p.id === paymentData.plan_id ? freshPlanResponse.data : p
            ),
            selectedPlan:
              state.selectedPlan?.id === paymentData.plan_id
                ? freshPlanResponse.data
                : state.selectedPlan,
            isLoading: false,
          }));

          // Refresh payments list if plan is selected
          if (get().selectedPlan?.id === paymentData.plan_id) {
            const paymentsResponse = await apiGet(`/installment-plans/${paymentData.plan_id}/payments`);
            set({ payments: paymentsResponse.data || [] });
          }

          return { payment: response.data, freshPlan: freshPlanResponse.data };
        } catch (error) {
          const errorMsg = error.response?.data?.detail || error.message || 'Failed to record payment';
          set({ error: errorMsg, isLoading: false });
          toast.error(`Error: ${errorMsg}`);
          throw error;
        }
      },

      updatePayment: async (paymentId, paymentData) => {
        set({ isLoading: true, error: null });

        try {
          const response = await apiPut(`/installment-payments/${paymentId}`, paymentData);

          toast.success('Payment updated successfully!');

          // Refresh details if plan selected
          if (get().selectedPlan) {
            await get().fetchPlanDetails(get().selectedPlan.id);
          }

          set({ isLoading: false });
          return response.data;
        } catch (error) {
          const errorMsg = error.response?.data?.detail || error.message || 'Failed to update payment';
          set({ error: errorMsg, isLoading: false });
          toast.error(`Error: ${errorMsg}`);
          throw error;
        }
      },

      deletePayment: async (paymentId) => {
        set({ isLoading: true, error: null });

        try {
          await apiDel(`/installment-payments/${paymentId}`);

          toast.success('Payment deleted successfully!');

          // Refresh details if plan selected
          if (get().selectedPlan) {
            await get().fetchPlanDetails(get().selectedPlan.id);
          }

          set({ isLoading: false });
        } catch (error) {
          const errorMsg = error.response?.data?.detail || error.message || 'Failed to delete payment';
          set({ error: errorMsg, isLoading: false });
          // toast handled in component or here? Component handles it too but let's keep it consistent
          toast.error(`Error: ${errorMsg}`);
          throw error;
        }
      },

      deleteSchedule: async (scheduleId) => {
        set({ isLoading: true, error: null });

        try {
          await apiDel(`/installment-schedules/${scheduleId}`);

          toast.success('Schedule deleted successfully!');

          // Refresh details if plan selected
          if (get().selectedPlan) {
            await get().fetchPlanDetails(get().selectedPlan.id);
          }

          set({ isLoading: false });
        } catch (error) {
          const errorMsg = error.response?.data?.detail || error.message || 'Failed to delete schedule';
          set({ error: errorMsg, isLoading: false });
          toast.error(`Error: ${errorMsg}`);
          throw error;
        }
      },

      updateReminder: async (planId, followUpDate) => {
        set({ isLoading: true, error: null });

        try {
          const response = await apiPut(`/installment-plans/${planId}`, {
            follow_up_date: followUpDate,
          });

          toast.success('Reminder set successfully!');

          // Update in list
          set((state) => ({
            plans: state.plans.map((p) =>
              p.id === planId ? response.data : p
            ),
            selectedPlan:
              state.selectedPlan?.id === planId
                ? response.data
                : state.selectedPlan,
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
          plans: [],
          selectedPlan: null,
          schedules: [],
          payments: [],
          viewMode: 'grid',
          isLoading: false,
          error: null,
        }),
    }),
    { name: 'InstallmentStore' }
  )
);

export default useInstallmentStore;
