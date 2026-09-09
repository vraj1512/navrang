import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { toast } from 'sonner';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Badge } from '../../components/ui/badge';
import { Input } from '../../components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../../components/ui/dialog';
import imageCompression from 'browser-image-compression';
import { get, getApiErrorMessage, post, put } from '../../utils/api';
import apiClient from '../../utils/api';
import OrderPipeline from '../../components/OrderPipeline';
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
  Image as ImageIcon,
  Trash2,
  Copy,
  MessageCircle,
  FileText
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
  const { isAdmin } = useAuth();

  const [order, setOrder] = useState(null);
  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [paymentForm, setPaymentForm] = useState({
    amount: '',
    payment_method: 'cash',
    notes: '',
    is_gold_payment: false,
    gold_weight_grams: '',
    gold_purity: '22K',
    gold_rate_used: ''
  });
  const [submittingPayment, setSubmittingPayment] = useState(false);
  const [showStatusModal, setShowStatusModal] = useState(false);
  const [statusForm, setStatusForm] = useState({
    new_status: '',
    karigar_name: '',
    notes: ''
  });
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [showDeliveryModal, setShowDeliveryModal] = useState(false);
  const [deliveryForm, setDeliveryForm] = useState({
    delivery_notes: '',
    customer_feedback: '',
    customer_rating: 5,
    delivery_signature_image: '',
    delivery_photos: []
  });
  const [confirmingDelivery, setConfirmingDelivery] = useState(false);
  const [showForceDeleteModal, setShowForceDeleteModal] = useState(false);
  const [deletingOrder, setDeletingOrder] = useState(false);
  const [showCloneModal, setShowCloneModal] = useState(false);
  const [cloning, setCloning] = useState(false);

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

  const downloadPdf = async (path, fallbackName) => {
    try {
      const response = await apiClient.get(path, { responseType: 'blob' });
      const disposition = response.headers['content-disposition'] || '';
      const filename = disposition.match(/filename="?([^";]+)"?/i)?.[1] || fallbackName;
      const url = URL.createObjectURL(response.data);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error('PDF download failed:', error);
      toast.error('Failed to download PDF');
    }
  };

  const handleAddPayment = async (e) => {
    e.preventDefault();

    if (!paymentForm.amount || parseFloat(paymentForm.amount) <= 0) {
      toast.error('Please enter a valid payment amount');
      return;
    }

    // Validate gold payment fields if gold payment is selected
    if (paymentForm.is_gold_payment) {
      if (!paymentForm.gold_weight_grams || parseFloat(paymentForm.gold_weight_grams) <= 0) {
        toast.error('Please enter valid gold weight');
        return;
      }
      if (!paymentForm.gold_purity) {
        toast.error('Please select gold purity');
        return;
      }
    }

    try {
      setSubmittingPayment(true);

      const paymentData = {
        amount: parseFloat(paymentForm.amount),
        payment_method: paymentForm.payment_method,
        notes: paymentForm.notes,
        is_gold_payment: paymentForm.is_gold_payment
      };

      // Add gold payment fields if applicable
      if (paymentForm.is_gold_payment) {
        paymentData.gold_weight_grams = parseFloat(paymentForm.gold_weight_grams);
        paymentData.gold_purity = paymentForm.gold_purity;
        if (paymentForm.gold_rate_used) {
          paymentData.gold_rate_used = parseFloat(paymentForm.gold_rate_used);
        }
      }

      await post(`/orders/${id}/payments`, paymentData);

      toast.success('Payment added successfully!');

      // Reset form and close modal
      setPaymentForm({
        amount: '',
        payment_method: 'cash',
        notes: '',
        is_gold_payment: false,
        gold_weight_grams: '',
        gold_purity: '22K',
        gold_rate_used: ''
      });
      setShowPaymentModal(false);

      // Refresh order and payments
      fetchOrderDetail();
      fetchPayments();
    } catch (error) {
      console.error('Error adding payment:', error);
      toast.error(getApiErrorMessage(error, 'Failed to add payment'));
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
      toast.error(getApiErrorMessage(error, 'Failed to update status'));
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleDeliveryConfirmation = async (e) => {
    e.preventDefault();

    try {
      setConfirmingDelivery(true);

      await apiClient.post(`/orders/${id}/delivery/confirm`, null, {
        params: {
          delivery_notes: deliveryForm.delivery_notes || undefined,
          customer_feedback: deliveryForm.customer_feedback || undefined,
          customer_rating: deliveryForm.customer_rating,
          delivery_signature_image: deliveryForm.delivery_signature_image || undefined,
          delivery_photos: deliveryForm.delivery_photos.length > 0 ? deliveryForm.delivery_photos : undefined
        }
      });

      toast.success('✅ Delivery confirmed! Order status updated to Delivered.');

      // Reset form and close modal
      setDeliveryForm({
        delivery_notes: '',
        customer_feedback: '',
        customer_rating: 5,
        delivery_signature_image: '',
        delivery_photos: []
      });
      setShowDeliveryModal(false);

      // Refresh order
      fetchOrderDetail();
    } catch (error) {
      console.error('Error confirming delivery:', error);
      toast.error(getApiErrorMessage(error, 'Failed to confirm delivery'));
    } finally {
      setConfirmingDelivery(false);
    }
  };

  const handleDeliveryPhotoUpload = async (file) => {
    if (!file) return;

    const loadingToastId = toast.loading("Compressing delivery photo...");

    let compressed = file;
    try {
      compressed = await imageCompression(file, {
        maxSizeMB: 1,
        maxWidthOrHeight: 1920,
        useWebWorker: true,
        quality: 0.85,
        preserveExif: false,
      });
    } catch {
      toast.loading("Compression failed, uploading original...", { id: loadingToastId });
    }

    try {
      const formData = new FormData();
      formData.append("file", new File([compressed], file.name, { type: file.type }));

      const response = await apiClient.post('/upload', formData, {
        headers: { "Content-Type": "multipart/form-data" }
      });

      const imageUrl = response.data.url;

      setDeliveryForm(prev => ({
        ...prev,
        delivery_photos: [...prev.delivery_photos, imageUrl]
      }));

      toast.success('Photo uploaded!', { id: loadingToastId });
    } catch (error) {
      toast.error('Upload failed', { id: loadingToastId });
    }
  };

  const handleForceDelete = async () => {
    // Check permission before attempting - admin only
    if (!isAdmin()) {
      toast.error('Only administrators can delete orders.');
      return;
    }

    try {
      setDeletingOrder(true);

      // Call API with force=true parameter
      const response = await apiClient.delete(`/orders/${id}?force=true`);

      // Show detailed deletion summary
      const { images_deleted, images_failed, payments_deleted } = response.data;

      const deletionSummary = [
        order.order_number,
        images_deleted > 0 ? `${images_deleted} image${images_deleted !== 1 ? 's' : ''}` : null,
        payments_deleted > 0 ? `${payments_deleted} payment${payments_deleted !== 1 ? 's' : ''}` : null
      ].filter(Boolean).join(' + ');

      // Check for R2 cleanup failures
      if (images_failed > 0) {
        toast.error(`⚠️ DELETED: ${deletionSummary}\n💰 BUT ${images_failed} image${images_failed !== 1 ? 's' : ''} FAILED to delete from R2!\nCheck backend logs for cleanup URLs.`, {
          duration: 10000
        });
      } else {
        toast.success(`✅ DELETED: ${deletionSummary}`);
      }

      setShowForceDeleteModal(false);

      // Navigate back to orders list
      navigate('/orders');
    } catch (error) {
      console.error('Error deleting order:', error);
      toast.error(getApiErrorMessage(error, 'Failed to delete order'));
    } finally {
      setDeletingOrder(false);
    }
  };

  const handleCloneOrder = async () => {
    try {
      setCloning(true);
      const response = await post(`/orders/${id}/clone`, {});
      const newId = response.data?.id || response.data?.order_id;
      setShowCloneModal(false);
      toast.success('Order cloned successfully!');
      if (newId) {
        navigate(`/orders/${newId}/edit`);
      }
    } catch (error) {
      setShowCloneModal(false);
      if (error.response?.status === 404) {
        toast.info('Order cloning coming soon');
      } else {
        toast.error(getApiErrorMessage(error, 'Failed to clone order'));
      }
    } finally {
      setCloning(false);
    }
  };

  const handleWhatsAppUpdate = () => {
    const phone = order?.customer_phone;
    if (!phone) {
      toast.error('No phone number for this customer');
      return;
    }
    const statusLabel = getStatusLabel(order.status);
    const message = `Namaste ${order.customer_name}! Your order #${order.order_number} at Navrang Jewellers is ${statusLabel}. Please contact us for details.`;
    const encodedMessage = encodeURIComponent(message);
    const digits = phone.replace(/\D/g, '');
    window.open(`https://wa.me/91${digits}?text=${encodedMessage}`, '_blank');
  };

  const handleMarkItemDone = async (itemId) => {
    try {
      await put(`/orders/${id}/items/${itemId}/complete`, {});
      toast.success('Item marked as complete');
      fetchOrderDetail();
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'Failed to update item status'));
    }
  };

  const getItemProgressStep = (itemStatus) => {
    if (!itemStatus || itemStatus === 'booked') return 0;
    if (itemStatus === 'in_progress') return 1;
    if (itemStatus === 'done' || itemStatus === 'completed' || itemStatus === 'ready') return 2;
    return 0;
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
    <div className="min-h-screen bg-gradient-to-br bg-gray-50 dark:from-gray-900 dark:bg-gray-900 dark:to-gray-900 pb-24 md:pb-0">
      {/* 🏆 LUXURY GOLD HEADER */}
      <div className="bg-gradient-to-r from-emerald-600 to-emerald-700 shadow-2xl sticky top-0 z-10">
        <div className="p-3 md:p-4">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-3">
            <div className="flex items-center gap-2 md:gap-3">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => navigate('/orders')}
                className="text-white hover:bg-white/20 backdrop-blur-sm p-2"
              >
                <ArrowLeft className="h-4 w-4 md:h-5 md:w-5" />
              </Button>
              <div className="flex items-center gap-2 md:gap-3">
                <div className="bg-white/20 backdrop-blur-sm p-1.5 md:p-2 rounded-lg md:rounded-xl">
                  <CheckCircle2 className="h-5 w-5 md:h-6 md:w-6 text-white animate-pulse" />
                </div>
                <div>
                  <h1 className="text-base sm:text-lg md:text-xl font-bold text-white drop-shadow-lg flex items-center gap-2">
                    {order.order_number}
                    <Star className="h-3 w-3 md:h-4 md:w-4 text-yellow-200 animate-pulse" />
                  </h1>
                  <p className="text-[10px] md:text-xs text-emerald-100">Premium Jewellery Order</p>
                </div>
              </div>
            </div>
            <Badge className={`${getStatusColor(order.status)} text-white border-0 shadow-lg font-bold text-xs md:text-sm px-2 md:px-3 py-1 self-start sm:self-auto`}>
              {getStatusLabel(order.status)}
            </Badge>
          </div>

          {/* Quick Actions */}
          <div className="flex gap-1.5 md:gap-2 overflow-x-auto scrollbar-hide pb-1">
            <Button
              size="sm"
              onClick={() => setShowStatusModal(true)}
              className="bg-gradient-to-r from-purple-500 to-purple-600 text-white hover:from-purple-600 hover:to-purple-700 font-semibold text-xs md:text-sm whitespace-nowrap px-2 md:px-3 h-8 md:h-9"
            >
              <Star className="h-3 w-3 md:h-4 md:w-4 mr-1" />
              <span className="hidden sm:inline">Change</span> Status
            </Button>
            <Button
              size="sm"
              onClick={() => navigate(`/orders/${id}/edit`)}
              className="bg-white/90 text-emerald-700 hover:bg-white font-semibold text-xs md:text-sm whitespace-nowrap px-2 md:px-3 h-8 md:h-9"
            >
              <Edit className="h-3 w-3 md:h-4 md:w-4 mr-1" />
              Edit
            </Button>
            <Button
              size="sm"
              onClick={() => setShowCloneModal(true)}
              className="bg-gradient-to-r from-indigo-500 to-indigo-600 text-white hover:from-indigo-600 hover:to-indigo-700 font-semibold text-xs md:text-sm whitespace-nowrap px-2 md:px-3 h-8 md:h-9"
            >
              <Copy className="h-3 w-3 md:h-4 md:w-4 mr-1" />
              Clone
            </Button>
            <Button
              size="sm"
              onClick={() => downloadPdf(`/orders/${id}/pdf`, `Order_${order.order_number}.pdf`)}
              className="bg-gradient-to-r from-blue-500 to-blue-600 text-white hover:from-blue-600 hover:to-blue-700 font-semibold text-xs md:text-sm whitespace-nowrap px-2 md:px-3 h-8 md:h-9"
            >
              <Download className="h-3 w-3 md:h-4 md:w-4 mr-1" />
              PDF
            </Button>
            {(order.status === 'ready' || order.status === 'in_progress') && (
              <Button
                size="sm"
                onClick={() => setShowDeliveryModal(true)}
                className="bg-gradient-to-r from-green-600 to-emerald-700 text-white hover:from-green-700 hover:to-emerald-800 font-semibold animate-pulse text-xs md:text-sm whitespace-nowrap px-2 md:px-3 h-8 md:h-9"
              >
                <CheckCircle2 className="h-3 w-3 md:h-4 md:w-4 mr-1" />
                Deliver
              </Button>
            )}
            {(order.status === 'ready' || order.status === 'in_progress') && (
              <Button
                size="sm"
                onClick={handleWhatsAppUpdate}
                className="bg-gradient-to-r from-green-500 to-teal-500 text-white hover:from-green-600 hover:to-teal-600 font-semibold text-xs md:text-sm whitespace-nowrap px-2 md:px-3 h-8 md:h-9"
              >
                <MessageCircle className="h-3 w-3 md:h-4 md:w-4 mr-1" />
                WhatsApp
              </Button>
            )}
            <Button
              size="sm"
              onClick={() => setShowPaymentModal(true)}
              className="bg-white/90 text-emerald-700 hover:bg-white font-semibold text-xs md:text-sm whitespace-nowrap px-2 md:px-3 h-8 md:h-9"
            >
              <Plus className="h-3 w-3 md:h-4 md:w-4 mr-1" />
              <span className="hidden sm:inline">Add</span> Payment
            </Button>
            {isAdmin() && (
              <Button
                size="sm"
                onClick={() => setShowForceDeleteModal(true)}
                className="bg-gradient-to-r from-red-600 to-red-700 text-white hover:from-red-700 hover:to-red-800 font-semibold text-xs md:text-sm whitespace-nowrap px-2 md:px-3 h-8 md:h-9"
              >
                <Trash2 className="h-3 w-3 md:h-4 md:w-4 mr-1" />
                <span className="hidden sm:inline">Force</span> Delete
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Order Pipeline Navigation */}
      <OrderPipeline currentOrderId={id} currentStatus={order?.status} />

      <div className="p-3 md:p-4 space-y-3 md:space-y-4">
        {/* Customer Info - Premium Card */}
        <Card className="p-4 md:p-5 bg-gradient-to-br from-white via-amber-50/30 to-yellow-50/30 backdrop-blur-sm border-2 border-gray-200 shadow-xl">
          <h3 className="text-base md:text-lg font-bold mb-3 md:mb-4 text-emerald-900 flex items-center gap-2">
            <div className="bg-gradient-to-br from-emerald-100 to-yellow-100 p-1.5 md:p-2 rounded-lg">
              <User className="h-4 w-4 md:h-5 md:w-5 text-emerald-600" />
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
        <Card className="p-4 md:p-5 bg-white/80 backdrop-blur-sm border-2 border-gray-200 shadow-xl">
          <h3 className="text-base md:text-lg font-bold mb-3 md:mb-4 text-emerald-900 flex items-center gap-2">
            <div className="bg-gradient-to-br from-emerald-100 to-yellow-100 p-1.5 md:p-2 rounded-lg">
              <Package className="h-4 w-4 md:h-5 md:w-5 text-emerald-600" />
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
                            onError={(e) => {
                              e.target.src = 'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMjAwIiBoZWlnaHQ9IjIwMCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48cmVjdCB3aWR0aD0iMjAwIiBoZWlnaHQ9IjIwMCIgZmlsbD0iI2YzZjRmNiIvPjx0ZXh0IHg9IjUwJSIgeT0iNTAlIiBmb250LWZhbWlseT0iQXJpYWwiIGZvbnQtc2l6ZT0iMTQiIGZpbGw9IiM5Y2EzYWYiIHRleHQtYW5jaG9yPSJtaWRkbGUiIGR5PSIuM2VtIj5JbWFnZSBOb3QgRm91bmQ8L3RleHQ+PC9zdmc+';
                              e.target.style.cursor = 'not-allowed';
                              e.target.onclick = null;
                              console.error(`Failed to load image: ${imageUrl}`);
                            }}
                          />
                          <div className="absolute bottom-0 left-0 right-0 bg-black/70 text-white text-xs px-1 py-0.5 text-center rounded-b-lg">
                            {imgIdx + 1}/{item.design_images.length}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Karigar Progress Section */}
                <div className="mt-3 pt-3 border-t-2 border-gray-200 space-y-3">
                  {/* Progress Bar: Booked → In Progress → Done */}
                  {(() => {
                    const step = getItemProgressStep(item.item_status);
                    const steps = ['Booked', 'In Progress', 'Done'];
                    const progressPct = step === 0 ? '0%' : step === 1 ? '50%' : '100%';
                    return (
                      <div>
                        <div className="flex justify-between text-xs text-gray-500 mb-1">
                          {steps.map((s, i) => (
                            <span key={s} className={i <= step ? 'font-semibold text-emerald-700' : ''}>{s}</span>
                          ))}
                        </div>
                        <div className="relative h-2 rounded-full bg-gray-200 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-500 ${step === 0 ? 'bg-blue-400' : step === 1 ? 'bg-amber-400' : 'bg-green-500'}`}
                            style={{ width: progressPct }}
                          />
                        </div>
                      </div>
                    );
                  })()}

                  {/* Karigar name and expected completion */}
                  <div className="flex flex-wrap gap-2 text-xs">
                    {item.karigar_name && (
                      <span className="flex items-center gap-1 bg-amber-50 border border-amber-200 text-amber-800 px-2 py-1 rounded-full">
                        <User className="h-3 w-3" />
                        {item.karigar_name}
                      </span>
                    )}
                    {item.expected_completion_date && (
                      <span className="flex items-center gap-1 bg-blue-50 border border-blue-200 text-blue-700 px-2 py-1 rounded-full">
                        <Calendar className="h-3 w-3" />
                        {formatDate(item.expected_completion_date)}
                      </span>
                    )}
                    {item.item_status && (
                      <Badge variant="secondary" className="text-xs bg-emerald-100 text-emerald-700 border-gray-300 capitalize">
                        {item.item_status}
                      </Badge>
                    )}
                  </div>

                  {/* Mark Done button — only when in_progress */}
                  {item.item_status === 'in_progress' && (
                    <Button
                      size="sm"
                      onClick={() => handleMarkItemDone(item.id)}
                      className="h-8 px-3 text-xs bg-gradient-to-r from-green-500 to-emerald-600 hover:from-green-600 hover:to-emerald-700 text-white font-semibold"
                    >
                      <CheckCircle2 className="h-3 w-3 mr-1.5" />
                      Mark Done
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>

        {/* Financial Summary - Premium Gold Card */}
        <Card className="p-4 md:p-5 bg-gradient-to-br from-emerald-500 to-emerald-600 border-0 shadow-2xl">
          <h3 className="text-base md:text-lg font-bold mb-3 md:mb-4 text-white flex items-center gap-2 drop-shadow-lg">
            <div className="bg-white/20 backdrop-blur-sm p-1.5 md:p-2 rounded-lg">
              <IndianRupee className="h-4 w-4 md:h-5 md:w-5 text-white" />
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

        {/* Payment History — Timeline Layout */}
        <Card className="p-4 md:p-5 bg-white/80 backdrop-blur-sm border-2 border-gray-200 shadow-xl">
          <h3 className="text-base md:text-lg font-bold mb-3 md:mb-4 text-emerald-900 flex items-center gap-2">
            <div className="bg-gradient-to-br from-green-100 to-emerald-100 p-1.5 md:p-2 rounded-lg">
              <CheckCircle2 className="h-4 w-4 md:h-5 md:w-5 text-green-600" />
            </div>
            Payment History ({payments.length})
          </h3>
          {payments.length === 0 ? (
            <div className="text-center py-8 text-gray-400">
              <IndianRupee className="h-10 w-10 mx-auto mb-2 opacity-40" />
              <p className="text-sm">No payments recorded yet</p>
            </div>
          ) : (
            <div className="relative">
              {/* Vertical timeline line */}
              <div className="absolute left-4 top-0 bottom-0 w-0.5 bg-green-200" />
              <div className="space-y-6">
                {payments.map((payment) => (
                  <div key={payment.id} className="relative flex gap-4">
                    {/* Timeline dot */}
                    <div className={`relative z-10 flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center shadow-md border-2 border-white ${payment.is_gold_payment ? 'bg-yellow-400' : 'bg-green-500'}`}>
                      <IndianRupee className="h-3.5 w-3.5 text-white" />
                    </div>
                    {/* Payment card */}
                    <div className="flex-1 pb-2">
                      <div className="p-4 bg-gradient-to-br from-green-50 to-emerald-50 rounded-xl border-2 border-green-200 shadow-sm">
                        <div className="flex items-start justify-between mb-2">
                          <div>
                            <p className="font-bold text-xl text-green-700">{formatCurrency(payment.amount)}</p>
                            {payment.receipt_number && (
                              <p className="text-xs text-green-600 mt-0.5">{payment.receipt_number}</p>
                            )}
                          </div>
                          <div className="text-right flex flex-col items-end gap-1">
                            <p className="text-sm text-green-700 font-semibold">{formatDate(payment.payment_date)}</p>
                            <Badge className="bg-green-600 text-white text-xs border-0 capitalize">
                              {payment.payment_method}
                            </Badge>
                          </div>
                        </div>
                        {payment.is_gold_payment && (
                          <div className="mt-3 p-3 bg-yellow-100/60 border border-yellow-300 rounded-lg">
                            <p className="text-xs font-bold text-yellow-800 mb-2">Gold Payment Details</p>
                            <div className="grid grid-cols-2 gap-2 text-xs">
                              <div>
                                <p className="text-yellow-700">Weight</p>
                                <p className="font-semibold text-yellow-900">{payment.gold_weight_grams}g</p>
                              </div>
                              <div>
                                <p className="text-yellow-700">Purity</p>
                                <p className="font-semibold text-yellow-900">{payment.gold_purity}</p>
                              </div>
                              <div>
                                <p className="text-yellow-700">Rate</p>
                                <p className="font-semibold text-yellow-900">{formatCurrency(payment.gold_rate_used)}/g</p>
                              </div>
                              <div>
                                <p className="text-yellow-700">Gold Value</p>
                                <p className="font-semibold text-yellow-900">{formatCurrency(payment.gold_value)}</p>
                              </div>
                            </div>
                          </div>
                        )}
                        {payment.notes && (
                          <p className="text-xs text-green-600 mt-2 p-2 bg-white/60 rounded border border-green-200">
                            {payment.notes}
                          </p>
                        )}
                        {payment.pdf_generated && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => downloadPdf(`/order-payments/${payment.id}/pdf`, `JamaChitti_${payment.receipt_number}.pdf`)}
                            className="mt-3 border-green-300 text-green-700 hover:bg-green-50 text-xs h-8 px-3"
                            aria-label="Download payment receipt"
                          >
                            <FileText className="h-3 w-3 mr-1.5" />
                            Receipt PDF
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>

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

              {/* Gold Payment Toggle */}
              <div className="border-t border-gray-200 pt-4">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={paymentForm.is_gold_payment}
                    onChange={(e) => setPaymentForm({
                      ...paymentForm,
                      is_gold_payment: e.target.checked,
                      gold_weight_grams: e.target.checked ? paymentForm.gold_weight_grams : '',
                      gold_purity: e.target.checked ? paymentForm.gold_purity : '22K',
                      gold_rate_used: e.target.checked ? paymentForm.gold_rate_used : ''
                    })}
                    className="w-4 h-4 text-emerald-600 focus:ring-emerald-500 border-gray-300 rounded"
                  />
                  <span className="text-sm font-semibold text-emerald-900">
                    💰 Gold Payment (Old Gold Exchange)
                  </span>
                </label>
                <p className="text-xs text-gray-500 mt-1 ml-6">
                  Customer is paying with old gold jewellery
                </p>
              </div>

              {/* Gold Payment Fields - Conditional */}
              {paymentForm.is_gold_payment && (
                <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4 space-y-3">
                  <p className="text-xs font-semibold text-yellow-800 mb-2">Gold Payment Details</p>

                  {/* Gold Weight */}
                  <div>
                    <label className="block text-sm font-semibold text-emerald-900 mb-2">
                      Gold Weight (grams) *
                    </label>
                    <Input
                      type="number"
                      step="0.01"
                      placeholder="Enter weight in grams"
                      value={paymentForm.gold_weight_grams}
                      onChange={(e) => setPaymentForm({ ...paymentForm, gold_weight_grams: e.target.value })}
                      required={paymentForm.is_gold_payment}
                    />
                  </div>

                  {/* Gold Purity */}
                  <div>
                    <label className="block text-sm font-semibold text-emerald-900 mb-2">
                      Gold Purity *
                    </label>
                    <select
                      value={paymentForm.gold_purity}
                      onChange={(e) => setPaymentForm({ ...paymentForm, gold_purity: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      required={paymentForm.is_gold_payment}
                    >
                      <option value="24K">24K (999)</option>
                      <option value="22K">22K (916)</option>
                      <option value="20K">20K</option>
                      <option value="18K">18K (750)</option>
                      <option value="14K">14K</option>
                    </select>
                  </div>

                  {/* Gold Rate */}
                  <div>
                    <label className="block text-sm font-semibold text-emerald-900 mb-2">
                      Gold Rate (per gram)
                    </label>
                    <div className="relative">
                      <IndianRupee className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-emerald-600" />
                      <Input
                        type="number"
                        step="0.01"
                        placeholder="Leave blank for today's rate"
                        value={paymentForm.gold_rate_used}
                        onChange={(e) => setPaymentForm({ ...paymentForm, gold_rate_used: e.target.value })}
                        className="pl-10"
                      />
                    </div>
                    <p className="text-xs text-gray-500 mt-1">
                      Optional - Will use today's rate if not specified
                    </p>
                  </div>
                </div>
              )}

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

        {/* Delivery Confirmation Modal */}
        <Dialog open={showDeliveryModal} onOpenChange={setShowDeliveryModal}>
          <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="text-emerald-900">🚚 Confirm Delivery</DialogTitle>
              <DialogDescription>
                Mark order {order?.order_number} as delivered. Add photos, signature, and customer feedback.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleDeliveryConfirmation} className="space-y-4 mt-4">
              {/* Delivery Photos */}
              <div>
                <label className="block text-sm font-semibold text-emerald-900 mb-2">
                  Delivery Photos ({deliveryForm.delivery_photos.length}/10)
                </label>
                <label className="flex items-center justify-center px-4 py-3 border-2 border-dashed border-emerald-300 rounded-lg hover:border-emerald-500 bg-emerald-50/30 hover:bg-emerald-50 transition-colors cursor-pointer">
                  <Download className="w-5 h-5 text-emerald-600 mr-2" />
                  <span className="text-sm text-emerald-700">Upload Delivery Photos</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => handleDeliveryPhotoUpload(e.target.files[0])}
                    className="hidden"
                  />
                </label>
                {deliveryForm.delivery_photos.length > 0 && (
                  <div className="mt-3 grid grid-cols-3 gap-2">
                    {deliveryForm.delivery_photos.map((photo, idx) => (
                      <div key={idx} className="relative">
                        <img
                          src={`${process.env.REACT_APP_BACKEND_URL}${photo}`}
                          alt={`Delivery ${idx + 1}`}
                          className="w-full h-24 object-cover rounded-lg border-2 border-emerald-500"
                        />
                        <button
                          type="button"
                          onClick={() => setDeliveryForm(prev => ({
                            ...prev,
                            delivery_photos: prev.delivery_photos.filter((_, i) => i !== idx)
                          }))}
                          className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full p-1"
                        >
                          <Download className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Customer Rating */}
              <div>
                <label className="block text-sm font-semibold text-emerald-900 mb-2">
                  Customer Rating (Optional)
                </label>
                <div className="flex gap-2">
                  {[1, 2, 3, 4, 5].map(rating => (
                    <button
                      key={rating}
                      type="button"
                      onClick={() => setDeliveryForm({ ...deliveryForm, customer_rating: rating })}
                      className={`text-3xl transition-all ${
                        rating <= deliveryForm.customer_rating ? 'text-yellow-400' : 'text-gray-300'
                      }`}
                    >
                      ⭐
                    </button>
                  ))}
                  <span className="ml-2 text-sm text-gray-600 self-center">
                    {deliveryForm.customer_rating}/5
                  </span>
                </div>
              </div>

              {/* Customer Feedback */}
              <div>
                <label className="block text-sm font-semibold text-emerald-900 mb-2">
                  Customer Feedback (Optional)
                </label>
                <textarea
                  placeholder="What did the customer say about the jewellery?"
                  value={deliveryForm.customer_feedback}
                  onChange={(e) => setDeliveryForm({ ...deliveryForm, customer_feedback: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-500 resize-none"
                  rows={3}
                />
              </div>

              {/* Delivery Notes */}
              <div>
                <label className="block text-sm font-semibold text-emerald-900 mb-2">
                  Delivery Notes (Optional)
                </label>
                <textarea
                  placeholder="Any delivery notes or observations..."
                  value={deliveryForm.delivery_notes}
                  onChange={(e) => setDeliveryForm({ ...deliveryForm, delivery_notes: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-500 resize-none"
                  rows={2}
                />
              </div>

              {/* Submit Buttons */}
              <div className="flex gap-3 pt-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowDeliveryModal(false)}
                  className="flex-1"
                  disabled={confirmingDelivery}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  className="flex-1 bg-gradient-to-r from-green-600 to-emerald-700 hover:from-green-700 hover:to-emerald-800 text-white"
                  disabled={confirmingDelivery}
                >
                  {confirmingDelivery ? 'Confirming...' : '✅ Confirm Delivery'}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>

        {/* Force Delete Confirmation Dialog */}
        <Dialog open={showForceDeleteModal} onOpenChange={setShowForceDeleteModal}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="text-red-600">PERMANENT DELETE WARNING</DialogTitle>
              <DialogDescription className="space-y-3 pt-2">
                <p className="font-bold text-gray-900 dark:text-gray-100">
                  This will <span className="text-red-600">PERMANENTLY DELETE</span> this order and ALL its data:
                </p>
                <ul className="list-disc list-inside text-sm space-y-1 text-gray-700 dark:text-gray-300">
                  <li>Order details and items</li>
                  <li>Payment history ({payments.length} payment{payments.length !== 1 ? 's' : ''})</li>
                  <li>Status history and audit logs</li>
                </ul>
                <p className="text-red-600 font-bold text-sm">
                  This action CANNOT be undone!
                </p>
                <p className="text-sm text-gray-600 dark:text-gray-400">
                  Order: <span className="font-mono font-bold">{order?.order_number}</span>
                </p>
              </DialogDescription>
            </DialogHeader>

            <div className="flex gap-3 mt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowForceDeleteModal(false)}
                className="flex-1"
                disabled={deletingOrder}
              >
                Cancel
              </Button>
              <Button
                type="button"
                onClick={handleForceDelete}
                className="flex-1 bg-gradient-to-r from-red-600 to-red-700 hover:from-red-700 hover:to-red-800 text-white font-bold"
                disabled={deletingOrder}
              >
                {deletingOrder ? 'Deleting...' : 'DELETE FOREVER'}
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        {/* Clone / Reorder Confirmation Dialog */}
        <Dialog open={showCloneModal} onOpenChange={setShowCloneModal}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="text-indigo-700 flex items-center gap-2">
                <Copy className="h-5 w-5" />
                Clone Order
              </DialogTitle>
              <DialogDescription className="pt-2">
                Create a new order based on <strong>{order?.order_number}</strong>?
                All items, customer details, and specifications will be copied into a new draft order.
              </DialogDescription>
            </DialogHeader>
            <div className="flex gap-3 mt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowCloneModal(false)}
                className="flex-1"
                disabled={cloning}
              >
                Cancel
              </Button>
              <Button
                type="button"
                onClick={handleCloneOrder}
                className="flex-1 bg-gradient-to-r from-indigo-500 to-indigo-600 hover:from-indigo-600 hover:to-indigo-700 text-white font-bold"
                disabled={cloning}
              >
                {cloning ? 'Cloning...' : 'Clone / Reorder'}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      {/* Sticky Bottom Bar — Mobile Only */}
      <div className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-white border-t border-gray-200 shadow-2xl px-4 py-3 flex gap-2 safe-area-inset-bottom">
        {order && !['delivered', 'cancelled'].includes(order.status) && (
          <Button
            className="flex-1 h-11 bg-gradient-to-r from-emerald-600 to-emerald-700 hover:from-emerald-700 hover:to-emerald-800 text-white font-bold text-sm"
            onClick={() => navigate(`/orders/${id}/edit`)}
          >
            <Edit className="h-4 w-4 mr-1.5" />
            Edit Order
          </Button>
        )}
        <Button
          className="flex-1 h-11 bg-gradient-to-r from-indigo-500 to-indigo-600 hover:from-indigo-600 hover:to-indigo-700 text-white font-bold text-sm"
          onClick={() => setShowCloneModal(true)}
        >
          <Copy className="h-4 w-4 mr-1.5" />
          Clone
        </Button>
        <Button
          className="h-11 px-4 bg-gradient-to-r from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 text-white font-bold text-sm"
          onClick={() => downloadPdf(`/orders/${id}/pdf`, `Order_${order.order_number}.pdf`)}
          aria-label="Download PDF"
        >
          <Download className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
};

export default OrderDetail;
