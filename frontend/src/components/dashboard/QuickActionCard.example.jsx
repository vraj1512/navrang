import React from 'react';
import QuickActionCard from './QuickActionCard';
import { Sparkles, HandCoins, BarChart3, Package } from 'lucide-react';

/**
 * QuickActionCard - Usage Examples
 *
 * This file demonstrates all the features and props of the QuickActionCard component
 */

// Example 1: Basic card with minimal props
export const BasicExample = () => {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 p-4">
      <QuickActionCard
        title="Add Entry"
        subtitle="Receive jewellery"
        icon={Sparkles}
        path="/jewellery-entry"
        gradient="from-purple-500 to-pink-500"
      />
    </div>
  );
};

// Example 2: Cards with badge counts
export const WithBadges = () => {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 p-4">
      <QuickActionCard
        title="Notifications"
        subtitle="Pending approvals"
        icon={Sparkles}
        path="/notifications"
        gradient="from-red-500 to-rose-500"
        badge={5}
        badgeText="pending approvals"
      />
      <QuickActionCard
        title="Orders"
        subtitle="Manage orders"
        icon={Package}
        path="/orders"
        gradient="from-blue-500 to-cyan-500"
        badge={12}
        badgeText="new orders"
      />
    </div>
  );
};

// Example 3: Cards with keyboard shortcuts
export const WithShortcuts = () => {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 p-4">
      <QuickActionCard
        title="Add Entry"
        subtitle="Receive jewellery"
        icon={Sparkles}
        path="/jewellery-entry"
        gradient="from-purple-500 to-pink-500"
        shortcut="⌥1"
      />
      <QuickActionCard
        title="Settlement"
        subtitle="Pay/Return suppliers"
        icon={HandCoins}
        path="/settlement"
        gradient="from-emerald-500 to-teal-500"
        shortcut="⌥2"
      />
      <QuickActionCard
        title="Ledger"
        subtitle="Check balances"
        icon={BarChart3}
        path="/ledger"
        gradient="from-blue-500 to-cyan-500"
        shortcut="⌥3"
      />
      <QuickActionCard
        title="New Order"
        subtitle="Create order"
        icon={Package}
        path="/orders/new"
        gradient="from-amber-500 to-orange-500"
        shortcut="⌥4"
      />
    </div>
  );
};

// Example 4: Complete example with all features
export const CompleteExample = () => {
  const quickActions = [
    {
      title: 'Add Entry',
      subtitle: 'Receive jewellery',
      icon: Sparkles,
      path: '/jewellery-entry',
      gradient: 'from-purple-500 to-pink-500',
      badge: 3,
      badgeText: 'pending entries',
      shortcut: '⌥1',
    },
    {
      title: 'Settlement',
      subtitle: 'Pay/Return suppliers',
      icon: HandCoins,
      path: '/settlement',
      gradient: 'from-emerald-500 to-teal-500',
      badge: 7,
      badgeText: 'due payments',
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
      badge: 2,
      badgeText: 'urgent',
      shortcut: '⌥4',
    },
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 p-4">
      {quickActions.map((action, index) => (
        <QuickActionCard
          key={index}
          {...action}
        />
      ))}
    </div>
  );
};

// Example 5: With custom click handler
export const CustomClickHandler = () => {
  const handleCustomClick = (actionTitle) => {
    alert(`Clicked on ${actionTitle}`);
    // Custom logic here
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 p-4">
      <QuickActionCard
        title="Custom Action"
        subtitle="With custom handler"
        icon={Sparkles}
        gradient="from-indigo-500 to-purple-500"
        onClick={() => handleCustomClick('Custom Action')}
        shortcut="⌘K"
      />
    </div>
  );
};

// Example 6: Disabled state
export const DisabledExample = () => {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 p-4">
      <QuickActionCard
        title="Disabled Card"
        subtitle="Not accessible"
        icon={Sparkles}
        path="/disabled"
        gradient="from-gray-400 to-gray-500"
        disabled={true}
      />
    </div>
  );
};

// Example 7: Different gradient combinations
export const GradientShowcase = () => {
  const gradients = [
    { gradient: 'from-purple-500 to-pink-500', title: 'Purple Pink' },
    { gradient: 'from-emerald-500 to-teal-500', title: 'Emerald Teal' },
    { gradient: 'from-blue-500 to-cyan-500', title: 'Blue Cyan' },
    { gradient: 'from-amber-500 to-orange-500', title: 'Amber Orange' },
    { gradient: 'from-rose-500 to-red-500', title: 'Rose Red' },
    { gradient: 'from-indigo-500 to-violet-500', title: 'Indigo Violet' },
    { gradient: 'from-cyan-500 to-blue-500', title: 'Cyan Blue' },
    { gradient: 'from-green-500 to-emerald-500', title: 'Green Emerald' },
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 p-4">
      {gradients.map((g, index) => (
        <QuickActionCard
          key={index}
          title={g.title}
          subtitle="Gradient showcase"
          icon={Sparkles}
          path="/showcase"
          gradient={g.gradient}
        />
      ))}
    </div>
  );
};

