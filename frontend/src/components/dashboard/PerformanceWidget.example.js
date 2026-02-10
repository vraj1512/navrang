import React from 'react';
import PerformanceWidget from './PerformanceWidget';

/**
 * Example Usage of PerformanceWidget
 *
 * This file demonstrates how to use the PerformanceWidget component
 * in your Dashboard or any other page.
 */

// Example 1: With real data from API
export const ExampleWithRealData = () => {
  const [metrics, setMetrics] = React.useState(null);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    // Fetch from your API endpoint
    fetch('/api/analytics/daily-performance')
      .then(res => res.json())
      .then(data => {
        setMetrics(data);
        setLoading(false);
      })
      .catch(err => {
        console.error('Failed to fetch performance metrics:', err);
        setLoading(false);
      });
  }, []);

  return (
    <PerformanceWidget metrics={metrics} loading={loading} />
  );
};

// Example 2: With mock data for testing
export const ExampleWithMockData = () => {
  const mockMetrics = {
    today_entries: 12,
    today_orders: 8,
    today_collections: 125000, // ₹1.25L
    today_approvals: 15
  };

  return (
    <PerformanceWidget metrics={mockMetrics} loading={false} />
  );
};

// Example 3: Integration in Dashboard
export const DashboardIntegration = () => {
  const [metrics, setMetrics] = React.useState(null);
  const [loading, setLoading] = React.useState(true);

  // Fetch dashboard data
  const fetchDashboardData = async () => {
    try {
      // If you have an existing endpoint, use it
      // Otherwise, the component will work with null metrics (shows 0 for all)
      const response = await fetch('/api/analytics/dashboard-metrics');
      const data = await response.json();

      // Transform data if needed
      setMetrics({
        today_entries: data.today_entries || 0,
        today_orders: data.today_orders || 0,
        today_collections: data.today_collections || 0,
        today_approvals: data.today_approvals || 0
      });
    } catch (error) {
      console.error('Error fetching dashboard data:', error);
    } finally {
      setLoading(false);
    }
  };

  React.useEffect(() => {
    fetchDashboardData();
  }, []);

  return (
    <div className="space-y-6">
      {/* Other dashboard components */}
      {/* ... */}

      {/* Performance Widget */}
      <PerformanceWidget metrics={metrics} loading={loading} />
    </div>
  );
};

// Example 4: Backend API endpoint (Node.js/Express)
/*
Add this to your backend routes:

router.get('/analytics/daily-performance', async (req, res) => {
  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // Count entries created today
    const todayEntries = await JewelleryEntry.countDocuments({
      created_at: { $gte: today }
    });

    // Count orders created today
    const todayOrders = await Order.countDocuments({
      created_at: { $gte: today }
    });

    // Sum collections received today
    const todayCollections = await Settlement.aggregate([
      {
        $match: {
          created_at: { $gte: today },
          payment_type: 'cash'
        }
      },
      {
        $group: {
          _id: null,
          total: { $sum: '$amount' }
        }
      }
    ]);

    // Count approvals completed today
    const todayApprovals = await JewelleryEntry.countDocuments({
      approved_at: { $gte: today },
      status: 'approved'
    });

    res.json({
      today_entries: todayEntries,
      today_orders: todayOrders,
      today_collections: todayCollections[0]?.total || 0,
      today_approvals: todayApprovals
    });
  } catch (error) {
    console.error('Error fetching daily performance:', error);
    res.status(500).json({ error: 'Failed to fetch performance metrics' });
  }
});
*/
