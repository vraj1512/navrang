import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Card } from '../ui/card';
import {
  ArrowUpRight,
  ArrowDownRight,
  TrendingUp,
  TrendingDown,
  Minus
} from 'lucide-react';
import {
  LineChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  AreaChart,
  Area
} from 'recharts';

/**
 * Enhanced Metric Card Component
 *
 * Features:
 * - Animated circular progress indicator
 * - 7-day mini sparkline trend graph
 * - Gradient backgrounds and shadows
 * - Hover effects with expanded details
 * - Period comparison (week/month)
 * - Icon animations on hover
 *
 * @param {Object} props - Component props
 * @param {string} props.title - Metric title
 * @param {string|number} props.value - Main metric value
 * @param {number} props.change - Percentage change from previous period
 * @param {React.Component} props.icon - Icon component from lucide-react
 * @param {string} props.color - Color theme (emerald, amber, blue, purple, etc.)
 * @param {string} props.details - Additional details about the metric
 * @param {Array} props.trendData - Array of 7 days trend data [{date, value}]
 * @param {Object} props.comparison - Comparison data {previous, period: 'week'|'month'}
 * @param {string} props.prefix - Value prefix (e.g., '₹')
 * @param {string} props.suffix - Value suffix (e.g., 'g', 'K')
 */
