/**
 * METRIC CARD COMPONENT - USAGE GUIDE
 *
 * This file demonstrates how to use the enhanced MetricCard component in Dashboard.js
 *
 * Installation:
 * 1. The component is located at: /frontend/src/components/dashboard/MetricCard.jsx
 * 2. Import it in Dashboard.js: import MetricCard from '../components/dashboard/MetricCard';
 */

// ============================================================================
// EXAMPLE 1: Basic Usage - Simple Metric Card
// ============================================================================
/*
<MetricCard
  title="Today's Revenue"
  value={125000}
  change={12.5}
  icon={IndianRupee}
  color="emerald"
  details="Daily sales collection"
/>
*/

// ============================================================================
// EXAMPLE 2: With Trend Data - 7-Day Sparkline
// ============================================================================
/*
<MetricCard
  title="Today's Revenue"
  value="₹125.5K"
  change={12.5}
  icon={IndianRupee}
  color="emerald"
  details="Daily sales collection"
  trendData={[
    { date: '2025-02-05', value: 95000 },
    { date: '2025-02-06', value: 110000 },
    { date: '2025-02-07', value: 105000 },
    { date: '2025-02-08', value: 125000 },
    { date: '2025-02-09', value: 115000 },
    { date: '2025-02-10', value: 130000 },
    { date: '2025-02-11', value: 125500 }
  ]}
/>
*/

// ============================================================================
// EXAMPLE 3: With Prefix and Suffix - Currency/Units
// ============================================================================
/*
<MetricCard
  title="Gold Inventory"
  value={485.25}
  change={-2.3}
  icon={Package}
  color="amber"
  details="Available gold stock"
  prefix=""
  suffix="g"
  trendData={/* 7-day array *\/}
/>
*/

// ============================================================================
// EXAMPLE 4: With Comparison - Period Comparison
// ============================================================================
/*
<MetricCard
  title="Pending Orders"
  value={23}
  change={8.5}
  icon={Package}
  color="blue"
  details="Orders in progress"
  comparison={{
    previous: 21,
    period: 'week'
  }}
  trendData={/* 7-day array *\/}
/>
*/

// ============================================================================
// EXAMPLE 5: All Features Combined
// ============================================================================
/*
<MetricCard
  title="Cash Flow"
  value="₹4,85,000"
  change={15.2}
  icon={TrendingUp}
  color="purple"
  details="Receivables: ₹6,25,000"
  prefix="₹"
  suffix=""
  comparison={{
    previous: 421000,
    period: 'month'
  }}
  trendData={[
    { date: '2025-02-05', value: 380000 },
    { date: '2025-02-06', value: 420000 },
    { date: '2025-02-07', value: 395000 },
    { date: '2025-02-08', value: 450000 },
    { date: '2025-02-09', value: 470000 },
    { date: '2025-02-10', value: 485000 },
    { date: '2025-02-11', value: 485000 }
  ]}
/>
*/

// ============================================================================
// INTEGRATION EXAMPLE: Dashboard.js Implementation
// ============================================================================

/*
// 1. Import the component
import MetricCard from '../components/dashboard/MetricCard';
import { IndianRupee, Package, TrendingUp } from 'lucide-react';

// 2. Define your metrics data (in the Dashboard component)
const keyMetrics = [
  {
    title: "Today's Revenue",
    value: metrics?.today_revenue ? (metrics.today_revenue / 1000).toFixed(1) : 0,
    change: metrics?.revenue_change || 0,
    icon: IndianRupee,
    color: 'emerald',
    details: 'Daily sales collection',
    prefix: '₹',
    suffix: 'K',
    trendData: salesTrend.map(item => ({
      date: item.date,
      value: item.amount / 1000
    })),
    comparison: {
      previous: metrics?.last_week_revenue ? (metrics.last_week_revenue / 1000).toFixed(1) : 0,
      period: 'week'
    }
  },
  {
    title: 'Gold Inventory',
    value: metrics?.inventory_balance || 0,
    change: metrics?.inventory_change || 0,
    icon: Package,
    color: 'amber',
    details: 'Available gold stock',
    suffix: 'g',
    trendData: inventoryTrend.map(item => ({
      date: item.date,
      value: item.balance
    })),
    comparison: {
      previous: metrics?.last_month_inventory || 0,
      period: 'month'
    }
  },
  {
    title: 'Pending Orders',
    value: metrics?.pending_orders || 0,
    change: metrics?.orders_change || 0,
    icon: Package,
    color: 'blue',
    details: 'Orders in progress',
    trendData: ordersTrend.map(item => ({
      date: item.date,
      value: item.count
    })),
    comparison: {
      previous: metrics?.last_week_orders || 0,
      period: 'week'
    }
  },
  {
    title: 'Cash Flow',
    value: ((metrics?.cash_receivables || 0) - (metrics?.cash_payables || 0)),
    change: metrics?.cashflow_change || 0,
    icon: TrendingUp,
    color: 'purple',
    details: `Receivables: ₹${(metrics?.cash_receivables || 0).toLocaleString('en-IN')}`,
    prefix: '₹',
    trendData: cashflowTrend.map(item => ({
      date: item.date,
      value: (item.receivables - item.payables)
    })),
    comparison: {
      previous: metrics?.last_month_cashflow || 0,
      period: 'month'
    }
  }
];

// 3. Replace the existing metric cards section with:
<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
  {keyMetrics.map((metric, idx) => (
    <MetricCard key={idx} {...metric} />
  ))}
</div>
*/

// ============================================================================
// AVAILABLE COLOR THEMES
// ============================================================================
/*
- emerald: Green theme (good for revenue, positive metrics)
- amber: Yellow/orange theme (good for inventory, warnings)
- blue: Blue theme (good for neutral metrics, orders)
- purple: Purple theme (good for analytics, cash flow)
- cyan: Cyan theme (good for technology, system metrics)
- rose: Red/pink theme (good for alerts, urgent items)
*/

// ============================================================================
// PROPS REFERENCE
// ============================================================================
/*
Required Props:
  - title: string - The metric title (e.g., "Today's Revenue")
  - value: string|number - The main metric value (e.g., 125000 or "₹125.5K")
  - icon: React.Component - Icon from lucide-react (e.g., IndianRupee)
  - color: string - Color theme (emerald, amber, blue, purple, cyan, rose)

Optional Props:
  - change: number - Percentage change from previous period (default: 0)
  - details: string - Additional information about the metric
  - trendData: array - Array of 7 days data for sparkline [{date, value}]
  - comparison: object - Previous period comparison {previous, period: 'week'|'month'}
  - prefix: string - Value prefix (e.g., '₹')
  - suffix: string - Value suffix (e.g., 'g', 'K')

Features Included:
  - Animated circular progress indicator based on change percentage
  - 7-day sparkline trend graph using Recharts
  - Gradient backgrounds with hover effects
  - Icon animations on hover
  - Expanded details on hover (shows high, low, average from trend data)
  - Period comparison display
  - Shine effect on hover
  - Responsive design
  - Dark mode support
  - Framer Motion animations
*/

export default {};
