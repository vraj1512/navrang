import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { get, post, put, del } from '../utils/api';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Input } from '../components/ui/input';
import {
  Users, Plus, Search, Phone, Edit, Trash2, ArrowLeft,
  ChevronLeft, ChevronRight, UserPlus
} from 'lucide-react';

const CustomersPage = () => {
  const navigate = useNavigate();
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [showAddModal, setShowAddModal] = useState(false);
  const [editCustomer, setEditCustomer] = useState(null);
  const [formData, setFormData] = useState({ name: '', contact: '', address: '' });

  const fetchCustomers = async () => {
    try {
      setLoading(true);
      const response = await get(`/customers?page=${page}&page_size=20&search=${search}`);
      setCustomers(response.data.customers || []);
      setTotalPages(response.data.total_pages || 1);
    } catch (error) {
      toast.error('Failed to fetch customers');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCustomers();
  }, [page, search]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      if (editCustomer) {
        await put(`/customers/${editCustomer.id}`, formData);
        toast.success('Customer updated');
      } else {
        await post('/customers', formData);
        toast.success('Customer created');
      }
      setShowAddModal(false);
      setEditCustomer(null);
      setFormData({ name: '', contact: '', address: '' });
      fetchCustomers();
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Operation failed');
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Are you sure you want to delete this customer?')) return;
    try {
      await del(`/customers/${id}`);
      toast.success('Customer deleted');
      fetchCustomers();
    } catch (error) {
      toast.error('Failed to delete customer');
    }
  };

  const openEdit = (customer) => {
    setEditCustomer(customer);
    setFormData({ name: customer.name, contact: customer.contact, address: customer.address || '' });
    setShowAddModal(true);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-blue-50 dark:from-gray-900 dark:to-gray-900 p-4 md:p-6">
      <div className="max-w-6xl mx-auto">
        <div className="flex items-center gap-4 mb-6">
          <Button variant="ghost" onClick={() => navigate('/')}>
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div>
            <h1 className="text-2xl md:text-3xl font-bold text-slate-800 dark:text-white flex items-center gap-3">
              <Users className="h-8 w-8 text-purple-600" />
              Customer Management
            </h1>
            <p className="text-slate-600 dark:text-gray-400">Manage your customer database</p>
          </div>
        </div>

        <Card className="p-4 mb-6">
          <div className="flex flex-col md:flex-row gap-4 items-center justify-between">
            <div className="relative w-full md:w-96">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-slate-400" />
              <Input
                placeholder="Search customers..."
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                className="pl-10"
              />
            </div>
            <Button onClick={() => { setEditCustomer(null); setFormData({ name: '', contact: '', address: '' }); setShowAddModal(true); }}>
              <UserPlus className="h-5 w-5 mr-2" />
              Add Customer
            </Button>
          </div>
        </Card>

        {loading ? (
          <div className="text-center py-12 dark:text-gray-400">Loading...</div>
        ) : (
          <>
            <div className="grid gap-4">
              {customers.map((customer) => (
                <Card key={customer.id} className="p-4 hover:shadow-lg transition-shadow">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="font-bold text-lg text-slate-800 dark:text-white">{customer.name}</h3>
                      <p className="text-slate-600 dark:text-gray-400 flex items-center gap-2">
                        <Phone className="h-4 w-4" />
                        {customer.contact}
                      </p>
                      {customer.address && (
                        <p className="text-sm text-slate-500 dark:text-gray-500">{customer.address}</p>
                      )}
                    </div>
                    <div className="flex gap-2">
                      <Button variant="outline" size="sm" onClick={() => openEdit(customer)}>
                        <Edit className="h-4 w-4" />
                      </Button>
                      <Button variant="destructive" size="sm" onClick={() => handleDelete(customer.id)}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </Card>
              ))}
            </div>

            {customers.length === 0 && (
              <div className="text-center py-12 text-slate-500 dark:text-gray-400">No customers found</div>
            )}

            <div className="flex justify-center items-center gap-4 mt-6">
              <Button variant="outline" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>
                <ChevronLeft className="h-5 w-5" />
              </Button>
              <span className="text-slate-600 dark:text-gray-400">Page {page} of {totalPages}</span>
              <Button variant="outline" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}>
                <ChevronRight className="h-5 w-5" />
              </Button>
            </div>
          </>
        )}
      </div>

      {showAddModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <Card className="w-full max-w-md p-6">
            <h2 className="text-xl font-bold mb-4 dark:text-white">{editCustomer ? 'Edit Customer' : 'Add Customer'}</h2>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1 dark:text-gray-300">Name *</label>
                <Input
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1 dark:text-gray-300">Phone *</label>
                <Input
                  value={formData.contact}
                  onChange={(e) => setFormData({ ...formData, contact: e.target.value })}
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1 dark:text-gray-300">Address</label>
                <Input
                  value={formData.address}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                />
              </div>
              <div className="flex gap-2">
                <Button type="submit" className="flex-1">{editCustomer ? 'Update' : 'Create'}</Button>
                <Button type="button" variant="outline" onClick={() => setShowAddModal(false)}>Cancel</Button>
              </div>
            </form>
          </Card>
        </div>
      )}
    </div>
  );
};

export default CustomersPage;
