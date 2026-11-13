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
import { get, post } from '../utils/api';
import { useSecondFirm } from '../contexts/SecondFirmContext';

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
  const { currentFirmId } = useSecondFirm();
  const [reminders, setReminders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('pending');

  const [formData, setFormData] = useState({
    customer_id: '',
    customer_name: '',
    phone: '',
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
      const data = await get('/payment-reminders', { params: { status: statusFilter, page_size: 50, firm_id: currentFirmId } });
      setReminders(data.items || []);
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
      await post('/payment-reminders', {
        ...formData,
        amount: parseFloat(formData.amount)
      });
      toast.success('Reminder created successfully');
      setShowCreateForm(false);
      setFormData({
        customer_id: '',
        customer_name: '',
        phone: '',
        amount: '',
        due_date: '',
        reminder_type: 'whatsapp',
        notes: ''
      });
      fetchReminders();
    } catch (error) {
      console.error('Create reminder error:', error);
      toast.error('Failed to create reminder');
    }
  };

  const handleSendReminder = async (reminderId, customerName) => {
    // Add confirmation dialog
    const confirmed = window.confirm(
      `Send payment reminder to ${customerName} via WhatsApp?\n\nThis will send a notification to their registered phone number.`
    );

    if (!confirmed) return;

    try {
      const result = await post(`/payment-reminders/${reminderId}/send`, {});
      const data = result?.data || result;
      toast.success(data?.message || 'Reminder sent successfully');
      fetchReminders();
    } catch (error) {
      const status = error?.response?.status;
      const detail = error?.response?.data?.detail || error?.sanitizedMessage;
      if (status === 503) toast.warning(detail || 'WhatsApp is not switched on yet');
      else toast.error(detail || 'Failed to send reminder');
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
    <div className="min-h-screen bg-muted p-6">
      {/* Header */}
      <div className="max-w-6xl mx-auto mb-6">
        <div className="flex items-center gap-4 mb-4">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate('/')}
            className="hover:bg-white/60 dark:hover:bg-stone-700/60"
          >
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div className="flex-1">
            <h1 className="text-3xl font-bold text-stone-800 dark:text-stone-100 flex items-center gap-3">
              ⏰ Payment Reminders
            </h1>
            <p className="text-stone-600 dark:text-stone-400 mt-1">
              Schedule and manage customer payment reminders
            </p>
          </div>
          <Button
            onClick={() => setShowCreateForm(!showCreateForm)}
            className="bg-primary text-white"
          >
            <Plus className="h-4 w-4 mr-2" />
            New Reminder
          </Button>
        </div>
      </div>

      {/* Create Form */}
      {showCreateForm && (
        <div className="max-w-6xl mx-auto mb-6">
          <Card className="p-6 bg-card">
            <h2 className="text-xl font-bold mb-4 text-stone-900 dark:text-white">Create Payment Reminder</h2>
            <form onSubmit={handleCreateReminder}>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                <div>
                  <Label htmlFor="customer_name" className="text-stone-700 dark:text-stone-300">Customer Name *</Label>
                  <Input
                    id="customer_name"
                    value={formData.customer_name}
                    onChange={(e) => setFormData({ ...formData, customer_name: e.target.value })}
                    required
                    placeholder="Enter customer name"
                    className="bg-white dark:bg-stone-700 border-stone-300 dark:border-stone-600 text-stone-900 dark:text-white placeholder-stone-400 dark:placeholder-stone-500"
                  />
                </div>
                <div>
                  <Label htmlFor="customer_id" className="text-stone-700 dark:text-stone-300">Customer ID *</Label>
                  <Input
                    id="customer_id"
                    value={formData.customer_id}
                    onChange={(e) => setFormData({ ...formData, customer_id: e.target.value })}
                    required
                    placeholder="Customer ID"
                    className="bg-white dark:bg-stone-700 border-stone-300 dark:border-stone-600 text-stone-900 dark:text-white placeholder-stone-400 dark:placeholder-stone-500"
                  />
                </div>
                <div>
                  <Label htmlFor="phone" className="text-stone-700 dark:text-stone-300">Customer Phone *</Label>
                  <Input
                    id="phone"
                    type="tel"
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    required
                    placeholder="+91 9876543210 or 10-digit number"
                    className="bg-white dark:bg-stone-700 border-stone-300 dark:border-stone-600 text-stone-900 dark:text-white placeholder-stone-400 dark:placeholder-stone-500"
                  />
                </div>
                <div>
                  <Label htmlFor="amount" className="text-stone-700 dark:text-stone-300">Amount (₹) *</Label>
                  <Input
                    id="amount"
                    type="number"
                    step="0.01"
                    value={formData.amount}
                    onChange={(e) => setFormData({ ...formData, amount: e.target.value })}
                    required
                    placeholder="10000.00"
                    className="bg-white dark:bg-stone-700 border-stone-300 dark:border-stone-600 text-stone-900 dark:text-white placeholder-stone-400 dark:placeholder-stone-500"
                  />
                </div>
                <div>
                  <Label htmlFor="due_date" className="text-stone-700 dark:text-stone-300">Due Date *</Label>
                  <Input
                    id="due_date"
                    type="date"
                    value={formData.due_date}
                    onChange={(e) => setFormData({ ...formData, due_date: e.target.value })}
                    required
                    className="bg-white dark:bg-stone-700 border-stone-300 dark:border-stone-600 text-stone-900 dark:text-white"
                  />
                </div>
                <div>
                  <Label htmlFor="reminder_type" className="text-stone-700 dark:text-stone-300">Reminder Type *</Label>
                  <select
                    id="reminder_type"
                    value={formData.reminder_type}
                    onChange={(e) => setFormData({ ...formData, reminder_type: e.target.value })}
                    className="w-full px-3 py-2 border border-stone-300 dark:border-stone-600 rounded-md bg-white dark:bg-stone-700 text-stone-900 dark:text-white"
                    required
                  >
                    <option value="whatsapp">WhatsApp</option>
                    <option value="sms">SMS</option>
                    <option value="both">Both</option>
                  </select>
                </div>
                <div>
                  <Label htmlFor="notes" className="text-stone-700 dark:text-stone-300">Notes</Label>
                  <Input
                    id="notes"
                    value={formData.notes}
                    onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                    placeholder="Optional notes"
                    className="bg-white dark:bg-stone-700 border-stone-300 dark:border-stone-600 text-stone-900 dark:text-white placeholder-stone-400 dark:placeholder-stone-500"
                  />
                </div>
              </div>
              <div className="flex gap-2">
                <Button type="submit" className="bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0]">
                  <Clock className="h-4 w-4 mr-2" />
                  Create Reminder
                </Button>
                <Button type="button" variant="outline" onClick={() => setShowCreateForm(false)} className="border-stone-300 dark:border-stone-600 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-700">
                  Cancel
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* Filters */}
      <div className="max-w-6xl mx-auto mb-6">
        <Card className="p-4 bg-card">
          <div className="flex flex-col md:flex-row gap-4">
            <div className="flex-1">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-stone-500 dark:text-stone-400" />
                <Input
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search by customer name or ID..."
                  className="pl-10 bg-white dark:bg-stone-700 border-stone-300 dark:border-stone-600 text-stone-900 dark:text-white placeholder-stone-400 dark:placeholder-stone-500"
                />
              </div>
            </div>
            <div className="flex gap-2">
              <Button
                variant={statusFilter === 'pending' ? 'default' : 'outline'}
                onClick={() => setStatusFilter('pending')}
                size="sm"
                className={statusFilter !== 'pending' ? 'border-stone-300 dark:border-stone-600 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-700' : ''}
              >
                Pending
              </Button>
              <Button
                variant={statusFilter === 'sent' ? 'default' : 'outline'}
                onClick={() => setStatusFilter('sent')}
                size="sm"
                className={statusFilter !== 'sent' ? 'border-stone-300 dark:border-stone-600 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-700' : ''}
              >
                Sent
              </Button>
              <Button
                variant={statusFilter === 'all' ? 'default' : 'outline'}
                onClick={() => setStatusFilter('all')}
                size="sm"
                className={statusFilter !== 'all' ? 'border-stone-300 dark:border-stone-600 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-700' : ''}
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
          <Card className="p-12 bg-card text-center">
            <p className="text-stone-500 dark:text-stone-400">Loading reminders...</p>
          </Card>
        ) : filteredReminders.length === 0 ? (
          <Card className="p-12 bg-card text-center">
            <Clock className="h-16 w-16 mx-auto mb-4 text-stone-300 dark:text-stone-300" />
            <p className="text-stone-500 dark:text-stone-400 text-lg">No reminders found</p>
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
              <Card key={reminder.id} className="p-4 md:p-6 bg-card hover:shadow-lg transition-shadow">
                <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                  <div className="flex-1">
                    <div className="flex items-center gap-3 mb-2">
                      <h3 className="text-lg font-bold text-stone-800 dark:text-stone-100">
                        {reminder.customer_name}
                      </h3>
                      {reminder.status === 'sent' ? (
                        <Badge className="bg-[hsl(var(--success))] text-white">
                          Sent
                        </Badge>
                      ) : reminder.status === 'failed' ? (
                        <Badge className="bg-destructive text-white">
                          Failed
                        </Badge>
                      ) : (
                        <Badge className="bg-[#B58A3A] text-white">
                          Pending
                        </Badge>
                      )}
                    </div>
                    <div className="text-sm text-stone-600 dark:text-stone-400 space-y-1">
                      <p><strong className="text-stone-800 dark:text-stone-200">Amount:</strong> ₹{parseFloat(reminder.amount).toLocaleString('en-IN')}</p>
                      <p className="flex items-center gap-1">
                        <Calendar className="h-3 w-3" />
                        <strong className="text-stone-800 dark:text-stone-200">Due:</strong> {new Date(reminder.due_date).toLocaleDateString('en-IN')}
                      </p>
                      <p className="flex items-center gap-1">
                        <MessageSquare className="h-3 w-3" />
                        <strong className="text-stone-800 dark:text-stone-200">Type:</strong> {reminder.reminder_type}
                      </p>
                      {reminder.notes && (
                        <p className="text-stone-500 dark:text-stone-400"><em>{reminder.notes}</em></p>
                      )}
                      {reminder.retry_count > 0 && (
                        <p className="text-[#7A591D] dark:text-[#C89B4B]">Retries: {reminder.retry_count}</p>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-col gap-2">
                    {reminder.status === 'pending' && (
                      <Button
                        size="sm"
                        onClick={() => handleSendReminder(reminder.id, reminder.customer_name)}
                        className="bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0]"
                      >
                        <Bell className="h-4 w-4 mr-1" />
                        Send Now
                      </Button>
                    )}
                    <p className="text-xs text-stone-500 dark:text-stone-400 text-center">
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
