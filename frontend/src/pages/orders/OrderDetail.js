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
  CheckCircle2,
  Crown,
  Sparkles,
  MapPin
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
      'booked': 'bg-gradient-to-r from-blue-500 to-blue-600',
      'in_progress': 'bg-gradient-to-r from-amber-500 to-yellow-500',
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
      <div className="min-h-screen bg-gradient-to-br from-amber-50 via-yellow-50 to-amber-50 p-4">
        <Card className="p-8 animate-pulse bg-white/80 border-amber-200">
          <div className="h-40 bg-gradient-to-r from-amber-100 to-yellow-100 rounded"></div>
        </Card>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-amber-50 via-yellow-50 to-amber-50 p-4">
        <Card className="p-8 text-center bg-white/80 backdrop-blur-sm border-amber-200">
          <div className="bg-gradient-to-br from-amber-100 to-yellow-100 w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4">
            <Package className="h-8 w-8 text-amber-600" />
          </div>
          <p className="text-amber-900 font-semibold mb-4">Order not found</p>
          <Button
            onClick={() => navigate('/orders')}
            className="bg-gradient-to-r from-amber-600 to-yellow-600 hover:from-amber-700 hover:to-yellow-700 text-white font-bold"
          >
            Back to Orders
          </Button>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-amber-50 via-yellow-50 to-amber-50 dark:from-gray-900 dark:via-amber-900/10 dark:to-gray-900 pb-20">
      {/* 🏆 LUXURY GOLD HEADER */}
      <div className="bg-gradient-to-r from-amber-600 via-yellow-500 to-amber-600 shadow-2xl sticky top-0 z-10">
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
                  <Crown className="h-6 w-6 text-white animate-pulse" />
                </div>
                <div>
                  <h1 className="text-xl font-bold text-white drop-shadow-lg flex items-center gap-2">
                    {order.order_number}
                    <Sparkles className="h-4 w-4 text-yellow-200 animate-pulse" />
                  </h1>
                  <p className="text-xs text-amber-100">Premium Jewellery Order</p>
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
              onClick={() => navigate(`/orders/${id}/edit`)}
              className="bg-white/90 text-amber-700 hover:bg-white font-semibold"
            >
              <Edit className="h-4 w-4 mr-1" />
              Edit Order
            </Button>
            <Button
              size="sm"
              onClick={() => navigate(`/orders/${id}/payment`)}
              className="bg-white/90 text-amber-700 hover:bg-white font-semibold"
            >
              <Plus className="h-4 w-4 mr-1" />
              Add Payment
            </Button>
          </div>
        </div>
      </div>

      <div className="p-4 space-y-4">
        {/* Customer Info - Premium Card */}
        <Card className="p-5 bg-gradient-to-br from-white via-amber-50/30 to-yellow-50/30 backdrop-blur-sm border-2 border-amber-200 shadow-xl">
          <h3 className="font-bold mb-4 text-amber-900 flex items-center gap-2">
            <div className="bg-gradient-to-br from-amber-100 to-yellow-100 p-2 rounded-lg">
              <User className="h-5 w-5 text-amber-600" />
            </div>
            Customer Information
          </h3>
          <div className="space-y-3">
            <div className="flex items-center gap-3 p-3 bg-white/60 rounded-lg border border-amber-200">
              <User className="h-5 w-5 text-amber-600" />
              <div>
                <p className="text-xs text-amber-700">Name</p>
                <p className="font-bold text-amber-900">{order.customer_name}</p>
              </div>
            </div>
            <div className="flex items-center gap-3 p-3 bg-white/60 rounded-lg border border-amber-200">
              <Phone className="h-5 w-5 text-amber-600" />
              <div>
                <p className="text-xs text-amber-700">Phone</p>
                <a
                  href={`tel:${order.customer_phone}`}
                  className="font-bold text-blue-600 hover:underline"
                >
                  {order.customer_phone}
                </a>
              </div>
            </div>
            <div className="flex items-center gap-3 p-3 bg-gradient-to-r from-amber-100 to-yellow-100 rounded-lg border border-amber-300">
              <Calendar className="h-5 w-5 text-amber-700" />
              <div>
                <p className="text-xs text-amber-700">Expected Delivery</p>
                <p className="font-bold text-amber-900">{formatDate(order.expected_delivery_date)}</p>
              </div>
            </div>
          </div>
        </Card>

        {/* Order Items - Showcase Design */}
        <Card className="p-5 bg-white/80 backdrop-blur-sm border-2 border-amber-200 shadow-xl">
          <h3 className="font-bold mb-4 text-amber-900 flex items-center gap-2">
            <div className="bg-gradient-to-br from-amber-100 to-yellow-100 p-2 rounded-lg">
              <Package className="h-5 w-5 text-amber-600" />
            </div>
            Order Items ({order.items?.length || 0})
          </h3>
          <div className="space-y-3">
            {order.items && order.items.map((item, idx) => (
              <div
                key={item.id || idx}
                className="p-4 bg-gradient-to-br from-amber-50 via-yellow-50 to-amber-50 rounded-xl border-2 border-amber-200 hover:border-amber-400 transition-all duration-300 hover:shadow-lg"
              >
                <div className="flex items-start justify-between mb-3">
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <Crown className="h-4 w-4 text-amber-600" />
                      <p className="font-bold text-lg text-amber-900">{item.item_type}</p>
                    </div>
                    <p className="text-sm text-amber-700">{item.description}</p>
                  </div>
                  <Badge className="bg-gradient-to-r from-amber-500 to-yellow-500 text-white border-0 shadow-md">
                    {item.purity}
                  </Badge>
                </div>
                <div className="grid grid-cols-3 gap-3 mt-3">
                  <div className="text-center p-2 bg-white/60 rounded-lg border border-amber-200">
                    <p className="text-xs text-amber-700">Weight</p>
                    <p className="font-bold text-amber-900">{item.estimated_weight_grams}g</p>
                  </div>
                  <div className="text-center p-2 bg-white/60 rounded-lg border border-amber-200">
                    <p className="text-xs text-amber-700">Rate</p>
                    <p className="font-bold text-amber-900">₹{item.locked_gold_rate}/g</p>
                  </div>
                  <div className="text-center p-2 bg-gradient-to-r from-amber-100 to-yellow-100 rounded-lg border border-amber-300">
                    <p className="text-xs text-amber-700">Total</p>
                    <p className="font-bold text-amber-900">{formatCurrency(item.item_total)}</p>
                  </div>
                </div>
                {item.item_status && (
                  <div className="mt-3 pt-3 border-t-2 border-amber-200">
                    <Badge variant="secondary" className="text-xs bg-amber-100 text-amber-700 border-amber-300">
                      Status: {item.item_status}
                    </Badge>
                  </div>
                )}
              </div>
            ))}
          </div>
        </Card>

        {/* Financial Summary - Premium Gold Card */}
        <Card className="p-5 bg-gradient-to-br from-amber-500 via-yellow-500 to-amber-600 border-0 shadow-2xl">
          <h3 className="font-bold mb-4 text-white flex items-center gap-2 drop-shadow-lg">
            <div className="bg-white/20 backdrop-blur-sm p-2 rounded-lg">
              <IndianRupee className="h-5 w-5 text-white" />
            </div>
            Financial Summary
          </h3>
          <div className="space-y-3 text-white">
            <div className="flex justify-between text-amber-100">
              <span>Subtotal</span>
              <span className="font-semibold">{formatCurrency(order.subtotal || 0)}</span>
            </div>
            {order.discount_amount > 0 && (
              <div className="flex justify-between text-yellow-100">
                <span>Discount {order.discount_percent && `(${order.discount_percent}%)`}</span>
                <span className="font-semibold">- {formatCurrency(order.discount_amount)}</span>
              </div>
            )}
            <div className="flex justify-between text-amber-100">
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
              <div className="flex justify-between text-amber-100">
                <span>Hallmark Charges</span>
                <span className="font-semibold">+ {formatCurrency(order.hallmark_charges)}</span>
              </div>
            )}
            <div className="flex justify-between text-2xl font-bold pt-3 border-t-2 border-white/30 drop-shadow-lg">
              <span className="flex items-center gap-2">
                <Crown className="h-6 w-6 animate-pulse" />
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
                  className="bg-gradient-to-r from-white via-yellow-100 to-white h-3 rounded-full transition-all duration-500 shadow-lg"
                  style={{ width: `${Math.min(order.payment_percentage || 0, 100)}%` }}
                ></div>
              </div>
            </div>
          </div>
        </Card>

        {/* Payment History */}
        {payments.length > 0 && (
          <Card className="p-5 bg-white/80 backdrop-blur-sm border-2 border-amber-200 shadow-xl">
            <h3 className="font-bold mb-4 text-amber-900 flex items-center gap-2">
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
          onClick={() => navigate(`/orders/${id}/payment`)}
        >
          <Plus className="h-6 w-6 mr-2" />
          Add Payment
        </Button>
      </div>
    </div>
  );
};

export default OrderDetail;
