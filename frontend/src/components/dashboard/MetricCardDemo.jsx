/**
 * METRIC CARD DEMO PAGE
 *
 * This is a demonstration page showing all features of the enhanced MetricCard component.
 * You can view this page temporarily to see the cards in action.
 *
 * To view: Add a route in App.js: <Route path="/metric-demo" element={<MetricCardDemo />} />
 */

import React, { useState } from 'react';
import MetricCard from './MetricCard';
import {
  IndianRupee,
  Package,
  TrendingUp,
  Users,
  DollarSign,
  CreditCard,
  AlertTriangle,
  ShoppingCart
} from 'lucide-react';

const MetricCardDemo = () => {
  const [darkMode, setDarkMode] = useState(false);

  // Toggle dark mode
  React.useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [darkMode]);

  // Sample 7-day trend data
  const generateTrendData = (baseValue, variance) => {
    const data = [];
    const today = new Date();
    for (let i = 6; i >= 0; i--) {
      const date = new Date(today);
      date.setDate(date.getDate() - i);
      const randomVariance = (Math.random() - 0.5) * variance;
      data.push({
        date: date.toISOString(),
        value: Math.round(baseValue + randomVariance)
      });
    }
    return data;
  };

  // Demo metrics with different configurations
  const demoMetrics = [
    // Revenue Card - Positive trend
    {
      title: "Today's Revenue",
      value: 125.5,
      change: 12.5,
      icon: IndianRupee,
      color: 'emerald',
      details: 'Daily sales collection',
      prefix: '₹',
      suffix: 'K',
      trendData: generateTrendData(120000, 40000),
      comparison: {
        previous: 111.5,
        period: 'week'
      }
    },

    // Inventory Card - Negative trend
    {
      title: 'Gold Inventory',
      value: 485.25,
      change: -2.3,
      icon: Package,
      color: 'amber',
      details: 'Available gold stock',
      suffix: 'g',
      trendData: generateTrendData(500, 50),
      comparison: {
        previous: 497.5,
        period: 'month'
      }
    },

    // Orders Card - Slight positive
    {
      title: 'Pending Orders',
      value: 23,
      change: 8.5,
      icon: Package,
      color: 'blue',
      details: 'Orders in progress',
      trendData: generateTrendData(20, 8),
      comparison: {
        previous: 21,
        period: 'week'
      }
    },

    // Cash Flow - Strong positive
    {
      title: 'Cash Flow',
      value: 485000,
      change: 15.2,
      icon: TrendingUp,
      color: 'purple',
      details: 'Receivables: ₹6,25,000',
      prefix: '₹',
      trendData: generateTrendData(420000, 100000),
      comparison: {
        previous: 421000,
        period: 'month'
      }
    },

    // New Customers - Cyan theme
    {
      title: 'New Customers',
      value: 8,
      change: 33.3,
      icon: Users,
      color: 'cyan',
      details: 'Added this week',
      trendData: generateTrendData(5, 4),
      comparison: {
        previous: 6,
        period: 'week'
      }
    },

    // Outstanding - Rose theme (warning)
    {
      title: 'Overdue Payments',
      value: 45000,
      change: -18.5,
      icon: AlertTriangle,
      color: 'rose',
      details: 'Action required',
      prefix: '₹',
      trendData: generateTrendData(55000, 15000),
      comparison: {
        previous: 55250,
        period: 'week'
      }
    },

    // Total Sales - High value
    {
      title: 'Monthly Sales',
      value: 2850000,
      change: 22.8,
      icon: DollarSign,
      color: 'emerald',
      details: 'This month so far',
      prefix: '₹',
      trendData: generateTrendData(2300000, 500000),
      comparison: {
        previous: 2320000,
        period: 'month'
      }
    },

    // Credit Sales - Purple theme
    {
      title: 'Credit Sales',
      value: 125000,
      change: 5.2,
      icon: CreditCard,
      color: 'purple',
      details: 'On credit terms',
      prefix: '₹',
      trendData: generateTrendData(119000, 25000),
      comparison: {
        previous: 118800,
        period: 'week'
      }
    }
  ];

  return (
    <div className={`min-h-screen ${darkMode ? 'dark' : ''}`}>
      <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 dark:from-gray-900 dark:via-gray-900 dark:to-gray-900 transition-colors duration-300">
        {/* Header */}
        <div className="bg-white/90 dark:bg-gray-800/90 backdrop-blur-xl border-b border-slate-200 dark:border-gray-700 sticky top-0 z-50">
          <div className="max-w-[1800px] mx-auto px-4 md:px-6 py-4">
            <div className="flex items-center justify-between">
              <div>
                <h1 className="text-2xl md:text-3xl font-bold bg-gradient-to-r from-emerald-600 to-cyan-600 bg-clip-text text-transparent">
                  Enhanced Metric Card Demo
                </h1>
                <p className="text-sm text-slate-600 dark:text-gray-400 mt-1">
                  Hover over cards to see animations and expanded details
                </p>
              </div>
              <button
                onClick={() => setDarkMode(!darkMode)}
                className="px-4 py-2 rounded-lg bg-slate-200 dark:bg-gray-700 text-slate-700 dark:text-gray-300 font-medium hover:bg-slate-300 dark:hover:bg-gray-600 transition-colors"
              >
                {darkMode ? 'Light Mode' : 'Dark Mode'}
              </button>
            </div>
          </div>
        </div>

        <div className="max-w-[1800px] mx-auto px-4 md:px-6 py-8">
          {/* Color Themes Section */}
          <div className="mb-12">
            <h2 className="text-2xl font-bold text-slate-800 dark:text-white mb-6">
              Available Color Themes
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {demoMetrics.slice(0, 6).map((metric, idx) => (
                <MetricCard key={idx} {...metric} />
              ))}
            </div>
          </div>

          {/* Large Values Section */}
          <div className="mb-12">
            <h2 className="text-2xl font-bold text-slate-800 dark:text-white mb-6">
              Large Values with Prefix/Suffix
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {demoMetrics.slice(6, 8).map((metric, idx) => (
                <MetricCard key={idx} {...metric} />
              ))}
            </div>
          </div>

          {/* Feature Highlights */}
          <div className="mb-12">
            <h2 className="text-2xl font-bold text-slate-800 dark:text-white mb-6">
              Features Demonstrated
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {[
                'Animated circular progress indicator',
                '7-day mini sparkline trend graph',
                'Gradient backgrounds and shadows',
                'Hover effects with expanded details',
                'Period comparison (week/month)',
                'Icon animations on hover',
                'High/Low/Average statistics on hover',
                'Shine effect on hover',
                'Responsive design',
                'Dark mode support',
                'Framer Motion animations',
                'Customizable color themes'
              ].map((feature, idx) => (
                <div
                  key={idx}
                  className="flex items-center gap-3 p-4 bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm border-2 border-slate-200 dark:border-gray-700 rounded-xl"
                >
                  <div className="flex-shrink-0 w-8 h-8 rounded-full bg-emerald-100 dark:bg-emerald-900/40 flex items-center justify-center">
                    <svg className="w-4 h-4 text-emerald-600 dark:text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                  </div>
                  <p className="text-sm font-medium text-slate-700 dark:text-gray-300">{feature}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Usage Instructions */}
          <div className="p-6 bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm border-2 border-slate-200 dark:border-gray-700 rounded-xl">
            <h2 className="text-xl font-bold text-slate-800 dark:text-white mb-4">
              Usage Instructions
            </h2>
            <div className="space-y-4 text-sm text-slate-600 dark:text-gray-400">
              <p>
                <strong className="text-slate-800 dark:text-white">1. Import:</strong> Import MetricCard from '../components/dashboard/MetricCard'
              </p>
              <p>
                <strong className="text-slate-800 dark:text-white">2. Configure:</strong> Pass required props (title, value, icon, color) and optional props (change, details, trendData, comparison, prefix, suffix)
              </p>
              <p>
                <strong className="text-slate-800 dark:text-white">3. Trend Data:</strong> Provide an array of 7 days data for the sparkline: [{date, value}]
              </p>
              <p>
                <strong className="text-slate-800 dark:text-white">4. Colors:</strong> Available themes: emerald, amber, blue, purple, cyan, rose
              </p>
              <p>
                <strong className="text-slate-800 dark:text-white">5. Hover:</strong> Hover over cards to see expanded details with high/low/average statistics
              </p>
            </div>
          </div>

          {/* Props Reference */}
          <div className="mt-8 p-6 bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm border-2 border-slate-200 dark:border-gray-700 rounded-xl">
            <h2 className="text-xl font-bold text-slate-800 dark:text-white mb-4">
              Props Reference
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-gray-700">
                    <th className="text-left py-2 px-3 font-semibold text-slate-800 dark:text-white">Prop</th>
                    <th className="text-left py-2 px-3 font-semibold text-slate-800 dark:text-white">Type</th>
                    <th className="text-left py-2 px-3 font-semibold text-slate-800 dark:text-white">Required</th>
                    <th className="text-left py-2 px-3 font-semibold text-slate-800 dark:text-white">Description</th>
                  </tr>
                </thead>
                <tbody className="text-slate-600 dark:text-gray-400">
                  <tr className="border-b border-slate-200 dark:border-gray-700">
                    <td className="py-2 px-3 font-mono text-xs">title</td>
                    <td className="py-2 px-3">string</td>
                    <td className="py-2 px-3">Yes</td>
                    <td className="py-2 px-3">Metric title</td>
                  </tr>
                  <tr className="border-b border-slate-200 dark:border-gray-700">
                    <td className="py-2 px-3 font-mono text-xs">value</td>
                    <td className="py-2 px-3">string|number</td>
                    <td className="py-2 px-3">Yes</td>
                    <td className="py-2 px-3">Main metric value</td>
                  </tr>
                  <tr className="border-b border-slate-200 dark:border-gray-700">
                    <td className="py-2 px-3 font-mono text-xs">icon</td>
                    <td className="py-2 px-3">Component</td>
                    <td className="py-2 px-3">Yes</td>
                    <td className="py-2 px-3">Icon from lucide-react</td>
                  </tr>
                  <tr className="border-b border-slate-200 dark:border-gray-700">
                    <td className="py-2 px-3 font-mono text-xs">color</td>
                    <td className="py-2 px-3">string</td>
                    <td className="py-2 px-3">Yes</td>
                    <td className="py-2 px-3">Color theme (emerald, amber, blue, purple, cyan, rose)</td>
                  </tr>
                  <tr className="border-b border-slate-200 dark:border-gray-700">
                    <td className="py-2 px-3 font-mono text-xs">change</td>
                    <td className="py-2 px-3">number</td>
                    <td className="py-2 px-3">No</td>
                    <td className="py-2 px-3">Percentage change (default: 0)</td>
                  </tr>
                  <tr className="border-b border-slate-200 dark:border-gray-700">
                    <td className="py-2 px-3 font-mono text-xs">details</td>
                    <td className="py-2 px-3">string</td>
                    <td className="py-2 px-3">No</td>
                    <td className="py-2 px-3">Additional information</td>
                  </tr>
                  <tr className="border-b border-slate-200 dark:border-gray-700">
                    <td className="py-2 px-3 font-mono text-xs">trendData</td>
                    <td className="py-2 px-3">array</td>
                    <td className="py-2 px-3">No</td>
                    <td className="py-2 px-3">7-day trend data [{date, value}]</td>
                  </tr>
                  <tr className="border-b border-slate-200 dark:border-gray-700">
                    <td className="py-2 px-3 font-mono text-xs">comparison</td>
                    <td className="py-2 px-3">object</td>
                    <td className="py-2 px-3">No</td>
                    <td className="py-2 px-3">{previous, period: 'week'|'month'}</td>
                  </tr>
                  <tr className="border-b border-slate-200 dark:border-gray-700">
                    <td className="py-2 px-3 font-mono text-xs">prefix</td>
                    <td className="py-2 px-3">string</td>
                    <td className="py-2 px-3">No</td>
                    <td className="py-2 px-3">Value prefix (e.g., '₹')</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 font-mono text-xs">suffix</td>
                    <td className="py-2 px-3">string</td>
                    <td className="py-2 px-3">No</td>
                    <td className="py-2 px-3">Value suffix (e.g., 'g', 'K')</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default MetricCardDemo;
