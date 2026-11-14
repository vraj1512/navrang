import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';
import { get, post, put } from '../utils/api';
import { Card } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Badge } from '../components/ui/badge';
import {
  Truck, Plus, Search, MapPin, Smartphone, User, Clock, Edit, Filter,
  CheckCircle, XCircle, ArrowLeft, RefreshCw, Package, AlertTriangle, Timer
} from 'lucide-react';

/**
 * ParcelDelivery — Unified delivery page merging tracking and management.
 * View all deliveries, filter/search, add or edit (admin/staff only).
 */
const ParcelDelivery = () => {
  const navigate = useNavigate();
  const { user } = useAuth();

  const isAdmin = user?.role === 'admin';

  // Data state
  const [deliveries, setDeliveries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Filter state
  const [activeTab, setActiveTab] = useState('all'); // 'all' | 'pending' | 'delivered'
  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState('all'); // 'all' | 'settlement' | 'supplier_return'

  // Modal state
  const [showAddModal, setShowAddModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [selectedDelivery, setSelectedDelivery] = useState(null);

  // Add delivery form state
  const [addForm, setAddForm] = useState({
    supplier_name: '',
    type: 'settlement',
    amount: '',
    fine_metal_returned: '',
    courier: '',
    notes: ''
  });

  // Fetch all deliveries
  const fetchDeliveries = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await get('/delivery/all');
      setDeliveries(res.data.deliveries || []);
    } catch (err) {
      console.error('Failed to fetch deliveries:', err);
      setError('Failed to load delivery data. Please try again.');
      toast.error('Failed to load delivery data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDeliveries();
  }, []);

  // Filtered deliveries based on tab + search + type
  const filteredDeliveries = deliveries.filter(d => {
    if (activeTab === 'pending' && d.delivery_status !== 'pending') return false;
    if (activeTab === 'delivered' && d.delivery_status !== 'delivered') return false;
    if (typeFilter !== 'all' && d.type !== typeFilter) return false;
    if (searchTerm) {
      const q = searchTerm.toLowerCase();
      return (
        d.supplier_name?.toLowerCase().includes(q) ||
        d.id?.toLowerCase().includes(q) ||
        d.courier?.toLowerCase().includes(q)
      );
    }
    return true;
  });

  // Summary stats
  const stats = {
    total: deliveries.length,
    pending: deliveries.filter(d => d.delivery_status === 'pending').length,
    delivered: deliveries.filter(d => d.delivery_status === 'delivered').length,
    withTracking: deliveries.filter(d => d.delivery_tracking?.gps_lat).length
  };

  // Handle add delivery
  const handleAddDelivery = async (e) => {
    e.preventDefault();
    const endpoint = addForm.type === 'settlement' ? '/delivery/settlements' : '/delivery/supplier-returns';
    const payload = {
      supplier_name: addForm.supplier_name,
      courier: addForm.courier,
      notes: addForm.notes
    };
    if (addForm.type === 'settlement') {
      payload.amount = parseFloat(addForm.amount);
    } else {
      payload.fine_metal_returned = parseFloat(addForm.fine_metal_returned);
    }
    try {
      await post(endpoint, payload);
      setShowAddModal(false);
      setAddForm({ supplier_name: '', type: 'settlement', amount: '', fine_metal_returned: '', courier: '', notes: '' });
      fetchDeliveries();
      toast.success('Delivery added successfully');
    } catch (err) {
      toast.error('Failed to add delivery: ' + (err.response?.data?.detail || err.message));
    }
  };

  // Handle edit delivery
  const handleEditDelivery = async (e) => {
    e.preventDefault();
    const endpoint = `/delivery/${selectedDelivery.type}/${selectedDelivery.id}`;
    const payload = { courier: selectedDelivery.courier, notes: selectedDelivery.notes };
    try {
      await put(endpoint, payload);
      setShowEditModal(false);
      setSelectedDelivery(null);
      fetchDeliveries();
      toast.success('Delivery updated successfully');
    } catch (err) {
      toast.error('Failed to update delivery: ' + (err.response?.data?.detail || err.message));
    }
  };

  // Handle admin "Mark as Delivered" — for when supplier delivered but forgot QR scan
  const handleMarkDelivered = async (delivery) => {
    if (!window.confirm(
      `Mark "${delivery.supplier_name}" as DELIVERED?\n\nThis is for when the supplier delivered the parcel but forgot to scan the QR code.\nThis entry will be automatically deleted 72 hours after marking delivered.`
    )) return;
    try {
      await put(`/delivery/${delivery.type}/${delivery.id}/mark-delivered`);
      toast.success(`Marked as delivered. Will auto-delete in 72 hours.`);
      fetchDeliveries();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Failed to mark as delivered');
    }
  };

  // Show how many hours remain before auto-delete (72hr countdown from delivered_at)
  const get72hrStatus = (deliveredAt) => {
    if (!deliveredAt) return null;
    const delivered = new Date(deliveredAt);
    const deleteAt = new Date(delivered.getTime() + 72 * 60 * 60 * 1000);
    const now = new Date();
    const hoursLeft = Math.max(0, Math.round((deleteAt - now) / (1000 * 60 * 60)));
    if (hoursLeft <= 0) return { label: 'Deleting soon', color: 'text-destructive' };
    if (hoursLeft <= 12) return { label: `~${hoursLeft}h left`, color: 'text-destructive' };
    if (hoursLeft <= 24) return { label: `~${hoursLeft}h left`, color: 'text-[#7A591D] dark:text-[#C89B4B]' };
    return { label: `~${hoursLeft}h left`, color: 'text-stone-500 dark:text-stone-400' };
  };

  // Render GPS tracking info
  const renderTrackingInfo = (delivery) => {
    if (!delivery.delivery_tracking) {
      return <span className="text-stone-500 dark:text-stone-400 text-xs">No tracking</span>;
    }
    const t = delivery.delivery_tracking;
    return (
      <div className="space-y-1 text-xs">
        {t.gps_lat && t.gps_lng && (
          <div className="flex items-center gap-1">
            <MapPin className="w-3 h-3 text-[hsl(var(--success))] flex-shrink-0" />
            <span className="font-mono">{parseFloat(t.gps_lat).toFixed(4)}, {parseFloat(t.gps_lng).toFixed(4)}</span>
          </div>
        )}
        {t.server_ip && (
          <div className="flex items-center gap-1">
            <Smartphone className="w-3 h-3 text-[#5C4A3F] dark:text-[#CBBBA9] flex-shrink-0" />
            <span className="font-mono">{t.server_ip}</span>
          </div>
        )}
        {t.captured_at && (
          <div className="flex items-center gap-1">
            <Clock className="w-3 h-3 text-stone-500 dark:text-stone-400 flex-shrink-0" />
            <span>{new Date(t.captured_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-muted">
      {/* Header */}
      <div className="bg-card border-b border-stone-200 dark:border-stone-700 sticky top-0 z-50">
        <div className="max-w-[1600px] mx-auto px-3 sm:px-6 lg:px-8 py-3 sm:py-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                onClick={() => navigate(-1)}
                className="p-2 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-700 transition-colors"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div className="flex items-center gap-2">
                <Truck className="w-6 h-6 text-[#5C4A3F] dark:text-[#CBBBA9]" />
                <h1 className="font-display text-xl sm:text-2xl font-bold text-stone-900 dark:text-white">Parcel Delivery</h1>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {isAdmin && (
                <Button
                  onClick={() => setShowAddModal(true)}
                  className="bg-red-800 hover:bg-destructive text-sm"
                  size="sm"
                >
                  <Plus className="w-4 h-4 mr-1" />
                  Add Delivery
                </Button>
              )}
              <button
                onClick={fetchDeliveries}
                disabled={loading}
                className="p-2 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-700 transition-colors disabled:opacity-50"
                title="Refresh"
              >
                <RefreshCw className={`w-5 h-5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-6">

        {/* Tabs row with inline stat counts + search/filter */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          {/* Tabs with inline counts */}
          <div className="flex gap-1 bg-white dark:bg-stone-800 p-1 rounded-lg border border-stone-200 dark:border-stone-700">
            {[
              { key: 'all', label: 'All', count: stats.total, active: 'bg-stone-700' },
              { key: 'pending', label: 'Pending', count: stats.pending, active: 'bg-[#F1ECE3] dark:bg-[#2A231D]' },
              { key: 'delivered', label: 'Delivered', count: stats.delivered, active: 'bg-[hsl(var(--success))]' }
            ].map(tab => (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors flex items-center gap-1.5 ${
                  activeTab === tab.key
                    ? `${tab.active} text-white`
                    : 'text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-700'
                }`}
              >
                {tab.label}
                <span className={`text-xs px-1.5 py-0.5 rounded-full font-bold ${
                  activeTab === tab.key ? 'bg-white/20' : 'bg-stone-100 dark:bg-stone-700 text-stone-600 dark:text-stone-300'
                }`}>
                  {loading ? '-' : tab.count}
                </span>
              </button>
            ))}
          </div>

          {/* Search + Type Filter */}
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="absolute left-3 top-2.5 w-4 h-4 text-stone-500 dark:text-stone-400" />
              <Input
                placeholder="Search supplier, courier, ID..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-9 w-52 text-sm"
              />
            </div>
            <Filter className="w-4 h-4 text-stone-500 dark:text-stone-400 flex-shrink-0" />
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="px-3 py-2 bg-white dark:bg-stone-800 border border-stone-300 dark:border-stone-600 rounded-lg text-sm focus:ring-2 focus:ring-ring focus:border-transparent"
            >
              <option value="all">All Types</option>
              <option value="settlement">Settlements</option>
              <option value="supplier_return">Returns</option>
            </select>
          </div>
        </div>

        {/* Small stat pills below tabs */}
        {!loading && (
          <div className="flex flex-wrap gap-2 mb-4">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300">
              <Truck className="w-3 h-3" /> {stats.total} total
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-[#F1ECE3] dark:bg-muted text-[#5C4A3F] dark:text-[#A08D7B]">
              <Clock className="w-3 h-3" /> {stats.pending} pending
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)] text-[hsl(var(--success))]">
              <CheckCircle className="w-3 h-3" /> {stats.delivered} delivered
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-[#F1ECE3] dark:bg-muted text-[#5C4A3F] dark:text-[#A08D7B]">
              <MapPin className="w-3 h-3" /> {stats.withTracking} with GPS
            </span>
          </div>
        )}

        {/* Error state */}
        {error && (
          <Card className="bg-[hsl(var(--destructive)/0.08)] dark:bg-[hsl(var(--destructive)/0.1)] border border-[hsl(var(--destructive)/0.3)] dark:border-[hsl(var(--destructive)/0.3)] p-6 mb-6">
            <div className="text-center">
              <p className="text-destructive mb-4">{error}</p>
              <button
                onClick={fetchDeliveries}
                className="px-4 py-2 bg-destructive text-white rounded-lg hover:bg-destructive transition-colors"
              >
                Retry
              </button>
            </div>
          </Card>
        )}

        {/* Loading state */}
        {loading ? (
          <Card className="p-12">
            <div className="flex flex-col items-center justify-center">
              <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-border mb-4"></div>
              <p className="text-stone-600 dark:text-stone-400">Loading delivery data...</p>
            </div>
          </Card>
        ) : filteredDeliveries.length === 0 ? (
          <Card className="p-12">
            <div className="text-center">
              <Truck className="w-16 h-16 text-stone-300 dark:text-stone-300 mx-auto mb-4" />
              <h3 className="text-lg font-semibold text-stone-900 dark:text-white mb-2">No deliveries found</h3>
              <p className="text-stone-500 dark:text-stone-400">
                {searchTerm ? `No results for "${searchTerm}"` : 'No delivery data available for the selected filters'}
              </p>
            </div>
          </Card>
        ) : (
          /* Deliveries Table */
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-stone-50 dark:bg-stone-800 border-b border-stone-200 dark:border-stone-700">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-medium text-stone-500 dark:text-stone-400 uppercase tracking-wider">Voucher ID</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-stone-500 dark:text-stone-400 uppercase tracking-wider">Supplier</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-stone-500 dark:text-stone-400 uppercase tracking-wider">Type</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-stone-500 dark:text-stone-400 uppercase tracking-wider">Amount</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-stone-500 dark:text-stone-400 uppercase tracking-wider">Courier</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-stone-500 dark:text-stone-400 uppercase tracking-wider">Status</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-stone-500 dark:text-stone-400 uppercase tracking-wider">Confirmed By</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-stone-500 dark:text-stone-400 uppercase tracking-wider">GPS Tracking</th>
                    {isAdmin && (
                      <th className="px-4 py-3 text-left text-xs font-medium text-stone-500 dark:text-stone-400 uppercase tracking-wider">Actions</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-200 dark:divide-stone-700 bg-white dark:bg-stone-900">
                  {filteredDeliveries.map((delivery) => (
                    <tr key={delivery.id} className="hover:bg-stone-50 dark:hover:bg-stone-800/50 transition-colors">
                      <td className="px-4 py-3 whitespace-nowrap font-mono text-sm text-stone-900 dark:text-stone-100">
                        {delivery.id?.slice(-6).toUpperCase()}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <User className="w-4 h-4 text-stone-500 dark:text-stone-400 flex-shrink-0" />
                          <span className="text-sm font-medium text-stone-900 dark:text-white">{delivery.supplier_name}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <Badge variant={delivery.type === 'settlement' ? 'default' : 'secondary'}>
                          {delivery.type === 'settlement' ? 'Settlement' : 'Return'}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-sm text-stone-600 dark:text-stone-400">
                        {delivery.type === 'settlement'
                          ? `${delivery.amount || 0} gm`
                          : `${delivery.fine_metal_returned || 0} gm`}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-sm text-stone-600 dark:text-stone-400">
                        {delivery.courier || '-'}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {delivery.delivery_status === 'delivered' ? (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1 text-[hsl(var(--success))] text-sm">
                              <CheckCircle className="w-4 h-4" /> Delivered
                              {delivery.admin_marked && (
                                <span className="ml-1 text-[10px] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B] px-1 rounded font-medium">Admin</span>
                              )}
                            </span>
                            {/* 72hr auto-delete countdown clock */}
                            {(() => {
                              const s = get72hrStatus(delivery.delivered_at);
                              return s ? (
                                <div className={`inline-flex items-center gap-1 text-[10px] font-medium ${s.color}`}>
                                  <Timer className="w-3 h-3" /> {s.label} auto-delete
                                </div>
                              ) : null;
                            })()}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[#7A591D] dark:text-[#C89B4B] text-sm">
                            <Clock className="w-4 h-4" /> Pending
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-sm text-stone-600 dark:text-stone-400">
                        {delivery.delivery_confirmed_by || '-'}
                      </td>
                      <td className="px-4 py-3">
                        {renderTrackingInfo(delivery)}
                      </td>
                      {isAdmin && (
                        <td className="px-4 py-3 whitespace-nowrap">
                          {delivery.delivery_status === 'pending' && (
                            <div className="flex items-center gap-1">
                              {/* Edit courier/notes */}
                              <Button
                                variant="ghost"
                                size="sm"
                                title="Edit courier / notes"
                                onClick={() => {
                                  setSelectedDelivery(delivery);
                                  setShowEditModal(true);
                                }}
                              >
                                <Edit className="w-4 h-4" />
                              </Button>
                              {/* Mark as Delivered — when supplier forgot to scan */}
                              <Button
                                variant="ghost"
                                size="sm"
                                title="Mark as Delivered (supplier forgot to scan QR)"
                                className="text-[hsl(var(--success))] hover:text-[hsl(var(--success))] hover:bg-[hsl(var(--success)/0.08)]"
                                onClick={() => handleMarkDelivered(delivery)}
                              >
                                <CheckCircle className="w-4 h-4" />
                              </Button>
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </main>

      {/* Add Delivery Modal */}
      {showAddModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-[60] p-4">
          <Card className="w-full max-w-md p-6 max-h-[90vh] overflow-y-auto">
            <h2 className="text-xl font-bold mb-4">Add Manual Delivery</h2>
            <form onSubmit={handleAddDelivery} className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1">Supplier Name *</label>
                <Input
                  required
                  value={addForm.supplier_name}
                  onChange={(e) => setAddForm({ ...addForm, supplier_name: e.target.value })}
                  placeholder="Enter supplier name"
                />
              </div>

              <div>
                <label className="block text-sm font-medium mb-1">Type *</label>
                <select
                  value={addForm.type}
                  onChange={(e) => setAddForm({ ...addForm, type: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 bg-white dark:bg-stone-800"
                >
                  <option value="settlement">Settlement</option>
                  <option value="supplier_return">Supplier Return</option>
                </select>
              </div>

              {addForm.type === 'settlement' ? (
                <div>
                  <label className="block text-sm font-medium mb-1">Amount (grams) *</label>
                  <Input
                    required
                    type="number"
                    step="0.001"
                    value={addForm.amount}
                    onChange={(e) => setAddForm({ ...addForm, amount: e.target.value })}
                    placeholder="0.000"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-sm font-medium mb-1">Fine Metal Returned (grams) *</label>
                  <Input
                    required
                    type="number"
                    step="0.001"
                    value={addForm.fine_metal_returned}
                    onChange={(e) => setAddForm({ ...addForm, fine_metal_returned: e.target.value })}
                    placeholder="0.000"
                  />
                </div>
              )}

              <div>
                <label className="block text-sm font-medium mb-1">Courier</label>
                <Input
                  value={addForm.courier}
                  onChange={(e) => setAddForm({ ...addForm, courier: e.target.value })}
                  placeholder="Enter courier name"
                />
              </div>

              <div>
                <label className="block text-sm font-medium mb-1">Notes</label>
                <textarea
                  value={addForm.notes}
                  onChange={(e) => setAddForm({ ...addForm, notes: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 bg-white dark:bg-stone-800"
                  rows="3"
                  placeholder="Any additional notes"
                />
              </div>

              <div className="flex gap-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowAddModal(false)}
                  className="flex-1"
                >
                  Cancel
                </Button>
                <Button type="submit" className="flex-1 bg-red-800 hover:bg-destructive">
                  Add Delivery
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* Edit Delivery Modal */}
      {showEditModal && selectedDelivery && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-[60] p-4">
          <Card className="w-full max-w-md p-6">
            <h2 className="text-xl font-bold mb-1">Edit Delivery</h2>
            <p className="text-xs text-stone-500 dark:text-stone-400 mb-4">{selectedDelivery.supplier_name} · {selectedDelivery.type === 'settlement' ? 'Settlement' : 'Return'}</p>

            {/* Info box about auto-delete */}
            <div className="flex items-start gap-2 bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] border border-[#D9C9A8] dark:border-[#4A3D2A] rounded-lg px-3 py-2 mb-4 text-xs text-[#7A591D] dark:text-[#C89B4B]">
              <Timer className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
              <span>Once marked as delivered, this entry auto-deletes from the system after <strong>72 hours</strong>. No manual cleanup needed.</span>
            </div>

            <form onSubmit={handleEditDelivery} className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1">Courier</label>
                <Input
                  value={selectedDelivery.courier || ''}
                  onChange={(e) => setSelectedDelivery({ ...selectedDelivery, courier: e.target.value })}
                  placeholder="Enter courier name"
                />
              </div>

              <div>
                <label className="block text-sm font-medium mb-1">Notes</label>
                <textarea
                  value={selectedDelivery.notes || ''}
                  onChange={(e) => setSelectedDelivery({ ...selectedDelivery, notes: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 bg-white dark:bg-stone-800"
                  rows="3"
                  placeholder="Any additional notes"
                />
              </div>

              <div className="flex gap-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => { setShowEditModal(false); setSelectedDelivery(null); }}
                  className="flex-1"
                >
                  Cancel
                </Button>
                <Button type="submit" className="flex-1 bg-red-800 hover:bg-destructive">
                  Save Changes
                </Button>
              </div>

              {/* Divider + Mark Delivered section */}
              <div className="border-t border-stone-100 pt-3">
                <p className="text-xs text-stone-500 dark:text-stone-400 mb-2 flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3 text-[#7A591D] dark:text-[#C89B4B]" />
                  Supplier delivered but forgot to scan QR?
                </p>
                <Button
                  type="button"
                  className="w-full bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white text-sm"
                  onClick={() => {
                    setShowEditModal(false);
                    handleMarkDelivered(selectedDelivery);
                  }}
                >
                  <CheckCircle className="w-4 h-4 mr-2" />
                  Mark as Delivered (Admin Override)
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}
    </div>
  );
};

export default ParcelDelivery;
