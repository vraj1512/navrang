import React, { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import QuickActionCard from './QuickActionCard';
import { Sparkles, HandCoins, BarChart3, Package } from 'lucide-react';

/**
 * QuickActionCardDemo - Demo page showcasing the enhanced QuickActionCard component
 *
 * This demonstrates the 4 main quick actions from the Navrang Dashboard
 * with all enhanced features enabled.
 */
const QuickActionCardDemo = () => {
  const navigate = useNavigate();

  // Quick actions data (matching the Dashboard configuration)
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
      badge: 2,
      badgeText: 'urgent',
      shortcut: '⌥4',
    },
  ];

  // Setup keyboard shortcuts
  useEffect(() => {
    const handleKeyPress = (e) => {
      // Check if Option/Alt key is pressed
      if (e.altKey) {
        switch(e.key) {
          case '1':
            e.preventDefault();
            navigate(quickActions[0].path);
            break;
          case '2':
            e.preventDefault();
            navigate(quickActions[1].path);
            break;
          case '3':
            e.preventDefault();
            navigate(quickActions[2].path);
            break;
          case '4':
            e.preventDefault();
            navigate(quickActions[3].path);
            break;
          default:
            break;
        }
      }
    };

    window.addEventListener('keydown', handleKeyPress);
    return () => window.removeEventListener('keydown', handleKeyPress);
  }, [navigate]);

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 dark:from-gray-900 dark:via-gray-900 dark:to-gray-900 p-6">
      <div className="max-w-[1800px] mx-auto">
        {/* Header */}
        <div className="mb-8">
          <h1 className="text-3xl font-bold text-slate-800 dark:text-white mb-2 flex items-center gap-2">
            <Sparkles className="h-8 w-8 text-emerald-600" />
            Enhanced Quick Action Cards
          </h1>
          <p className="text-slate-600 dark:text-gray-400">
            Advanced visual effects with 3D hover, ripple animations, and keyboard shortcuts
          </p>
        </div>

        {/* Features List */}
        <div className="mb-8 p-6 bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm rounded-2xl border border-slate-200 dark:border-gray-700">
          <h2 className="text-xl font-bold text-slate-800 dark:text-white mb-4">Features</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-sm">
            <div className="flex items-start gap-2">
              <span className="text-emerald-600 font-bold">✦</span>
              <span className="text-slate-700 dark:text-gray-300">3D perspective effect on hover</span>
            </div>
            <div className="flex items-start gap-2">
              <span className="text-emerald-600 font-bold">✦</span>
              <span className="text-slate-700 dark:text-gray-300">Particle/ripple effect on click</span>
            </div>
            <div className="flex items-start gap-2">
              <span className="text-emerald-600 font-bold">✦</span>
              <span className="text-slate-700 dark:text-gray-300">Icon glow animation</span>
            </div>
            <div className="flex items-start gap-2">
              <span className="text-emerald-600 font-bold">✦</span>
              <span className="text-slate-700 dark:text-gray-300">Count badge with animation</span>
            </div>
            <div className="flex items-start gap-2">
              <span className="text-emerald-600 font-bold">✦</span>
              <span className="text-slate-700 dark:text-gray-300">Subtle gradient animation</span>
            </div>
            <div className="flex items-start gap-2">
              <span className="text-emerald-600 font-bold">✦</span>
              <span className="text-slate-700 dark:text-gray-300">Keyboard shortcut hints</span>
            </div>
            <div className="flex items-start gap-2">
              <span className="text-emerald-600 font-bold">✦</span>
              <span className="text-slate-700 dark:text-gray-300">Full ARIA accessibility</span>
            </div>
            <div className="flex items-start gap-2">
              <span className="text-emerald-600 font-bold">✦</span>
              <span className="text-slate-700 dark:text-gray-300">Framer Motion animations</span>
            </div>
            <div className="flex items-start gap-2">
              <span className="text-emerald-600 font-bold">✦</span>
              <span className="text-slate-700 dark:text-gray-300">Shimmer and glow effects</span>
            </div>
          </div>
        </div>

        {/* Quick Actions Section */}
        <div className="mb-8">
          <h2 className="text-2xl font-bold text-slate-800 dark:text-white mb-6 flex items-center gap-2">
            Quick Actions
          </h2>

          {/* Cards Grid */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {quickActions.map((action, index) => (
              <QuickActionCard
                key={index}
                {...action}
              />
            ))}
          </div>
        </div>

        {/* Keyboard Shortcuts Legend */}
        <div className="p-6 bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm rounded-2xl border border-slate-200 dark:border-gray-700">
          <h3 className="text-lg font-bold text-slate-800 dark:text-white mb-4 flex items-center gap-2">
            <kbd className="px-2 py-1 bg-slate-100 dark:bg-gray-700 rounded text-sm font-mono">⌥</kbd>
            Keyboard Shortcuts
          </h3>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {quickActions.map((action, index) => (
              <div
                key={index}
                className="flex items-center gap-3 p-3 bg-slate-50 dark:bg-gray-700/50 rounded-lg"
              >
                <kbd className="px-2 py-1 bg-white dark:bg-gray-600 border border-slate-300 dark:border-gray-500 rounded text-sm font-mono font-semibold shadow-sm">
                  {action.shortcut}
                </kbd>
                <span className="text-sm font-medium text-slate-700 dark:text-gray-300">
                  {action.title}
                </span>
              </div>
            ))}
          </div>
          <p className="text-xs text-slate-500 dark:text-gray-500 mt-4">
            Tip: Press and hold Option (Mac) or Alt (Windows), then press the number key
          </p>
        </div>

        {/* Instructions */}
        <div className="mt-8 p-6 bg-gradient-to-r from-emerald-50 to-cyan-50 dark:from-emerald-900/20 dark:to-cyan-900/20 rounded-2xl border border-emerald-200 dark:border-emerald-800">
          <h3 className="text-lg font-bold text-slate-800 dark:text-white mb-3">
            How to Use
          </h3>
          <ol className="space-y-2 text-sm text-slate-700 dark:text-gray-300">
            <li className="flex items-start gap-2">
              <span className="flex-shrink-0 w-5 h-5 bg-emerald-500 text-white rounded-full flex items-center justify-center text-xs font-bold">1</span>
              <span><strong>Hover</strong> over any card to see the 3D perspective effect and enhanced shadow</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="flex-shrink-0 w-5 h-5 bg-emerald-500 text-white rounded-full flex items-center justify-center text-xs font-bold">2</span>
              <span><strong>Click</strong> on a card to see the ripple animation and navigate to the module</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="flex-shrink-0 w-5 h-5 bg-emerald-500 text-white rounded-full flex items-center justify-center text-xs font-bold">3</span>
              <span><strong>Use keyboard shortcuts</strong> (Option/Alt + 1-4) for quick access</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="flex-shrink-0 w-5 h-5 bg-emerald-500 text-white rounded-full flex items-center justify-center text-xs font-bold">4</span>
              <span><strong>Notice the badges</strong> showing pending items requiring attention</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="flex-shrink-0 w-5 h-5 bg-emerald-500 text-white rounded-full flex items-center justify-center text-xs font-bold">5</span>
              <span><strong>Watch the animations</strong> - icon glow, shimmer effect, and floating orbs</span>
            </li>
          </ol>
        </div>
      </div>
    </div>
  );
};

export default QuickActionCardDemo;
