import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Card } from '../ui/card';
import { get } from '../../utils/api';
import {
  Trophy, Award, Medal, Users, TrendingUp,
  ArrowUpRight, Loader2
} from 'lucide-react';

/**
 * TopRankingWidget - Displays top suppliers/customers by amount
 *
 * Features:
 * - Top 5 ranking with medal icons for top 3
 * - Progress bars showing relative amounts
 * - Avatar initials using first letter
 * - Amount with ₹ formatting
 * - Click to navigate to details
 * - Animated entrance (staggered)
 * - Hover effects
 * - Responsive design
 * - Loading state
 */
const TopRankingWidget = ({
  type = 'suppliers', // 'suppliers' or 'customers'
  limit = 5,
  title,
  subtitle,
  icon: Icon = Users,
  navigatePath = '/suppliers'
}) => {
  const navigate = useNavigate();
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Fetch data from backend
  useEffect(() => {
    const fetchData = async () => {
      try {
        setLoading(true);
        setError(null);

        // Determine API endpoint based on type
        const endpoint = type === 'suppliers'
          ? `/analytics/top-suppliers?limit=${limit}`
          : `/analytics/top-customers?limit=${limit}`;

        const response = await get(endpoint);
        setData(response.data || []);
      } catch (err) {
        console.error(`Error fetching top ${type}:`, err);
        setError('Failed to load data');
        setData([]);
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [type, limit]);

  // Get medal icon based on rank
  const getMedalIcon = (rank) => {
    const medalProps = { className: "h-5 w-5" };

    switch (rank) {
      case 1:
        return <Trophy {...medalProps} />;
      case 2:
        return <Award {...medalProps} />;
      case 3:
        return <Medal {...medalProps} />;
      default:
        return null;
    }
  };

  // Get medal color based on rank
  const getMedalColor = (rank) => {
    switch (rank) {
      case 1:
        return 'text-amber-500';
      case 2:
        return 'text-slate-400';
      case 3:
        return 'text-amber-700';
      default:
        return 'text-slate-400';
    }
  };

  // Get background color for rank badge
  const getRankBadgeBg = (rank) => {
    switch (rank) {
      case 1:
        return 'bg-gradient-to-br from-amber-400 to-amber-500';
      case 2:
        return 'bg-gradient-to-br from-slate-300 to-slate-400';
      case 3:
        return 'bg-gradient-to-br from-amber-600 to-amber-700';
      default:
        return 'bg-gradient-to-br from-slate-200 to-slate-300';
    }
  };

  // Get avatar color based on rank
  const getAvatarColor = (rank) => {
    const colors = [
      'bg-gradient-to-br from-amber-400 to-amber-500',
      'bg-gradient-to-br from-slate-300 to-slate-400',
      'bg-gradient-to-br from-amber-600 to-amber-700',
      'bg-gradient-to-br from-emerald-400 to-emerald-500',
      'bg-gradient-to-br from-blue-400 to-blue-500'
    ];
    return colors[rank - 1] || 'bg-gradient-to-br from-slate-400 to-slate-500';
  };

  // Format currency
  const formatCurrency = (value) => {
    if (!value) return '₹0';
    return '₹' + Number(value).toLocaleString('en-IN', {
      maximumFractionDigits: 0,
      minimumFractionDigits: 0
    });
  };

  // Get initial letter for avatar
  const getInitial = (name) => {
    if (!name) return '?';
    return name.charAt(0).toUpperCase();
  };

  // Animation variants
  const containerVariants = {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: {
        staggerChildren: 0.1
      }
    }
  };

  const itemVariants = {
    hidden: { opacity: 0, x: -20 },
    visible: {
      opacity: 1,
      x: 0,
      transition: {
        type: "spring",
        stiffness: 300,
        damping: 24
      }
    }
  };

  // Loading state
  if (loading) {
    return (
      <Card className="p-4 md:p-6 bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm border-2 border-slate-200 dark:border-gray-700">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-lg bg-gradient-to-br from-emerald-500 to-cyan-500">
              <Icon className="h-5 w-5 text-white" />
            </div>
            <div>
              <h2 className="text-lg md:text-xl font-bold text-slate-800 dark:text-white">
                {title || `Top ${type.charAt(0).toUpperCase() + type.slice(1)}`}
              </h2>
              <p className="text-xs text-slate-600 dark:text-gray-400">
                {subtitle || `By total amount`}
              </p>
            </div>
          </div>
        </div>
        <div className="flex items-center justify-center h-48">
          <Loader2 className="h-8 w-8 animate-spin text-emerald-600" />
        </div>
      </Card>
    );
  }

  // Error state
  if (error) {
    return (
      <Card className="p-4 md:p-6 bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm border-2 border-red-200 dark:border-red-800">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-lg bg-gradient-to-br from-red-500 to-red-600">
              <Icon className="h-5 w-5 text-white" />
            </div>
            <div>
              <h2 className="text-lg md:text-xl font-bold text-slate-800 dark:text-white">
                {title || `Top ${type.charAt(0).toUpperCase() + type.slice(1)}`}
              </h2>
            </div>
          </div>
        </div>
        <div className="flex items-center justify-center h-48 text-red-600 dark:text-red-400">
          <p className="text-sm">{error}</p>
        </div>
      </Card>
    );
  }

  // Empty state
  if (data.length === 0) {
    return (
      <Card className="p-4 md:p-6 bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm border-2 border-slate-200 dark:border-gray-700">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-lg bg-gradient-to-br from-emerald-500 to-cyan-500">
              <Icon className="h-5 w-5 text-white" />
            </div>
            <div>
              <h2 className="text-lg md:text-xl font-bold text-slate-800 dark:text-white">
                {title || `Top ${type.charAt(0).toUpperCase() + type.slice(1)}`}
              </h2>
              <p className="text-xs text-slate-600 dark:text-gray-400">
                {subtitle || `By total amount`}
              </p>
            </div>
          </div>
        </div>
        <div className="flex flex-col items-center justify-center h-48 text-center">
          <Icon className="h-12 w-12 text-slate-400 mb-3" />
          <p className="text-slate-600 dark:text-gray-400 text-sm font-medium">
            No data available
          </p>
          <p className="text-xs text-slate-500 dark:text-gray-500 mt-1">
            {type.charAt(0).toUpperCase() + type.slice(1)} will appear here
          </p>
        </div>
      </Card>
    );
  }

  // Calculate max amount for progress bars
  const maxAmount = Math.max(...data.map(item => item.total_amount || 0));

  return (
    <Card className="p-4 md:p-6 bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm border-2 border-slate-200 dark:border-gray-700">
      {/* Header */}
      <div className="flex items-center justify-between mb-4 md:mb-6">
        <div className="flex items-center gap-2 md:gap-3">
          <div className="p-2 rounded-lg bg-gradient-to-br from-emerald-500 to-cyan-500 shadow-lg">
            <Icon className="h-5 w-5 text-white" />
          </div>
          <div>
            <h2 className="text-base md:text-xl font-bold text-slate-800 dark:text-white">
              {title || `Top ${type.charAt(0).toUpperCase() + type.slice(1)}`}
            </h2>
            <p className="text-xs text-slate-600 dark:text-gray-400">
              {subtitle || `By total amount`}
            </p>
          </div>
        </div>
        <TrendingUp className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
      </div>

      {/* Rankings List */}
      <motion.div
        variants={containerVariants}
        initial="hidden"
        animate="visible"
        className="space-y-2 md:space-y-3"
      >
        {data.map((item, index) => {
          const rank = index + 1;
          const percentage = maxAmount > 0 ? ((item.total_amount || 0) / maxAmount) * 100 : 0;
          const name = item.name || item.supplier_name || item.customer_name || 'Unknown';

          return (
            <motion.button
              key={item.id || item.supplier_id || item.customer_id || index}
              variants={itemVariants}
              onClick={() => navigate(`${navigatePath}/${item.id || item.supplier_id || item.customer_id}`)}
              className="w-full group relative overflow-hidden bg-slate-50 dark:bg-gray-700/50 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-xl p-3 md:p-4 transition-all duration-200 border-2 border-transparent hover:border-emerald-400 dark:hover:border-emerald-600 text-left"
            >
              <div className="flex items-center gap-3">
                {/* Rank Badge with Medal */}
                <div className="flex-shrink-0">
                  <div className={`w-10 h-10 md:w-12 md:h-12 rounded-full ${getRankBadgeBg(rank)} flex items-center justify-center shadow-lg`}>
                    {rank <= 3 ? (
                      <span className={`${getMedalColor(rank)}`}>
                        {getMedalIcon(rank)}
                      </span>
                    ) : (
                      <span className="text-sm md:text-base font-bold text-slate-600">
                        #{rank}
                      </span>
                    )}
                  </div>
                </div>

                {/* Avatar with Initial */}
                <div className={`flex-shrink-0 w-10 h-10 md:w-12 md:h-12 rounded-full ${getAvatarColor(rank)} flex items-center justify-center shadow-md`}>
                  <span className="text-base md:text-lg font-bold text-white">
                    {getInitial(name)}
                  </span>
                </div>

                {/* Name and Amount */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between mb-1">
                    <p className="text-sm md:text-base font-semibold text-slate-800 dark:text-white truncate pr-2">
                      {name}
                    </p>
                    <div className="flex items-center gap-1">
                      <span className="text-sm md:text-base font-bold text-emerald-600 dark:text-emerald-400">
                        {formatCurrency(item.total_amount || item.amount || 0)}
                      </span>
                      <ArrowUpRight className="h-4 w-4 text-emerald-600 dark:text-emerald-400 opacity-0 group-hover:opacity-100 transition-opacity" />
                    </div>
                  </div>

                  {/* Progress Bar */}
                  <div className="relative w-full h-2 bg-slate-200 dark:bg-gray-600 rounded-full overflow-hidden">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${percentage}%` }}
                      transition={{ duration: 0.8, delay: index * 0.1 }}
                      className={`absolute top-0 left-0 h-full rounded-full ${
                        rank === 1
                          ? 'bg-gradient-to-r from-amber-400 to-amber-500'
                          : rank === 2
                          ? 'bg-gradient-to-r from-slate-300 to-slate-400'
                          : rank === 3
                          ? 'bg-gradient-to-r from-amber-600 to-amber-700'
                          : 'bg-gradient-to-r from-emerald-400 to-emerald-500'
                      }`}
                    />
                  </div>

                  {/* Additional Info */}
                  {item.transactions_count && (
                    <p className="text-xs text-slate-500 dark:text-gray-400 mt-1">
                      {item.transactions_count} transaction{item.transactions_count !== 1 ? 's' : ''}
                    </p>
                  )}
                </div>
              </div>

              {/* Hover Effect Overlay */}
              <div className="absolute inset-0 bg-gradient-to-r from-emerald-500/5 to-cyan-500/5 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none rounded-xl" />
            </motion.button>
          );
        })}
      </motion.div>

      {/* View All Link */}
      {data.length > 0 && (
        <div className="mt-4 pt-4 border-t border-slate-200 dark:border-gray-700">
          <button
            onClick={() => navigate(navigatePath)}
            className="w-full text-center text-sm font-medium text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors"
          >
            View All {type.charAt(0).toUpperCase() + type.slice(1)} →
          </button>
        </div>
      )}
    </Card>
  );
};

export default TopRankingWidget;
