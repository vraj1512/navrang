# Enhanced Metric Card - Quick Start Guide

## 5-Minute Integration

### Step 1: Import (1 minute)
Add to `/frontend/src/pages/Dashboard.js` at the top:

```jsx
import MetricCard from '../components/dashboard/MetricCard';
```

### Step 2: Update Data (2 minutes)
Replace the `keyMetrics` array (around line 179-213):

```jsx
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
    trendData: salesTrend.map(item => ({ date: item.date, value: item.amount / 1000 })),
    comparison: { previous: metrics?.last_week_revenue || 0, period: 'week' }
  },
  {
    title: 'Gold Inventory',
    value: metrics?.inventory_balance || 0,
    change: metrics?.inventory_change || 0,
    icon: Package,
    color: 'amber',
    details: 'Available gold stock',
    suffix: 'g',
    trendData: salesTrend.map(item => ({ date: item.date, value: metrics?.inventory_balance || 0 })),
    comparison: { previous: metrics?.last_month_inventory || 0, period: 'month' }
  },
  {
    title: 'Pending Orders',
    value: metrics?.pending_orders || 0,
    change: metrics?.orders_change || 0,
    icon: Package,
    color: 'blue',
    details: 'Orders in progress',
    trendData: salesTrend.map(item => ({ date: item.date, value: metrics?.pending_orders || 0 })),
    comparison: { previous: metrics?.last_week_orders || 0, period: 'week' }
  },
  {
    title: 'Cash Flow',
    value: ((metrics?.cash_receivables || 0) - (metrics?.cash_payables || 0)),
    change: ((metrics?.cash_receivables || 0) - (metrics?.cash_payables || 0)) > 0 ? 5 : -2,
    icon: TrendingUp,
    color: 'purple',
    details: `Receivables: ₹${(metrics?.cash_receivables || 0).toLocaleString('en-IN')}`,
    prefix: '₹',
    trendData: salesTrend.map(item => ({ date: item.date, value: (item.receivables || 0) - (item.payables || 0) })),
    comparison: { previous: metrics?.last_month_cashflow || 0, period: 'month' }
  }
];
```

### Step 3: Replace JSX (1 minute)
Find and replace the metrics grid (around line 413-440):

**OLD:**
```jsx
<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
  {keyMetrics.map((metric, idx) => {
    const Icon = metric.icon;
    const isPositive = metric.change >= 0;
    return (
      <Card className="...complex markup...">
        <div className="flex items-start justify-between mb-3">
          <div className={`p-2 md:p-3 rounded-xl bg-gradient-to-br from-${metric.color}-500...`}>
            <Icon className={`...`} />
          </div>
          <div className={`flex items-center gap-1 text-xs...`}>
            {isPositive ? <ArrowUpRight /> : <ArrowDownRight />}
            {Math.abs(metric.change)}%
          </div>
        </div>
        <p className="text-2xl...">{metric.value}</p>
        <p className="text-xs...">{metric.title}</p>
        <p className="text-xs...">{metric.details}</p>
      </Card>
    );
  })}
</div>
```

**NEW:**
```jsx
<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
  {keyMetrics.map((metric, idx) => (
    <MetricCard key={idx} {...metric} />
  ))}
</div>
```

### Step 4: Test (1 minute)
1. Start your dev server: `npm start`
2. Navigate to dashboard
3. Verify:
   - [ ] All 4 cards display
   - [ ] Icons and values show correctly
   - [ ] Change percentages appear (green/red)
   - [ ] Hover effects work (card lifts, icon animates)
   - [ ] Sparkline charts display (if data available)

## What You'll Get

After integration, your metric cards will have:

- Animated entrance effects
- Circular progress indicators
- 7-day sparkline trend graphs
- Hover expansion with statistics
- Period comparison display
- Beautiful gradients and shadows
- Icon animations
- Shine effects
- Full dark mode support

## Files Created for You

| File | Purpose |
|------|---------|
| `MetricCard.jsx` | Main component (15KB) |
| `MetricCardDemo.jsx` | Interactive demo (14KB) |
| `METRIC_CARD_README.md` | Full documentation (10KB) |
| `Dashboard.integration.example.jsx` | Integration guide (10KB) |
| `MetricCard.usage.example.jsx` | Usage examples (7KB) |
| `MetricCard.snippets.txt` | Copy-paste snippets (9KB) |
| `IMPLEMENTATION_SUMMARY.md` | This summary |

## View the Demo

Add to `App.js`:
```jsx
import MetricCardDemo from './components/dashboard/MetricCardDemo';
<Route path="/metric-demo" element={<MetricCardDemo />} />
```

Visit `/metric-demo` to see all features in action!

## Troubleshooting

**Cards not showing?**
- Check browser console for errors
- Verify metrics?.today_revenue has data
- Ensure all imports are correct

**Sparklines missing?**
- Verify salesTrend array has data
- Check that trendData items have {date, value}

**Animations not working?**
- Confirm Framer Motion is installed
- Check no CSS animation overrides

**Dark mode broken?**
- Ensure `dark` class on `<html>` element
- Verify Tailwind dark mode config

## Need Help?

1. Read `METRIC_CARD_README.md` for full documentation
2. Check `Dashboard.integration.example.jsx` for detailed steps
3. Use `MetricCard.snippets.txt` for quick copy-paste
4. View `/metric-demo` for working examples

## Color Options

- `emerald` - Green (revenue, growth)
- `amber` - Yellow/orange (inventory)
- `blue` - Blue (orders, counts)
- `purple` - Purple (analytics)
- `cyan` - Cyan (tech metrics)
- `rose` - Red/pink (alerts)

## Props Quick Reference

**Required:**
- `title` - Metric title
- `value` - Main value
- `icon` - Lucide icon component
- `color` - Theme color

**Optional:**
- `change` - % change (default: 0)
- `details` - Extra info
- `trendData` - 7-day array [{date, value}]
- `comparison` - {previous, period: 'week'|'month'}
- `prefix` - Value prefix (e.g., '₹')
- `suffix` - Value suffix (e.g., 'K', 'g')

## Done!

You now have beautiful, animated metric cards with trend visualizations!
