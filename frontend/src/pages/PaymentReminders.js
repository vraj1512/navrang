import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import {
  ArrowLeft, Clock, Plus, Bell, Calendar, MessageSquare, Search
} from 'lucide-react';
import { toast } from 'sonner';

/**
 * ⏰ Payment Reminders Management
 *
 * Features:
 * - Schedule customer payment reminders
 * - View pending reminders
 * - Send WhatsApp/SMS reminders
 * - Track reminder status
 */
const PaymentReminders = () => {
  const navigate = useNavigate();
  const [reminders, setReminders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('pending');

  const [formData, setFormData] = useState({
    customer_id: '',
    customer_name: '',
    amount: '',
    due_date: '',
    reminder_type: 'whatsapp',
    notes: ''
  });

  useEffect(() => {
    fetchReminders();
  }, [statusFilter]);

  const fetchReminders = async () => {
    setLoading(true);
    try {
      const response = await fetch(`/api/payment-reminders?status=${statusFilter}&page_size=50`, {
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        }
      });

      const data = await response.json();

      if (response.ok) {
        setReminders(data.items || []);
      } else {
        toast.error(data.detail || 'Failed to load reminders');
      }
    } catch (error) {
      console.error('Fetch reminders error:', error);
      toast.error('Failed to load reminders');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateReminder = async (e) => {
    e.preventDefault();

    try {
      const response = await fetch('/api/payment-reminders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        },
        body: JSON.stringify({
          ...formData,
          amount: parseFloat(formData.amount)
        })
      });

      const data = await response.json();

      if (response.ok) {
        toast.success('Reminder created successfully');
        setShowCreateForm(false);
        setFormData({
          customer_id: '',
          customer_name: '',
          amount: '',
          due_date: '',
          reminder_type: 'whatsapp',
          notes: ''
        });
        fetchReminders();
      } else {
        toast.error(data.detail || 'Failed to create reminder');
      }
    } catch (error) {
      console.error('Create reminder error:', error);
      toast.error('Failed to create reminder');
    }
  };

  const handleSendReminder = async (reminderId) => {
    try {
      const response = await fetch(`/api/payment-reminders/${reminderId}/send`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        }
      });

      const data = await response.json();

      if (response.ok) {
        toast.success('Reminder sent successfully');
        fetchReminders();
      } else {
        toast.error(data.detail || 'Failed to send reminder');
      }
    } catch (error) {
      console.error('Send reminder error:', error);
      toast.error('Failed to send reminder');
    }
  };

  const filteredReminders = reminders.filter(reminder => {
    const searchLower = searchTerm.toLowerCase();
    return (
      reminder.customer_name?.toLowerCase().includes(searchLower) ||
      reminder.customer_id?.toLowerCase().includes(searchLower)
    );
  });

  return (
    <div className="min-h-screen bg-gradient-to-br from-purple-50 via-blue-50 to-indigo-50 p-6">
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
              ⏰ Payment Reminders
            </h1>
            <p className="text-slate-600 mt-1">
              Schedule and manage customer payment reminders
            </p>
          </div>
          <Button
            onClick={() => setShowCreateForm(!showCreateForm)}
            className="bg-gradient-to-r from-purple-600 to-blue-600 hover:from-purple-700 hover:to-blue-700 text-white"
          >
            <Plus className="h-4 w-4 mr-2" />
            New Reminder
          </Button>
        </div>
      </div>

      {/* Create Form */}
      {showCreateForm && (
        <div className="max-w-6xl mx-auto mb-6">
          <Card className="p-6 bg-white/80 backdrop-blur-sm">
            <h2 className="text-xl font-bold mb-4">Create Payment Reminder</h2>
            <form onSubmit={handleCreateReminder}>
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
                  <Label htmlFor="customer_id">Customer ID *</Label>
                  <Input
                    id="customer_id"
                    value={formData.customer_id}
                    onChange={(e) => setFormData({ ...formData, customer_id: e.target.value })}
                    required
                    placeholder="Customer ID"
                  />
                </div>
                <div>
                  <Label htmlFor="amount">Amount (₹) *</Label>
                  <Input
                    id="amount"
                    type="number"
                    step="0.01"
                    value={formData.amount}
                    onChange={(e) => setFormData({ ...formData, amount: e.target.value })}
                    required
                    placeholder="10000.00"
                  />
                </div>
                <div>
                  <Label htmlFor="due_date">Due Date *</Label>
                  <Input
                    id="due_date"
                    type="date"
                    value={formData.due_date}
                    onChange={(e) => setFormData({ ...formData, due_date: e.target.value })}
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="reminder_type">Reminder Type *</Label>
                  <select
                    id="reminder_type"
                    value={formData.reminder_type}
                    onChange={(e) => setFormData({ ...formData, reminder_type: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md"
                    required
                  >
                    <option value="whatsapp">WhatsApp</option>
                    <option value="sms">SMS</option>
                    <option value="both">Both</option>
                  </select>
                </div>
                <div>
                  <Label htmlFor="notes">Notes</Label>
                  <Input
                    id="notes"
                    value={formData.notes}
                    onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                    placeholder="Optional notes"
                  />
                </div>
              </div>
              <div className="flex gap-2">
                <Button type="submit" className="bg-purple-600 hover:bg-purple-700">
                  <Clock className="h-4 w-4 mr-2" />
                  Create Reminder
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
                  placeholder="Search by customer name or ID..."
                  className="pl-10"
                />
              </div>
            </div>
            <div className="flex gap-2">
              <Button
                variant={statusFilter === 'pending' ? 'default' : 'outline'}
                onClick={() => setStatusFilter('pending')}
                size="sm"
              >
                Pending
              </Button>
              <Button
                variant={statusFilter === 'sent' ? 'default' : 'outline'}
                onClick={() => setStatusFilter('sent')}
                size="sm"
              >
                Sent
              </Button>
              <Button
                variant={statusFilter === 'all' ? 'default' : 'outline'}
                onClick={() => setStatusFilter('all')}
                size="sm"
              >
                All
              </Button>
            </div>
          </div>
        </Card>
      </div>

      {/* Reminders List */}
      <div className="max-w-6xl mx-auto">
        {loading ? (
          <Card className="p-12 bg-white/80 backdrop-blur-sm text-center">
            <p className="text-gray-500">Loading reminders...</p>
          </Card>
        ) : filteredReminders.length === 0 ? (
          <Card className="p-12 bg-white/80 backdrop-blur-sm text-center">
            <Clock className="h-16 w-16 mx-auto mb-4 text-gray-300" />
            <p className="text-gray-500 text-lg">No reminders found</p>
            <Button
              onClick={() => setShowCreateForm(true)}
              className="mt-4"
            >
              Create First Reminder
            </Button>
          </Card>
        ) : (
          <div className="space-y-4">
            {filteredReminders.map((reminder) => (
              <Card key={reminder.id} className="p-4 md:p-6 bg-white/80 backdrop-blur-sm hover:shadow-lg transition-shadow">
                <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                  <div className="flex-1">
                    <div className="flex items-center gap-3 mb-2">
                      <h3 className="text-lg font-bold text-slate-800">
                        {reminder.customer_name}
                      </h3>
                      {reminder.status === 'sent' ? (
                        <Badge className="bg-green-600 text-white">
                          Sent
                        </Badge>
                      ) : reminder.status === 'failed' ? (
                        <Badge className="bg-red-600 text-white">
                          Failed
                        </Badge>
                      ) : (
                        <Badge className="bg-yellow-600 text-white">
                          Pending
                        </Badge>
                      )}
                    </div>
                    <div className="text-sm text-gray-600 space-y-1">
                      <p><strong>Amount:</strong> ₹{parseFloat(reminder.amount).toLocaleString('en-IN')}</p>
                      <p className="flex items-center gap-1">
                        <Calendar className="h-3 w-3" />
                        <strong>Due:</strong> {new Date(reminder.due_date).toLocaleDateString('en-IN')}
                      </p>
                      <p className="flex items-center gap-1">
                        <MessageSquare className="h-3 w-3" />
                        <strong>Type:</strong> {reminder.reminder_type}
                      </p>
                      {reminder.notes && (
                        <p className="text-gray-500"><em>{reminder.notes}</em></p>
                      )}
                      {reminder.retry_count > 0 && (
                        <p className="text-orange-600">Retries: {reminder.retry_count}</p>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-col gap-2">
                    {reminder.status === 'pending' && (
                      <Button
                        size="sm"
                        onClick={() => handleSendReminder(reminder.id)}
                        className="bg-purple-600 hover:bg-purple-700 text-white"
                      >
                        <Bell className="h-4 w-4 mr-1" />
                        Send Now
                      </Button>
                    )}
                    <p className="text-xs text-gray-500 text-center">
                      Created {new Date(reminder.created_at).toLocaleDateString('en-IN')}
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

export default PaymentReminders;
