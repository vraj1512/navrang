# Performance Widget Integration Guide

## Overview
The Performance Widget displays daily performance targets with animated progress bars, color coding, and percentage indicators.

## Features
- **4 Performance Metrics**:
  - Entries Processed (Target: 15)
  - Orders Created (Target: 10)
  - Collections Received (Target: ₹1.5L)
  - Approvals Completed (Target: 20)

- **Visual Features**:
  - Animated progress bars with smooth filling
  - Color coding (green >80%, yellow 50-80%, red <50%)
  - Shimmer effect on progress bars
  - Percentage badges
  - Status messages (On Track, Making Progress, Needs Attention)
  - Fully responsive design
  - Dark mode support

## Quick Integration

### Step 1: Import in Dashboard.js
```javascript
import PerformanceWidget from '../components/dashboard/PerformanceWidget';
```

### Step 2: Add State in Dashboard Component
```javascript
const [performanceMetrics, setPerformanceMetrics] = useState(null);
const [loadingPerformance, setLoadingPerformance] = useState(true);
```

### Step 3: Fetch Data (add to existing fetchDashboardData function)
```javascript
const fetchDashboardData = async () => {
  try {
    // ... existing fetch calls ...

    // Add performance metrics
    const performanceData = await get('/analytics/daily-performance');
    setPerformanceMetrics(performanceData);
  } catch (error) {
    console.error('Failed to fetch dashboard data:', error);
  } finally {
    setLoadingPerformance(false);
  }
};
```

### Step 4: Add Component to Dashboard JSX
Place this where you want the widget to appear (recommended: after Sales Trend Chart):

```javascript
{/* Performance Metrics Widget */}
<div className="mb-6 md:mb-8 animate-fadeIn">
  <PerformanceWidget metrics={performanceMetrics} loading={loadingPerformance} />
</div>
```

## Backend API Endpoint

Create a new endpoint in your Express backend:

**File**: `/backend/routes/analytics.js` or create new route

```javascript
router.get('/daily-performance', async (req, res) => {
  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // Entries created today
    const todayEntries = await JewelleryEntry.countDocuments({
      created_at: { $gte: today }
    });

    // Orders created today
    const todayOrders = await Order.countDocuments({
      created_at: { $gte: today }
    });

    // Collections received today (cash settlements)
    const collectionsResult = await Settlement.aggregate([
      {
        $match: {
          created_at: { $gte: today },
          $or: [
            { payment_type: 'cash' },
            { payment_type: 'both' }
          ]
        }
      },
      {
        $group: {
          _id: null,
          total: { $sum: '$amount' }
        }
      }
    ]);

    // Approvals completed today
    const todayApprovals = await JewelleryEntry.countDocuments({
      approved_at: { $gte: today },
      status: 'approved'
    });

    res.json({
      today_entries: todayEntries,
      today_orders: todayOrders,
      today_collections: collectionsResult[0]?.total || 0,
      today_approvals: todayApprovals
    });
  } catch (error) {
    console.error('Error fetching daily performance:', error);
    res.status(500).json({ error: 'Failed to fetch performance metrics' });
  }
});
```

## Props

| Prop | Type | Required | Description |
|------|------|----------|-------------|
| `metrics` | Object | No | Performance data object with keys: today_entries, today_orders, today_collections, today_approvals |
| `loading` | Boolean | No | Show loading state (default: false) |

## Metrics Object Structure

```javascript
{
  today_entries: number,      // Count of entries created today
  today_orders: number,       // Count of orders created today
  today_collections: number,  // Total amount collected today (in rupees)
  today_approvals: number     // Count of approvals completed today
}
```

## Customization

### Changing Targets
Edit the `targets` object in the component (line 31-36):

```javascript
const targets = {
  entries: 20,        // Change from 15
  orders: 15,         // Change from 10
  collections: 200000, // Change from ₹1.5L
  approvals: 25       // Change from 20
};
```

### Adding New Metrics
Add a new metric to the `performanceMetrics` array (around line 80):

```javascript
{
  id: 'returns',
  title: 'Returns Processed',
  current: animatedValues.returns,
  target: 5,
  icon: YourIcon,
  iconBg: 'from-pink-500 to-rose-500',
  bgColor: 'bg-pink-50 dark:bg-pink-900/20',
  textColor: 'text-pink-700 dark:text-pink-300',
  unit: 'returns'
}
```

## Testing

Without backend integration, you can test with mock data:

```javascript
const mockMetrics = {
  today_entries: 12,
  today_orders: 8,
  today_collections: 125000,
  today_approvals: 15
};

<PerformanceWidget metrics={mockMetrics} loading={false} />
```

## Dependencies

- `framer-motion` (^12.27.1) - Already installed
- `lucide-react` - Already installed
- `../ui/card` - Already exists

## Files Created

1. `/frontend/src/components/dashboard/PerformanceWidget.jsx` - Main component
2. `/frontend/src/components/dashboard/PerformanceWidget.example.js` - Usage examples
3. `/frontend/src/index.css` - Updated with shimmer animation

## Notes

- Component uses Framer Motion for smooth animations
- Progress bars animate from 0 to current value over 1.5 seconds
- Color coding is automatic based on percentage
- Responsive design works on mobile, tablet, and desktop
- Dark mode support included
