import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useSecondFirm } from '../contexts/SecondFirmContext';
import { useAuth } from '../contexts/AuthContext';
import SecondFirmModal from './SecondFirmModal';
import CHANGELOG from '../CHANGELOG_FRONTEND';
import {
  LayoutDashboard,
  ShoppingCart,
  Users,
  Package,
  TrendingUp,
  Settings,
  Trash2,
  Receipt,
  FileText,
  ServerCog,
  Clock,
  Wallet,
  ClipboardList,
  List,
  PlusCircle,
  Copy,
  Wrench,
  BarChart2,
  CreditCard,
  Calendar,
  Bell,
  Gem,
  BookOpen,
  ArrowLeftRight,
  RotateCcw,
  ChevronDown,
  X,
  ShieldCheck,
  Activity,
  Calculator,
  Truck,
  Tag,
  Images,
  Share2,
  Zap,
  Camera,
  Printer,
  LayoutGrid,
  Flame,
  MessageCircle,
} from 'lucide-react';

// Display version always tracks the newest changelog entry (major.minor).
const APP_VERSION = 'v' + (CHANGELOG[CHANGELOG.length - 1]?.version || '2.5.0').replace(/^v/, '').split('.').slice(0, 2).join('.');

// Workflow-first navigation. Routes remain registered in App.js so bookmarks and
// browser history continue to work even when a legacy route is no longer linked.
export const navConfig = [
  {
    label: 'Dashboard',
    icon: LayoutDashboard,
    children: [
      { label: 'Home', icon: LayoutGrid, path: '/', exact: true },
    ],
  },
  {
    label: 'Billing',
    icon: Receipt,
    children: [
      { label: 'New Bill', icon: ShoppingCart, path: '/pos', module: 'billing.create' },
      { label: 'Invoices', icon: FileText, path: '/invoices', module: 'billing.view' },
      { label: 'Quotations', icon: Clock, path: '/gst-queue', module: 'billing.manage_estimates' },
      { label: 'Advance Money', icon: Wallet, path: '/advance-money', module: 'customer_finance' },
    ],
  },
  {
    label: 'Orders',
    icon: ClipboardList,
    children: [
      { label: 'All Orders', icon: List, path: '/orders', exact: true, module: 'orders' },
      { label: 'New Order', icon: PlusCircle, path: '/orders/new', module: 'orders' },
      { label: 'Templates', icon: Copy, path: '/orders/templates', module: 'orders' },
      { label: 'Karigar View', icon: Wrench, path: '/orders/karigar', module: 'orders' },
      { label: 'Order Reports', icon: BarChart2, path: '/orders/reports', module: 'orders' },
    ],
  },
  {
    label: 'Customers & Credit',
    icon: Users,
    children: [
      { label: 'Customer Directory', icon: Users, path: '/customers', exact: true, module: 'customers' },
      { label: 'Families & Communities', icon: Users, path: '/customer-families', module: 'customers' },
      { label: 'Segments', icon: BarChart2, path: '/customer-segments', module: 'customers' },
      { label: 'Debits', icon: CreditCard, path: '/customer-debits', module: 'customers' },
      { label: 'Installments', icon: Calendar, path: '/customer-installments', module: 'installments' },
      { label: 'Dues & Reminders', icon: Bell, path: '/customer-debits', module: 'customers' },
    ],
  },
  {
    label: 'Stock & Inventory',
    icon: Package,
    children: [
      { label: 'Stock Report', icon: BarChart2, path: '/stock/report', adminOnly: true },
      { label: 'Stock Items', icon: Tag, path: '/stock', module: 'inventory_read' },
      { label: 'Add Stock Item', icon: PlusCircle, path: '/stock/new', module: 'inventory_write', exact: true },
      { label: 'Add Stock Batch', icon: Copy, path: '/stock/new?mode=batch', module: 'inventory_write' },
      { label: 'Add Stock Photos', icon: Camera, path: '/stock/photos', module: 'inventory_write' },
      { label: 'Hallmark Dispatches', icon: Truck, path: '/stock/hallmark-dispatches', module: 'inventory_write' },
      { label: 'HUID Manager', icon: Tag, path: '/huid-manager', module: 'huid' },
      { label: 'Stock Gallery', icon: Images, path: '/stock/gallery', module: 'inventory_read' },
      { label: 'Shared Galleries', icon: Share2, path: '/stock/gallery/shares', module: 'inventory_read' },
      // Owner-only, and only while the IE1 firm is active.
      { label: 'Melting', icon: Flame, path: '/ie1/melting', adminOnly: true, ie1Only: true },
      { label: 'Import Old Stock', icon: ArrowLeftRight, path: '/stock/import', module: 'stock_import' },
      { label: 'Stock System Settings', icon: Printer, path: '/stock-system-settings', adminOnly: true },
    ],
  },
  {
    label: 'Suppliers & Accounts',
    icon: BookOpen,
    children: [
      { label: 'Supplier Directory', icon: Users, path: '/supplier-master', module: 'suppliers' },
      { label: 'Jewellery Entry', icon: Gem, path: '/jewellery-entry', module: 'jewellery' },
      { label: 'Supplier Ledger', icon: BookOpen, path: '/ledger', module: 'ledger' },
      { label: 'Settlement', icon: ArrowLeftRight, path: '/settlement', module: 'settlements' },
      { label: 'Supplier Returns', icon: RotateCcw, path: '/supplier-returns', module: 'settlements' },
      { label: 'Gold Inventory', icon: Package, path: '/inventory', module: 'inventory' },
      { label: 'Cash Flow', icon: Wallet, path: '/cash-flow', module: 'cash_flow' },
      { label: 'Gold Rates', icon: TrendingUp, path: '/gold-rates', adminOnly: true },
      { label: 'Angel One Accounts', icon: TrendingUp, path: '/angel-one', adminOnly: true },
      { label: 'Trade Portal', icon: Activity, path: '/trade', adminOnly: true },
      { label: 'GST Reconciliation', icon: Calculator, path: '/gold-purchase', adminOnly: true },
    ],
  },
  {
    label: 'Reports',
    icon: BarChart2,
    children: [
      { label: 'Business Overview', icon: BarChart2, path: '/reports', module: 'reports' },
      { label: 'Ledger Analytics', icon: TrendingUp, path: '/master-ledger-analytics', module: 'ledger' },
      { label: 'Staff Invoices', icon: Users, path: '/staff-report', adminOnly: true },
      { label: 'Export Center', icon: FileText, path: '/export-center', adminOnly: true },
    ],
  },
  {
    label: 'Operations',
    icon: Truck,
    children: [
      { label: 'Delivery Challans', icon: Truck, path: '/challan', module: 'billing' },
      { label: 'Bring Back Challans', icon: RotateCcw, path: '/bring-back-challan', module: 'billing' },
      { label: 'Parcel Delivery', icon: Package, path: '/parcel-delivery', roles: ['admin', 'staff'] },
      { label: 'Approvals', icon: Bell, path: '/approvals', module: 'approvals_manage' },
    ],
  },
  // The route is ProtectedRoute requiredRoles={['admin']}, so this is gated the
  // same way. A staff-visible entry would only bounce them back to the dashboard.
  { label: 'WhatsApp', icon: MessageCircle, path: '/whatsapp', adminOnly: true },
  {
    label: 'Admin & System',
    icon: ShieldCheck,
    children: [
      { label: 'Admin Control', icon: ShieldCheck, path: '/admin', adminOnly: true },
      { label: 'Command Center', icon: LayoutGrid, path: '/command-center', adminOnly: true },
      { label: 'System Ops', icon: ServerCog, path: '/system-ops', adminOnly: true },
      { label: 'Data Management', icon: Settings, path: '/data-management', adminOnly: true },
      { label: 'Image Storage', icon: Images, path: '/r2-images', adminOnly: true },
      { label: 'Supplier Gallery', icon: Images, path: '/supplier-gallery', adminOnly: true },
      { label: 'Supplier Purge', icon: Trash2, path: '/supplier-purge', adminOnly: true },
      { label: 'Purge (Zero-Balance)', icon: Trash2, path: '/purge', adminOnly: true },
      { label: 'Trash', icon: Trash2, path: '/trash', adminOnly: true },
      { label: 'AI Safety', icon: ShieldCheck, path: '/ai-safety', module: 'audit_logs_view' },
      { label: 'API Credits', icon: Zap, path: '/api-credits', adminOnly: true },
      { label: 'Business Insights', icon: Activity, path: '/insights' },
      { label: 'Settings', icon: Settings, path: '/settings' },
      { label: 'Updates', icon: Bell, path: '/updates' },
    ],
  },
];

