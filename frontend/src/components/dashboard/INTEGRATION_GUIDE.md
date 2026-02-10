# QuickActionCard Integration Guide

## Quick Start: 3 Steps to Add to Dashboard

### Step 1: Import the Component

Add this import to the top of `/frontend/src/pages/Dashboard.js`:

```javascript
import QuickActionCard from '../components/dashboard/QuickActionCard';
```

### Step 2: Update Quick Actions Data

Update the `quickActions` array around line 144-177 to include badges and shortcuts:

```javascript
const quickActions = [
  {
    title: 'Add Entry',
    subtitle: 'Receive jewellery',
    icon: Sparkles,
    path: '/jewellery-entry',
    gradient: 'from-purple-500 to-pink-500',
    roles: ['admin', 'staff'],
    badge: metrics?.pending_entries || 0,  // Add from API
    badgeText: 'pending entries',
    shortcut: '⌥1',
  },
  {
    title: 'Settlement',
    subtitle: 'Pay/Return suppliers',
    icon: HandCoins,
    path: '/settlement',
    gradient: 'from-emerald-500 to-teal-500',
    roles: ['admin', 'staff'],
    badge: metrics?.pending_settlements || 0,  // Add from API
    badgeText: 'due today',
    shortcut: '⌥2',
  },
  {
    title: 'Ledger',
    subtitle: 'Check balances',
    icon: BarChart3,
    path: '/ledger',
    gradient: 'from-blue-500 to-cyan-500',
    roles: ['admin', 'staff', 'karigar'],
    shortcut: '⌥3',
  },
  {
    title: 'New Order',
    subtitle: 'Create order',
    icon: Package,
    path: '/orders/new',
    gradient: 'from-amber-500 to-orange-500',
    roles: ['admin', 'staff'],
    badge: metrics?.urgent_orders || 0,  // Add from API
    badgeText: 'urgent',
    shortcut: '⌥4',
  }
];
```

### Step 3: Replace the Card Components

Replace the existing Card components (around lines 560-580) with QuickActionCard:

**OLD CODE (Remove):**
```javascript
{quickActions.filter(action => hasRole(action.roles)).map((action, idx) => {
  const Icon = action.icon;
  return (
    <Card
      key={idx}
      onClick={() => navigate(action.path)}
      className={`group relative overflow-hidden cursor-pointer transform transition-all duration-300 hover:scale-105 hover:shadow-2xl bg-gradient-to-br ${action.gradient} border-0 p-4 md:p-8`}
    >
      <div className="relative z-10">
        <div className="bg-white/20 backdrop-blur-sm p-3 md:p-4 rounded-2xl w-fit mb-3 md:mb-4 group-hover:scale-110 transition-transform">
          <Icon className="h-7 w-7 md:h-10 md:w-10 text-white" />
        </div>
        <h3 className="text-base md:text-2xl font-bold text-white mb-1">{action.title}</h3>
        <p className="text-xs md:text-sm text-white/90">{action.subtitle}</p>
      </div>
      <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-all duration-300"></div>
    </Card>
  );
})}
```

**NEW CODE (Add):**
```javascript
{quickActions.filter(action => hasRole(action.roles)).map((action, idx) => (
  <QuickActionCard
    key={idx}
    title={action.title}
    subtitle={action.subtitle}
    icon={action.icon}
    path={action.path}
    gradient={action.gradient}
    badge={action.badge}
    badgeText={action.badgeText}
    shortcut={action.shortcut}
  />
))}
```

### Step 4: Add Keyboard Shortcuts (Optional but Recommended)

Add this useEffect hook after the existing useEffect hooks (around line 127):

```javascript
// Keyboard shortcuts for quick actions
useEffect(() => {
  const handleKeyPress = (e) => {
    // Check if Option/Alt key is pressed
    if (e.altKey) {
      const action = quickActions.find((a, index) => {
        const hasAccess = a.roles?.some(role => hasRole([role]));
        return hasAccess && index + 1 === parseInt(e.key);
      });

      if (action) {
        e.preventDefault();
        navigate(action.path);
      }
    }
  };

  window.addEventListener('keydown', handleKeyPress);
  return () => window.removeEventListener('keydown', handleKeyPress);
}, [navigate, hasRole, quickActions]);
```

## That's It!

Your dashboard now has enhanced Quick Action Cards with:
- ✨ 3D hover effects
- 🎯 Ripple animations on click
- 💫 Icon glow animations
- 📊 Badge counts for pending items
- ⌨️ Keyboard shortcuts
- ♿ Full accessibility support
- 🎨 Gradient shimmer effects

## Optional: Add Badge Data from API

To populate badges with real data, update your API fetch in `fetchDashboardData()`:

```javascript
const fetchDashboardData = async () => {
  setLoadingMetrics(true);
  try {
    // ... existing code ...

    // Fetch badge counts
    const pendingEntries = await get('/jewellery-entry/pending');
    const pendingSettlements = await get('/settlement/due-today');
    const urgentOrders = await get('/orders/urgent');

    setMetrics(prev => ({
      ...prev,
      pending_entries: pendingEntries.count || 0,
      pending_settlements: pendingSettlements.count || 0,
      urgent_orders: urgentOrders.count || 0,
    }));

  } catch (error) {
    console.error('Failed to fetch dashboard data:', error);
    // ... existing error handling ...
  } finally {
    setLoadingMetrics(false);
  }
};
```

## Testing the Changes

1. Start your dev server: `npm start`
2. Navigate to the dashboard
3. Test hover effects on cards
4. Click cards to see ripple animations
5. Try keyboard shortcuts: Option/Alt + 1, 2, 3, 4
6. Check badge displays (if data is available)

## Troubleshooting

### Issue: Cards not appearing
**Solution**: Make sure you've removed the old Card components and added QuickActionCard

### Issue: Keyboard shortcuts not working
**Solution**: Check that the useEffect hook is added and quickActions array includes shortcut props

### Issue: Badges not showing
**Solution**: Badge only appears when `badge` prop is > 0. Either add real data or remove the badge prop temporarily

### Issue: Animations not smooth
**Solution**: Check browser compatibility. Ensure you're using a modern browser with CSS 3D transform support

## Need Help?

- Check the full documentation: `QuickActionCard.md`
- View examples: `QuickActionCard.example.jsx`
- Run the demo: Add route to `QuickActionCardDemo.jsx`

---

**Integration Time**: ~5 minutes
**Difficulty**: Easy
**Impact**: High - Significantly improved UX and visual appeal
