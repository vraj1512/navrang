import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Card } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import AppLayout from '../../components/AppLayout';
import {
  Package,
  Plus,
  List,
  TrendingUp,
  IndianRupee,
  Mic,
  Camera,
  FileText,
  Bell,
  MessageSquare,
  Settings,
  BarChart3,
  Download,
  Calendar,
  Users,
  Clock,
  CheckCircle2,
  Sparkles,
  Zap,
  Target,
  Folder,
  Link2
} from 'lucide-react';

/**
 * 📦 ORDER MANAGEMENT HUB
 *
 * Comprehensive dashboard showing ALL 15 implemented phases:
 *
 * ✅ Phase 1: Manual Order Entry
 * ✅ Phase 2: Payment Tracking (Jama Chitti)
 * ✅ Phase 3: Status Management
 * ✅ Phase 4: Delivery Tracking
 * ✅ Phase 5: PDF Receipts
 * ✅ Phase 6: Order Reminders
 * ✅ Phase 7: Gold Rate Management
 * ✅ Phase 8: Multi-Currency Support
 * ✅ Phase 9: Reports & Analytics
 * ✅ Phase 10: Order Search & Filters
 * ✅ Phase 11: Order History & Audit Logs
 * ✅ Phase 12: Bulk Operations
 * ✅ Phase 13: Voice Order Entry (AI)
 * ✅ Phase 14: Scan Order Entry (AI)
 * ✅ Phase 15: WhatsApp Notifications
 */
