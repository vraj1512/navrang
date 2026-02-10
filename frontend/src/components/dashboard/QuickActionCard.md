# QuickActionCard Component

Enhanced quick action cards for the Navrang Jewellers ERP Dashboard with advanced visual effects and micro-interactions.

## Features

### Visual Effects

- **3D Perspective Effect**: Cards rotate slightly in 3D space on hover (rotateY and rotateX)
- **Particle/Ripple Effect**: Creates ripple animations on click starting from the click position
- **Icon Glow Animation**: Animated glow effect on the icon container that pulses
- **Gradient Animation**: Subtle animated gradient overlay and shimmer effect
- **Hover Shadow**: Dynamic shadow that intensifies on hover

### Functionality

- **Count Badge**: Shows pending items with animated entrance (scale + rotation)
- **Keyboard Shortcuts**: Displays keyboard shortcut hints in bottom-right corner
- **Navigation**: Built-in React Router navigation or custom click handlers
- **Disabled State**: Visual feedback for disabled cards
- **Accessibility**: Full ARIA label support, keyboard navigation, focus states

### Animations (Framer Motion)

- Entrance animation (fade in + slide up)
- Hover scale and 3D rotation
- Tap/click press effect
- Staggered animations for decorative elements
- Continuous subtle animations (glow, shimmer, floating orbs)

## Props

| Prop | Type | Required | Default | Description |
|------|------|----------|---------|-------------|
| `title` | `string` | Yes | - | Main title displayed on the card |
| `subtitle` | `string` | Yes | - | Subtitle/description text |
| `icon` | `ComponentType` | Yes | - | Lucide React icon component |
| `path` | `string` | No* | - | Navigation path (used if onClick not provided) |
| `gradient` | `string` | No | `'from-emerald-500 to-cyan-500'` | Tailwind gradient classes |
| `badge` | `number` | No | - | Number to display in badge |
| `badgeText` | `string` | No | - | Text description for badge count |
| `shortcut` | `string` | No | - | Keyboard shortcut hint (e.g., "⌘K") |
| `onClick` | `function` | No* | - | Custom click handler |
| `disabled` | `boolean` | No | `false` | Whether card is disabled |
| `ariaLabel` | `string` | No | Auto-generated | Custom ARIA label for accessibility |

* Either `path` or `onClick` should be provided

## Usage Examples

### Basic Card

```jsx
import QuickActionCard from '@/components/dashboard/QuickActionCard';
import { Sparkles } from 'lucide-react';

<QuickActionCard
  title="Add Entry"
  subtitle="Receive jewellery"
  icon={Sparkles}
  path="/jewellery-entry"
  gradient="from-purple-500 to-pink-500"
/>
```

### Card with Badge

```jsx
<QuickActionCard
  title="Notifications"
  subtitle="Pending approvals"
  icon={Bell}
  path="/notifications"
  gradient="from-red-500 to-rose-500"
  badge={5}
  badgeText="pending approvals"
/>
```

### Card with Keyboard Shortcut

```jsx
<QuickActionCard
  title="Settlement"
  subtitle="Pay/Return suppliers"
  icon={HandCoins}
  path="/settlement"
  gradient="from-emerald-500 to-teal-500"
  shortcut="⌥2"
/>
```

### Complete Card with All Features

```jsx
<QuickActionCard
  title="New Order"
  subtitle="Create order"
  icon={Package}
  path="/orders/new"
  gradient="from-amber-500 to-orange-500"
  badge={2}
  badgeText="urgent"
  shortcut="⌥4"
  ariaLabel="Create new order. 2 urgent orders. Press Option plus 4"
/>
```

### Grid of Cards (Dashboard Integration)

```jsx
const quickActions = [
  {
    title: 'Add Entry',
    subtitle: 'Receive jewellery',
    icon: Sparkles,
    path: '/jewellery-entry',
    gradient: 'from-purple-500 to-pink-500',
    badge: 3,
    badgeText: 'pending approvals',
    shortcut: '⌥1',
  },
  {
    title: 'Settlement',
    subtitle: 'Pay/Return suppliers',
    icon: HandCoins,
    path: '/settlement',
    gradient: 'from-emerald-500 to-teal-500',
    badge: 7,
    badgeText: 'due today',
    shortcut: '⌥2',
  },
  {
    title: 'Ledger',
    subtitle: 'Check balances',
    icon: BarChart3,
    path: '/ledger',
    gradient: 'from-blue-500 to-cyan-500',
    shortcut: '⌥3',
  },
  {
    title: 'New Order',
    subtitle: 'Create order',
    icon: Package,
    path: '/orders/new',
    gradient: 'from-amber-500 to-orange-500',
    shortcut: '⌥4',
  },
];

<div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
  {quickActions.map((action, index) => (
    <QuickActionCard key={index} {...action} />
  ))}
</div>
```