const MetricCard = ({
  title,
  value,
  change = 0,
  icon: Icon,
  color = 'emerald',
  details = '',
  trendData = [],
  comparison = null,
  prefix = '',
  suffix = ''
}) => {
  const [isHovered, setIsHovered] = useState(false);

  // Color mappings for gradients and styles
  const colorConfig = {
    emerald: {
      from: 'from-emerald-500',
      to: 'to-emerald-600',
      bgLight: 'bg-emerald-50',
      bgDark: 'dark:bg-emerald-900/20',
      textLight: 'text-emerald-600',
      textDark: 'dark:text-emerald-400',
      borderLight: 'border-emerald-200',
      borderDark: 'dark:border-emerald-800',
      gradientStart: '#10b981',
      gradientEnd: '#059669'
    },
    amber: {
      from: 'from-amber-500',
      to: 'to-amber-600',
      bgLight: 'bg-amber-50',
      bgDark: 'dark:bg-amber-900/20',
      textLight: 'text-amber-600',
      textDark: 'dark:text-amber-400',
      borderLight: 'border-amber-200',
      borderDark: 'dark:border-amber-800',
      gradientStart: '#f59e0b',
      gradientEnd: '#d97706'
    },
    blue: {
      from: 'from-blue-500',
      to: 'to-blue-600',
      bgLight: 'bg-blue-50',
      bgDark: 'dark:bg-blue-900/20',
      textLight: 'text-blue-600',
      textDark: 'dark:text-blue-400',
      borderLight: 'border-blue-200',
      borderDark: 'dark:border-blue-800',
      gradientStart: '#3b82f6',
      gradientEnd: '#2563eb'
    },
    purple: {
      from: 'from-purple-500',
      to: 'to-purple-600',
      bgLight: 'bg-purple-50',
      bgDark: 'dark:bg-purple-900/20',
      textLight: 'text-purple-600',
      textDark: 'dark:text-purple-400',
      borderLight: 'border-purple-200',
      borderDark: 'dark:border-purple-800',
      gradientStart: '#a855f7',
      gradientEnd: '#9333ea'
    },
    cyan: {
      from: 'from-cyan-500',
      to: 'to-cyan-600',
      bgLight: 'bg-cyan-50',
      bgDark: 'dark:bg-cyan-900/20',
      textLight: 'text-cyan-600',
      textDark: 'dark:text-cyan-400',
      borderLight: 'border-cyan-200',
      borderDark: 'dark:border-cyan-800',
      gradientStart: '#06b6d4',
      gradientEnd: '#0891b2'
    },
    rose: {
      from: 'from-rose-500',
      to: 'to-rose-600',
      bgLight: 'bg-rose-50',
      bgDark: 'dark:bg-rose-900/20',
      textLight: 'text-rose-600',
      textDark: 'dark:text-rose-400',
      borderLight: 'border-rose-200',
      borderDark: 'dark:border-rose-800',
      gradientStart: '#f43f5e',
      gradientEnd: '#e11d48'
    }
  };

  const config = colorConfig[color] || colorConfig.emerald;

  // Calculate circular progress
  const calculateProgress = (change) => {
    // Normalize change to 0-100 range for circular progress
    const absChange = Math.abs(change);
    return Math.min(absChange * 5, 100); // Scale up for visibility
  };

  const progress = calculateProgress(change);
  const isPositive = change >= 0;
  const hasSignificantChange = Math.abs(change) > 0.1;

  // Custom tooltip for sparkline
  const CustomTooltip = ({ active, payload }) => {
    if (active && payload && payload.length) {
      return (
        <div className="bg-white dark:bg-gray-800 p-2 rounded-lg shadow-lg border border-slate-200 dark:border-gray-700">
          <p className="text-xs text-slate-600 dark:text-gray-400">
            {new Date(payload[0].payload.date).toLocaleDateString('en-IN', { weekday: 'short', month: 'short', day: 'numeric' })}
          </p>
          <p className="text-sm font-semibold text-slate-800 dark:text-white">
            {prefix}{payload[0].value.toLocaleString('en-IN')}{suffix}
          </p>
        </div>
      );
    }
    return null;
  };

  // Prepare sparkline data
  const sparklineData = trendData.map(item => ({
    date: item.date,
    value: typeof item.value === 'number' ? item.value : 0
  }));

  // Generate gradient ID unique to this card
  const gradientId = `sparklineGradient-${title.replace(/\s+/g, '-')}`;

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      onHoverStart={() => setIsHovered(true)}
      onHoverEnd={() => setIsHovered(false)}
      whileHover={{ scale: 1.02, y: -4 }}
      className="h-full"
    >
      <Card className={`relative overflow-hidden bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm border-2 ${config.borderLight} ${config.borderDark} transition-all duration-300 hover:shadow-2xl p-5 h-full`}>
        {/* Animated background gradient on hover */}
        <motion.div
          className={`absolute inset-0 bg-gradient-to-br ${config.from} to-${config.to} opacity-0 dark:opacity-0`}
          animate={{
            opacity: isHovered ? 0.05 : 0
          }}
          transition={{ duration: 0.3 }}
        />

        {/* Decorative animated circles */}
        <motion.div
          className={`absolute -right-8 -top-8 w-32 h-32 rounded-full bg-gradient-to-br ${config.from} to-${config.to} opacity-5 dark:opacity-10`}
          animate={{
            scale: isHovered ? 1.2 : 1,
            rotate: isHovered ? 90 : 0
          }}
          transition={{ duration: 0.5 }}
        />

        <div className="relative z-10">
          {/* Header - Icon and Change Badge */}
          <div className="flex items-start justify-between mb-4">
            {/* Icon with animated background */}
            <motion.div
              className={`p-3 rounded-2xl bg-gradient-to-br ${config.from} ${config.to} shadow-lg`}
              animate={{
                rotate: isHovered ? [0, -10, 10, -10, 0] : 0,
                scale: isHovered ? 1.1 : 1
              }}
              transition={{ duration: 0.5 }}
            >
              <Icon className="h-6 w-6 text-white" />
            </motion.div>

            {/* Change Badge with animated circular progress */}
            <div className="relative">
              {/* Circular progress SVG */}
              {hasSignificantChange && (
                <svg className="absolute -inset-2 w-12 h-12 transform -rotate-90" viewBox="0 0 36 36">
                  <motion.path
                    d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                    fill="none"
                    stroke={isPositive ? '#10b981' : '#ef4444'}
                    strokeWidth="3"
                    strokeDasharray={`${progress}, 100`}
                    strokeLinecap="round"
                    initial={{ strokeDasharray: '0, 100' }}
                    animate={{ strokeDasharray: `${progress}, 100` }}
                    transition={{ duration: 1, delay: 0.2 }}
                    className="opacity-20"
                  />
                </svg>
              )}

              {/* Badge content */}
              <motion.div
                className={`flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-full ${
                  isPositive
                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                    : change < 0
                    ? 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300'
                    : 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300'
                }`}
                animate={{
                  scale: isHovered ? 1.05 : 1
                }}
                transition={{ duration: 0.2 }}
              >
                {isPositive ? (
                  <motion.div
                    initial={{ rotate: -45 }}
                    animate={{ rotate: 0 }}
                    transition={{ delay: 0.3, type: 'spring', stiffness: 200 }}
                  >
                    <ArrowUpRight className="h-3 w-3" />
                  </motion.div>
                ) : change < 0 ? (
                  <motion.div
                    initial={{ rotate: 45 }}
                    animate={{ rotate: 0 }}
                    transition={{ delay: 0.3, type: 'spring', stiffness: 200 }}
                  >
                    <ArrowDownRight className="h-3 w-3" />
                  </motion.div>
                ) : (
                  <Minus className="h-3 w-3" />
                )}
                {Math.abs(change).toFixed(1)}%
              </motion.div>
            </div>
          </div>

          {/* Main Value */}
          <motion.div
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.1 }}
            className="mb-2"
          >
            <p className="text-3xl font-bold text-slate-800 dark:text-white mb-1">
              {prefix}{typeof value === 'number' ? value.toLocaleString('en-IN', { maximumFractionDigits: 1 }) : value}{suffix}
            </p>
            <p className="text-sm font-medium text-slate-600 dark:text-gray-400">{title}</p>
          </motion.div>

          {/* Details */}
          {details && (
            <p className="text-xs text-slate-500 dark:text-gray-500 mb-3">{details}</p>
          )}

          {/* Comparison Info */}
          {comparison && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{
                opacity: isHovered ? 1 : 0.7,
                height: isHovered ? 'auto' : 'auto'
              }}
              className={`text-xs ${config.bgLight} ${config.bgDark} ${config.textLight} ${config.textDark} px-2 py-1 rounded-lg mb-3 inline-block`}
            >
              <span className="font-semibold">vs {comparison.period === 'week' ? 'last week' : 'last month'}:</span>{' '}
              {prefix}{comparison.previous?.toLocaleString('en-IN') || 'N/A'}{suffix}
            </motion.div>
          )}

          {/* Sparkline - Mini Trend Graph */}
          {sparklineData.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.3 }}
              className="mt-3"
            >
              <div className="h-16 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={sparklineData}>
                    <defs>
                      <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={config.gradientStart} stopOpacity={0.3}/>
                        <stop offset="95%" stopColor={config.gradientEnd} stopOpacity={0}/>
                      </linearGradient>
                    </defs>
                    <Tooltip content={<CustomTooltip />} />
                    <Area
                      type="monotone"
                      dataKey="value"
                      stroke={config.gradientStart}
                      strokeWidth={2}
                      fill={`url(#${gradientId})`}
                      animationDuration={1000}
                      animationBegin={300}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              {/* Trend indicator */}
              <div className="flex items-center gap-1 mt-2">
                {isPositive ? (
                  <TrendingUp className={`h-3 w-3 ${config.textLight} ${config.textDark}`} />
                ) : change < 0 ? (
                  <TrendingDown className="h-3 w-3 text-red-600 dark:text-red-400" />
                ) : (
                  <Minus className="h-3 w-3 text-slate-400" />
                )}
                <span className="text-xs text-slate-500 dark:text-gray-500">
                  7-day trend
                </span>
              </div>
            </motion.div>
          )}

          {/* Hover Details Expansion */}
          <motion.div
            initial={false}
            animate={{
              height: isHovered ? 'auto' : 0,
              opacity: isHovered ? 1 : 0
            }}
            transition={{ duration: 0.3 }}
            className="overflow-hidden"
          >
            <div className="pt-3 mt-3 border-t border-slate-200 dark:border-gray-700">
              <div className="grid grid-cols-3 gap-2 text-center">
                {sparklineData.length >= 7 && (
                  <>
                    <div className={`p-2 rounded-lg ${config.bgLight} ${config.bgDark}`}>
                      <p className="text-[10px] text-slate-500 dark:text-gray-500">High</p>
                      <p className="text-sm font-bold text-slate-800 dark:text-white">
                        {prefix}{Math.max(...sparklineData.map(d => d.value)).toLocaleString('en-IN', { maximumFractionDigits: 0 })}{suffix}
                      </p>
                    </div>
                    <div className={`p-2 rounded-lg ${config.bgLight} ${config.bgDark}`}>
                      <p className="text-[10px] text-slate-500 dark:text-gray-500">Low</p>
                      <p className="text-sm font-bold text-slate-800 dark:text-white">
                        {prefix}{Math.min(...sparklineData.map(d => d.value)).toLocaleString('en-IN', { maximumFractionDigits: 0 })}{suffix}
                      </p>
                    </div>
                    <div className={`p-2 rounded-lg ${config.bgLight} ${config.bgDark}`}>
                      <p className="text-[10px] text-slate-500 dark:text-gray-500">Avg</p>
                      <p className="text-sm font-bold text-slate-800 dark:text-white">
                        {prefix}{(sparklineData.reduce((acc, d) => acc + d.value, 0) / sparklineData.length).toLocaleString('en-IN', { maximumFractionDigits: 0 })}{suffix}
                      </p>
                    </div>
                  </>
                )}
              </div>
            </div>
          </motion.div>
        </div>

        {/* Shine effect on hover */}
        <motion.div
          className="absolute inset-0 bg-gradient-to-r from-transparent via-white/20 to-transparent skew-x-12"
          initial={{ x: '-100%' }}
          animate={{
            x: isHovered ? '200%' : '-100%'
          }}
          transition={{
            duration: 0.8,
            ease: 'easeInOut'
          }}
          style={{ display: isHovered ? 'block' : 'none' }}
        />
      </Card>
    </motion.div>
  );
};

export default MetricCard;
