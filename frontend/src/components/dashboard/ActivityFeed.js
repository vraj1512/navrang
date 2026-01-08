import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card } from '../ui/card';
import { Button } from '../ui/button';
import { get } from '../../utils/api';
import {
  Package, Sparkles, DollarSign, PackageX, CheckSquare,
  Users, TrendingUp, Clock, ArrowRight, RefreshCw
} from 'lucide-react';

/**
 * 🔥 LIVE ACTIVITY FEED
 *
 * Shows recent activities across the system:
 * - Orders created
 * - Entries added
 * - Settlements made
 * - Returns processed
 * - Payments received
 * - Approvals granted
 *
 * Auto-refreshes every 30 seconds
 */
const ActivityFeed = () => {
  const navigate = useNavigate();
  const [activities, setActivities] = useState([]);
  const [loading, setLoading] = useState(true);
  const [lastRefresh, setLastRefresh] = useState(new Date());

  // Fetch activities
  const fetchActivities = async () => {
    try {
      setLoading(true);
      // TODO: Replace with actual API endpoint when backend is ready
      // const response = await get('/analytics/recent-activity');
      // setActivities(response.data);

      // Mock data for now
      const mockActivities = [
        {
          id: '1',
          type: 'order',
          icon: 'Package',
          title: 'Order #1234 created by Vraj',
          timestamp: new Date(Date.now() - 2 * 60 * 1000), // 2 minutes ago
          path: '/orders/1234',
          color: 'text-blue-600 dark:text-blue-400',
          bgColor: 'bg-blue-50 dark:bg-blue-900/20'
        },
        {
          id: '2',
          type: 'entry',
          icon: 'Sparkles',
          title: 'Entry E-67f771 approved',
          timestamp: new Date(Date.now() - 15 * 60 * 1000), // 15 minutes ago
          path: '/ledger',
          color: 'text-purple-600 dark:text-purple-400',
          bgColor: 'bg-purple-50 dark:bg-purple-900/20'
        },
        {
          id: '3',
          type: 'settlement',
          icon: 'DollarSign',
          title: 'Settlement S-abc123 completed',
          timestamp: new Date(Date.now() - 30 * 60 * 1000), // 30 minutes ago
          path: '/ledger',
          color: 'text-emerald-600 dark:text-emerald-400',
          bgColor: 'bg-emerald-50 dark:bg-emerald-900/20'
        },
        {
          id: '4',
          type: 'return',
          icon: 'PackageX',
          title: 'Return RV-xyz789 processed',
          timestamp: new Date(Date.now() - 60 * 60 * 1000), // 1 hour ago
          path: '/supplier-returns',
          color: 'text-red-600 dark:text-red-400',
          bgColor: 'bg-red-50 dark:bg-red-900/20'
        },
        {
          id: '5',
          type: 'payment',
          icon: 'TrendingUp',
          title: 'Payment ₹50,000 received - Order #1220',
          timestamp: new Date(Date.now() - 2 * 60 * 60 * 1000), // 2 hours ago
          path: '/customer-installments',
          color: 'text-amber-600 dark:text-amber-400',
          bgColor: 'bg-amber-50 dark:bg-amber-900/20'
        }
      ];

      setActivities(mockActivities);
      setLastRefresh(new Date());
    } catch (error) {
      console.error('Error fetching activities:', error);
    } finally {
      setLoading(false);
    }
  };

  // Initial fetch
  useEffect(() => {
    fetchActivities();
  }, []);

  // Auto-refresh every 30 seconds
  useEffect(() => {
    const interval = setInterval(() => {
      fetchActivities();
    }, 30000); // 30 seconds

    return () => clearInterval(interval);
  }, []);

  // Format relative time
  const getRelativeTime = (timestamp) => {
    const now = new Date();
    const diff = Math.floor((now - timestamp) / 1000); // difference in seconds

    if (diff < 60) return `${diff}s`;
    if (diff < 3600) return `${Math.floor(diff / 60)}m`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h`;
    return `${Math.floor(diff / 86400)}d`;
  };

  // Get icon component
  const getIcon = (iconName) => {
    const icons = {
      Package,
      Sparkles,
      DollarSign,
      PackageX,
      CheckSquare,
      Users,
      TrendingUp
    };
    return icons[iconName] || Package;
  };

  if (loading && activities.length === 0) {
    return (
      <Card className="p-6 bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm border-2 border-slate-200 dark:border-gray-700">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg md:text-xl font-bold text-slate-800 dark:text-white flex items-center gap-2">
            🔥 Live Activity
          </h2>
          <RefreshCw className="h-4 w-4 animate-spin text-emerald-600" />
        </div>
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-16 bg-slate-100 dark:bg-gray-700 rounded-xl animate-pulse" />
          ))}
        </div>
      </Card>
    );
  }

  return (
    <Card className="p-4 md:p-6 bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm border-2 border-slate-200 dark:border-gray-700">
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg md:text-xl font-bold text-slate-800 dark:text-white flex items-center gap-2">
          🔥 Live Activity
        </h2>
        <div className="flex items-center gap-2">
          <span className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold">
            Auto-refresh
          </span>
          <button
            onClick={fetchActivities}
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-gray-700 transition-colors"
            title="Refresh now"
          >
            <RefreshCw className={`h-4 w-4 text-slate-400 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Activity List */}
      {activities.length > 0 ? (
        <div className="space-y-2">
          {activities.map((activity, index) => {
            const Icon = getIcon(activity.icon);
            return (
              <button
                key={activity.id}
                onClick={() => navigate(activity.path)}
                className={`w-full group ${activity.bgColor} rounded-xl p-3 md:p-4 hover:scale-[1.02] transition-all duration-200 border-2 border-transparent hover:border-emerald-400 dark:hover:border-emerald-600 text-left`}
              >
                <div className="flex items-center gap-3">
                  {/* Time */}
                  <div className="flex items-center gap-1.5 min-w-[45px]">
                    <Clock className="h-3.5 w-3.5 text-slate-400" />
                    <span className="text-xs font-semibold text-slate-600 dark:text-gray-400">
                      {getRelativeTime(activity.timestamp)}
                    </span>
                  </div>

                  {/* Separator */}
                  <div className="w-px h-6 bg-slate-300 dark:bg-gray-600" />

                  {/* Icon */}
                  <div className={`p-2 rounded-lg ${activity.color} bg-white dark:bg-gray-800 shadow-sm`}>
                    <Icon className="h-4 w-4" />
                  </div>

                  {/* Title */}
                  <p className="flex-1 text-sm md:text-base font-medium text-slate-800 dark:text-white">
                    {activity.title}
                  </p>

                  {/* Arrow */}
                  <div className="opacity-0 group-hover:opacity-100 transition-opacity">
                    <ArrowRight className={`h-4 w-4 ${activity.color}`} />
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="text-center py-8 text-slate-500 dark:text-gray-400">
          <div className="text-4xl mb-2">📭</div>
          <p className="text-sm">No recent activity</p>
        </div>
      )}

      {/* View All Link */}
      {activities.length > 0 && (
        <div className="mt-4 pt-4 border-t border-slate-200 dark:border-gray-700">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate('/notifications')}
            className="w-full text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-900/20"
          >
            View All Activity ({activities.length}) →
          </Button>
        </div>
      )}

      {/* Last Refresh Time */}
      <div className="mt-2 text-center">
        <p className="text-[10px] md:text-xs text-slate-400 dark:text-gray-500">
          Last updated: {lastRefresh.toLocaleTimeString()}
        </p>
      </div>
    </Card>
  );
};

export default ActivityFeed;
