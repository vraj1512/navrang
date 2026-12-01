import React, { useState, useEffect, useRef } from 'react';
import { toast } from 'sonner';
import { getApiErrorMessage, post, get, getApiBase } from '../utils/api';
import 'altcha';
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
  const [statusInfo, setStatusInfo] = useState({});
  // Config-gated Cloudflare Turnstile (audit #3). Null site key = widget off,
  // backend falls back to strict rate limiting; behavior stays unchanged.
  const [turnstileSiteKey, setTurnstileSiteKey] = useState(null);
  const [turnstileToken, setTurnstileToken] = useState('');
  const turnstileContainerRef = useRef(null);
  const turnstileWidgetIdRef = useRef(null);
  // ALTCHA self-hosted proof-of-work captcha (preferred over Turnstile).
  // Enabled when the backend has ALTCHA_HMAC_SECRET set; payload is single-use.
  const [altchaEnabled, setAltchaEnabled] = useState(false);
  const [altchaPayload, setAltchaPayload] = useState('');
  const altchaWidgetRef = useRef(null);

  // Public endpoint: customer-friendly status labels/descriptions from backend.
  useEffect(() => {
    get('/customer-portal/status-info')
      .then((res) => {
        const list = (res.data || res)?.statuses || [];
        const map = {};
        list.forEach((s) => { map[s.status] = s; });
        setStatusInfo(map);
      })
      .catch(() => { /* fall back to built-in labels */ });
  }, []);

  // Fetch public portal config; ALTCHA takes precedence over Turnstile.
  useEffect(() => {
    get('/customer-portal/config')
      .then((res) => {
        const data = res.data || res;
        if (data?.altcha_enabled) {
          setAltchaEnabled(true);
          setTurnstileSiteKey(null);
        } else {
          setTurnstileSiteKey(data?.turnstile_site_key || null);
        }
      })
      .catch(() => { /* config unavailable: keep widgets off */ });
  }, []);

  // Capture the solved ALTCHA payload from the widget's `verified` event.
  useEffect(() => {
    if (!altchaEnabled) return undefined;
    const widget = altchaWidgetRef.current;
    if (!widget) return undefined;
    const onVerified = (ev) => setAltchaPayload(ev.detail?.payload || '');
    const onStateChange = (ev) => {
      // Any non-verified state (reset, error, expired) invalidates the payload.
      if (ev.detail?.state !== 'verified') setAltchaPayload('');
    };
    widget.addEventListener('verified', onVerified);
    widget.addEventListener('statechange', onStateChange);
    return () => {
      widget.removeEventListener('verified', onVerified);
      widget.removeEventListener('statechange', onStateChange);
    };
  }, [altchaEnabled]);

  // Lazily load the Turnstile script and render the widget only when enabled.
  useEffect(() => {
    if (!turnstileSiteKey) return undefined;
    let cancelled = false;

    const renderWidget = () => {
      if (cancelled || !window.turnstile || !turnstileContainerRef.current) return;
      if (turnstileWidgetIdRef.current != null) return;
      turnstileWidgetIdRef.current = window.turnstile.render(turnstileContainerRef.current, {
        sitekey: turnstileSiteKey,
        callback: (token) => setTurnstileToken(token || ''),
        'expired-callback': () => setTurnstileToken(''),
        'error-callback': () => setTurnstileToken(''),
      });
    };

    if (window.turnstile) {
      renderWidget();
    } else {
      const src = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
      let script = document.querySelector(`script[src="${src}"]`);
      if (!script) {
        script = document.createElement('script');
        script.src = src;
        script.async = true;
        script.defer = true;
        document.head.appendChild(script);
      }
      script.addEventListener('load', renderWidget);
    }

    return () => {
      cancelled = true;
      if (window.turnstile && turnstileWidgetIdRef.current != null) {
        try { window.turnstile.remove(turnstileWidgetIdRef.current); } catch (e) { /* already gone */ }
        turnstileWidgetIdRef.current = null;
      }
    };
  }, [turnstileSiteKey]);

  // Turnstile tokens are single-use: reset the widget after each attempt so
  // the next lookup gets a fresh token.
  const resetTurnstile = () => {
    setTurnstileToken('');
    if (window.turnstile && turnstileWidgetIdRef.current != null) {
      try { window.turnstile.reset(turnstileWidgetIdRef.current); } catch (e) { /* widget gone */ }
    }
  };

  const handleTrack = async () => {
    if (!orderNumber.trim() || !customerPhone.trim()) {
      toast.error('Please enter both order number and phone number');
      return;
    }

    if (altchaEnabled && !altchaPayload) {
      toast.error('Please complete the security check first');
      return;
    }

    if (turnstileSiteKey && !turnstileToken) {
      toast.error('Please complete the security check first');
      return;
    }

    setSearching(true);

    try {
      const payload = {
        order_number: orderNumber,
        customer_phone: customerPhone
      };
      if (altchaEnabled) {
        payload.altcha_payload = altchaPayload;
      } else if (turnstileSiteKey) {
        payload.turnstile_token = turnstileToken;
      }
      const response = await post('/customer-portal/track', payload);

      const data = response.data || response;
      if (data.success) {
        setAccessToken(data.access_token);
        await fetchOrderDetails(data.access_token);
      } else {
        toast.error(getApiErrorMessage({ detail: data.detail }, 'Order not found'));
        setOrder(null);
      }
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'Failed to track order'));
    } finally {
      setSearching(false);
      if (altchaEnabled) {
        // ALTCHA challenges are single-use: reset so the next lookup solves a fresh one.
        setAltchaPayload('');
        try { altchaWidgetRef.current?.reset?.(); } catch (e) { /* widget gone */ }
      }
      resetTurnstile();
    }
  };

  const fetchOrderDetails = async (token) => {
    try {
      const response = await post('/customer-portal/order', {
        order_number: orderNumber,
        token: token,
        customer_phone: customerPhone
      });

      const data = response.data || response;
      if (data.success) {
        setOrder(data.order);
        toast.success('Order found!');
      } else {
        toast.error(getApiErrorMessage(error, 'Failed to load order details'));
      }
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'Failed to load order details'));
    }
  };

  const getStatusIcon = (status) => {
    const icons = {
      booked: <Clock className="h-6 w-6 text-[#5C4A3F] dark:text-[#CBBBA9]" />,
      in_progress: <Package className="h-6 w-6 text-[#7A591D] dark:text-[#C89B4B]" />,
      ready: <CheckCircle className="h-6 w-6 text-[hsl(var(--success))]" />,
      delivered: <CheckCircle className="h-6 w-6 text-[hsl(var(--success))]" />,
      on_hold: <AlertCircle className="h-6 w-6 text-[#7A591D] dark:text-[#C89B4B]" />,
      cancelled: <AlertCircle className="h-6 w-6 text-destructive" />
    };
    return icons[status] || <Package className="h-6 w-6 text-stone-500 dark:text-stone-400" />;
  };

  const getStatusColor = (status) => {
    const colors = {
      booked: 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9] border-border',
      in_progress: 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B] border-[#D9C9A8] dark:border-[#4A3D2A]',
      ready: 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))] border-[hsl(var(--success)/0.3)]',
      delivered: 'bg-green-200 text-[hsl(var(--success))] border-[hsl(var(--success)/0.3)]',
      on_hold: 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B] border-[#D9C9A8] dark:border-[#4A3D2A]',
      cancelled: 'bg-[hsl(var(--destructive)/0.08)] text-destructive border-[hsl(var(--destructive)/0.3)]'
    };
    return colors[status] || 'bg-stone-100 text-stone-700 dark:text-stone-300 border-stone-300';
  };

  const getStatusLabel = (status) => {
    if (statusInfo[status]?.label) {
      const s = statusInfo[status];
      return `${s.icon ? s.icon + ' ' : ''}${s.label}`;
    }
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
    <div className="min-h-screen bg-muted p-6">
      {/* Header */}
      <div className="max-w-4xl mx-auto mb-8 text-center">
        <h1 className="font-display text-4xl font-bold text-stone-800 dark:text-stone-100 mb-2">
          🔍 Track Your Order
        </h1>
        <p className="text-stone-600 dark:text-stone-300">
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
                <Phone className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-stone-500 dark:text-stone-400" />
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

            {altchaEnabled && (
              <altcha-widget
                ref={altchaWidgetRef}
                challenge={`${getApiBase()}/customer-portal/altcha/challenge`}
                hidefooter
                hidelogo
                data-testid="altcha-widget"
              />
            )}

            {turnstileSiteKey && (
              <div
                ref={turnstileContainerRef}
                className="cf-turnstile"
                data-testid="turnstile-widget"
              />
            )}

            <Button
              onClick={handleTrack}
              disabled={searching}
              className="w-full bg-primary text-white"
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
                  <h2 className="text-2xl font-bold text-stone-800 dark:text-stone-100">
                    {order.order_number}
                  </h2>
                  <p className="text-stone-600 dark:text-stone-300">{order.customer_name}</p>
                </div>
              </div>
              <Badge className={`${getStatusColor(order.status)} border text-lg px-4 py-2`}>
                {getStatusLabel(order.status)}
              </Badge>
            </div>

            {/* Delivery Date */}
            {order.expected_delivery_date && (
              <div className="flex items-center gap-2 text-stone-700 dark:text-stone-300 mb-4">
                <Calendar className="h-5 w-5 text-stone-500 dark:text-stone-400" />
                <span>
                  Expected Delivery: <strong>{new Date(order.expected_delivery_date).toLocaleDateString('en-IN')}</strong>
                </span>
              </div>
            )}

            {/* Payment Summary */}
            <div className="grid grid-cols-3 gap-4 p-4 bg-stone-50 rounded-lg">
              <div>
                <p className="text-sm text-stone-500 dark:text-stone-400">Total Amount</p>
                <p className="text-xl font-bold text-stone-800 dark:text-stone-100">
                  ₹{order.total_amount?.toLocaleString('en-IN')}
                </p>
              </div>
              <div>
                <p className="text-sm text-stone-500 dark:text-stone-400">Paid</p>
                <p className="text-xl font-bold text-[hsl(var(--success))]">
                  ₹{order.advance_amount?.toLocaleString('en-IN')}
                </p>
              </div>
              <div>
                <p className="text-sm text-stone-500 dark:text-stone-400">Balance</p>
                <p className="text-xl font-bold text-[#7A591D] dark:text-[#C89B4B]">
                  ₹{order.balance_remaining?.toLocaleString('en-IN')}
                </p>
              </div>
            </div>
          </Card>

          {/* Items */}
          <Card className="p-6 border-2">
            <h3 className="text-xl font-bold text-stone-800 dark:text-stone-100 mb-4">Order Items</h3>
            <div className="space-y-4">
              {order.items?.map((item, idx) => (
                <div key={idx} className="p-4 bg-stone-50 rounded-lg">
                  <div className="flex justify-between items-start mb-2">
                    <div>
                      <h4 className="font-bold text-stone-800 dark:text-stone-100">{item.description}</h4>
                      {item.description_english && (
                        <p className="text-sm text-stone-500 dark:text-stone-400">{item.description_english}</p>
                      )}
                    </div>
                    <Badge className={`${getStatusColor(item.item_status)} border`}>
                      {getStatusLabel(item.item_status)}
                    </Badge>
                  </div>
                  <div className="text-sm text-stone-600 dark:text-stone-300">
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
              <h3 className="text-xl font-bold text-stone-800 dark:text-stone-100 mb-4 flex items-center gap-2">
                <CreditCard className="h-5 w-5" />
                Payment History
              </h3>
              <div className="space-y-3">
                {order.payments.map((payment, idx) => (
                  <div key={idx} className="flex justify-between items-center p-3 bg-stone-50 rounded">
                    <div>
                      <p className="font-semibold text-stone-800 dark:text-stone-100">
                        ₹{payment.amount?.toLocaleString('en-IN')}
                      </p>
                      <p className="text-sm text-stone-500 dark:text-stone-400">
                        {payment.payment_method?.toUpperCase()} • {new Date(payment.payment_date).toLocaleDateString('en-IN')}
                      </p>
                    </div>
                    {payment.receipt_number && (
                      <Badge className="bg-stone-200 text-stone-700 dark:text-stone-300">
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
              <h3 className="text-xl font-bold text-stone-800 dark:text-stone-100 mb-4 flex items-center gap-2">
                <MapPin className="h-5 w-5" />
                Delivery Address
              </h3>
              <p className="text-stone-600 dark:text-stone-300">{order.delivery_address}</p>
            </Card>
          )}

          {/* Special Instructions */}
          {order.special_instructions && (
            <Card className="p-6 border-2 bg-[#F1ECE3] dark:bg-[#2A231D]">
              <h3 className="text-lg font-bold text-stone-800 dark:text-stone-100 mb-2">Special Instructions</h3>
              <p className="text-stone-700 dark:text-stone-300">{order.special_instructions}</p>
            </Card>
          )}
        </div>
      )}

      {/* Footer */}
      <div className="max-w-4xl mx-auto mt-12 text-center text-sm text-stone-500 dark:text-stone-400">
        <p>Need help? Contact us at +91 94295 76022</p>
      </div>
    </div>
  );
};

export default TrackOrder;
