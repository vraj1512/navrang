import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Card } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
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
    emerald: 'bg-[hsl(var(--success)/0.08)] border-[hsl(var(--success)/0.3)] hover:bg-[hsl(var(--success)/0.08)]',
    purple: 'bg-[#F1ECE3] dark:bg-[#2A231D] border-border hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D]',
    blue: 'bg-[#F1ECE3] dark:bg-[#2A231D] border-border hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D]',
    slate: 'bg-stone-50 border-stone-200 hover:bg-stone-100',
    amber: 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] border-[#D9C9A8] dark:border-[#4A3D2A] hover:bg-[#E9D9B4]/40 dark:hover:bg-[#3A2F1D]',
    green: 'bg-[hsl(var(--success)/0.08)] border-[hsl(var(--success)/0.3)] hover:bg-[hsl(var(--success)/0.08)]',
    yellow: 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] border-[#D9C9A8] dark:border-[#4A3D2A] hover:bg-[#E9D9B4]/40 dark:hover:bg-[#3A2F1D]',
    red: 'bg-[hsl(var(--destructive)/0.08)] border-[hsl(var(--destructive)/0.3)] hover:bg-[hsl(var(--destructive)/0.08)]',
    orange: 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] border-[#D9C9A8] dark:border-[#4A3D2A] hover:bg-[#E9D9B4]/40 dark:hover:bg-[#3A2F1D]',
    teal: 'bg-[hsl(var(--success)/0.08)] border-[hsl(var(--success)/0.3)] hover:bg-[hsl(var(--success)/0.08)]',
    indigo: 'bg-[#F1ECE3] dark:bg-[#2A231D] border-border hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D]',
    gray: 'bg-stone-50 border-stone-200 hover:bg-stone-100',
    pink: 'bg-[hsl(var(--destructive)/0.08)] border-[hsl(var(--destructive)/0.3)] hover:bg-[hsl(var(--destructive)/0.08)]',
    violet: 'bg-[#F1ECE3] dark:bg-[#2A231D] border-border hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D]',
    cyan: 'bg-[#F1ECE3] dark:bg-[#2A231D] border-border hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D]',
    lime: 'bg-[hsl(var(--success)/0.08)] border-[hsl(var(--success)/0.3)] hover:bg-[hsl(var(--success)/0.08)]',
    rose: 'bg-[hsl(var(--destructive)/0.08)] border-[hsl(var(--destructive)/0.3)] hover:bg-[hsl(var(--destructive)/0.08)]'
  };

  const iconColorClasses = {
    emerald: 'text-[hsl(var(--success))]',
    purple: 'text-[#5C4A3F] dark:text-[#CBBBA9]',
    blue: 'text-[#5C4A3F] dark:text-[#CBBBA9]',
    slate: 'text-stone-600 dark:text-stone-300',
    amber: 'text-[#7A591D] dark:text-[#C89B4B]',
    green: 'text-[hsl(var(--success))]',
    yellow: 'text-[#7A591D] dark:text-[#C89B4B]',
    red: 'text-destructive',
    orange: 'text-[#7A591D] dark:text-[#C89B4B]',
    teal: 'text-[hsl(var(--success))]',
    indigo: 'text-[#5C4A3F] dark:text-[#CBBBA9]',
    gray: 'text-stone-600 dark:text-stone-300',
    pink: 'text-destructive',
    violet: 'text-[#5C4A3F] dark:text-[#CBBBA9]',
    cyan: 'text-[#5C4A3F] dark:text-[#CBBBA9]',
    lime: 'text-[hsl(var(--success))]',
    rose: 'text-destructive'
  };

  const activeFeatures = features.filter(f => f.status === 'active');
  const comingSoonFeatures = features.filter(f => f.status === 'coming_soon');

  return (
    <div className="min-h-screen bg-muted p-4 md:p-6">
      {/* Header */}
      <div className="max-w-7xl mx-auto mb-6 md:mb-8">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl lg:text-4xl font-bold text-stone-800 dark:text-stone-100 flex items-center gap-2 md:gap-3">
              <Package className="h-8 w-8 md:h-10 md:w-10 text-[hsl(var(--success))]" />
              Order Management Hub
            </h1>
            <p className="text-sm md:text-base text-stone-600 dark:text-stone-300 mt-2">
              Complete order lifecycle management - {activeFeatures.length} features active
            </p>
          </div>

          <Badge variant="outline" className="text-sm md:text-lg px-3 md:px-4 py-1.5 md:py-2 bg-[hsl(var(--success)/0.08)] border-[hsl(var(--success)/0.3)] text-[hsl(var(--success))] self-start md:self-auto">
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
            className="h-14 md:h-16 bg-[hsl(var(--success))] text-white shadow-lg text-sm md:text-base"
            onClick={() => navigate('/orders/new')}
          >
            <Plus className="h-4 w-4 md:h-5 md:w-5 mr-2" />
            New Order (Manual)
          </Button>
          <Button
            size="lg"
            variant="outline"
            className="h-14 md:h-16 border-2 border-border hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-sm md:text-base"
            onClick={() => navigate('/orders/voice')}
          >
            <Mic className="h-4 w-4 md:h-5 md:w-5 mr-2 text-[#5C4A3F] dark:text-[#CBBBA9]" />
            Voice Order (AI)
          </Button>
          <Button
            size="lg"
            variant="outline"
            className="h-14 md:h-16 border-2 border-border hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-sm md:text-base sm:col-span-2 md:col-span-1"
            onClick={() => navigate('/orders/scan')}
          >
            <Camera className="h-4 w-4 md:h-5 md:w-5 mr-2 text-[#5C4A3F] dark:text-[#CBBBA9]" />
            Scan Order (AI)
          </Button>
        </div>
      </div>

      {/* Active Features Grid */}
      <div className="max-w-7xl mx-auto mb-8 md:mb-12">
        <h2 className="text-xl md:text-2xl font-bold text-stone-800 dark:text-stone-100 mb-4 md:mb-6 flex items-center gap-2 px-2 md:px-0">
          <Zap className="h-5 w-5 md:h-6 md:w-6 text-[hsl(var(--success))]" />
          Active Features
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6">
          {activeFeatures.map((feature) => {
            const Icon = feature.icon;
            return (
              <Card
                key={feature.phase}
                className={`relative overflow-hidden border-2 transition-colors cursor-pointer ${colorClasses[feature.color]}`}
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
                  <h3 className="text-base md:text-lg font-bold text-stone-800 dark:text-stone-100 mb-2 flex items-center gap-2 flex-wrap">
                    <span className="break-words">{feature.title}</span>
                    {feature.badge && (
                      <Badge className="text-[10px] md:text-xs bg-primary text-white px-1.5 py-0.5">
                        {feature.badge}
                      </Badge>
                    )}
                  </h3>

                  {/* Description */}
                  <p className="text-xs md:text-sm text-stone-600 dark:text-stone-300">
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
        <h2 className="text-xl md:text-2xl font-bold text-stone-800 dark:text-stone-100 mb-4 md:mb-6 flex items-center gap-2 px-2 md:px-0">
          <Calendar className="h-5 w-5 md:h-6 md:w-6 text-stone-500 dark:text-stone-400" />
          Coming Soon
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6">
          {comingSoonFeatures.map((feature) => {
            const Icon = feature.icon;
            return (
              <Card
                key={feature.phase}
                className="relative overflow-hidden border-2 border-dashed border-stone-300 bg-stone-50 opacity-60"
              >
                <div className="p-4 md:p-6">
                  <div className="absolute top-3 right-3 md:top-4 md:right-4">
                    <Badge variant="secondary" className="text-[10px] md:text-xs px-1.5 md:px-2 py-0.5">
                      Phase {feature.phase}
                    </Badge>
                  </div>

                  <div className="mb-3 md:mb-4">
                    <Icon className="h-8 w-8 md:h-10 md:w-10 text-stone-500 dark:text-stone-400" />
                  </div>

                  <h3 className="text-base md:text-lg font-bold text-stone-600 dark:text-stone-300 mb-2 break-words">
                    {feature.title}
                  </h3>

                  <p className="text-xs md:text-sm text-stone-500 dark:text-stone-400">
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
        <p className="text-xs md:text-sm text-stone-500 dark:text-stone-400 flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2">
          <span><span className="font-bold text-[hsl(var(--success))]">{activeFeatures.length} phases</span> active</span>
          <span className="hidden sm:inline">•</span>
          <span><span className="font-bold text-stone-500 dark:text-stone-400">{comingSoonFeatures.length} phases</span> coming soon</span>
          <span className="hidden sm:inline">•</span>
          <span><span className="font-bold text-stone-600 dark:text-stone-300">5 phases</span> planned</span>
        </p>
      </div>
    </div>
  );
};

export default OrderHub;
