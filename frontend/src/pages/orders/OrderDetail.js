import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Badge } from '../../components/ui/badge';
import { Input } from '../../components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../../components/ui/dialog';
import { get, post } from '../../utils/api';
import apiClient from '../../utils/api';
import {
  ArrowLeft,
  User,
  Phone,
  Calendar,
  IndianRupee,
  Package,
  Edit,
  Download,
  Plus,
  CheckCircle2,
  Star,
  MapPin,
  Image as ImageIcon
} from 'lucide-react';

/**
 * 🏆 LUXURY GOLD ORDER DETAIL - Premium order showcase
 *
 * Features:
 * - Comprehensive order information display
 * - Customer details with contact options
 * - Item-wise breakdown with gold rates
 * - Financial summary with GST/Hallmark
 * - Payment history and progress tracking
 * - Elegant gold jewellery theme
 */
const OrderDetail = () => {
  const { id } = useParams();
  const navigate = useNavigate();

  const [order, setOrder] = useState(null);
  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [paymentForm, setPaymentForm] = useState({
    amount: '',
    payment_method: 'cash',
    notes: ''
  });
  const [submittingPayment, setSubmittingPayment] = useState(false);
  const [showStatusModal, setShowStatusModal] = useState(false);
  const [statusForm, setStatusForm] = useState({
    new_status: '',
    karigar_name: '',
    notes: ''
  });
  const [updatingStatus, setUpdatingStatus] = useState(false);

  useEffect(() => {
    fetchOrderDetail();
    fetchPayments();
  }, [id]);

  const fetchOrderDetail = async () => {
    try {
      setLoading(true);
      const response = await get(`/orders/${id}`);
      setOrder(response.data);
    } catch (error) {
      console.error('Error fetching order:', error);
      toast.error('Failed to load order details');
    } finally {
      setLoading(false);
    }
  };

  const fetchPayments = async () => {
    try {
      const response = await get(`/orders/${id}/payments`);
      setPayments(response.data.payments || []);
    } catch (error) {
      console.error('Error fetching payments:', error);
    }
  };

  const handleAddPayment = async (e) => {
    e.preventDefault();

    if (!paymentForm.amount || parseFloat(paymentForm.amount) <= 0) {
      toast.error('Please enter a valid payment amount');
      return;
    }

    try {
      setSubmittingPayment(true);
      await post(`/orders/${id}/payments`, {
        amount: parseFloat(paymentForm.amount),
        payment_method: paymentForm.payment_method,
        notes: paymentForm.notes
      });

      toast.success('Payment added successfully!');

      // Reset form and close modal
      setPaymentForm({
        amount: '',
        payment_method: 'cash',
        notes: ''
      });
      setShowPaymentModal(false);

      // Refresh order and payments
      fetchOrderDetail();
      fetchPayments();
    } catch (error) {
      console.error('Error adding payment:', error);
      toast.error(error.response?.data?.detail || 'Failed to add payment');
    } finally {
      setSubmittingPayment(false);
    }
  };

  const handleStatusChange = async (e) => {
    e.preventDefault();

    if (!statusForm.new_status) {
      toast.error('Please select a status');
      return;
    }

    // Validate karigar for in_progress status
    if (statusForm.new_status === 'in_progress' && !statusForm.karigar_name) {
      toast.error('Karigar name is required when moving to production');
      return;
    }

    try {
      setUpdatingStatus(true);

      await apiClient.patch(`/orders/${id}/status`, null, {
        params: {
          new_status: statusForm.new_status,
          karigar_name: statusForm.karigar_name || undefined,
          notes: statusForm.notes || undefined
        }
      });

      toast.success('Order status updated successfully!');

      // Reset form and close modal
      setStatusForm({
        new_status: '',
        karigar_name: '',
        notes: ''
      });
      setShowStatusModal(false);

      // Refresh order
      fetchOrderDetail();
    } catch (error) {
      console.error('Error updating status:', error);
      toast.error(error.response?.data?.detail || 'Failed to update status');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const getStatusColor = (status) => {
    const colors = {
      'booked': 'bg-gradient-to-r from-blue-500 to-blue-600',
      'in_progress': 'bg-gradient-to-r from-emerald-500 to-yellow-500',
      'ready': 'bg-gradient-to-r from-green-500 to-emerald-500',
      'delivered': 'bg-gradient-to-r from-gray-500 to-gray-600',
      'on_hold': 'bg-gradient-to-r from-orange-500 to-orange-600',
      'cancelled': 'bg-gradient-to-r from-red-500 to-red-600'
    };
    return colors[status] || 'bg-gradient-to-r from-gray-500 to-gray-600';
  };

  const getStatusLabel = (status) => {
    const labels = {
      'booked': 'Booked',
      'in_progress': 'In Progress',
      'ready': 'Ready',
      'delivered': 'Delivered',
      'on_hold': 'On Hold',
      'cancelled': 'Cancelled'
    };
    return labels[status] || status;
  };

  const formatCurrency = (amount) => {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0
    }).format(amount);
  };

  const formatDate = (dateString) => {
    if (!dateString) return 'N/A';
    const date = new Date(dateString);
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'long',
      year: 'numeric'
    }).format(date);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-br bg-gray-50 p-4">
        <Card className="p-8 animate-pulse bg-white/80 border-gray-200">
          <div className="h-40 bg-gradient-to-r from-emerald-100 to-yellow-100 rounded"></div>
        </Card>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="min-h-screen bg-gradient-to-br bg-gray-50 p-4">
        <Card className="p-8 text-center bg-white/80 backdrop-blur-sm border-gray-200">
          <div className="bg-gradient-to-br from-emerald-100 to-yellow-100 w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4">
            <Package className="h-8 w-8 text-emerald-600" />
          </div>
          <p className="text-emerald-900 font-semibold mb-4">Order not found</p>
          <Button
            onClick={() => navigate('/orders')}
            className="bg-gradient-to-r from-emerald-600 to-yellow-600 hover:from-emerald-700 hover:to-yellow-700 text-white font-bold"
          >
            Back to Orders
          </Button>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br bg-gray-50 dark:from-gray-900 dark:bg-gray-900 dark:to-gray-900 pb-20">
      {/* 🏆 LUXURY GOLD HEADER */}
      <div className="bg-gradient-to-r from-emerald-600 to-emerald-700 shadow-2xl sticky top-0 z-10">
        <div className="p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-3">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => navigate('/orders')}
                className="text-white hover:bg-white/20 backdrop-blur-sm"
              >
                <ArrowLeft className="h-5 w-5" />
              </Button>
              <div className="flex items-center gap-3">
                <div className="bg-white/20 backdrop-blur-sm p-2 rounded-xl">
                  <CheckCircle2 className="h-6 w-6 text-white animate-pulse" />
                </div>
                <div>
                  <h1 className="text-xl font-bold text-white drop-shadow-lg flex items-center gap-2">
                    {order.order_number}
                    <Star className="h-4 w-4 text-yellow-200 animate-pulse" />
                  </h1>
                  <p className="text-xs text-emerald-100">Premium Jewellery Order</p>
                </div>
              </div>
            </div>
            <Badge className={`${getStatusColor(order.status)} text-white border-0 shadow-lg font-bold`}>
              {getStatusLabel(order.status)}
            </Badge>
          </div>

          {/* Quick Actions */}
          <div className="flex gap-2 overflow-x-auto scrollbar-hide">
            <Button
              size="sm"
              onClick={() => setShowStatusModal(true)}
              className="bg-gradient-to-r from-purple-500 to-purple-600 text-white hover:from-purple-600 hover:to-purple-700 font-semibold"
            >
              <Star className="h-4 w-4 mr-1" />
              Change Status
            </Button>
            <Button
              size="sm"
              onClick={() => navigate(`/orders/${id}/edit`)}
              className="bg-white/90 text-emerald-700 hover:bg-white font-semibold"
            >
              <Edit className="h-4 w-4 mr-1" />
              Edit Order
            </Button>
            <Button
              size="sm"
              onClick={() => setShowPaymentModal(true)}
              className="bg-white/90 text-emerald-700 hover:bg-white font-semibold"
            >
              <Plus className="h-4 w-4 mr-1" />
              Add Payment
            </Button>
          </div>
        </div>
      </div>

      <div className="p-4 space-y-4">
        {/* Customer Info - Premium Card */}
        <Card className="p-5 bg-gradient-to-br from-white via-amber-50/30 to-yellow-50/30 backdrop-blur-sm border-2 border-gray-200 shadow-xl">
          <h3 className="font-bold mb-4 text-emerald-900 flex items-center gap-2">
            <div className="bg-gradient-to-br from-emerald-100 to-yellow-100 p-2 rounded-lg">
              <User className="h-5 w-5 text-emerald-600" />
            </div>
            Customer Information
          </h3>
          <div className="space-y-3">
            <div className="flex items-center gap-3 p-3 bg-white/60 rounded-lg border border-gray-200">
              <User className="h-5 w-5 text-emerald-600" />
              <div>
                <p className="text-xs text-emerald-700">Name</p>
                <p className="font-bold text-emerald-900">{order.customer_name}</p>
              </div>
            </div>
            <div className="flex items-center gap-3 p-3 bg-white/60 rounded-lg border border-gray-200">
              <Phone className="h-5 w-5 text-emerald-600" />
              <div>
                <p className="text-xs text-emerald-700">Phone</p>
                <a
                  href={`tel:${order.customer_phone}`}
                  className="font-bold text-blue-600 hover:underline"
                >
                  {order.customer_phone}
                </a>
              </div>
            </div>
            <div className="flex items-center gap-3 p-3 bg-gradient-to-r from-emerald-100 to-yellow-100 rounded-lg border border-gray-300">
              <Calendar className="h-5 w-5 text-emerald-700" />
              <div>
                <p className="text-xs text-emerald-700">Expected Delivery</p>
                <p className="font-bold text-emerald-900">{formatDate(order.expected_delivery_date)}</p>
              </div>
            </div>
          </div>
        </Card>

        {/* Order Items - Showcase Design */}
        <Card className="p-5 bg-white/80 backdrop-blur-sm border-2 border-gray-200 shadow-xl">
          <h3 className="font-bold mb-4 text-emerald-900 flex items-center gap-2">
            <div className="bg-gradient-to-br from-emerald-100 to-yellow-100 p-2 rounded-lg">
              <Package className="h-5 w-5 text-emerald-600" />
            </div>
            Order Items ({order.items?.length || 0})
          </h3>
          <div className="space-y-3">
            {order.items && order.items.map((item, idx) => (
              <div
                key={item.id || idx}
                className="p-4 bg-gradient-to-br bg-gray-50 rounded-xl border-2 border-gray-200 hover:border-gray-400 transition-all duration-300 hover:shadow-lg"
              >
                <div className="flex items-start justify-between mb-3">
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      <p className="font-bold text-lg text-emerald-900">{item.item_type}</p>
                    </div>
                    <p className="text-sm text-emerald-700">{item.description}</p>
                  </div>
                  <Badge className="bg-gradient-to-r from-emerald-500 to-yellow-500 text-white border-0 shadow-md">
                    {item.purity}
                  </Badge>
                </div>
                <div className="grid grid-cols-3 gap-3 mt-3">
                  <div className="text-center p-2 bg-white/60 rounded-lg border border-gray-200">
                    <p className="text-xs text-emerald-700">Weight</p>
                    <p className="font-bold text-emerald-900">{item.estimated_weight_grams}g</p>
                  </div>
                  <div className="text-center p-2 bg-white/60 rounded-lg border border-gray-200">
                    <p className="text-xs text-emerald-700">Rate</p>
                    <p className="font-bold text-emerald-900">₹{item.locked_gold_rate}/g</p>
                  </div>
                  <div className="text-center p-2 bg-gradient-to-r from-emerald-100 to-yellow-100 rounded-lg border border-gray-300">
                    <p className="text-xs text-emerald-700">Total</p>
                    <p className="font-bold text-emerald-900">{formatCurrency(item.item_total)}</p>
                  </div>
                </div>

                {/* Item Design Images Gallery */}
                {item.design_images && item.design_images.length > 0 && (
                  <div className="mt-4 pt-3 border-t border-gray-200">
                    <p className="text-xs text-emerald-700 font-semibold mb-2 flex items-center gap-1">
                      <ImageIcon className="h-3 w-3" />
                      Design Images ({item.design_images.length})
                    </p>
                    <div className="grid grid-cols-4 gap-2">
                      {item.design_images.map((imageUrl, imgIdx) => (
                        <div key={imgIdx} className="relative group">
                          <img
                            src={`${process.env.REACT_APP_BACKEND_URL}${imageUrl}`}
                            alt={`${item.item_type} design ${imgIdx + 1}`}
                            className="w-full aspect-square object-cover rounded-lg border-2 border-emerald-500 shadow-md cursor-pointer hover:scale-105 transition-transform"
                            onClick={() => window.open(`${process.env.REACT_APP_BACKEND_URL}${imageUrl}`, '_blank')}
                          />
                          <div className="absolute bottom-0 left-0 right-0 bg-black/70 text-white text-xs px-1 py-0.5 text-center rounded-b-lg">
                            {imgIdx + 1}/{item.design_images.length}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {item.item_status && (
                  <div className="mt-3 pt-3 border-t-2 border-gray-200">
                    <Badge variant="secondary" className="text-xs bg-emerald-100 text-emerald-700 border-gray-300">
                      Status: {item.item_status}
                    </Badge>
                  </div>
                )}
              </div>
            ))}
          </div>
        </Card>

        {/* Financial Summary - Premium Gold Card */}
        <Card className="p-5 bg-gradient-to-br from-emerald-500 to-emerald-600 border-0 shadow-2xl">
          <h3 className="font-bold mb-4 text-white flex items-center gap-2 drop-shadow-lg">
            <div className="bg-white/20 backdrop-blur-sm p-2 rounded-lg">
              <IndianRupee className="h-5 w-5 text-white" />
            </div>
            Financial Summary
          </h3>
          <div className="space-y-3 text-white">
            <div className="flex justify-between text-emerald-100">
              <span>Subtotal</span>
              <span className="font-semibold">{formatCurrency(order.subtotal || 0)}</span>
            </div>
            {order.discount_amount > 0 && (
              <div className="flex justify-between text-yellow-100">
                <span>Discount {order.discount_percent && `(${order.discount_percent}%)`}</span>
                <span className="font-semibold">- {formatCurrency(order.discount_amount)}</span>
              </div>
            )}
            <div className="flex justify-between text-emerald-100">
              <span>After Discount</span>
              <span className="font-semibold">{formatCurrency((order.subtotal || 0) - (order.discount_amount || 0))}</span>
            </div>
            {order.gst_applicable ? (
              <>
                <div className="flex justify-between text-green-100">
                  <span>CGST (1.5%)</span>
                  <span className="font-semibold">{formatCurrency(order.cgst || 0)}</span>
                </div>
                <div className="flex justify-between text-green-100">
                  <span>SGST (1.5%)</span>
                  <span className="font-semibold">{formatCurrency(order.sgst || 0)}</span>
                </div>
              </>
            ) : order.hallmark_charges > 0 && (
              <div className="flex justify-between text-emerald-100">
                <span>Hallmark Charges</span>
                <span className="font-semibold">+ {formatCurrency(order.hallmark_charges)}</span>
              </div>
            )}
            <div className="flex justify-between text-2xl font-bold pt-3 border-t-2 border-white/30 drop-shadow-lg">
              <span className="flex items-center gap-2">
                <CheckCircle2 className="h-6 w-6 animate-pulse" />
                GRAND TOTAL
              </span>
              <span>{formatCurrency(order.grand_total)}</span>
            </div>
            <div className="flex justify-between text-green-100 pt-3 border-t border-white/20">
              <span>Total Paid</span>
              <span className="font-semibold">{formatCurrency(order.total_paid)}</span>
            </div>
            <div className="flex justify-between text-xl font-bold text-white">
              <span>Balance Remaining</span>
              <span>{formatCurrency(order.balance_remaining)}</span>
            </div>

            {/* Payment Progress */}
            <div className="mt-4 p-4 bg-white/20 backdrop-blur-sm rounded-lg">
              <div className="flex items-center justify-between text-sm mb-2">
                <span className="text-white font-semibold">Payment Progress</span>
                <span className="font-bold text-white drop-shadow">
                  {order.payment_percentage?.toFixed(1)}%
                </span>
              </div>
              <div className="w-full bg-white/30 rounded-full h-3 overflow-hidden">
                <div
                  className="bg-gradient-to-r from-white via-emerald-100 to-white h-3 rounded-full transition-all duration-500 shadow-lg"
                  style={{ width: `${Math.min(order.payment_percentage || 0, 100)}%` }}
                ></div>
              </div>
            </div>
          </div>
        </Card>

        {/* Payment History */}
        {payments.length > 0 && (
          <Card className="p-5 bg-white/80 backdrop-blur-sm border-2 border-gray-200 shadow-xl">
            <h3 className="font-bold mb-4 text-emerald-900 flex items-center gap-2">
              <div className="bg-gradient-to-br from-green-100 to-emerald-100 p-2 rounded-lg">
                <CheckCircle2 className="h-5 w-5 text-green-600" />
              </div>
              Payment History ({payments.length})
            </h3>
            <div className="space-y-3">
              {payments.map(payment => (
                <div
                  key={payment.id}
                  className="p-4 bg-gradient-to-br from-green-50 to-emerald-50 rounded-lg border-2 border-green-200"
                >
                  <div className="flex items-center justify-between mb-2">
                    <div>
                      <p className="font-bold text-xl text-green-700">{formatCurrency(payment.amount)}</p>
                      <p className="text-xs text-green-600 mt-1">{payment.receipt_number}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm text-green-700 font-semibold">{formatDate(payment.payment_date)}</p>
                      <Badge className="bg-green-600 text-white text-xs mt-1 border-0">
                        {payment.payment_method}
                      </Badge>
                    </div>
                  </div>
                  {payment.notes && (
                    <p className="text-xs text-green-600 mt-2 p-2 bg-white/60 rounded border border-green-200">
                      {payment.notes}
                    </p>
                  )}
                  {payment.pdf_generated && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="w-full mt-3 border-green-300 text-green-700 hover:bg-green-50"
                    >
                      <Download className="h-4 w-4 mr-2" />
                      Download Receipt
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </Card>
        )}

        {/* Add Payment Button - Prominent CTA */}
        <Button
          className="w-full h-14 bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-700 hover:to-emerald-700 text-white font-bold shadow-2xl text-lg"
          onClick={() => setShowPaymentModal(true)}
        >
          <Plus className="h-6 w-6 mr-2" />
          Add Payment
        </Button>

        {/* Payment Modal */}
        <Dialog open={showPaymentModal} onOpenChange={setShowPaymentModal}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="text-emerald-900">Add Payment</DialogTitle>
              <DialogDescription>
                Add a payment for order {order?.order_number}. Balance remaining: {formatCurrency(order?.balance_remaining || 0)}
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleAddPayment} className="space-y-4 mt-4">
              {/* Amount */}
              <div>
                <label className="block text-sm font-semibold text-emerald-900 mb-2">
                  Payment Amount *
                </label>
                <div className="relative">
                  <IndianRupee className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-emerald-600" />
                  <Input
                    type="number"
                    step="0.01"
                    placeholder="Enter amount"
                    value={paymentForm.amount}
                    onChange={(e) => setPaymentForm({ ...paymentForm, amount: e.target.value })}
                    className="pl-10"
                    required
                  />
                </div>
                <p className="text-xs text-gray-500 mt-1">
                  Maximum: {formatCurrency(order?.balance_remaining || 0)}
                </p>
              </div>

              {/* Payment Method */}
              <div>
                <label className="block text-sm font-semibold text-emerald-900 mb-2">
                  Payment Method *
                </label>
                <select
                  value={paymentForm.payment_method}
                  onChange={(e) => setPaymentForm({ ...paymentForm, payment_method: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  required
                >
                  <option value="cash">Cash</option>
                  <option value="card">Card</option>
                  <option value="upi">UPI</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="cheque">Cheque</option>
                </select>
              </div>

              {/* Notes */}
              <div>
                <label className="block text-sm font-semibold text-emerald-900 mb-2">
                  Notes (Optional)
                </label>
                <textarea
                  placeholder="Payment notes or remarks"
                  value={paymentForm.notes}
                  onChange={(e) => setPaymentForm({ ...paymentForm, notes: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-500 resize-none"
                  rows={3}
                />
              </div>

              {/* Submit Buttons */}
              <div className="flex gap-3 pt-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowPaymentModal(false)}
                  className="flex-1"
                  disabled={submittingPayment}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  className="flex-1 bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-700 hover:to-emerald-700 text-white"
                  disabled={submittingPayment}
                >
                  {submittingPayment ? 'Adding...' : 'Add Payment'}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>

        {/* Status Change Modal */}
        <Dialog open={showStatusModal} onOpenChange={setShowStatusModal}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="text-emerald-900">Change Order Status</DialogTitle>
              <DialogDescription>
                Update order {order?.order_number} status. Current: <strong>{order?.status}</strong>
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleStatusChange} className="space-y-4 mt-4">
              {/* New Status */}
              <div>
                <label className="block text-sm font-semibold text-emerald-900 mb-2">
                  New Status *
                </label>
                <select
                  value={statusForm.new_status}
                  onChange={(e) => setStatusForm({ ...statusForm, new_status: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  required
                >
                  <option value="">Select status...</option>
                  <option value="booked">Booked</option>
                  <option value="in_progress">In Production</option>
                  <option value="ready">Ready for Delivery</option>
                  <option value="delivered">Delivered</option>
                  <option value="on_hold">On Hold</option>
                  <option value="cancelled">Cancelled</option>
                  <option value="dispute">Dispute</option>
                </select>
              </div>

              {/* Karigar Name (only for in_progress) */}
              {statusForm.new_status === 'in_progress' && (
                <div>
                  <label className="block text-sm font-semibold text-emerald-900 mb-2">
                    Karigar Name *
                  </label>
                  <Input
                    type="text"
                    placeholder="Enter karigar name"
                    value={statusForm.karigar_name}
                    onChange={(e) => setStatusForm({ ...statusForm, karigar_name: e.target.value })}
                    className="w-full"
                    required
                  />
                  <p className="text-xs text-gray-500 mt-1">
                    Required when moving to production
                  </p>
                </div>
              )}

              {/* Notes */}
              <div>
                <label className="block text-sm font-semibold text-emerald-900 mb-2">
                  Notes (Optional)
                </label>
                <textarea
                  placeholder="Reason for status change..."
                  value={statusForm.notes}
                  onChange={(e) => setStatusForm({ ...statusForm, notes: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-500 resize-none"
                  rows={3}
                />
              </div>

              {/* Submit Buttons */}
              <div className="flex gap-3 pt-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowStatusModal(false)}
                  className="flex-1"
                  disabled={updatingStatus}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  className="flex-1 bg-gradient-to-r from-purple-500 to-purple-600 hover:from-purple-600 hover:to-purple-700 text-white"
                  disabled={updatingStatus}
                >
                  {updatingStatus ? 'Updating...' : 'Change Status'}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
};

export default OrderDetail;