const OrderHub = () => {
  const navigate = useNavigate();
  const [stats, setStats] = useState(null);

  const features = [
    // ===== CREATE ORDERS =====
    {
      phase: 1,
      title: 'Manual Order Entry',
      description: 'Traditional order booking with full details',
      icon: Plus,
      color: 'emerald',
      path: '/orders/new',
      status: 'active'
    },
    {
      phase: 13,
      title: 'Voice Order Entry',
      description: 'AI-powered voice orders in Gujarati/Hindi/English',
      icon: Mic,
      color: 'purple',
      path: '/orders/voice',
      status: 'active',
      badge: 'AI'
    },
    {
      phase: 14,
      title: 'Scan Order Entry',
      description: 'Scan handwritten forms & jewelry photos with AI',
      icon: Camera,
      color: 'blue',
      path: '/orders/scan',
      status: 'active',
      badge: 'AI'
    },

    // ===== VIEW & MANAGE =====
    {
      phase: 10,
      title: 'All Orders',
      description: 'Search, filter & manage all orders',
      icon: List,
      color: 'slate',
      path: '/orders',
      status: 'active'
    },
    {
      phase: 3,
      title: 'Order Status',
      description: 'Track booked → production → ready → delivered',
      icon: Target,
      color: 'amber',
      path: '/orders?status=all',
      status: 'active'
    },
    {
      phase: 4,
      title: 'Delivery Tracking',
      description: 'Monitor deliveries, add photos & signatures',
      icon: CheckCircle2,
      color: 'green',
      path: '/orders?tab=delivery',
      status: 'active'
    },

    // ===== PAYMENTS =====
    {
      phase: 2,
      title: 'Payment Tracking',
      description: 'Jama Chitti - Record advances & balances',
      icon: IndianRupee,
      color: 'yellow',
      path: '/orders?tab=payments',
      status: 'active'
    },
    {
      phase: 5,
      title: 'PDF Receipts',
      description: 'Generate professional order & payment receipts',
      icon: FileText,
      color: 'red',
      path: '/orders?feature=receipts',
      status: 'active'
    },

    // ===== GOLD RATES =====
    {
      phase: 7,
      title: 'Gold Rate Management',
      description: 'Daily gold rates with history tracking',
      icon: TrendingUp,
      color: 'orange',
      path: '/orders/gold-rates',
      status: 'active'
    },
    {
      phase: 8,
      title: 'Multi-Currency',
      description: 'Support INR, USD, AED with auto-conversion',
      icon: IndianRupee,
      color: 'teal',
      path: '/orders?feature=currency',
      status: 'active'
    },

    // ===== REPORTS & ANALYTICS =====
    {
      phase: 9,
      title: 'Reports & Analytics',
      description: 'Sales reports, trends & business insights',
      icon: BarChart3,
      color: 'indigo',
      path: '/orders/analytics',
      status: 'active'
    },
    {
      phase: 11,
      title: 'Order History & Audit',
      description: 'Complete change history with user tracking',
      icon: Clock,
      color: 'gray',
      path: '/orders?tab=history',
      status: 'active'
    },

    // ===== AUTOMATION =====
    {
      phase: 6,
      title: 'Order Reminders',
      description: 'Auto reminders for deliveries & production',
      icon: Bell,
      color: 'pink',
      path: '/orders/reminders',
      status: 'active'
    },
    {
      phase: 15,
      title: 'WhatsApp Notifications',
      description: 'Automated WhatsApp updates to customers',
      icon: MessageSquare,
      color: 'green',
      path: '/orders/whatsapp',
      status: 'active',
      badge: 'NEW'
    },

    // ===== BULK OPERATIONS =====
    {
      phase: 12,
      title: 'Bulk Operations',
      description: 'Export, import & bulk update orders',
      icon: Download,
      color: 'violet',
      path: '/orders/bulk',
      status: 'active'
    },

    // ===== COMING SOON =====
    {
      phase: 16,
      title: 'Order Templates',
      description: 'Save & reuse common order patterns',
      icon: Folder,
      color: 'cyan',
      path: '#',
      status: 'coming_soon'
    },
    {
      phase: 17,
      title: 'Inventory Integration',
      description: 'Link orders to stock & auto-deduct',
      icon: Link2,
      color: 'lime',
      path: '#',
      status: 'coming_soon'
    },
    {
      phase: 18,
      title: 'Customer Portal',
      description: 'Let customers track their own orders',
      icon: Users,
      color: 'rose',
      path: '#',
      status: 'coming_soon'
    },
  ];

  const colorClasses = {
    emerald: 'bg-emerald-50 border-emerald-200 hover:bg-emerald-100',
    purple: 'bg-purple-50 border-purple-200 hover:bg-purple-100',
    blue: 'bg-blue-50 border-blue-200 hover:bg-blue-100',
    slate: 'bg-slate-50 border-slate-200 hover:bg-slate-100',
    amber: 'bg-amber-50 border-amber-200 hover:bg-amber-100',
    green: 'bg-green-50 border-green-200 hover:bg-green-100',
    yellow: 'bg-yellow-50 border-yellow-200 hover:bg-yellow-100',
    red: 'bg-red-50 border-red-200 hover:bg-red-100',
    orange: 'bg-orange-50 border-orange-200 hover:bg-orange-100',
    teal: 'bg-teal-50 border-teal-200 hover:bg-teal-100',
    indigo: 'bg-indigo-50 border-indigo-200 hover:bg-indigo-100',
    gray: 'bg-gray-50 border-gray-200 hover:bg-gray-100',
    pink: 'bg-pink-50 border-pink-200 hover:bg-pink-100',
    violet: 'bg-violet-50 border-violet-200 hover:bg-violet-100',
    cyan: 'bg-cyan-50 border-cyan-200 hover:bg-cyan-100',
    lime: 'bg-lime-50 border-lime-200 hover:bg-lime-100',
    rose: 'bg-rose-50 border-rose-200 hover:bg-rose-100'
  };

  const iconColorClasses = {
    emerald: 'text-emerald-600',
    purple: 'text-purple-600',
    blue: 'text-blue-600',
    slate: 'text-slate-600',
    amber: 'text-amber-600',
    green: 'text-green-600',
    yellow: 'text-yellow-600',
    red: 'text-red-600',
    orange: 'text-orange-600',
    teal: 'text-teal-600',
    indigo: 'text-indigo-600',
    gray: 'text-gray-600',
    pink: 'text-pink-600',
    violet: 'text-violet-600',
    cyan: 'text-cyan-600',
    lime: 'text-lime-600',
    rose: 'text-rose-600'
  };

  const activeFeatures = features.filter(f => f.status === 'active');
  const comingSoonFeatures = features.filter(f => f.status === 'coming_soon');

  return (
    <AppLayout>
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-slate-100 p-4 md:p-6">
      {/* Header */}
      <div className="max-w-7xl mx-auto mb-6 md:mb-8">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl lg:text-4xl font-bold text-slate-800 flex items-center gap-2 md:gap-3">
              <Package className="h-8 w-8 md:h-10 md:w-10 text-emerald-600" />
              Order Management Hub
            </h1>
            <p className="text-sm md:text-base text-slate-600 mt-2">
              Complete order lifecycle management - {activeFeatures.length} features active
            </p>
          </div>

          <Badge variant="outline" className="text-sm md:text-lg px-3 md:px-4 py-1.5 md:py-2 bg-emerald-50 border-emerald-200 text-emerald-700 self-start md:self-auto">
            <Sparkles className="h-3 w-3 md:h-4 md:w-4 mr-2" />
            15 Phases Complete
          </Badge>
        </div>
      </div>

      {/* Quick Actions */}
      <div className="max-w-7xl mx-auto mb-6 md:mb-8">
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 md:gap-4">
          <Button
            size="lg"
            className="h-14 md:h-16 bg-gradient-to-r from-emerald-500 to-emerald-600 hover:from-emerald-600 hover:to-emerald-700 text-white shadow-lg text-sm md:text-base"
            onClick={() => navigate('/orders/new')}
          >
            <Plus className="h-4 w-4 md:h-5 md:w-5 mr-2" />
            New Order (Manual)
          </Button>
          <Button
            size="lg"
            variant="outline"
            className="h-14 md:h-16 border-2 border-purple-300 hover:bg-purple-50 text-sm md:text-base"
            onClick={() => navigate('/orders/voice')}
          >
            <Mic className="h-4 w-4 md:h-5 md:w-5 mr-2 text-purple-600" />
            Voice Order (AI)
          </Button>
          <Button
            size="lg"
            variant="outline"
            className="h-14 md:h-16 border-2 border-blue-300 hover:bg-blue-50 text-sm md:text-base sm:col-span-2 md:col-span-1"
            onClick={() => navigate('/orders/scan')}
          >
            <Camera className="h-4 w-4 md:h-5 md:w-5 mr-2 text-blue-600" />
            Scan Order (AI)
          </Button>
        </div>
      </div>

      {/* Active Features Grid */}
      <div className="max-w-7xl mx-auto mb-8 md:mb-12">
        <h2 className="text-xl md:text-2xl font-bold text-slate-800 mb-4 md:mb-6 flex items-center gap-2 px-2 md:px-0">
          <Zap className="h-5 w-5 md:h-6 md:w-6 text-emerald-600" />
          Active Features
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6">
          {activeFeatures.map((feature) => {
            const Icon = feature.icon;
            return (
              <Card
                key={feature.phase}
                className={`relative overflow-hidden border-2 transition-all cursor-pointer ${colorClasses[feature.color]}`}
                onClick={() => {
                  if (feature.path !== '#') {
                    navigate(feature.path);
                  }
                }}
              >
                <div className="p-4 md:p-6">
                  {/* Phase Badge */}
                  <div className="absolute top-3 right-3 md:top-4 md:right-4">
                    <Badge variant="outline" className="text-[10px] md:text-xs px-1.5 md:px-2 py-0.5">
                      Phase {feature.phase}
                    </Badge>
                  </div>

                  {/* Icon */}
                  <div className="mb-3 md:mb-4">
                    <Icon className={`h-8 w-8 md:h-10 md:w-10 ${iconColorClasses[feature.color]}`} />
                  </div>

                  {/* Title */}
                  <h3 className="text-base md:text-lg font-bold text-slate-800 mb-2 flex items-center gap-2 flex-wrap">
                    <span className="break-words">{feature.title}</span>
                    {feature.badge && (
                      <Badge className="text-[10px] md:text-xs bg-gradient-to-r from-purple-500 to-pink-500 text-white px-1.5 py-0.5">
                        {feature.badge}
                      </Badge>
                    )}
                  </h3>

                  {/* Description */}
                  <p className="text-xs md:text-sm text-slate-600">
                    {feature.description}
                  </p>
                </div>
              </Card>
            );
          })}
        </div>
      </div>

      {/* Coming Soon */}
      <div className="max-w-7xl mx-auto">
        <h2 className="text-xl md:text-2xl font-bold text-slate-800 mb-4 md:mb-6 flex items-center gap-2 px-2 md:px-0">
          <Calendar className="h-5 w-5 md:h-6 md:w-6 text-slate-400" />
          Coming Soon
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6">
          {comingSoonFeatures.map((feature) => {
            const Icon = feature.icon;
            return (
              <Card
                key={feature.phase}
                className="relative overflow-hidden border-2 border-dashed border-slate-300 bg-slate-50 opacity-60"
              >
                <div className="p-4 md:p-6">
                  <div className="absolute top-3 right-3 md:top-4 md:right-4">
                    <Badge variant="secondary" className="text-[10px] md:text-xs px-1.5 md:px-2 py-0.5">
                      Phase {feature.phase}
                    </Badge>
                  </div>

                  <div className="mb-3 md:mb-4">
                    <Icon className="h-8 w-8 md:h-10 md:w-10 text-slate-400" />
                  </div>

                  <h3 className="text-base md:text-lg font-bold text-slate-600 mb-2 break-words">
                    {feature.title}
                  </h3>

                  <p className="text-xs md:text-sm text-slate-500">
                    {feature.description}
                  </p>
                </div>
              </Card>
            );
          })}
        </div>
      </div>

      {/* Footer Stats */}
      <div className="max-w-7xl mx-auto mt-8 md:mt-12 text-center px-4">
        <p className="text-xs md:text-sm text-slate-500 flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2">
          <span><span className="font-bold text-emerald-600">{activeFeatures.length} phases</span> active</span>
          <span className="hidden sm:inline">•</span>
          <span><span className="font-bold text-slate-400">{comingSoonFeatures.length} phases</span> coming soon</span>
          <span className="hidden sm:inline">•</span>
          <span><span className="font-bold text-slate-600">5 phases</span> planned</span>
        </p>
      </div>
    </div>
  </AppLayout>
  );
};

export default OrderHub;