// Example 8: Integration with Dashboard (real-world usage)
export const DashboardIntegration = () => {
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
      ariaLabel: 'Add new jewellery entry. 3 pending approvals. Press Option plus 1',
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
      ariaLabel: 'Process settlement with suppliers. 7 due today. Press Option plus 2',
    },
    {
      title: 'Ledger',
      subtitle: 'Check balances',
      icon: BarChart3,
      path: '/ledger',
      gradient: 'from-blue-500 to-cyan-500',
      shortcut: '⌥3',
      ariaLabel: 'View ledger and check balances. Press Option plus 3',
    },
    {
      title: 'New Order',
      subtitle: 'Create order',
      icon: Package,
      path: '/orders/new',
      gradient: 'from-amber-500 to-orange-500',
      badge: 2,
      badgeText: 'urgent',
      shortcut: '⌥4',
      ariaLabel: 'Create new order. 2 urgent. Press Option plus 4',
    },
  ];

  return (
    <div className="bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 dark:from-gray-900 dark:via-gray-900 dark:to-gray-900 min-h-screen p-6">
      <div className="max-w-[1800px] mx-auto">
        {/* Section Header */}
        <div className="mb-6">
          <h2 className="text-2xl font-bold text-slate-800 dark:text-white flex items-center gap-2">
            <Sparkles className="h-6 w-6 text-emerald-600" />
            Quick Actions
          </h2>
          <p className="text-sm text-slate-600 dark:text-gray-400 mt-1">
            Fast access to frequently used modules with keyboard shortcuts
          </p>
        </div>

        {/* Quick Actions Grid */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {quickActions.map((action, index) => (
            <QuickActionCard
              key={index}
              {...action}
            />
          ))}
        </div>

        {/* Keyboard Shortcuts Legend */}
        <div className="mt-6 p-4 bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm rounded-xl border border-slate-200 dark:border-gray-700">
          <h3 className="text-sm font-semibold text-slate-700 dark:text-gray-300 mb-2">
            Keyboard Shortcuts
          </h3>
          <div className="text-xs text-slate-600 dark:text-gray-400 space-y-1">
            <p><kbd className="px-1.5 py-0.5 bg-slate-100 dark:bg-gray-700 rounded text-xs font-mono">⌥1</kbd> Add Entry</p>
            <p><kbd className="px-1.5 py-0.5 bg-slate-100 dark:bg-gray-700 rounded text-xs font-mono">⌥2</kbd> Settlement</p>
            <p><kbd className="px-1.5 py-0.5 bg-slate-100 dark:bg-gray-700 rounded text-xs font-mono">⌥3</kbd> Ledger</p>
            <p><kbd className="px-1.5 py-0.5 bg-slate-100 dark:bg-gray-700 rounded text-xs font-mono">⌥4</kbd> New Order</p>
          </div>
        </div>
      </div>
    </div>
  );
};

// Main export - showing all examples
const QuickActionCardExamples = () => {
  return (
    <div className="space-y-12">
      <section>
        <h2 className="text-2xl font-bold mb-4">1. Basic Example</h2>
        <BasicExample />
      </section>

      <section>
        <h2 className="text-2xl font-bold mb-4">2. With Badges</h2>
        <WithBadges />
      </section>

      <section>
        <h2 className="text-2xl font-bold mb-4">3. With Shortcuts</h2>
        <WithShortcuts />
      </section>

      <section>
        <h2 className="text-2xl font-bold mb-4">4. Complete Example</h2>
        <CompleteExample />
      </section>

      <section>
        <h2 className="text-2xl font-bold mb-4">5. Custom Click Handler</h2>
        <CustomClickHandler />
      </section>

      <section>
        <h2 className="text-2xl font-bold mb-4">6. Disabled State</h2>
        <DisabledExample />
      </section>

      <section>
        <h2 className="text-2xl font-bold mb-4">7. Gradient Showcase</h2>
        <GradientShowcase />
      </section>

      <section>
        <h2 className="text-2xl font-bold mb-4">8. Dashboard Integration</h2>
        <DashboardIntegration />
      </section>
    </div>
  );
};

export default QuickActionCardExamples;
