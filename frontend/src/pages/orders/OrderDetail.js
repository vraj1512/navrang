import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Badge } from '../../components/ui/badge';
import { get, post } from '../../utils/api';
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
  CheckCircle2
} from 'lucide-react';

const OrderDetail = () => {
  const { id } = useParams();
  const navigate = useNavigate();

  const [order, setOrder] = useState(null);
  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);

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

  const getStatusColor = (status) => {
    const colors = {
      'booked': 'bg-blue-500',
      'in_progress': 'bg-yellow-500',
      'ready': 'bg-green-500',
      'delivered': 'bg-gray-500',
      'on_hold': 'bg-orange-500',
      'cancelled': 'bg-red-500'
    };
    return colors[status] || 'bg-gray-500';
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
      month: 'short',
      year: 'numeric'
    }).format(date);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900 p-4">
        <Card className="p-8 animate-pulse">
          <div className="h-40 bg-gray-200 dark:bg-gray-700 rounded"></div>
        </Card>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900 p-4">
        <Card className="p-8 text-center">
          <p className="text-gray-500">Order not found</p>
          <Button className="mt-4" onClick={() => navigate('/orders')}>
            Back to Orders
          </Button>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 pb-20">
      {/* Header */}
      <div className="bg-white dark:bg-gray-800 shadow-lg sticky top-0 z-10 p-4">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="sm" onClick={() => navigate('/orders')}>
              <ArrowLeft className="h-5 w-5" />
            </Button>
            <div>
              <h1 className="text-xl font-bold text-gray-900 dark:text-white">
                {order.order_number}
              </h1>
              <p className="text-xs text-gray-500">Order Details</p>
            </div>
          </div>
          <Badge className={`${getStatusColor(order.status)} text-white`}>
            {getStatusLabel(order.status)}
          </Badge>
        </div>

        {/* Quick Actions */}
        <div className="flex gap-2 overflow-x-auto scrollbar-hide">
          <Button size="sm" variant="outline" onClick={() => navigate(`/orders/${id}/edit`)}>
            <Edit className="h-4 w-4 mr-1" />
            Edit
          </Button>
          <Button size="sm" variant="outline" onClick={() => navigate(`/orders/${id}/payment`)}>
            <Plus className="h-4 w-4 mr-1" />
            Add Payment
          </Button>
        </div>
      </div>

      <div className="p-4 space-y-4">
        {/* Customer Info */}
        <Card className="p-4">
          <h3 className="font-bold mb-3 text-gray-900 dark:text-white">Customer Information</h3>
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-gray-600 dark:text-gray-400">
              <User className="h-4 w-4" />
              <span>{order.customer_name}</span>
            </div>
            <div className="flex items-center gap-2 text-gray-600 dark:text-gray-400">
              <Phone className="h-4 w-4" />
              <a href={`tel:${order.customer_phone}`} className="text-blue-600 hover:underline">
                {order.customer_phone}
              </a>
            </div>
            <div className="flex items-center gap-2 text-gray-600 dark:text-gray-400">
              <Calendar className="h-4 w-4" />
              <span>Delivery: {formatDate(order.expected_delivery_date)}</span>
            </div>
          </div>
        </Card>

        {/* Order Items */}
        <Card className="p-4">
          <h3 className="font-bold mb-3 text-gray-900 dark:text-white flex items-center gap-2">
            <Package className="h-5 w-5" />
            Order Items ({order.items?.length || 0})
          </h3>
          <div className="space-y-3">
            {order.items && order.items.map((item, idx) => (
              <div key={item.id || idx} className="p-3 bg-gray-50 dark:bg-gray-800 rounded-lg">
                <div className="flex items-start justify-between mb-2">
                  <div>
                    <p className="font-semibold text-gray-900 dark:text-white">{item.item_type}</p>
                    <p className="text-sm text-gray-600 dark:text-gray-400">{item.description}</p>
                  </div>
                  <Badge variant="outline">{item.purity}</Badge>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs mt-2">
                  <div>
                    <p className="text-gray-500">Weight</p>
                    <p className="font-semibold">{item.estimated_weight_grams}g</p>
                  </div>
                  <div>
                    <p className="text-gray-500">Rate</p>
                    <p className="font-semibold">₹{item.locked_gold_rate}/g</p>
                  </div>
                  <div>
                    <p className="text-gray-500">Total</p>
                    <p className="font-semibold">{formatCurrency(item.item_total)}</p>
                  </div>
                </div>
                {item.item_status && (
                  <div className="mt-2 pt-2 border-t dark:border-gray-700">
                    <Badge variant="secondary" className="text-xs">
                      {item.item_status}
                    </Badge>
                  </div>
                )}
              </div>
            ))}
          </div>
        </Card>

        {/* Financial Summary */}
        <Card className="p-4">
          <h3 className="font-bold mb-3 text-gray-900 dark:text-white flex items-center gap-2">
            <IndianRupee className="h-5 w-5" />
            Financial Summary
          </h3>
          <div className="space-y-2">
            <div className="flex justify-between text-gray-600 dark:text-gray-400">
              <span>Subtotal</span>
              <span className="font-semibold">{formatCurrency(order.subtotal || 0)}</span>
            </div>
            {order.discount_amount > 0 && (
              <div className="flex justify-between text-green-600">
                <span>Discount ({order.discount_percent}%)</span>
                <span className="font-semibold">- {formatCurrency(order.discount_amount)}</span>
              </div>
            )}
            <div className="flex justify-between text-lg font-bold text-gray-900 dark:text-white pt-2 border-t dark:border-gray-700">
              <span>Grand Total</span>
              <span>{formatCurrency(order.grand_total)}</span>
            </div>
            <div className="flex justify-between text-green-600 pt-2">
              <span>Total Paid</span>
              <span className="font-semibold">{formatCurrency(order.total_paid)}</span>
            </div>
            <div className="flex justify-between text-orange-600 text-lg font-bold">
              <span>Balance Remaining</span>
              <span>{formatCurrency(order.balance_remaining)}</span>
            </div>
            <div className="mt-3 p-3 bg-blue-50 dark:bg-blue-900/20 rounded-lg">
              <div className="flex items-center justify-between text-sm">
                <span className="text-blue-900 dark:text-blue-100">Payment Progress</span>
                <span className="font-bold text-blue-900 dark:text-blue-100">
                  {order.payment_percentage?.toFixed(1)}%
                </span>
              </div>
              <div className="w-full bg-blue-200 dark:bg-blue-800 rounded-full h-2 mt-2">
                <div
                  className="bg-blue-600 h-2 rounded-full transition-all"
                  style={{ width: `${Math.min(order.payment_percentage || 0, 100)}%` }}
                ></div>
              </div>
            </div>
          </div>
        </Card>

        {/* Payment History */}
        {payments.length > 0 && (
          <Card className="p-4">
            <h3 className="font-bold mb-3 text-gray-900 dark:text-white">Payment History</h3>
            <div className="space-y-3">
              {payments.map(payment => (
                <div key={payment.id} className="p-3 bg-gray-50 dark:bg-gray-800 rounded-lg">
                  <div className="flex items-center justify-between mb-2">
                    <div>
                      <p className="font-semibold text-green-600">{formatCurrency(payment.amount)}</p>
                      <p className="text-xs text-gray-500">{payment.receipt_number}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm text-gray-600 dark:text-gray-400">{formatDate(payment.payment_date)}</p>
                      <Badge variant="outline" className="text-xs mt-1">{payment.payment_method}</Badge>
                    </div>
                  </div>
                  {payment.pdf_generated && (
                    <Button size="sm" variant="ghost" className="w-full mt-2">
                      <Download className="h-4 w-4 mr-2" />
                      Download Receipt
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </Card>
        )}

        {/* Add Payment Button */}
        <Button
          className="w-full h-12 bg-gradient-to-r from-green-500 to-emerald-500 hover:from-green-600 hover:to-emerald-600 text-white font-semibold"
          onClick={() => navigate(`/orders/${id}/payment`)}
        >
          <Plus className="h-5 w-5 mr-2" />
          Add Payment
        </Button>
      </div>
    </div>
  );
};

export default OrderDetail;
