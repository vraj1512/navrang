# Enhanced Metric Card Component

A beautiful, feature-rich metric card component for the Navrang Jewellers ERP Dashboard with animations, trend visualizations, and interactive hover effects.

## Features

- **Animated Progress Indicators**: Circular progress based on percentage change
- **7-Day Sparkline Trends**: Mini area charts showing historical data using Recharts
- **Beautiful Gradients & Shadows**: Modern design with gradient backgrounds
- **Hover Effects**: Expanded details showing high/low/average statistics
- **Period Comparison**: Compare against previous week or month
- **Icon Animations**: Smooth animations on hover
- **Shine Effect**: Elegant shine effect on hover
- **Dark Mode Support**: Full dark mode compatibility
- **Responsive Design**: Works on all screen sizes
- **Framer Motion Animations**: Smooth entrance and hover animations

## File Locations

- **Component**: `/frontend/src/components/dashboard/MetricCard.jsx`
- **Usage Example**: `/frontend/src/components/dashboard/MetricCard.usage.example.jsx`
- **Integration Guide**: `/frontend/src/components/dashboard/Dashboard.integration.example.jsx`
- **Demo Page**: `/frontend/src/components/dashboard/MetricCardDemo.jsx`

## Quick Start

### 1. Import the Component

```jsx
import MetricCard from '../components/dashboard/MetricCard';
import { IndianRupee } from 'lucide-react';
```

### 2. Basic Usage

```jsx
<MetricCard
  title="Today's Revenue"
  value="₹125.5K"
  change={12.5}
  icon={IndianRupee}
  color="emerald"
  details="Daily sales collection"
/>
```

### 3. With Trend Data

```jsx
<MetricCard
  title="Today's Revenue"
  value={125.5}
  change={12.5}
  icon={IndianRupee}
  color="emerald"
  details="Daily sales collection"
  prefix="₹"
  suffix="K"
  trendData={[
    { date: '2025-02-05', value: 95 },
    { date: '2025-02-06', value: 110 },
    { date: '2025-02-07', value: 105 },
    { date: '2025-02-08', value: 125 },
    { date: '2025-02-09', value: 115 },
    { date: '2025-02-10', value: 130 },
    { date: '2025-02-11', value: 125.5 }
  ]}
  comparison={{
    previous: 111.5,
    period: 'week'
  }}
/>
```

## Props

### Required Props

| Prop | Type | Description |
|------|------|-------------|
| `title` | string | The metric title (e.g., "Today's Revenue") |
| `value` | string \| number | The main metric value (e.g., 125000 or "₹125.5K") |
| `icon` | Component | Icon from lucide-react (e.g., IndianRupee) |
| `color` | string | Color theme (emerald, amber, blue, purple, cyan, rose) |

### Optional Props

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `change` | number | 0 | Percentage change from previous period |
| `details` | string | '' | Additional information about the metric |
| `trendData` | array | [] | Array of 7 days data for sparkline [{date, value}] |
| `comparison` | object | null | Previous period comparison {previous, period: 'week'\|'month'} |
| `prefix` | string | '' | Value prefix (e.g., '₹') |
| `suffix` | string | '' | Value suffix (e.g., 'g', 'K') |

## Color Themes

The component supports 6 beautiful color themes:

- **emerald**: Green theme (good for revenue, positive metrics)
- **amber**: Yellow/orange theme (good for inventory, warnings)
- **blue**: Blue theme (good for neutral metrics, orders)
- **purple**: Purple theme (good for analytics, cash flow)
- **cyan**: Cyan theme (good for technology, system metrics)
- **rose**: Red/pink theme (good for alerts, urgent items)

## Integration with Dashboard

To integrate the enhanced MetricCard into your Dashboard:

### Step 1: Add Import

In `/frontend/src/pages/Dashboard.js`, add the import:

```jsx
import MetricCard from '../components/dashboard/MetricCard';
```

### Step 2: Update Metrics Data

Replace the existing `keyMetrics` array definition:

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
    trendData: salesTrend.map(item => ({
      date: item.date,
      value: item.amount / 1000
    })),
    comparison: {
      previous: metrics?.last_week_revenue ? (metrics.last_week_revenue / 1000).toFixed(1) : 0,
      period: 'week'
    }
  },
  // ... other metrics
];
```

### Step 3: Replace Rendering Section

Replace the existing metrics grid in the JSX:

```jsx
<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
  {keyMetrics.map((metric, idx) => (
    <MetricCard key={idx} {...metric} />
  ))}
