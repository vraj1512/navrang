import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card } from '../ui/card';
import { Button } from '../ui/button';
import { get } from '../../utils/api';
import {
  Package, Sparkles, HandCoins, PackageX, CheckSquare,
  Users, TrendingUp, Clock, ArrowRight, RefreshCw, ShoppingCart
} from 'lucide-react';
import './ActivityFeed.css';

/**
 * 🔥 LIVE ACTIVITY FEED - REAL DATA
 *
 * Shows recent activities across the system with REAL backend data
 */
const ActivityFeed = () => {
  const navigate = useNavigate();
  const [activities, setActivities] = useState([]);
  const [loading, setLoading] = useState(true);
  const [lastRefresh, setLastRefresh] = useState(new Date());

  // Fetch activities from backend
  const fetchActivities = async () => {
    try {
      setLoading(true);
      const response = await get('/analytics/recent-activity?limit=10');

      // Transform backend data to UI format
      const transformedActivities = response.data.activity.map(item => {
        // Determine icon, color, and path based on type
        let icon = 'Package';
        let color = 'text-[#5C4A3F] dark:text-[#CBBBA9]';
        let bgColor = 'bg-[#F1ECE3] dark:bg-muted';
        let path = '/ledger';
        let title = item.description;

        switch (item.type) {
          case 'entry':
            icon = 'Sparkles';
            color = 'text-[#5C4A3F] dark:text-[#CBBBA9]';
            bgColor = 'bg-[#F1ECE3] dark:bg-muted';
            title = `📝 ${item.description}`;
            // Include supplier_id AND entry_id for auto-selection and highlight
            path = item.supplier_id ? `/ledger?supplier=${item.supplier_id}&entry=${item.id}` : '/ledger';
            break;
          case 'settlement':
            icon = 'HandCoins';
            color = 'text-[hsl(var(--success))] dark:text-[hsl(var(--success))]';
            bgColor = 'bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)]';
            title = `💰 ${item.description}`;
            // Include supplier_id AND settlement_id for auto-selection and highlight
            path = item.supplier_id ? `/ledger?supplier=${item.supplier_id}&settlement=${item.id}` : '/ledger';
            break;
          case 'order':
            icon = 'ShoppingCart';
            color = 'text-[#5C4A3F] dark:text-[#CBBBA9]';
            bgColor = 'bg-[#F1ECE3] dark:bg-muted';
            title = `🛒 ${item.description}`;
            path = `/orders/${item.id}`;
            break;
          case 'return':
            icon = 'PackageX';
            color = 'text-destructive dark:text-destructive';
            bgColor = 'bg-[hsl(var(--destructive)/0.08)] dark:bg-[hsl(var(--destructive)/0.1)]';
            title = `📦 ${item.description}`;
            path = '/supplier-returns';
            break;
          case 'approval':
            icon = 'CheckSquare';
            color = 'text-[#7A591D] dark:text-[#C89B4B]';
            bgColor = 'bg-[#E9D9B4]/40 dark:bg-amber-900/20';
            title = `✅ ${item.description}`;
            path = '/notifications';
            break;
          default:
            break;
        }

        return {
          id: item.id,
          type: item.type,
          icon,
          title,
          timestamp: new Date(item.date),
          path,
          color,
          bgColor
        };
      });

      setActivities(transformedActivities);
      setLastRefresh(new Date());
    } catch (error) {
      console.error('Error fetching activities:', error);
      // If API fails, show empty state (no mock data fallback)
      setActivities([]);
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
    }, 30000);

    return () => clearInterval(interval);
  }, []);

  // Format relative time
  const getRelativeTime = (timestamp) => {
    const now = new Date();
    const diff = Math.floor((now - timestamp) / 1000);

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
      HandCoins,
      PackageX,
      CheckSquare,
      Users,
      TrendingUp,
      ShoppingCart
    };
    return icons[iconName] || Package;
  };

  if (loading && activities.length === 0) {
    return (
      <Card className="p-6 bg-card border-2 border-stone-200 dark:border-stone-700">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg md:text-xl font-bold text-stone-800 dark:text-white flex items-center gap-2">
            Live activity
          </h2>
          <RefreshCw className="h-4 w-4 animate-spin text-[hsl(var(--success))]" />
        </div>
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-16 bg-stone-100 dark:bg-stone-700 rounded-xl animate-pulse" />
          ))}
        </div>
      </Card>
    );
  }

  return (
    <Card className="p-4 md:p-6 bg-card border-2 border-stone-200 dark:border-stone-700">
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg md:text-xl font-bold text-stone-800 dark:text-white flex items-center gap-2">
          Live activity
        </h2>
        <div className="flex items-center gap-2">
          <span className="text-xs text-[hsl(var(--success))] font-semibold">
            Auto-refresh • 30s
          </span>
          <button
            onClick={fetchActivities}
            disabled={loading}
            className="p-1.5 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-700 transition-colors disabled:opacity-50"
            title="Refresh now"
          >
            <RefreshCw className={`h-4 w-4 text-stone-500 dark:text-stone-400 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Activity List */}
      {activities.length > 0 ? (
        <div className="space-y-2 m-stagger activity-feed-list">
          {activities.slice(0, 5).map((activity) => {
            const Icon = getIcon(activity.icon);
            return (
              <button
                key={activity.id}
                onClick={() => navigate(activity.path)}
                className={`w-full group ${activity.bgColor} rounded-xl p-3 md:p-4 border-2 border-transparent hover:border-[hsl(var(--success)/0.3)] dark:hover:border-[hsl(var(--success)/0.3)] text-left transition-[background-color,border-color] [transition-duration:var(--motion-dur-fast)] [transition-timing-function:var(--motion-ease-out)]`}
              >
                <div className="flex items-center gap-3">
                  {/* Time */}
                  <div className="flex items-center gap-1.5 min-w-[45px]">
                    <Clock className="h-3.5 w-3.5 text-stone-500 dark:text-stone-400" />
                    <span className="text-xs font-semibold text-stone-600 dark:text-stone-400">
                      {getRelativeTime(activity.timestamp)}
                    </span>
                  </div>

                  {/* Separator */}
                  <div className="w-px h-6 bg-stone-300 dark:bg-stone-600" />

                  {/* Icon */}
                  <div className={`p-2 rounded-lg ${activity.color} bg-white dark:bg-stone-800 shadow-sm`}>
                    <Icon className="h-4 w-4" />
                  </div>

                  {/* Title */}
                  <p className="flex-1 text-sm md:text-base font-medium text-stone-800 dark:text-white line-clamp-1">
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
        <div className="text-center py-8 text-stone-500 dark:text-stone-400">
          <div className="text-4xl mb-2">📭</div>
          <p className="text-sm font-semibold">No recent activity</p>
          <p className="text-xs mt-1">Activities will appear here as they happen</p>
        </div>
      )}

      {/* View All Link */}
      {activities.length > 5 && (
        <div className="mt-4 pt-4 border-t border-stone-200 dark:border-stone-700">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate('/notifications')}
            className="w-full text-[hsl(var(--success))] hover:bg-[hsl(var(--success)/0.08)] dark:hover:bg-[hsl(var(--success)/0.1)]"
          >
            View All Activity ({activities.length}) →
          </Button>
        </div>
      )}

      {/* Last Refresh Time */}
      <div className="mt-2 text-center">
        <p className="text-[10px] md:text-xs text-stone-500 dark:text-stone-400">
          Last updated: {lastRefresh.toLocaleTimeString()}
        </p>
      </div>
    </Card>
  );
};

export default ActivityFeed;