### Custom Click Handler

```jsx
const handleClick = () => {
  // Custom logic
  trackEvent('quick_action_clicked', { action: 'custom' });
  navigate('/custom-path');
};

<QuickActionCard
  title="Custom Action"
  subtitle="With custom handler"
  icon={Sparkles}
  gradient="from-indigo-500 to-purple-500"
  onClick={handleClick}
  shortcut="⌘K"
/>
```

### Disabled Card

```jsx
<QuickActionCard
  title="Coming Soon"
  subtitle="Not available yet"
  icon={Lock}
  gradient="from-gray-400 to-gray-500"
  disabled={true}
/>
```

## Available Gradients

Here are some pre-configured gradient combinations:

- `from-purple-500 to-pink-500` - Purple to Pink
- `from-emerald-500 to-teal-500` - Emerald to Teal
- `from-blue-500 to-cyan-500` - Blue to Cyan
- `from-amber-500 to-orange-500` - Amber to Orange
- `from-rose-500 to-red-500` - Rose to Red
- `from-indigo-500 to-violet-500` - Indigo to Violet
- `from-cyan-500 to-blue-500` - Cyan to Blue
- `from-green-500 to-emerald-500` - Green to Emerald

## Keyboard Shortcuts

Common keyboard shortcuts you can use:

| Shortcut | Display | Use Case |
|----------|---------|----------|
| `⌘K` | ⌘K | Command + K (Mac) / Ctrl + K (Windows) |
| `⌥1` | ⌥1 | Option + 1 (Mac) / Alt + 1 (Windows) |
| `⌥2` | ⌥2 | Option + 2 (Mac) / Alt + 2 (Windows) |
| `⇧⌘N` | ⇧⌘N | Shift + Command + N |
| `⌃⇧P` | ⌃⇧P | Ctrl + Shift + P |

## Accessibility

The component includes comprehensive accessibility features:

- **ARIA Labels**: Auto-generated based on title, badge, and shortcut, or custom via `ariaLabel` prop
- **Keyboard Navigation**: Full keyboard support (Enter, Space, Tab)
- **Focus States**: Visible focus ring for keyboard navigation
- **Screen Reader Support**: Proper roles and labels
- **Disabled State**: Properly communicated to assistive technologies

### Auto-generated ARIA Label Format

```
"{title}{badge ? ` (${badge} ${badgeText || 'items'})` : ''}{shortcut ? `. Press ${shortcut}` : ''}"
```

Example:
- Input: `title="Add Entry", badge=3, badgeText="pending", shortcut="⌥1"`
- Output: `"Add Entry (3 pending). Press ⌥1"`

## Animation Details

### Entrance Animation
- Opacity: 0 → 1
- Y position: 20px → 0
- Duration: 400ms
- Easing: easeOut

### Hover Animation
- Scale: 1 → 1.05
- Rotate Y: 0° → 5°
- Rotate X: 0° → 5°
- Duration: 200ms
- Shadow intensity increases

### Click/Tap Animation
- Scale: 1 → 0.98
- Ripple effect from click point
- Duration: 600ms for ripple

### Continuous Animations
1. **Icon Glow**: Pulsing glow effect (2s cycle)
2. **Icon Float**: Subtle rotation and scale (3.5s cycle with 3s delay)
3. **Shimmer**: Gradient sweep across card (3s sweep, 4s delay)
4. **Floating Orbs**: Background decorative elements (3-4s cycles)

## Dependencies

- `react` ^19.0.0
- `framer-motion` ^12.27.1
- `react-router-dom` ^7.9.4
- `lucide-react` ^0.507.0

## Browser Support

- Modern browsers with CSS 3D transform support
- Safari 14+
- Chrome 90+
- Firefox 88+
- Edge 90+

## Performance Considerations

- Uses `transform-gpu` for hardware acceleration
- Ripple animations are cleaned up after completion
- Continuous animations use optimized CSS transforms
- Framer Motion handles animation batching automatically

## Troubleshooting

### Animations not smooth
- Ensure GPU acceleration is available
- Check if too many cards on screen (consider virtualization for 50+ cards)

### Ripples not appearing
- Check if `disabled` prop is set to `true`
- Verify click event is not being prevented by parent elements

### 3D effect not working
- Ensure browser supports CSS 3D transforms
- Check if `perspective: 1000px` is being applied
- Some browsers reduce 3D effects when battery saver is active

## Future Enhancements

Potential features for future versions:

- [ ] Custom ripple colors
- [ ] Configurable animation speeds
- [ ] Card expansion on click (showing more details)
- [ ] Sound effects on click
- [ ] Haptic feedback on mobile devices
- [ ] Drag and drop reordering
- [ ] Custom shapes (not just rounded rectangles)
- [ ] Progress indicators for long-running actions