function childIsActive(child, location) {
  const [childPath, childQuery = ''] = child.path.split('?');
  const currentMode = new URLSearchParams(location.search).get('mode') || '';
  const childMode = new URLSearchParams(childQuery).get('mode') || '';
  if (childPath === '/stock/new') {
    return location.pathname === '/stock/new' && currentMode === childMode;
  }
  // Home covers every role landing: "/" redirects admin → Command Center,
  // staff → Staff Dashboard, karigar → Karigar Dashboard.
  if (childPath === '/') {
    return ['/', '/command-center', '/staff-dashboard', '/karigar-dashboard'].includes(location.pathname);
  }
  if (child.exact) return location.pathname === childPath;
  return location.pathname === childPath || location.pathname.startsWith(childPath + '/');
}

function sectionHasActiveChild(children, location) {
  return children.some(child => childIsActive(child, location));
}

export default function Sidebar({ isOpen = false, onClose = () => {} }) {
  const location = useLocation();
  const [openSections, setOpenSections] = useState({});
  const { isSecondFirmMode } = useSecondFirm();
  const { user, hasModuleAccess } = useAuth();
  const [clickCount, setClickCount] = useState(0);
  const [showFirmModal, setShowFirmModal] = useState(false);
  const clickTimerRef = useRef(null);

  // Filter sidebar by role + module access — memoized so the indices stay stable.
  // Rules:
  //  - adminOnly: only admin sees the item
  //  - module: user must have that module in allowed_modules (admin always passes)
  //  - sections (with children): hide entire section if all children are filtered out
  const isAdmin = user?.role === 'admin';
  const allowedModules = user?.effective_permissions || user?.allowed_modules || [];
  const visibleNav = useMemo(() => {
    const canSee = (item) => {
      if (item.ie1Only && !isSecondFirmMode) return false;
      if (item.adminOnly) return isAdmin;
      if (item.roles && !item.roles.includes(user?.role)) return false;
      if (item.module && !isAdmin && !hasModuleAccess?.(item.module)) return false;
      return true;
    };
    return navConfig
      .map(item => {
        if (!canSee(item)) return null;
        if (item.children) {
          const visibleChildren = item.children.filter(canSee);
          if (visibleChildren.length === 0) return null;
          return { ...item, children: visibleChildren };
        }
        return item;
      })
      .filter(Boolean);
    // hasModuleAccess is a stable function ref from AuthContext — intentionally omitted
  }, [isAdmin, user?.role, isSecondFirmMode, allowedModules.join(',')]);

  const handleVersionClick = () => {
    const newCount = clickCount + 1;
    setClickCount(newCount);
    clearTimeout(clickTimerRef.current);
    if (newCount >= 3) {
      setClickCount(0);
      setShowFirmModal(true);
    } else {
      clickTimerRef.current = setTimeout(() => setClickCount(0), 1000);
    }
  };

  // Auto-open the section holding the active route. Also handles firm switches:
  // stale section indices are cleared first, then the active section re-opens.
  // (Two separate effects used to race on mount — the firm-reset wiped the
  // auto-open, so the drawer opened with every section collapsed.)
  const prevFirmRef = useRef(isSecondFirmMode);
  useEffect(() => {
    const firmChanged = prevFirmRef.current !== isSecondFirmMode;
    prevFirmRef.current = isSecondFirmMode;
    setOpenSections(prev => {
      let next = firmChanged ? {} : prev;
      visibleNav.forEach((item, i) => {
        if (item.children && !next[i] && sectionHasActiveChild(item.children, location)) {
          next = { ...next, [i]: true };
        }
      });
      return next;
    });
  }, [location.pathname, location.search, visibleNav, isSecondFirmMode]);

  // Close drawer on route change (mobile)
  useEffect(() => {
    onClose();
  }, [location.pathname]); // onClose is a stable callback from AppLayout — intentionally omitted

  // Clear pending triple-click timer on unmount (prevents setState after unmount)
  useEffect(() => {
    return () => { clearTimeout(clickTimerRef.current); };
  }, []);

  const toggleSection = (index) => {
    setOpenSections(prev => ({ ...prev, [index]: !prev[index] }));
  };

  return (
    <>
      {/* Sidebar — fixed drawer on mobile, permanent on desktop */}
      <aside
        className={[
          'flex flex-col bg-card text-foreground flex-shrink-0',
          // Mobile: fixed drawer, pad bottom so content clears the bottom nav bar
          // pt: fixed elements escape the safe-area padding on .App, so an
          // installed iOS PWA put the logo and close button under the clock.
          'fixed inset-y-0 left-0 z-50 w-72 pb-24 pt-[env(safe-area-inset-top)]',
          'transition-transform [transition-duration:var(--motion-dur-drawer)] [transition-timing-function:var(--motion-ease-drawer)] motion-reduce:transition-none',
          isOpen ? 'translate-x-0' : '-translate-x-full',
          // Desktop: permanent sidebar, no bottom nav so remove the padding
          'md:relative md:translate-x-0 md:w-52 md:min-h-screen md:z-auto md:pb-0 md:border-r md:border-border',
        ].join(' ')}
      >
        {/* Logo row — close button on mobile */}
        <div className="flex items-center gap-3 px-4 py-5 border-b border-border flex-shrink-0 relative">
          <span
            className="w-9 h-9 rounded-xl flex items-center justify-center text-[#EBDCB6] font-bold text-sm flex-shrink-0 font-display"
            style={{ background: 'linear-gradient(155deg,#6E1424,#5C0E1B 55%,#430A14)', border: '1px solid #B58A3A', boxShadow: '0 1px 0 rgba(255,240,210,.22) inset, 0 4px 10px rgba(92,14,27,.25)' }}
          >
            NJ
          </span>
          <span className="font-display font-semibold text-[15px] leading-tight flex-1 text-foreground tracking-tight">
            {isSecondFirmMode ? (
              <span>
                IE1 Firm
                <span className="ml-1.5 text-[9px] font-bold text-[#7A591D] bg-[#EBDCB6] px-1.5 py-0.5 rounded-full align-middle">
                  ACTIVE
                </span>
              </span>
            ) : (
              'NJ Jewellers'
            )}
          </span>
          {/* Close button — mobile only */}
          <button
            onClick={onClose}
            className="md:hidden p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors -mr-1"
            aria-label="Close menu"
          >
            <X size={18} />
          </button>
        </div>

        {/* Nav */}
        <nav className="flex-1 py-4 px-2 flex flex-col gap-0.5 overflow-y-auto">
          {visibleNav.map((item, index) => {
            if (item.children) {
              const isOpenSection = !!openSections[index];
              const hasActiveChild = sectionHasActiveChild(item.children, location);
              return (
                <div key={index}>
                  <button
                    onClick={() => toggleSection(index)}
                    className={`w-full flex items-center gap-3 px-3 py-3 md:py-2.5 rounded-xl text-sm font-medium transition-colors ${
                      hasActiveChild
                        ? 'bg-[#F1ECE3] text-[#5C0E1B] dark:bg-[#2A231D] dark:text-[#F1EAE0]'
                        : 'text-[#5C4A3F] hover:bg-[#F1ECE3] hover:text-[#1F1612] dark:text-[#CBBBA9] dark:hover:bg-[#2A231D] dark:hover:text-[#F1EAE0]'
                    }`}
                  >
                    <item.icon size={16} />
                    <span className="flex-1 text-left">{item.label}</span>
                    <ChevronDown
                      size={14}
                      className={`transition-transform duration-200 opacity-60 ${isOpenSection ? 'rotate-180' : ''}`}
                    />
                  </button>

                  {isOpenSection && (
                    <div className="ml-3 mt-0.5 mb-1 flex flex-col gap-0.5 border-l border-border pl-2">
                      {item.children.map(child => {
                        const isActive = childIsActive(child, location);
                        return (
                          <Link
                            key={child.path}
                            to={child.path}
                            className={`relative flex items-center gap-2.5 px-2.5 py-2.5 md:py-2 rounded-lg text-xs font-medium transition-colors ${
                              isActive
                                ? 'bg-[#5C0E1B] text-[#EBDCB6] dark:bg-[#7A1F2E] dark:text-[#F7EFDD] shadow-card before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-[3px] before:rounded-full before:bg-[#D9B36A]'
                                : 'text-muted-foreground hover:bg-[#F1ECE3] hover:text-foreground dark:hover:bg-[#2A231D]'
                            }`}
                          >
                            <child.icon size={13} />
                            {child.label}
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            }

            // Flat item
            const isActive = item.path === '/'
              ? location.pathname === '/'
              : location.pathname.startsWith(item.path);
            return (
              <Link
                key={item.path}
                to={item.path}
                className={`relative flex items-center gap-3 px-3 py-3 md:py-2.5 rounded-xl text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-[#5C0E1B] text-[#EBDCB6] dark:bg-[#7A1F2E] dark:text-[#F7EFDD] shadow-card before:absolute before:left-0 before:top-2 before:bottom-2 before:w-[3px] before:rounded-full before:bg-[#D9B36A]'
                    : 'text-[#5C4A3F] hover:bg-[#F1ECE3] hover:text-[#1F1612] dark:text-[#CBBBA9] dark:hover:bg-[#2A231D] dark:hover:text-[#F1EAE0]'
                } ${item.mobileOnly ? 'md:hidden' : ''}`}
              >
                <item.icon size={16} />
                {item.label}
              </Link>
            );
          })}
        </nav>

        {/* Version badge — triple-click to open firm switcher (hidden feature) */}
        <div
          onClick={handleVersionClick}
          className="px-4 py-5 md:py-3 flex-shrink-0 cursor-default select-none"
        >
          <span
            className={[
              'text-[10px] font-mono transition-colors',
              isSecondFirmMode ? 'text-[#7A591D] dark:text-[#C89B4B] font-bold' : 'text-muted-foreground',
            ].join(' ')}
          >
            {isSecondFirmMode ? `${APP_VERSION} · IE1` : `${APP_VERSION} · NJ`}
          </span>
        </div>
      </aside>

      {showFirmModal && <SecondFirmModal onClose={() => setShowFirmModal(false)} />}
    </>
  );
}
