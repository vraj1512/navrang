# Enhanced Sales Chart Component

## Overview

A feature-rich, interactive sales trend visualization component for the Navrang Jewellers ERP Dashboard. Built with React, Recharts, and Framer Motion.

**Location:** `/frontend/src/components/dashboard/SalesChart.jsx`

## Features

### 📊 Multiple Chart Types
- **Area Chart** - Smooth gradient-filled visualization
- **Bar Chart** - Clear comparison between periods
- **Line Chart** - Precise trend tracking with data point markers
- Smooth animated transitions between chart types

### 📅 Flexible Period Selection
- **7 Days** - Week-over-week analysis
- **30 Days** - Monthly trends
- **90 Days** - Quarterly overview
- Automatic data fetching on period change

### 🎨 Enhanced Visual Design
- Beautiful gradient fills (emerald to cyan theme)
- Smart Indian numbering system (K, L, Cr)
- Data point markers with hover effects
- Smooth Framer Motion animations
- Dark mode support

### 💡 Interactive Features
- **Custom Tooltips** - Detailed metrics on hover:
  - Current sales amount
  - Previous period comparison
  - Growth percentage with trend indicator
  - Orders count
- **Comparison Cards** - At-a-glance metrics:
  - Total sales for period
  - Growth vs previous period
  - Daily average sales

### 📤 Export Functionality
- Export data as CSV
- Includes all metrics and comparisons
- Auto-generated filename with period and date

## Usage

### Basic Import

```javascript
import SalesChartEnhanced from '../components/dashboard/SalesChart.jsx';
```

Or use the named export from index:

```javascript
import { SalesChartEnhanced } from '../components/dashboard';
```

### Example Integration

```javascript
// In your Dashboard or any page
import SalesChartEnhanced from '../components/dashboard/SalesChart.jsx';

const Dashboard = () => {
  return (
    <div>
      {/* Other dashboard content */}
      <SalesChartEnhanced />
    </div>
  );
};
```

### Replacing Existing Sales Chart

To replace the current inline chart in Dashboard.js (lines 444-501):

**Current code:**
```javascript
<Card className="p-4 md:p-6 bg-white/90 dark:bg-gray-800/90...">
  {loadingMetrics ? (
    <Loader />
  ) : salesTrend.length > 0 ? (
    <ResponsiveContainer width="100%" height={250}>
      <AreaChart data={salesTrend}>
        {/* Existing chart code */}
      </AreaChart>
    </ResponsiveContainer>
  ) : (
    <NoDataMessage />
  )}
</Card>
```

**Replace with:**
```javascript
<SalesChartEnhanced />
```

The component handles its own data fetching, loading states, and error handling.

## API Integration

The component fetches data from:
```
GET /analytics/sales-trend?period={week|month|quarter}
```

### Expected Response Format

```json
{
  "data": [
    {
      "date": "2026-02-10T00:00:00",
      "amount": 125000,
      "orders_count": 5
    },
    ...
  ]
}
```

### Processed Data Structure

The component enhances the API data with:
- `previousAmount` - Amount from previous period for comparison
- `growth` - Percentage growth vs previous period
- `ordersCount` - Number of orders (from API or calculated)

## Component Props

The component is self-contained and doesn't require any props. All state management is internal.

## Customization

### Colors

Colors are defined in the component:
- Primary gradient: `#10b981` (emerald-500) to `#06b6d4` (cyan-500)
- Success: `#10b981` (emerald-500)
- Warning: `#f59e0b` (amber-500)
- Error: `#ef4444` (red-500)

To customize, find and replace these hex values in `SalesChart.jsx`.

### Chart Height

Default height: `300px`

To change, modify the `chartHeight` variable:
```javascript
const chartHeight = 350; // Increase to 350px
```

### Period Labels

Edit the `PERIOD_LABELS` constant:
```javascript
const PERIOD_LABELS = {
  [PERIODS.WEEK]: 'Last Week',
  [PERIODS.MONTH]: 'Last Month',
  [PERIODS.QUARTER]: 'Last Quarter'
};
```

## Indian Numbering System

The component uses smart formatting for Indian currency:

| Range | Display Format | Example |
|-------|----------------|---------|
| < 1,000 | ₹Value | ₹850 |
| 1,000 - 99,999 | ₹ValueK | ₹45.5K |
| 100,000 - 9,999,999 | ₹ValueL | ₹5.25L |
| 10,000,000+ | ₹ValueCr | ₹2.5Cr |

## Dependencies

All dependencies are already installed in the project:

- `react` - UI framework
- `recharts` - Charting library
- `framer-motion` - Animations
- `lucide-react` - Icons
- `sonner` - Toast notifications
- `../utils/api` - API client (get method)

## Performance Considerations

- **Debounced Fetching**: Data fetches only when period changes, not on every render
- **Animation Control**: Chart animations run once on mount or data change
- **Memoization**: Consider wrapping in React.memo if parent re-renders frequently

## Accessibility

- Semantic HTML structure
- ARIA labels on interactive elements
- Keyboard navigation support
- High contrast colors (WCAG AA compliant)
- Screen reader friendly tooltips

## Browser Support

- Chrome/Edge (latest)
- Firefox (latest)
- Safari (latest)
- Mobile browsers (iOS Safari, Chrome Mobile)

## Troubleshooting

### Chart Not Loading

1. Check browser console for API errors
2. Verify `REACT_APP_BACKEND_URL` is set
3. Ensure `/analytics/sales-trend` endpoint is accessible
4. Check API response format matches expected structure

### Export Not Working

1. Verify browser supports Blob API
2. Check popup blockers aren't interfering
3. Ensure data exists before clicking export

### Animation Issues

1. Reduce animation duration in Framer Motion props
2. Check system performance preferences (reduced motion)
3. Verify Framer Motion is properly installed

## Future Enhancements

Potential improvements for future versions:

- [ ] Custom date range picker
- [ ] Multi-currency support
- [ ] Comparison with last year
- [ ] Breakdown by product category
- [ ] Forecasting/predictive trends
- [ ] Drill-down to daily details
- [ ] Print-optimized layout
- [ ] Data table view toggle
- [ ] Annotation/marker support
- [ ] Real-time data updates (WebSocket)

## Changelog

### v2.0.0 (2026-02-11)
- Complete rewrite with enhanced features
- Added multiple chart types
- Added period selection
- Added comparison metrics
- Added export functionality
- Added Framer Motion animations
- Improved Indian currency formatting
- Enhanced tooltips with detailed data

### v1.0.0
- Initial basic implementation (SalesChart.js)

## Support

For issues or questions:
1. Check browser console for errors
2. Verify API connectivity
3. Review component props and data structure
4. Check this README for common solutions

## License

Part of Navrang Jewellers ERP System - Internal Use
