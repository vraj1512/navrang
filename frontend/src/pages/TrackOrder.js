import React, { useState } from 'react';
import { toast } from 'sonner';
import { Card } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import {
  Search,
  Package,
  Clock,
  CheckCircle,
  AlertCircle,
  Phone,
  MapPin,
  CreditCard,
  Calendar
} from 'lucide-react';
import { Badge } from '../components/ui/badge';

/**
 * 🔍 Public Order Tracking - Phase 18
 *
 * Self-service customer portal:
 * - Track order without login
 * - View order status and progress
 * - Check payment history
 * - See delivery date
 */
const TrackOrder = () => {
  const [searching, setSearching] = useState(false);
  const [orderNumber, setOrderNumber] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [order, setOrder] = useState(null);
  const [accessToken, setAccessToken] = useState(null);

  const handleTrack = async () => {
    if (!orderNumber.trim() || !customerPhone.trim()) {
      toast.error('Please enter both order number and phone number');
      return;
    }

    setSearching(true);

    try {
      const response = await fetch('/api/customer-portal/track', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          order_number: orderNumber,
          customer_phone: customerPhone
        })
      });

      const data = await response.json();

      if (response.ok && data.success) {
        // Got summary, now fetch full details
        setAccessToken(data.access_token);
        await fetchOrderDetails(data.access_token);
      } else {
        toast.error(data.detail || 'Order not found');
        setOrder(null);
      }
    } catch (error) {
      console.error('Track error:', error);
      toast.error('Failed to track order');
    } finally {
      setSearching(false);
    }
  };

  const fetchOrderDetails = async (token) => {
    try {
      // P0 FIX: Use POST to avoid exposing token in URL
      const response = await fetch('/api/customer-portal/order', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          order_number: orderNumber,
          token: token,
          customer_phone: customerPhone
        })
      });

      const data = await response.json();

      if (response.ok && data.success) {
        setOrder(data.order);
        toast.success('Order found!');
      } else {
        toast.error('Failed to load order details');
      }
    } catch (error) {
      console.error('Fetch details error:', error);
      toast.error('Failed to load order details');
    }
  };

  const getStatusIcon = (status) => {
    const icons = {
      booked: <Clock className="h-6 w-6 text-blue-500" />,
      in_progress: <Package className="h-6 w-6 text-orange-500" />,
      ready: <CheckCircle className="h-6 w-6 text-green-500" />,
      delivered: <CheckCircle className="h-6 w-6 text-green-700" />,
      on_hold: <AlertCircle className="h-6 w-6 text-yellow-500" />,
      cancelled: <AlertCircle className="h-6 w-6 text-red-500" />
    };
    return icons[status] || <Package className="h-6 w-6 text-gray-500" />;
  };

  const getStatusColor = (status) => {
    const colors = {
      booked: 'bg-blue-100 text-blue-700 border-blue-300',
      in_progress: 'bg-orange-100 text-orange-700 border-orange-300',
      ready: 'bg-green-100 text-green-700 border-green-300',
      delivered: 'bg-green-200 text-green-800 border-green-400',
      on_hold: 'bg-yellow-100 text-yellow-700 border-yellow-300',
      cancelled: 'bg-red-100 text-red-700 border-red-300'
    };
    return colors[status] || 'bg-gray-100 text-gray-700 border-gray-300';
  };

  const getStatusLabel = (status) => {
    const labels = {
      booked: 'Booked',
      in_progress: 'In Progress',
      ready: 'Ready',
      delivered: 'Delivered',
      on_hold: 'On Hold',
      cancelled: 'Cancelled'
    };
    return labels[status] || status;
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-purple-50 via-pink-50 to-orange-50 p-6">
      {/* Header */}
      <div className="max-w-4xl mx-auto mb-8 text-center">
        <h1 className="text-4xl font-bold text-slate-800 mb-2">
          🔍 Track Your Order
        </h1>
        <p className="text-slate-600">
          Enter your order number and phone number to track your jewellery order
        </p>
      </div>

      {/* Search Form */}
      <div className="max-w-2xl mx-auto mb-8">
        <Card className="p-6 border-2">
          <div className="space-y-4">
            <div>
              <Label htmlFor="orderNumber">Order Number</Label>
              <Input
                id="orderNumber"
                type="text"
                placeholder="e.g., NJ-2025-0123"
                value={orderNumber}
                onChange={(e) => setOrderNumber(e.target.value)}
                className="mt-1"
              />
            </div>

            <div>
              <Label htmlFor="phone">Phone Number</Label>
              <div className="relative mt-1">
                <Phone className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-slate-400" />
                <Input
                  id="phone"
                  type="tel"
                  placeholder="9876543210"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  className="pl-10"
                />
              </div>
            </div>

            <Button
              onClick={handleTrack}
              disabled={searching}
              className="w-full bg-gradient-to-r from-purple-500 to-pink-500 hover:from-purple-600 hover:to-pink-600 text-white"
            >
              {searching ? (
                <>
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                  Searching...
                </>
              ) : (
                <>
                  <Search className="h-4 w-4 mr-2" />
                  Track Order
                </>
              )}
            </Button>
          </div>
        </Card>
      </div>

      {/* Order Details */}
      {order && (
        <div className="max-w-4xl mx-auto space-y-6">
          {/* Status Card */}
          <Card className="p-6 border-2">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-4">
                {getStatusIcon(order.status)}
                <div>
                  <h2 className="text-2xl font-bold text-slate-800">
                    {order.order_number}
                  </h2>
                  <p className="text-slate-600">{order.customer_name}</p>
                </div>
              </div>
              <Badge className={`${getStatusColor(order.status)} border text-lg px-4 py-2`}>
                {getStatusLabel(order.status)}
              </Badge>
            </div>

            {/* Delivery Date */}
            {order.expected_delivery_date && (
              <div className="flex items-center gap-2 text-slate-700 mb-4">
                <Calendar className="h-5 w-5 text-slate-500" />
                <span>
                  Expected Delivery: <strong>{new Date(order.expected_delivery_date).toLocaleDateString('en-IN')}</strong>
                </span>
              </div>
            )}

            {/* Payment Summary */}
            <div className="grid grid-cols-3 gap-4 p-4 bg-slate-50 rounded-lg">
              <div>
                <p className="text-sm text-slate-500">Total Amount</p>
                <p className="text-xl font-bold text-slate-800">
                  ₹{order.total_amount?.toLocaleString('en-IN')}
                </p>
              </div>
              <div>
                <p className="text-sm text-slate-500">Paid</p>
                <p className="text-xl font-bold text-green-600">
                  ₹{order.advance_amount?.toLocaleString('en-IN')}
                </p>
              </div>
              <div>
                <p className="text-sm text-slate-500">Balance</p>
                <p className="text-xl font-bold text-orange-600">
                  ₹{order.balance_remaining?.toLocaleString('en-IN')}
                </p>
              </div>
            </div>
          </Card>

          {/* Items */}
          <Card className="p-6 border-2">
            <h3 className="text-xl font-bold text-slate-800 mb-4">Order Items</h3>
            <div className="space-y-4">
              {order.items?.map((item, idx) => (
                <div key={idx} className="p-4 bg-slate-50 rounded-lg">
                  <div className="flex justify-between items-start mb-2">
                    <div>
                      <h4 className="font-bold text-slate-800">{item.description}</h4>
                      {item.description_english && (
                        <p className="text-sm text-slate-500">{item.description_english}</p>
                      )}
                    </div>
                    <Badge className={`${getStatusColor(item.item_status)} border`}>
                      {getStatusLabel(item.item_status)}
                    </Badge>
                  </div>
                  <div className="text-sm text-slate-600">
                    <span className="font-semibold">{item.purity}</span> •
                    <span className="ml-2">{item.estimated_weight_grams}g</span>
                  </div>
                  {/* Design Images */}
                  {item.design_images?.length > 0 && (
                    <div className="mt-3 flex gap-2 overflow-x-auto">
                      {item.design_images.map((img, i) => (
                        <img
                          key={i}
                          src={img}
                          alt={`Design ${i + 1}`}
                          className="h-24 w-24 object-cover rounded border"
                        />
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </Card>

          {/* Payment History */}
          {order.payments?.length > 0 && (
            <Card className="p-6 border-2">
              <h3 className="text-xl font-bold text-slate-800 mb-4 flex items-center gap-2">
                <CreditCard className="h-5 w-5" />
                Payment History
              </h3>
              <div className="space-y-3">
                {order.payments.map((payment, idx) => (
                  <div key={idx} className="flex justify-between items-center p-3 bg-slate-50 rounded">
                    <div>
                      <p className="font-semibold text-slate-800">
                        ₹{payment.amount?.toLocaleString('en-IN')}
                      </p>
                      <p className="text-sm text-slate-500">
                        {payment.payment_method?.toUpperCase()} • {new Date(payment.payment_date).toLocaleDateString('en-IN')}
                      </p>
                    </div>
                    {payment.receipt_number && (
                      <Badge className="bg-slate-200 text-slate-700">
                        #{payment.receipt_number}
                      </Badge>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Delivery Address */}
          {order.delivery_address && (
            <Card className="p-6 border-2">
              <h3 className="text-xl font-bold text-slate-800 mb-4 flex items-center gap-2">
                <MapPin className="h-5 w-5" />
                Delivery Address
              </h3>
              <p className="text-slate-600">{order.delivery_address}</p>
            </Card>
          )}

          {/* Special Instructions */}
          {order.special_instructions && (
            <Card className="p-6 border-2 bg-blue-50">
              <h3 className="text-lg font-bold text-slate-800 mb-2">Special Instructions</h3>
              <p className="text-slate-700">{order.special_instructions}</p>
            </Card>
          )}
        </div>
      )}

      {/* Footer */}
      <div className="max-w-4xl mx-auto mt-12 text-center text-sm text-slate-500">
        <p>Need help? Contact us at +91 76000 03038</p>
      </div>
    </div>
  );
};

export default TrackOrder;
