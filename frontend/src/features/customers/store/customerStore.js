import { create } from 'zustand';
import { devtools } from 'zustand/middleware';
import { get as apiGet, post as apiPost, put as apiPut, del as apiDel } from '../../../utils/api';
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

          console.log('🔍 CustomerStore: Fetching customers with URL:', `/customers?${params}`);

          let response;
          try {
            response = await apiGet(`/customers?${params}`);
            console.log('🔍 CustomerStore: Raw response:', response);
            console.log('🔍 CustomerStore: Response.data:', response?.data);
          } catch (apiError) {
            console.error('❌ CustomerStore: apiGet threw error:', apiError);
            console.error('❌ CustomerStore: Error details:', {
              message: apiError.message,
              response: apiError.response,
              status: apiError.response?.status,
              data: apiError.response?.data
            });
            throw apiError;
          }

          // Null safety: Check response exists and has data
          if (!response || !response.data) {
            console.error('❌ CustomerStore: Response or response.data is null/undefined', { response });
            throw new Error('No response received from server');
          }

          // Extract customers with fallback chain (matches V1 logic)
          let customers = [];
          let totalPages = 1;
          let totalItems = 0;
          let responsePage = currentPage;

          // Priority 1: Check for "customers" key (current backend format)
          if (response.data.customers && Array.isArray(response.data.customers)) {
            customers = response.data.customers;
            totalPages = response.data.total_pages || 1;
            totalItems = response.data.total || customers.length;
            responsePage = response.data.page || currentPage;
          }
          // Priority 2: Check for "items" key (legacy format)
          else if (response.data.items && Array.isArray(response.data.items)) {
            customers = response.data.items;
            totalPages = response.data.total_pages || 1;
            totalItems = response.data.total || customers.length;
            responsePage = response.data.page || currentPage;
          }
          // Priority 3: Check if response.data is array directly (old non-paginated format)
          else if (Array.isArray(response.data)) {
            customers = response.data;
            totalItems = customers.length;
            totalPages = 1;
            responsePage = 1;
          }
          // Priority 4: Empty response (no customers found)
          else {
            customers = [];
            totalPages = 1;
            totalItems = 0;
            responsePage = currentPage;
          }

          set({
            customers: customers,
            totalPages: totalPages,
            totalItems: totalItems,
            currentPage: responsePage,
            isLoading: false,
            error: null,
          });

          return response.data;
        } catch (error) {
          const errorMsg = error.response?.data?.detail || error.message || 'Failed to fetch customers';
          set({
            error: errorMsg,
            isLoading: false,
            customers: [],
            totalPages: 1,
            totalItems: 0,
          });
          toast.error(`Error loading customers: ${errorMsg}`);
          throw error;
        }
      },

      addCustomer: async (customerData) => {
        set({ isLoading: true, error: null });

        try {
          const response = await apiPost('/customers', customerData);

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
          const response = await apiPut(`/customers/${customerId}`, customerData);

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
          await apiDel(`/customers/${customerId}`);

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