</div>
```

## Backend API Requirements

For full functionality, your backend should provide:

### Current Metrics

```javascript
{
  today_revenue: 125500,
  revenue_change: 12.5,
  inventory_balance: 485.25,
  inventory_change: -2.3,
  pending_orders: 23,
  orders_change: 8.5,
  cash_receivables: 625000,
  cash_payables: 140000,
  cashflow_change: 15.2
}
```

### Previous Period Data

```javascript
{
  last_week_revenue: 111500,
  last_month_inventory: 497.5,
  last_week_orders: 21,
  last_month_cashflow: 421000
}
```

### Trend Data (7 days)

```javascript
{
  data: [
    { date: '2025-02-05', amount: 95000, receivables: 50000, payables: 20000 },
    { date: '2025-02-06', amount: 110000, receivables: 55000, payables: 22000 },
    // ... 7 days total
  ]
}
```

## Viewing the Demo

To see all features in action:

1. Add a route in your App.js:

```jsx
import MetricCardDemo from './components/dashboard/MetricCardDemo';

// In your routes
<Route path="/metric-demo" element={<MetricCardDemo />} />
```

2. Navigate to `/metric-demo` in your browser

3. Hover over cards to see:
   - Icon animations
   - Expanded statistics (high/low/average)
   - Shine effects
   - Scale animations

## Examples

### Revenue Card (Positive Trend)

```jsx
<MetricCard
  title="Today's Revenue"
  value={125.5}
  change={12.5}
  icon={IndianRupee}
  color="emerald"
  details="Daily sales collection"
  prefix="₹"
  suffix="K"
  trendData={/* 7-day array */}
  comparison={{ previous: 111.5, period: 'week' }}
/>
```

### Inventory Card (Negative Trend)

```jsx
<MetricCard
  title="Gold Inventory"
  value={485.25}
  change={-2.3}
  icon={Package}
  color="amber"
  details="Available gold stock"
  suffix="g"
  trendData={/* 7-day array */}
  comparison={{ previous: 497.5, period: 'month' }}
/>
```

### Orders Card (Neutral)

```jsx
<MetricCard
  title="Pending Orders"
  value={23}
  change={8.5}
  icon={Package}
  color="blue"
  details="Orders in progress"
  trendData={/* 7-day array */}
  comparison={{ previous: 21, period: 'week' }}
/>
```

## Dependencies

The component uses these libraries (already installed in your project):

- **React**: ^19.0.0
- **Framer Motion**: ^12.27.1
- **Recharts**: ^3.5.1
- **Lucide React**: ^0.507.0

## Component Structure

```
MetricCard/
├── Header
│   ├── Icon (with gradient background)
│   └── Change Badge (with circular progress)
├── Main Value
├── Details Text
├── Comparison Info (optional)
├── Sparkline Chart (7-day trend)
└── Hover Expansion
    ├── High Value
    ├── Low Value
    └── Average Value
```

## Animation Details

### Entrance Animations
- Fade in with upward slide
- Staggered delay for multiple cards
- Duration: 300ms

### Hover Animations
- Scale: 1.02
- Y-offset: -4px
- Icon rotation effect
- Progress circle fills
- Background gradient fade in
- Shine effect sweeps across

### Sparkline Animations
- Area chart fills from bottom
- Duration: 1000ms
- Delay: 300ms

## Customization

### Adding New Color Themes

Edit the `colorConfig` object in `MetricCard.jsx`:

```jsx
const colorConfig = {
  // ... existing colors
  custom: {
    from: 'from-custom-500',
    to: 'to-custom-600',
    bgLight: 'bg-custom-50',
    bgDark: 'dark:bg-custom-900/20',
    textLight: 'text-custom-600',
    textDark: 'dark:text-custom-400',
    borderLight: 'border-custom-200',
    borderDark: 'dark:border-custom-800',
    gradientStart: '#YOUR_COLOR',
    gradientEnd: '#YOUR_COLOR'
  }
};
```

## Performance Considerations

- Sparkline data is limited to 7 days for optimal performance
- Animations use CSS transforms (GPU accelerated)
- Motion components respect `prefers-reduced-motion`
- Lazy hover state prevents unnecessary re-renders

## Accessibility

- Semantic HTML structure
- ARIA labels for interactive elements
- Keyboard navigation support
- High contrast in both light and dark modes
- Screen reader friendly text

## Browser Support

- Chrome/Edge: Full support
- Firefox: Full support
- Safari: Full support
- Mobile browsers: Full support

## Troubleshooting

### Sparkline not showing
- Ensure `trendData` is an array with `date` and `value` properties
- Check that values are numbers, not strings

### Animations not working
- Verify Framer Motion is installed
- Check browser console for errors
- Ensure CSS animations are not disabled globally

### Dark mode issues
- Check that `dark` class is applied to `<html>` element
- Verify Tailwind dark mode configuration

## Future Enhancements

Potential features for future versions:
- Configurable chart type (line, bar, area)
- Custom tooltip formatters
- Export chart as image
- Real-time data updates
- Configurable animation duration
- Custom color schemes per card instance

## Support

For issues or questions:
1. Check the demo page at `/metric-demo`
2. Review the integration example files
3. Verify all props are correctly passed
4. Check browser console for errors

## Changelog

### Version 1.0.0 (2025-02-11)
- Initial release
- All core features implemented
- Full dark mode support
- Complete documentation
