import { create } from 'zustand';
import { devtools } from 'zustand/middleware';
import { get, post, put, del } from '../../../utils/api';
import { toast } from 'sonner';

const useCustomerStore = create(
  devtools(
    (set, get) => ({
      // State
      customers: [],
      selectedCustomer: null,
      searchQuery: '',
      currentPage: 1,
      totalPages: 1,
      totalItems: 0,
      pageSize: 50,
      isLoading: false,
      error: null,

      // Actions
      setSearchQuery: (query) => set({ searchQuery: query, currentPage: 1 }),

      setCurrentPage: (page) => set({ currentPage: page }),

      selectCustomer: (customer) => set({ selectedCustomer: customer }),

      clearSelectedCustomer: () => set({ selectedCustomer: null }),

      fetchCustomers: async (page = null, search = null) => {
        const currentPage = page ?? get().currentPage;
        const searchQuery = search ?? get().searchQuery;
        const pageSize = get().pageSize;

        set({ isLoading: true, error: null });

        try {
          const params = new URLSearchParams({
            page: currentPage,
            page_size: pageSize,
            ...(searchQuery && { search: searchQuery }),
          });

          const response = await get(`/customers?${params}`);

          // Backend returns "customers" key for paginated response
          const customers = response.data.customers || response.data.items || response.data || [];

          set({
            customers: customers,
            totalPages: response.data.total_pages || 1,
            totalItems: response.data.total || 0,
            currentPage: response.data.page || currentPage,
            isLoading: false,
          });

          return response.data;
        } catch (error) {
          const errorMsg = error.response?.data?.detail || error.message || 'Failed to fetch customers';
          set({ error: errorMsg, isLoading: false });
          toast.error(`Error: ${errorMsg}`);
          throw error;
        }
      },

      addCustomer: async (customerData) => {
        set({ isLoading: true, error: null });

        try {
          const response = await post('/customers', customerData);

          toast.success('Customer added successfully!');

          // Refresh customer list
          await get().fetchCustomers();

          set({ isLoading: false });
          return response.data;
        } catch (error) {
          const errorMsg = error.response?.data?.detail || error.message || 'Failed to add customer';
          set({ error: errorMsg, isLoading: false });
          toast.error(`Error: ${errorMsg}`);
          throw error;
        }
      },

      updateCustomer: async (customerId, customerData) => {
        set({ isLoading: true, error: null });

        try {
          const response = await put(`/customers/${customerId}`, customerData);

          toast.success('Customer updated successfully!');

          // Update in list if exists
          set((state) => ({
            customers: state.customers.map((c) =>
              c.id === customerId ? response.data : c
            ),
            selectedCustomer:
              state.selectedCustomer?.id === customerId
                ? response.data
                : state.selectedCustomer,
            isLoading: false,
          }));

          return response.data;
        } catch (error) {
          const errorMsg = error.response?.data?.detail || error.message || 'Failed to update customer';
          set({ error: errorMsg, isLoading: false });
          toast.error(`Error: ${errorMsg}`);
          throw error;
        }
      },

      deleteCustomer: async (customerId) => {
        set({ isLoading: true, error: null });

        try {
          await del(`/customers/${customerId}`);

          toast.success('Customer deleted successfully!');

          // Remove from list and clear selection if deleted
          set((state) => ({
            customers: state.customers.filter((c) => c.id !== customerId),
            selectedCustomer:
              state.selectedCustomer?.id === customerId
                ? null
                : state.selectedCustomer,
            isLoading: false,
          }));

          // Refresh list to update pagination
          await get().fetchCustomers();
        } catch (error) {
          const errorMsg = error.response?.data?.detail || error.message || 'Failed to delete customer';
          set({ error: errorMsg, isLoading: false });
          toast.error(`Error: ${errorMsg}`);
          throw error;
        }
      },

      // Utility
      reset: () =>
        set({
          customers: [],
          selectedCustomer: null,
          searchQuery: '',
          currentPage: 1,
          totalPages: 1,
          totalItems: 0,
          isLoading: false,
          error: null,
        }),
    }),
    { name: 'CustomerStore' }
  )
);

export default useCustomerStore;
