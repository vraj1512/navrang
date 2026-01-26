import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';
import NotificationSystem from '../components/NotificationSystem';
import ActivityFeed from '../components/dashboard/ActivityFeed';
import GlobalSearch from '../components/GlobalSearch';
import BiometricSettings from '../components/BiometricSettings';
import { Button } from '../components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '../components/ui/popover';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../components/ui/tooltip';
import {
  Package, Users, TrendingUp, LogOut,
  ListChecks, Mic, Camera, HandCoins, Sparkles,
  BarChart3, Search, Moon, Sun, Settings as SettingsIcon,
  Trash2, Bell, LayoutDashboard, CheckSquare, Archive, Clock,
  CreditCard, PackageX, Fingerprint, ChevronRight
} from 'lucide-react';

/**
 * 🎨 NAVRANG JEWELLERS - MODERN 3D DASHBOARD V2
 *
 * "Bento Box" Grid Layout | Glassmorphism | 3D Depth | Vibrant Gradients
 */
const DashboardV2 = () => {
  const navigate = useNavigate();
  const { user, logout, hasRole } = useAuth();
  const [darkMode, setDarkMode] = useState(() => {
    const saved = localStorage.getItem('darkMode');
    if (saved !== null) return saved === 'true';
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  });
  const [versions, setVersions] = useState({ frontend: null, backend: null });
  const [activeTab, setActiveTab] = useState('all');

  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [darkMode]);

  const toggleDarkMode = () => {
    const newMode = !darkMode;
    setDarkMode(newMode);
    localStorage.setItem('darkMode', newMode.toString());
  };

  useEffect(() => {
    if (hasRole(['admin'])) {
      fetch('/VERSION')
        .then(res => res.text())
        .then(version => setVersions(prev => ({ ...prev, frontend: version.trim() })))
        .catch(() => {});
      fetch(`${process.env.REACT_APP_BACKEND_URL}/api/health/version`)
        .then(res => res.json())
        .then(data => setVersions(prev => ({ ...prev, backend: data.version })))
        .catch(() => {});
    }
  }, [hasRole]);

  const handleLogout = () => {
    logout();
    toast.success('Logged out successfully');
    navigate('/login');
  };

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return '🌅 Good Morning';
    if (hour < 17) return '☀️ Good Afternoon';
    if (hour < 20) return '🌆 Good Evening';
    return '🌙 Good Night';
  };

  // 🚀 QUICK ACTIONS - 3D Cards
  const quickActions = [
    {
      title: 'Add Entry',
      subtitle: 'Receive jewellery',
      icon: Sparkles,
      path: '/jewellery-entry',
      gradient: 'from-violet-500 to-fuchsia-500',
      shadow: 'shadow-fuchsia-500/20',
      roles: ['admin', 'staff']
    },
    {
      title: 'Settlement',
      subtitle: 'Pay suppliers',
      icon: HandCoins,
      path: '/settlement',
      gradient: 'from-emerald-400 to-teal-500',
      shadow: 'shadow-teal-500/20',
      roles: ['admin', 'staff']
    },
    {
      title: 'Ledger',
      subtitle: 'Check balances',
      icon: BarChart3,
      path: '/ledger',
      gradient: 'from-blue-500 to-cyan-500',
      shadow: 'shadow-cyan-500/20',
      roles: ['admin', 'staff', 'karigar']
    },
    {
      title: 'New Order',
      subtitle: 'Create order',
      icon: Package,
      path: '/orders/new',
      gradient: 'from-orange-400 to-amber-500',
      shadow: 'shadow-amber-500/20',
      roles: ['admin', 'staff']
    }
  ];

  // 📱 MODULES
  const moduleCategories = [
    {
      id: 'orders',
      title: 'Orders',
      icon: Package,
      color: 'bg-blue-100 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400',
      modules: [
        { title: 'All Orders', icon: ListChecks, path: '/orders', roles: ['admin', 'staff'] },
        { title: 'Dashboard', icon: LayoutDashboard, path: '/orders/dashboard', roles: ['admin', 'staff'] },
        { title: 'Voice', icon: Mic, path: '/orders/voice', roles: ['admin', 'staff'], badge: 'AI' },
        { title: 'Scan', icon: Camera, path: '/orders/scan', roles: ['admin', 'staff'], badge: 'AI' },
        { title: 'Hub', icon: Package, path: '/orders/hub', roles: ['admin', 'staff'] },
        { title: 'Templates', icon: ListChecks, path: '/orders/templates', roles: ['admin', 'staff'] },
        { title: 'Track', icon: Search, path: '/track-order', roles: ['admin', 'staff'] }
      ]
    },
    {
      id: 'operations',
      title: 'Operations',
      icon: SettingsIcon,
      color: 'bg-purple-100 text-purple-600 dark:bg-purple-900/30 dark:text-purple-400',
      modules: [
        { title: 'Suppliers', icon: Users, path: '/suppliers', roles: ['admin', 'staff'] },
        { title: 'Master', icon: Users, path: '/supplier-master', roles: ['admin', 'staff'] },
        { title: 'Settlement', icon: HandCoins, path: '/settlement', roles: ['admin', 'staff'] },
        { title: 'Returns', icon: PackageX, path: '/supplier-returns', roles: ['admin', 'staff'], badge: 'NEW' },
        { title: 'Cards', icon: Sparkles, path: '/jewellery-card', roles: ['admin', 'staff'] },
        { title: 'Inventory', icon: Archive, path: '/inventory', roles: ['admin', 'staff'], badge: 'NEW' }
      ]
    },
    {
      id: 'finance',
      title: 'Finance',
      icon: CreditCard,
      color: 'bg-emerald-100 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400',
      modules: [
        { title: 'Installments', icon: TrendingUp, path: '/customer-installments', roles: ['admin', 'staff'] },
        { title: 'Debits', icon: CreditCard, path: '/customer-debits', roles: ['admin', 'staff'], badge: 'NEW' },
        { title: 'Reminders', icon: Clock, path: '/payment-reminders', roles: ['admin', 'staff'], badge: 'NEW' }
      ]
    },
    {
      id: 'analytics',
      title: 'Analytics',
      icon: BarChart3,
      color: 'bg-cyan-100 text-cyan-600 dark:bg-cyan-900/30 dark:text-cyan-400',
      modules: [
        { title: 'Ledger', icon: BarChart3, path: '/ledger', roles: ['admin', 'staff', 'karigar'] },
        { title: 'Analysis', icon: BarChart3, path: '/master-ledger-analytics', roles: ['admin', 'staff'], badge: 'NEW' },
        { title: 'Reports', icon: BarChart3, path: '/reports', roles: ['admin'] }
      ]
    },
    {
      id: 'workflow',
      title: 'Workflow',
      icon: CheckSquare,
      color: 'bg-orange-100 text-orange-600 dark:bg-orange-900/30 dark:text-orange-400',
      modules: [
        { title: 'Approvals', icon: CheckSquare, path: '/approvals', roles: ['admin'], badge: 'NEW' }
      ]
    },
    {
      id: 'system',
      title: 'System',
      icon: SettingsIcon,
      color: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400',
      modules: [
        { title: 'Notifs', icon: Bell, path: '/notifications', roles: ['admin'] },
        { title: 'Users', icon: Users, path: '/users', roles: ['admin'] },
        { title: 'Images', icon: Camera, path: '/r2-images', roles: ['admin'] },
        { title: 'Data', icon: BarChart3, path: '/data-management', roles: ['admin'], badge: '⚠️' },
        { title: 'Purge', icon: Trash2, path: '/purge', roles: ['admin'], badge: '🔥' }
      ]
    }
  ];

  const visibleCategories = activeTab === 'all'
    ? moduleCategories.filter(cat => cat.modules.some(m => hasRole(m.roles)))
    : moduleCategories.filter(cat => cat.id === activeTab && cat.modules.some(m => hasRole(m.roles)));

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0F172A] selection:bg-indigo-500/30">
      {/* 🔮 Background Ambient Glow */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div className="absolute top-[-20%] left-[-10%] w-[50%] h-[50%] rounded-full bg-blue-500/10 blur-[100px] animate-pulse" />
        <div className="absolute bottom-[-20%] right-[-10%] w-[50%] h-[50%] rounded-full bg-purple-500/10 blur-[100px] animate-pulse delay-700" />
      </div>

      {/* 🧢 Header - Floating Glass */}
      <div className="sticky top-4 z-50 px-4 md:px-6">
        <div className="max-w-7xl mx-auto bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl border border-white/20 dark:border-white/10 shadow-lg rounded-2xl px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
             <div className="bg-gradient-to-br from-indigo-500 to-purple-600 w-10 h-10 rounded-xl flex items-center justify-center shadow-lg shadow-indigo-500/20">
                <Sparkles className="text-white w-6 h-6" />
             </div>
             <div>
                <h1 className="text-lg font-bold text-slate-800 dark:text-white leading-none">Navrang</h1>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">Enterprise ERP</p>
             </div>
          </div>

          <div className="flex items-center gap-2">
            <GlobalSearch modules={moduleCategories} hasRole={hasRole} className="hidden md:block w-64" />

            <div className="h-8 w-px bg-slate-200 dark:bg-slate-700 mx-2" />

            <NotificationSystem />

            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="icon" onClick={toggleDarkMode} className="rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800">
                    {darkMode ? <Sun className="w-5 h-5 text-amber-400" /> : <Moon className="w-5 h-5 text-slate-600" />}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Switch Theme</TooltipContent>
              </Tooltip>
            </TooltipProvider>

            <Popover>
              <PopoverTrigger asChild>
                <Button variant="ghost" size="icon" className="rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800">
                   <Fingerprint className="w-5 h-5 text-emerald-500" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-80 p-0 mr-4" align="end">
                <BiometricSettings />
              </PopoverContent>
            </Popover>

            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="icon" onClick={handleLogout} className="rounded-xl hover:bg-red-50 dark:hover:bg-red-900/20 group">
                    <LogOut className="w-5 h-5 text-slate-400 group-hover:text-red-500 transition-colors" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Logout</TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>
        </div>
      </div>

      {/* 📦 Main Content - Bento Grid */}
      <main className="max-w-7xl mx-auto px-4 md:px-6 py-8 relative z-10 space-y-8">

        {/* 👋 Greeting & Quick Stats */}
        <div className="flex flex-col md:flex-row items-start md:items-end justify-between gap-4">
          <div>
            <h2 className="text-3xl font-bold text-slate-800 dark:text-white">
              {getGreeting()}, <span className="text-transparent bg-clip-text bg-gradient-to-r from-indigo-500 to-purple-600">{user?.full_name?.split(' ')[0]}</span>
            </h2>
            <p className="text-slate-500 dark:text-slate-400 mt-1">Here's what's happening with your store today.</p>
          </div>
          {hasRole(['admin']) && (
             <div className="flex gap-2 text-xs font-mono text-slate-400 bg-slate-100 dark:bg-slate-800 px-3 py-1 rounded-full border border-slate-200 dark:border-slate-700">
                <span>FE: {versions.frontend?.substring(0,7) || '...'}</span>
                <span>•</span>
                <span>BE: {versions.backend?.substring(0,7) || '...'}</span>
             </div>
          )}
        </div>

        {/* ⚡ Quick Actions Row */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {quickActions.filter(action => hasRole(action.roles)).map((action, idx) => {
            const Icon = action.icon;
            return (
              <div
                key={idx}
                onClick={() => navigate(action.path)}
                className={`
                  group relative cursor-pointer overflow-hidden rounded-3xl p-6
                  bg-gradient-to-br ${action.gradient}
                  text-white shadow-xl ${action.shadow}
                  transition-all duration-300 hover:-translate-y-1 hover:shadow-2xl hover:scale-[1.02]
                `}
              >
                <div className="relative z-10 flex flex-col h-full justify-between">
                  <div className="bg-white/20 w-12 h-12 rounded-2xl flex items-center justify-center backdrop-blur-sm mb-4 group-hover:rotate-12 transition-transform">
                    <Icon className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-xl font-bold">{action.title}</h3>
                    <p className="text-white/80 text-sm mt-1">{action.subtitle}</p>
                  </div>
                </div>
                {/* Decorative Circles */}
                <div className="absolute top-[-20%] right-[-10%] w-32 h-32 rounded-full bg-white/10 blur-2xl group-hover:bg-white/20 transition-all" />
                <div className="absolute bottom-[-10%] left-[-10%] w-24 h-24 rounded-full bg-black/10 blur-xl" />
              </div>
            );
          })}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* 📱 Module Navigation - Left 2/3 */}
          <div className="lg:col-span-2 space-y-6">
            <div className="flex items-center justify-between">
               <h3 className="text-xl font-bold text-slate-800 dark:text-white flex items-center gap-2">
                 <LayoutDashboard className="w-5 h-5 text-indigo-500" />
                 Apps & Modules
               </h3>

               {/* Tab Filter */}
               <div className="flex gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                 {['all', 'orders', 'operations', 'finance'].map(tab => (
                   <button
                     key={tab}
                     onClick={() => setActiveTab(tab)}
                     className={`
                       px-3 py-1.5 text-xs font-semibold rounded-lg capitalize transition-all
                       ${activeTab === tab
                         ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-400 shadow-sm'
                         : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'}
                     `}
                   >
                     {tab}
                   </button>
                 ))}
               </div>
            </div>

            <div className="space-y-8">
              {visibleCategories.map(category => {
                 const CategoryIcon = category.icon;
                 const modules = category.modules.filter(m => hasRole(m.roles));
                 if (modules.length === 0) return null;

                 return (
                   <div key={category.id} className="animate-in slide-in-from-bottom-4 duration-500">
                      <div className="flex items-center gap-2 mb-4 px-1">
                        <div className={`p-1.5 rounded-lg ${category.color}`}>
                          <CategoryIcon className="w-4 h-4" />
                        </div>
                        <h4 className="font-semibold text-slate-700 dark:text-slate-200">{category.title}</h4>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                        {modules.map((module, mIdx) => {
                          const ModuleIcon = module.icon;
                          return (
                            <button
                              key={mIdx}
                              onClick={() => navigate(module.path)}
                              className="
                                group relative flex flex-col items-center justify-center p-4
                                bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700
                                shadow-sm hover:shadow-md hover:border-indigo-200 dark:hover:border-indigo-800
                                transition-all duration-200 hover:-translate-y-1
                              "
                            >
                              {module.badge && (
                                <span className="absolute top-2 right-2 text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-600 dark:bg-indigo-900/50 dark:text-indigo-300">
                                  {module.badge}
                                </span>
                              )}

                              <div className={`
                                w-12 h-12 rounded-2xl mb-3 flex items-center justify-center
                                bg-slate-50 dark:bg-slate-700/50 group-hover:scale-110 transition-transform duration-300
                                text-slate-600 dark:text-slate-400 group-hover:text-indigo-500 dark:group-hover:text-indigo-400
                              `}>
                                <ModuleIcon className="w-6 h-6" />
                              </div>

                              <span className="text-sm font-semibold text-slate-700 dark:text-slate-300 text-center leading-tight">
                                {module.title}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                   </div>
                 );
              })}
            </div>
          </div>

          {/* 📈 Activity Feed - Right 1/3 */}
          <div className="lg:col-span-1">
            <div className="sticky top-24 space-y-6">
              <div className="bg-white dark:bg-slate-800 rounded-3xl p-6 border border-slate-100 dark:border-slate-700 shadow-xl shadow-slate-200/50 dark:shadow-black/20">
                 <div className="flex items-center justify-between mb-6">
                    <h3 className="font-bold text-lg text-slate-800 dark:text-white flex items-center gap-2">
                       <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                       Live Activity
                    </h3>
                    <Button variant="ghost" size="sm" className="text-xs h-8">View All</Button>
                 </div>

                 <div className="max-h-[600px] overflow-y-auto pr-2 -mr-2 space-y-4 scrollbar-thin scrollbar-thumb-slate-200 dark:scrollbar-thumb-slate-700">
                    <ActivityFeed limit={5} compact headless />
                 </div>
              </div>

              {/* Promo / Insight Card */}
              <div className="bg-gradient-to-br from-indigo-600 to-violet-700 rounded-3xl p-6 text-white relative overflow-hidden">
                 <div className="relative z-10">
                    <h4 className="font-bold text-lg mb-2">Pro Tip</h4>
                    <p className="text-indigo-100 text-sm mb-4">
                       Use <span className="font-mono bg-white/20 px-1 rounded">Cmd+K</span> to open global search from anywhere.
                    </p>
                    <Button
                       size="sm"
                       className="bg-white text-indigo-600 hover:bg-indigo-50 border-none shadow-lg"
                       onClick={() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true }))}
                    >
                       Try it now
                    </Button>
                 </div>
                 <Search className="absolute -bottom-4 -right-4 w-32 h-32 text-white/10 rotate-12" />
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};

export default DashboardV2;
