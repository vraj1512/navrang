import React, { useState, useEffect } from 'react';
import { get, post, put } from '../utils/api';
import { Card } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Badge } from '../components/ui/badge';
import {
  Truck,
  Plus,
  Search,
  MapPin,
  Smartphone,
  User,
  Clock,
  Edit,
  Filter,
  CheckCircle,
  XCircle
} from 'lucide-react';

const DeliveryManagement = () => {
  const [deliveries, setDeliveries] = useState([]);
  const [filteredDeliveries, setFilteredDeliveries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [showAddModal, setShowAddModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [selectedDelivery, setSelectedDelivery] = useState(null);
  const [showMapView, setShowMapView] = useState(false);

  // Add delivery form state
  const [addForm, setAddForm] = useState({
    supplier_name: '',
    type: 'settlement',
    amount: '',
    fine_metal_returned: '',
    courier: '',
    notes: ''
  });

  // Fetch all deliveries with tracking details
  const fetchDeliveries = async () => {
    try {
      setLoading(true);
      const res = await get('/delivery/all');
      setDeliveries(res.data.deliveries);
      setFilteredDeliveries(res.data.deliveries);
    } catch (err) {
      setError('Failed to fetch deliveries');
      console.error('Error fetching deliveries:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDeliveries();
  }, []);

  // Filter deliveries
  useEffect(() => {
    let filtered = deliveries;

    // Search filter
    if (searchTerm) {
      filtered = filtered.filter(d =>
        d.supplier_name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        d.id?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        d.courier?.toLowerCase().includes(searchTerm.toLowerCase())
      );
    }

    // Status filter
    if (statusFilter !== 'all') {
      filtered = filtered.filter(d => d.delivery_status === statusFilter);
    }

    // Type filter
    if (typeFilter !== 'all') {
      filtered = filtered.filter(d => d.type === typeFilter);
    }

    setFilteredDeliveries(filtered);
  }, [deliveries, searchTerm, statusFilter, typeFilter]);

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
      setAddForm({
        supplier_name: '',
        type: 'settlement',
        amount: '',
        fine_metal_returned: '',
        courier: '',
        notes: ''
      });
      fetchDeliveries();
    } catch (err) {
      alert('Failed to add delivery: ' + (err.response?.data?.detail || err.message));
    }
  };

  // Handle edit delivery
  const handleEditDelivery = async (e) => {
    e.preventDefault();

    const endpoint = `/delivery/${selectedDelivery.type}/${selectedDelivery.id}`;
    const payload = {
      courier: selectedDelivery.courier,
      notes: selectedDelivery.notes
    };

    try {
      await put(endpoint, payload);
      setShowEditModal(false);
      setSelectedDelivery(null);
      fetchDeliveries();
    } catch (err) {
      alert('Failed to update delivery: ' + (err.response?.data?.detail || err.message));
    }
  };

  // Format tracking data display
  const renderTrackingInfo = (delivery) => {
    if (!delivery.delivery_tracking) {
      return <span className="text-gray-400">No tracking data</span>;
    }

    const tracking = delivery.delivery_tracking;

    return (
      <div className="space-y-2 text-sm">
        {tracking.server_ip && (
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-blue-600" />
            <span className="font-medium">IP:</span>
            <span className="font-mono text-xs">{tracking.server_ip}</span>
          </div>
        )}
        {tracking.gps_lat && tracking.gps_lng && (
          <div className="flex items-center gap-2">
            <MapPin className="w-4 h-4 text-green-600" />
            <span className="font-medium">GPS:</span>
            <span className="font-mono text-xs">
              {tracking.gps_lat?.toFixed(6)}, {tracking.gps_lng?.toFixed(6)}
            </span>
          </div>
        )}
        {tracking.device && (
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-purple-600" />
            <span className="font-mono text-xs truncate max-w-[200px]">
              {tracking.device.substring(0, 50)}...
            </span>
          </div>
        )}
        {tracking.captured_at && (
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-gray-600" />
            <span className="text-xs">
              {new Date(tracking.captured_at).toLocaleString()}
            </span>
          </div>
        )}
      </div>
    );
  };

  // Summary stats
  const stats = {
    total: deliveries.length,
    pending: deliveries.filter(d => d.delivery_status === 'pending').length,
    delivered: deliveries.filter(d => d.delivery_status === 'delivered').length,
    withTracking: deliveries.filter(d => d.delivery_tracking).length
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-red-800"></div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Delivery Management</h1>
          <p className="text-gray-600 mt-1">Manage all deliveries with tracking details</p>
        </div>
        <Button
          onClick={() => setShowAddModal(true)}
          className="bg-red-800 hover:bg-red-700"
        >
          <Plus className="w-4 h-4 mr-2" />
          Add Delivery
        </Button>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card className="p-6">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-gray-600 text-sm">Total Deliveries</p>
              <p className="text-3xl font-bold text-gray-900">{stats.total}</p>
            </div>
            <Truck className="w-10 h-10 text-red-800" />
          </div>
        </Card>

        <Card className="p-6">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-gray-600 text-sm">Pending</p>
              <p className="text-3xl font-bold text-orange-600">{stats.pending}</p>
            </div>
            <Clock className="w-10 h-10 text-orange-600" />
          </div>
        </Card>

        <Card className="p-6">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-gray-600 text-sm">Delivered</p>
              <p className="text-3xl font-bold text-green-600">{stats.delivered}</p>
            </div>
            <CheckCircle className="w-10 h-10 text-green-600" />
          </div>
        </Card>

        <Card className="p-6">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-gray-600 text-sm">With GPS Tracking</p>
              <p className="text-3xl font-bold text-blue-600">{stats.withTracking}</p>
            </div>
            <MapPin className="w-10 h-10 text-blue-600" />
          </div>
        </Card>
      </div>

      {/* Filters */}
      <Card className="p-4">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="relative">
            <Search className="absolute left-3 top-3 w-4 h-4 text-gray-400" />
            <Input
              placeholder="Search deliveries..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-10"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="border rounded-lg px-3 py-2"
          >
            <option value="all">All Statuses</option>
            <option value="pending">Pending</option>
            <option value="delivered">Delivered</option>
          </select>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="border rounded-lg px-3 py-2"
          >
            <option value="all">All Types</option>
            <option value="settlement">Settlements</option>
            <option value="supplier_return">Returns</option>
          </select>

          <Button
            variant="outline"
            onClick={() => setShowMapView(!showMapView)}
            className="w-full"
          >
            <MapPin className="w-4 h-4 mr-2" />
            {showMapView ? 'Hide Map' : 'Show Map'}
          </Button>
        </div>
      </Card>

      {/* Map View */}
      {showMapView && (
        <Card className="p-6">
          <h3 className="text-lg font-semibold mb-4">GPS Location Map</h3>
          <div className="bg-gray-100 rounded-lg h-96 flex items-center justify-center">
            <p className="text-gray-500">
              Map integration coming soon. Found {deliveries.filter(d => d.delivery_tracking?.gps_lat).length} deliveries with GPS coordinates.
            </p>
          </div>
        </Card>
      )}

      {/* Deliveries Table */}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50 border-b">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Voucher ID</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Supplier</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Type</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Amount</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Courier</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Status</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Confirmed By</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Tracking</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {filteredDeliveries.map((delivery) => (
                <tr key={delivery.id} className="hover:bg-gray-50">
                  <td className="px-6 py-4 whitespace-nowrap font-mono text-sm">
                    {delivery.id?.slice(-6).toUpperCase()}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    <div className="flex items-center">
                      <User className="w-4 h-4 mr-2 text-gray-400" />
                      {delivery.supplier_name}
                    </div>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    <Badge variant={delivery.type === 'settlement' ? 'default' : 'secondary'}>
                      {delivery.type === 'settlement' ? 'Settlement' : 'Return'}
                    </Badge>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm">
                    {delivery.type === 'settlement'
                      ? `${delivery.amount || 0} gm`
                      : `${delivery.fine_metal_returned || 0} gm`
                    }
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm">
                    {delivery.courier || '-'}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    {delivery.delivery_status === 'delivered' ? (
                      <CheckCircle className="w-5 h-5 text-green-600" />
                    ) : (
                      <XCircle className="w-5 h-5 text-orange-600" />
                    )}
                  </td>
                  <td className="px-6 py-4 text-sm">
                    {delivery.delivery_confirmed_by || '-'}
                  </td>
                  <td className="px-6 py-4">
                    {renderTrackingInfo(delivery)}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm">
                    {delivery.delivery_status === 'pending' && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setSelectedDelivery(delivery);
                          setShowEditModal(true);
                        }}
                      >
                        <Edit className="w-4 h-4" />
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {filteredDeliveries.length === 0 && (
          <div className="text-center py-12">
            <Truck className="w-12 h-12 text-gray-300 mx-auto mb-4" />
            <p className="text-gray-500">No deliveries found</p>
          </div>
        )}
      </Card>

      {/* Add Delivery Modal */}
      {showAddModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <Card className="w-full max-w-md p-6 max-h-[90vh] overflow-y-auto">
            <h2 className="text-xl font-bold mb-4">Add Manual Delivery</h2>
            <form onSubmit={handleAddDelivery} className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1">Supplier Name *</label>
                <Input
                  required
                  value={addForm.supplier_name}
                  onChange={(e) => setAddForm({...addForm, supplier_name: e.target.value})}
                  placeholder="Enter supplier name"
                />
              </div>

              <div>
                <label className="block text-sm font-medium mb-1">Type *</label>
                <select
                  value={addForm.type}
                  onChange={(e) => setAddForm({...addForm, type: e.target.value})}
                  className="w-full border rounded-lg px-3 py-2"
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
                    onChange={(e) => setAddForm({...addForm, amount: e.target.value})}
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
                    onChange={(e) => setAddForm({...addForm, fine_metal_returned: e.target.value})}
                    placeholder="0.000"
                  />
                </div>
              )}

              <div>
                <label className="block text-sm font-medium mb-1">Courier</label>
                <Input
                  value={addForm.courier}
                  onChange={(e) => setAddForm({...addForm, courier: e.target.value})}
                  placeholder="Enter courier name"
                />
              </div>

              <div>
                <label className="block text-sm font-medium mb-1">Notes</label>
                <textarea
                  value={addForm.notes}
                  onChange={(e) => setAddForm({...addForm, notes: e.target.value})}
                  className="w-full border rounded-lg px-3 py-2"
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
                <Button type="submit" className="flex-1 bg-red-800 hover:bg-red-700">
                  Add Delivery
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* Edit Delivery Modal */}
      {showEditModal && selectedDelivery && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <Card className="w-full max-w-md p-6">
            <h2 className="text-xl font-bold mb-4">Edit Delivery</h2>
            <form onSubmit={handleEditDelivery} className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1">Supplier</label>
                <Input value={selectedDelivery.supplier_name} disabled />
              </div>

              <div>
                <label className="block text-sm font-medium mb-1">Courier</label>
                <Input
                  value={selectedDelivery.courier || ''}
                  onChange={(e) => setSelectedDelivery({...selectedDelivery, courier: e.target.value})}
                  placeholder="Enter courier name"
                />
              </div>

              <div>
                <label className="block text-sm font-medium mb-1">Notes</label>
                <textarea
                  value={selectedDelivery.notes || ''}
                  onChange={(e) => setSelectedDelivery({...selectedDelivery, notes: e.target.value})}
                  className="w-full border rounded-lg px-3 py-2"
                  rows="3"
                  placeholder="Any additional notes"
                />
              </div>

              <div className="flex gap-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setShowEditModal(false);
                    setSelectedDelivery(null);
                  }}
                  className="flex-1"
                >
                  Cancel
                </Button>
                <Button type="submit" className="flex-1 bg-red-800 hover:bg-red-700">
                  Save Changes
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}
    </div>
  );
};

export default DeliveryManagement;
