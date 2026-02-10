import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Card } from '../ui/card';
import {
  Target,
  TrendingUp,
  IndianRupee,
  CheckCircle,
  Loader2
} from 'lucide-react';

/**
 * Performance Metrics Widget - Daily Goals & Progress
 *
 * Shows daily performance targets with animated progress bars and color coding
 * - Entries processed (target: 15)
 * - Orders created (target: 10)
 * - Collections received (target: ₹1.5L)
 * - Approvals completed (target: 20)
 */
const PerformanceWidget = ({ metrics, loading }) => {
  // Animation state for progress bars
  const [animatedValues, setAnimatedValues] = useState({
    entries: 0,
    orders: 0,
    collections: 0,
    approvals: 0
  });

  // Daily targets configuration
  const targets = {
    entries: 15,
    orders: 10,
    collections: 150000, // ₹1.5L in actual value
    approvals: 20
  };

  // Current values (could be passed via props or fetched)
  const currentValues = {
    entries: metrics?.today_entries || 0,
    orders: metrics?.today_orders || 0,
    collections: metrics?.today_collections || 0,
    approvals: metrics?.today_approvals || 0
  };

  // Animate progress on mount
  useEffect(() => {
    if (!loading) {
      const duration = 1500; // 1.5s animation
      const steps = 60;
      const interval = duration / steps;

      let step = 0;
      const timer = setInterval(() => {
        step++;
        const progress = step / steps;

        // Easing function for smooth animation
        const easeOut = 1 - Math.pow(1 - progress, 3);

        setAnimatedValues({
          entries: currentValues.entries * easeOut,
          orders: currentValues.orders * easeOut,
          collections: currentValues.collections * easeOut,
          approvals: currentValues.approvals * easeOut
        });

        if (step >= steps) {
          clearInterval(timer);
          // Ensure final values are exact
          setAnimatedValues(currentValues);
        }
      }, interval);

      return () => clearInterval(timer);
    }
  }, [loading, currentValues]);

  // Calculate percentage and determine color
  const getMetricStatus = (current, target) => {
    const percentage = Math.min((current / target) * 100, 100);

    let color = 'red';
    if (percentage >= 80) color = 'green';
    else if (percentage >= 50) color = 'yellow';

    return { percentage, color };
  };

  // Format currency for display
  const formatCurrency = (value) => {
    if (value >= 100000) {
      return `₹${(value / 100000).toFixed(2)}L`;
    } else if (value >= 1000) {
      return `₹${(value / 1000).toFixed(1)}K`;
    }
    return `₹${value.toLocaleString('en-IN')}`;
  };

  // Metric configurations
  const performanceMetrics = [
    {
      id: 'entries',
      title: 'Entries Processed',
      current: animatedValues.entries,
      target: targets.entries,
      icon: Target,
      iconBg: 'from-purple-500 to-indigo-500',
      bgColor: 'bg-purple-50 dark:bg-purple-900/20',
      textColor: 'text-purple-700 dark:text-purple-300',
      unit: 'entries'
    },
    {
      id: 'orders',
      title: 'Orders Created',
      current: animatedValues.orders,
      target: targets.orders,
      icon: TrendingUp,
      iconBg: 'from-blue-500 to-cyan-500',
      bgColor: 'bg-blue-50 dark:bg-blue-900/20',
      textColor: 'text-blue-700 dark:text-blue-300',
      unit: 'orders'
    },
    {
      id: 'collections',
      title: 'Collections Received',
      current: animatedValues.collections,
      target: targets.collections,
      icon: IndianRupee,
      iconBg: 'from-emerald-500 to-green-500',
      bgColor: 'bg-emerald-50 dark:bg-emerald-900/20',
      textColor: 'text-emerald-700 dark:text-emerald-300',
      unit: '',
      format: formatCurrency
    },
    {
      id: 'approvals',
      title: 'Approvals Completed',
      current: animatedValues.approvals,
      target: targets.approvals,
      icon: CheckCircle,
      iconBg: 'from-orange-500 to-amber-500',
      bgColor: 'bg-orange-50 dark:bg-orange-900/20',
      textColor: 'text-orange-700 dark:text-orange-300',
      unit: 'approvals'
    }
  ];

  // Get progress bar color classes based on status
  const getProgressColor = (color) => {
    const colors = {
      green: 'from-emerald-500 to-green-500',
      yellow: 'from-yellow-500 to-amber-500',
      red: 'from-red-500 to-rose-500'
    };
    return colors[color];
  };

  // Get background color for progress track
  const getProgressBg = (color) => {
    const colors = {
      green: 'bg-emerald-100 dark:bg-emerald-900/30',
      yellow: 'bg-yellow-100 dark:bg-yellow-900/30',
      red: 'bg-red-100 dark:bg-red-900/30'
    };
    return colors[color];
  };

  if (loading) {
    return (
      <Card className="p-4 md:p-6 bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm border-2 border-slate-200 dark:border-gray-700">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg md:text-xl font-bold text-slate-800 dark:text-white flex items-center gap-2">
            <Target className="h-5 w-5 md:h-6 md:w-6 text-emerald-600" />
            Daily Performance Goals
          </h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-32 bg-slate-100 dark:bg-gray-700 rounded-xl animate-pulse" />
          ))}
        </div>
      </Card>
    );
  }

  return (
    <Card className="p-4 md:p-6 bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm border-2 border-slate-200 dark:border-gray-700">
      {/* Header */}
      <div className="flex items-center justify-between mb-4 md:mb-6">
        <h2 className="text-lg md:text-xl font-bold text-slate-800 dark:text-white flex items-center gap-2">
          <Target className="h-5 w-5 md:h-6 md:w-6 text-emerald-600" />
          Daily Performance Goals
        </h2>
        <div className="text-xs md:text-sm text-slate-500 dark:text-gray-400 bg-slate-100 dark:bg-gray-700 px-3 py-1.5 rounded-full font-medium">
          Today
        </div>
      </div>

      {/* Metrics Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 md:gap-4">
        {performanceMetrics.map((metric, index) => {
          const Icon = metric.icon;
          const displayValue = metric.format ? metric.format(Math.round(metric.current)) : Math.round(metric.current);
          const displayTarget = metric.format ? metric.format(metric.target) : metric.target;
          const { percentage, color } = getMetricStatus(Math.round(metric.current), metric.target);
          const progressColor = getProgressColor(color);
          const progressBg = getProgressBg(color);

          return (
            <motion.div
              key={metric.id}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.1, duration: 0.5 }}
              className={`${metric.bgColor} rounded-xl p-4 md:p-5 border-2 border-transparent hover:border-opacity-50 transition-all duration-300 group`}
            >
              {/* Icon & Title */}
              <div className="flex items-start justify-between mb-3">
                <div className={`w-10 h-10 md:w-12 md:h-12 rounded-full bg-gradient-to-r ${metric.iconBg} flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform`}>
                  <Icon className="h-5 w-5 md:h-6 md:w-6 text-white" />
                </div>
                <div className={`text-right`}>
                  <div className={`text-2xl md:text-3xl font-bold ${metric.textColor}`}>
                    {displayValue}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-gray-400">
                    of {displayTarget} {metric.unit}
                  </div>
                </div>
              </div>

              {/* Title */}
              <div className="text-sm md:text-base font-semibold text-slate-800 dark:text-white mb-2">
                {metric.title}
              </div>

              {/* Progress Bar */}
              <div className="relative">
                {/* Background Track */}
                <div className={`h-3 md:h-4 ${progressBg} rounded-full overflow-hidden`}>
                  {/* Animated Progress Fill */}
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${percentage}%` }}
                    transition={{ duration: 1.5, delay: index * 0.1 + 0.2, ease: 'easeOut' }}
                    className={`h-full bg-gradient-to-r ${progressColor} rounded-full relative`}
                  >
                    {/* Shimmer Effect */}
                    <div className="absolute inset-0 bg-white/30 animate-shimmer" />
                  </motion.div>
                </div>

                {/* Percentage Badge */}
                <motion.div
                  initial={{ opacity: 0, scale: 0.5 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ delay: index * 0.1 + 1.5, duration: 0.3 }}
                  className={`absolute -top-1 -right-1 w-8 h-8 md:w-10 md:h-10 rounded-full flex items-center justify-center text-xs font-bold text-white shadow-lg ${
                    percentage >= 80 ? 'bg-gradient-to-r from-emerald-500 to-green-500' :
                    percentage >= 50 ? 'bg-gradient-to-r from-yellow-500 to-amber-500' :
                    'bg-gradient-to-r from-red-500 to-rose-500'
                  }`}
                >
                  {Math.round(percentage)}%
                </motion.div>
              </div>

              {/* Status Text */}
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: index * 0.1 + 1.7, duration: 0.3 }}
                className={`mt-2 text-xs font-semibold ${
                  percentage >= 80 ? 'text-emerald-600 dark:text-emerald-400' :
                  percentage >= 50 ? 'text-yellow-600 dark:text-yellow-400' :
                  'text-red-600 dark:text-red-400'
                }`}
              >
                {percentage >= 80 ? 'On Track! 🎯' :
                 percentage >= 50 ? 'Making Progress 💪' :
                 'Needs Attention ⚠️'}
              </motion.div>
            </motion.div>
          );
        })}
      </div>

      {/* Summary Footer */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 2, duration: 0.5 }}
        className="mt-4 md:mt-6 pt-4 border-t border-slate-200 dark:border-gray-700"
      >
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="text-sm text-slate-600 dark:text-gray-400">
            <span className="font-semibold text-slate-800 dark:text-white">Overall Progress:</span> Keep up the great work!
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 text-xs">
              <div className="w-3 h-3 rounded-full bg-emerald-500"></div>
              <span className="text-slate-600 dark:text-gray-400">On Track</span>
            </div>
            <div className="flex items-center gap-1 text-xs">
              <div className="w-3 h-3 rounded-full bg-yellow-500"></div>
              <span className="text-slate-600 dark:text-gray-400">In Progress</span>
            </div>
            <div className="flex items-center gap-1 text-xs">
              <div className="w-3 h-3 rounded-full bg-red-500"></div>
              <span className="text-slate-600 dark:text-gray-400">Behind</span>
            </div>
          </div>
        </div>
      </motion.div>
    </Card>
  );
};

export default PerformanceWidget;
