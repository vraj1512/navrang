import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import {
  ArrowLeft, CreditCard, Plus, DollarSign, Calendar,
  CheckCircle2, AlertCircle, Search, IndianRupee
} from 'lucide-react';
import { toast } from 'sonner';

/**
 * 💳 Customer Debits Management
 *
 * Features:
 * - List all customer debts
 * - Create new debit entry
 * - Record payments
 * - Track outstanding balances
 */
const CustomerDebits = () => {
  const navigate = useNavigate();
  const [debits, setDebits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const [formData, setFormData] = useState({
    customer_id: '',
    customer_name: '',
    debit_amount: '',
    reason: '',
    due_date: '',
    notes: ''
  });

  useEffect(() => {
    fetchDebits();
  }, [statusFilter]);

  const fetchDebits = async () => {
    setLoading(true);
    try {
      let url = '/api/customer-debits?page_size=50';
      if (statusFilter !== 'all') {
        url += `&status=${statusFilter}`;
      }

      const response = await fetch(url, {
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        }
      });

      const data = await response.json();

      if (response.ok) {
        setDebits(data.items || []);
      } else {
        toast.error(data.detail || 'Failed to load debits');
      }
    } catch (error) {
      console.error('Fetch debits error:', error);
      toast.error('Failed to load debits');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateDebit = async (e) => {
    e.preventDefault();

    try {
      const response = await fetch('/api/customer-debits', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        },
        body: JSON.stringify({
          ...formData,
          debit_amount: parseFloat(formData.debit_amount),
          due_date: formData.due_date || null
        })
      });

      const data = await response.json();

      if (response.ok) {
        toast.success('Debit entry created successfully');
        setShowCreateForm(false);
        setFormData({
          customer_id: '',
          customer_name: '',
          debit_amount: '',
          reason: '',
          due_date: '',
          notes: ''
        });
        fetchDebits();
      } else {
        toast.error(data.detail || 'Failed to create debit');
      }
    } catch (error) {
      console.error('Create debit error:', error);
      toast.error('Failed to create debit');
    }
  };

  const handleRecordPayment = async (debitId, amount) => {
    const paymentAmount = prompt(`Enter payment amount for debit ${debitId}:`, amount);

    if (!paymentAmount) return;

    try {
      const response = await fetch(`/api/customer-debits/${debitId}/payments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        },
        body: JSON.stringify({
          amount: parseFloat(paymentAmount),
          payment_method: 'cash',
          notes: ''
        })
      });

      const data = await response.json();

      if (response.ok) {
        toast.success('Payment recorded successfully');
        fetchDebits();
      } else {
        toast.error(data.detail || 'Failed to record payment');
      }
    } catch (error) {
      console.error('Record payment error:', error);
      toast.error('Failed to record payment');
    }
  };

  const filteredDebits = debits.filter(debit => {
    const searchLower = searchTerm.toLowerCase();
    return (
      debit.customer_name?.toLowerCase().includes(searchLower) ||
      debit.customer_id?.toLowerCase().includes(searchLower) ||
      debit.reason?.toLowerCase().includes(searchLower)
    );
  });

  return (
    <div className="min-h-screen bg-gradient-to-br from-red-50 via-orange-50 to-yellow-50 p-6">
      {/* Header */}
      <div className="max-w-6xl mx-auto mb-6">
        <div className="flex items-center gap-4 mb-4">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate('/')}
            className="hover:bg-white/60"
          >
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div className="flex-1">
            <h1 className="text-3xl font-bold text-slate-800 flex items-center gap-3">
              💳 Customer Debits
            </h1>
            <p className="text-slate-600 mt-1">
              Manage customer debt and payments
            </p>
          </div>
          <Button
            onClick={() => setShowCreateForm(!showCreateForm)}
            className="bg-gradient-to-r from-red-600 to-orange-600 hover:from-red-700 hover:to-orange-700 text-white"
          >
            <Plus className="h-4 w-4 mr-2" />
            New Debit
          </Button>
        </div>
      </div>

      {/* Create Form */}
      {showCreateForm && (
        <div className="max-w-6xl mx-auto mb-6">
          <Card className="p-6 bg-white/80 backdrop-blur-sm">
            <h2 className="text-xl font-bold mb-4">Create New Debit Entry</h2>
            <form onSubmit={handleCreateDebit}>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                <div>
                  <Label htmlFor="customer_name">Customer Name *</Label>
                  <Input
                    id="customer_name"
                    value={formData.customer_name}
                    onChange={(e) => setFormData({ ...formData, customer_name: e.target.value })}
                    required
                    placeholder="Enter customer name"
                  />
                </div>
                <div>
                  <Label htmlFor="customer_id">Customer ID</Label>
                  <Input
                    id="customer_id"
                    value={formData.customer_id}
                    onChange={(e) => setFormData({ ...formData, customer_id: e.target.value })}
                    placeholder="Optional customer ID"
                  />
                </div>
                <div>
                  <Label htmlFor="debit_amount">Debit Amount (₹) *</Label>
                  <Input
                    id="debit_amount"
                    type="number"
                    step="0.01"
                    value={formData.debit_amount}
                    onChange={(e) => setFormData({ ...formData, debit_amount: e.target.value })}
                    required
                    placeholder="10000.00"
                  />
                </div>
                <div>
                  <Label htmlFor="due_date">Due Date</Label>
                  <Input
                    id="due_date"
                    type="date"
                    value={formData.due_date}
                    onChange={(e) => setFormData({ ...formData, due_date: e.target.value })}
                  />
                </div>
                <div className="md:col-span-2">
                  <Label htmlFor="reason">Reason *</Label>
                  <Input
                    id="reason"
                    value={formData.reason}
                    onChange={(e) => setFormData({ ...formData, reason: e.target.value })}
                    required
                    placeholder="e.g., Pending order payment, Advance taken"
                  />
                </div>
                <div className="md:col-span-2">
                  <Label htmlFor="notes">Notes</Label>
                  <textarea
                    id="notes"
                    value={formData.notes}
                    onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                    rows={3}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md"
                    placeholder="Additional notes..."
                  />
                </div>
              </div>
              <div className="flex gap-2">
                <Button type="submit" className="bg-red-600 hover:bg-red-700">
                  <CreditCard className="h-4 w-4 mr-2" />
                  Create Debit
                </Button>
                <Button type="button" variant="outline" onClick={() => setShowCreateForm(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* Filters */}
      <div className="max-w-6xl mx-auto mb-6">
        <Card className="p-4 bg-white/80 backdrop-blur-sm">
          <div className="flex flex-col md:flex-row gap-4">
            <div className="flex-1">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400" />
                <Input
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search by customer name, ID, or reason..."
                  className="pl-10"
                />
              </div>
            </div>
            <div className="flex gap-2">
              <Button
                variant={statusFilter === 'all' ? 'default' : 'outline'}
                onClick={() => setStatusFilter('all')}
                size="sm"
              >
                All
              </Button>
              <Button
                variant={statusFilter === 'pending' ? 'default' : 'outline'}
                onClick={() => setStatusFilter('pending')}
                size="sm"
              >
                Pending
              </Button>
              <Button
                variant={statusFilter === 'paid' ? 'default' : 'outline'}
                onClick={() => setStatusFilter('paid')}
                size="sm"
              >
                Paid
              </Button>
            </div>
          </div>
        </Card>
      </div>

      {/* Debits List */}
      <div className="max-w-6xl mx-auto">
        {loading ? (
          <Card className="p-12 bg-white/80 backdrop-blur-sm text-center">
            <p className="text-gray-500">Loading debits...</p>
          </Card>
        ) : filteredDebits.length === 0 ? (
          <Card className="p-12 bg-white/80 backdrop-blur-sm text-center">
            <CreditCard className="h-16 w-16 mx-auto mb-4 text-gray-300" />
            <p className="text-gray-500 text-lg">No debits found</p>
            <Button
              onClick={() => setShowCreateForm(true)}
              className="mt-4"
            >
              Create First Debit
            </Button>
          </Card>
        ) : (
          <div className="space-y-4">
            {filteredDebits.map((debit) => (
              <Card key={debit.id} className="p-4 md:p-6 bg-white/80 backdrop-blur-sm hover:shadow-lg transition-shadow">
                <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                  <div className="flex-1">
                    <div className="flex items-center gap-3 mb-2">
                      <h3 className="text-lg font-bold text-slate-800">
                        {debit.customer_name}
                      </h3>
                      {debit.status === 'paid' ? (
                        <Badge className="bg-green-600 text-white">
                          <CheckCircle2 className="h-3 w-3 mr-1" />
                          Paid
                        </Badge>
                      ) : debit.status === 'partial' ? (
                        <Badge className="bg-yellow-600 text-white">
                          Partial
                        </Badge>
                      ) : (
                        <Badge className="bg-red-600 text-white">
                          <AlertCircle className="h-3 w-3 mr-1" />
                          Pending
                        </Badge>
                      )}
                    </div>
                    <div className="text-sm text-gray-600 space-y-1">
                      <p><strong>Reason:</strong> {debit.reason}</p>
                      <p>
                        <strong>Amount:</strong> ₹{parseFloat(debit.debit_amount).toLocaleString('en-IN')}
                      </p>
                      {debit.remaining_amount > 0 && (
                        <p className="text-red-600 font-semibold">
                          <strong>Outstanding:</strong> ₹{parseFloat(debit.remaining_amount).toLocaleString('en-IN')}
                        </p>
                      )}
                      {debit.due_date && (
                        <p className="flex items-center gap-1">
                          <Calendar className="h-3 w-3" />
                          <strong>Due:</strong> {new Date(debit.due_date).toLocaleDateString('en-IN')}
                        </p>
                      )}
                      {debit.notes && (
                        <p className="text-gray-500"><em>{debit.notes}</em></p>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-col gap-2">
                    {debit.status !== 'paid' && (
                      <Button
                        size="sm"
                        onClick={() => handleRecordPayment(debit.id, debit.remaining_amount)}
                        className="bg-green-600 hover:bg-green-700 text-white"
                      >
                        <DollarSign className="h-4 w-4 mr-1" />
                        Record Payment
                      </Button>
                    )}
                    <p className="text-xs text-gray-500 text-center">
                      Created {new Date(debit.created_at).toLocaleDateString('en-IN')}
                    </p>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default CustomerDebits;
