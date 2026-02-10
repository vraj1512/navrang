# QuickActionCard - Quick Reference

## Import

```javascript
import QuickActionCard from '@/components/dashboard/QuickActionCard';
import { Sparkles } from 'lucide-react';
```

## Basic Usage

```javascript
<QuickActionCard
  title="Add Entry"
  subtitle="Receive jewellery"
  icon={Sparkles}
  path="/jewellery-entry"
  gradient="from-purple-500 to-pink-500"
/>
```

## All Props

| Prop | Type | Required | Example |
|------|------|----------|---------|
| title | string | ✅ | `"Add Entry"` |
| subtitle | string | ✅ | `"Receive jewellery"` |
| icon | Component | ✅ | `Sparkles` |
| path | string | ❌* | `"/jewellery-entry"` |
| gradient | string | ❌ | `"from-purple-500 to-pink-500"` |
| badge | number | ❌ | `3` |
| badgeText | string | ❌ | `"pending approvals"` |
| shortcut | string | ❌ | `"⌥1"` |
| onClick | function | ❌* | `() => handleClick()` |
| disabled | boolean | ❌ | `true` |
| ariaLabel | string | ❌ | `"Custom label"` |

*Either path or onClick required

## Available Gradients

```javascript
'from-purple-500 to-pink-500'    // Purple/Pink
'from-emerald-500 to-teal-500'   // Emerald/Teal
'from-blue-500 to-cyan-500'      // Blue/Cyan
'from-amber-500 to-orange-500'   // Amber/Orange
'from-rose-500 to-red-500'       // Rose/Red
'from-indigo-500 to-violet-500'  // Indigo/Violet
'from-cyan-500 to-blue-500'      // Cyan/Blue
'from-green-500 to-emerald-500'  // Green/Emerald
```

## Keyboard Shortcuts

```javascript
'⌘K'   // Command+K / Ctrl+K
'⌥1'   // Option+1 / Alt+1
'⌥2'   // Option+2 / Alt+2
'⇧⌘N' // Shift+Command+N
```

## Common Patterns

### With Badge

```javascript
<QuickActionCard
  title="Notifications"
  subtitle="Pending approvals"
  icon={Bell}
  path="/notifications"
  badge={5}
  badgeText="pending approvals"
  gradient="from-red-500 to-rose-500"
/>
```

### With Shortcut

```javascript
<QuickActionCard
  title="Add Entry"
  subtitle="Receive jewellery"
  icon={Sparkles}
  path="/jewellery-entry"
  shortcut="⌥1"
  gradient="from-purple-500 to-pink-500"
/>
```

### Complete (All Features)

```javascript
<QuickActionCard
  title="New Order"
  subtitle="Create order"
  icon={Package}
  path="/orders/new"
  gradient="from-amber-500 to-orange-500"
  badge={2}
  badgeText="urgent"
  shortcut="⌥4"
/>
```

### Custom Handler

```javascript
<QuickActionCard
  title="Custom"
  subtitle="Custom action"
  icon={Sparkles}
  onClick={() => {
    trackEvent('custom_click');
    navigate('/custom');
  }}
  gradient="from-indigo-500 to-purple-500"
/>
```

### Grid Pattern

```javascript
const actions = [/* ... */];

<div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
  {actions.map((action, i) => (
    <QuickActionCard key={i} {...action} />
  ))}
</div>
```

## Features Checklist

- ✅ 3D perspective hover
- ✅ Ripple on click
- ✅ Icon glow animation
- ✅ Badge with animation
- ✅ Gradient shimmer
- ✅ Keyboard shortcuts
- ✅ Full accessibility
- ✅ Disabled state
- ✅ Custom handlers
- ✅ Framer Motion

## Dependencies

All dependencies already installed in the project:

```json
{
  "framer-motion": "^12.27.1",
  "react-router-dom": "^7.9.4",
  "lucide-react": "^0.507.0",
  "react": "^19.0.0"
}
```

## File Locations

```
frontend/src/components/dashboard/
├── QuickActionCard.jsx              # Main component
├── QuickActionCard.example.jsx      # Usage examples
├── QuickActionCardDemo.jsx          # Interactive demo
├── QuickActionCard.md               # Full documentation
├── INTEGRATION_GUIDE.md             # Dashboard integration
└── README_QUICKACTIONCARD.md        # Complete guide
```

## Quick Test

```javascript
// Add to any page for quick test
import QuickActionCard from '@/components/dashboard/QuickActionCard';
import { Sparkles } from 'lucide-react';

<QuickActionCard
  title="Test Card"
  subtitle="Testing component"
  icon={Sparkles}
  path="/test"
  gradient="from-purple-500 to-pink-500"
  badge={1}
  badgeText="test"
  shortcut="⌘T"
/>
```

## Browser Support

- ✅ Chrome 90+
- ✅ Safari 14+
- ✅ Firefox 88+
- ✅ Edge 90+

## Accessibility

- ✅ ARIA labels (auto-generated)
- ✅ Keyboard navigation
- ✅ Focus indicators
- ✅ Screen reader support
- ✅ Disabled state

## Performance

- ✅ GPU accelerated
- ✅ Hardware transforms
- ✅ Optimized animations
- ✅ Ripple cleanup

---

**Version**: 1.0.0
**Status**: Production Ready ✅
