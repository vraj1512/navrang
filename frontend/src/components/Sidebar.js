import React, { useState, useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useSecondFirm } from '../contexts/SecondFirmContext';
import SecondFirmModal from './SecondFirmModal';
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
} from 'lucide-react';

const navConfig = [
  { label: 'Dashboard', icon: LayoutDashboard, path: '/' },
  {
    label: 'Billing',
    icon: Receipt,
    children: [
      { label: 'POS', icon: ShoppingCart, path: '/pos' },
      { label: 'Invoices', icon: FileText, path: '/invoices' },
      { label: 'Pending Bills', icon: Clock, path: '/gst-queue' },
      { label: 'Advance Money', icon: Wallet, path: '/advance-money' },
    ],
  },
  {
    label: 'Orders',
    icon: ClipboardList,
    children: [
      { label: 'All Orders', icon: List, path: '/orders', exact: true },
      { label: 'New Order', icon: PlusCircle, path: '/orders/new' },
      { label: 'Templates', icon: Copy, path: '/orders/templates' },
      { label: 'Karigar View', icon: Wrench, path: '/orders/karigar' },
      { label: 'Reports', icon: BarChart2, path: '/orders/reports' },
    ],
  },
  {
    label: 'Customers',
    icon: Users,
    children: [
      { label: 'Directory', icon: Users, path: '/customers', exact: true },
      { label: 'Debits', icon: CreditCard, path: '/customer-debits' },
      { label: 'Installments', icon: Calendar, path: '/customer-installments' },
      { label: 'Reminders', icon: Bell, path: '/payment-reminders' },
    ],
  },
  {
    label: 'Inventory',
    icon: Package,
    children: [
      { label: 'Stock', icon: Package, path: '/inventory' },
      { label: 'Jewellery Entry', icon: Gem, path: '/jewellery-entry' },
      { label: 'Gold Rates', icon: TrendingUp, path: '/gold-rates' },
      { label: 'Ledger', icon: BookOpen, path: '/ledger' },
      { label: 'Settlement', icon: ArrowLeftRight, path: '/settlement' },
      { label: 'Returns', icon: RotateCcw, path: '/supplier-returns' },
    ],
  },
  { label: 'Reports', icon: BarChart2, path: '/reports' },
  { label: 'Notifications', icon: Bell, path: '/notifications' },
  { label: 'Settings', icon: Settings, path: '/settings' },
];

function childIsActive(child, pathname) {
  if (child.exact) return pathname === child.path;
  return pathname === child.path || pathname.startsWith(child.path + '/');
}

function sectionHasActiveChild(children, pathname) {
  return children.some(child => childIsActive(child, pathname));
}

export default function Sidebar({ isOpen = false, onClose = () => {} }) {
  const location = useLocation();
  const [openSections, setOpenSections] = useState({});
  const { isSecondFirmMode } = useSecondFirm();
  const [clickCount, setClickCount] = useState(0);
  const [showFirmModal, setShowFirmModal] = useState(false);
  const clickTimerRef = useRef(null);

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

  // Auto-open section when a child route becomes active
  useEffect(() => {
    navConfig.forEach((item, i) => {
      if (item.children && sectionHasActiveChild(item.children, location.pathname)) {
        setOpenSections(prev => prev[i] ? prev : { ...prev, [i]: true });
      }
    });
  }, [location.pathname]);

  // Close drawer on route change (mobile)
  useEffect(() => {
    onClose();
  }, [location.pathname]); // onClose is a stable callback from AppLayout — intentionally omitted

  const toggleSection = (index) => {
    setOpenSections(prev => ({ ...prev, [index]: !prev[index] }));
  };

  return (
    <>
      {/* Sidebar — fixed drawer on mobile, permanent on desktop */}
      <aside
        className={[
          'flex flex-col bg-[#1E293B] text-white flex-shrink-0',
          // Mobile: fixed drawer sliding in from left
          'fixed inset-y-0 left-0 z-50 w-72',
          'transition-transform duration-300 ease-in-out',
          isOpen ? 'translate-x-0' : '-translate-x-full',
          // Desktop: permanent sidebar, override mobile styles
          'md:relative md:translate-x-0 md:w-52 md:min-h-screen md:z-auto',
        ].join(' ')}
      >
        {/* Logo row — close button on mobile */}
        <div className="flex items-center gap-3 px-4 py-5 border-b border-white/10 flex-shrink-0">
          <span className="w-8 h-8 rounded-lg bg-emerald-500 flex items-center justify-center text-white font-bold text-sm flex-shrink-0">
            NJ
          </span>
          <span className="font-semibold text-sm leading-tight flex-1">
            {isSecondFirmMode ? (
              <span>
                IE1 Firm
                <span className="ml-1.5 text-[9px] font-bold text-amber-400 bg-amber-400/20 px-1.5 py-0.5 rounded-full align-middle">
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
            className="md:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors -mr-1"
            aria-label="Close menu"
          >
            <X size={18} />
          </button>
        </div>

        {/* Nav */}
        <nav className="flex-1 py-4 px-2 flex flex-col gap-0.5 overflow-y-auto">
          {navConfig.map((item, index) => {
            if (item.children) {
              const isOpenSection = !!openSections[index];
              const hasActiveChild = sectionHasActiveChild(item.children, location.pathname);
              return (
                <div key={index}>
                  <button
                    onClick={() => toggleSection(index)}
                    className={`w-full flex items-center gap-3 px-3 py-3 md:py-2.5 rounded-lg text-sm font-medium transition-colors ${
                      hasActiveChild
                        ? 'bg-emerald-600/20 text-emerald-400'
                        : 'text-slate-300 hover:bg-white/10 hover:text-white'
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
                    <div className="ml-3 mt-0.5 mb-1 flex flex-col gap-0.5 border-l border-white/10 pl-2">
                      {item.children.map(child => {
                        const isActive = childIsActive(child, location.pathname);
                        return (
                          <Link
                            key={child.path}
                            to={child.path}
                            className={`flex items-center gap-2.5 px-2.5 py-2.5 md:py-2 rounded-lg text-xs font-medium transition-colors ${
                              isActive
                                ? 'bg-emerald-600 text-white'
                                : 'text-slate-400 hover:bg-white/10 hover:text-slate-200'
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
                className={`flex items-center gap-3 px-3 py-3 md:py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <item.icon size={16} />
                {item.label}
              </Link>
            );
          })}
        </nav>

        {/* Trash */}
        <div className="px-2 pb-2 border-t border-white/10 pt-2 flex-shrink-0">
          <Link
            to="/trash"
            className={`flex items-center gap-3 px-3 py-3 md:py-2.5 rounded-lg text-sm font-medium transition-colors ${
              location.pathname === '/trash'
                ? 'bg-red-600 text-white'
                : 'text-slate-400 hover:bg-white/10 hover:text-slate-200'
            }`}
          >
            <Trash2 size={16} />
            Trash
          </Link>
        </div>

        {/* Version badge + IE1 firm switcher */}
        <div className="px-4 py-3 flex-shrink-0 flex items-center justify-between">
          <button
            onClick={handleVersionClick}
            className={[
              'text-[9px] font-mono select-none transition-colors text-left',
              isSecondFirmMode ? 'text-amber-400 font-bold' : 'text-slate-600',
              // On mobile, make it a bigger tap target
              'md:cursor-default cursor-pointer',
            ].join(' ')}
          >
            {isSecondFirmMode ? 'v2.1 · IE1' : 'v2.1 · NJ'}
          </button>
          {/* Mobile: show a visible IE1 button so users know how to switch */}
          <button
            onClick={() => setShowFirmModal(true)}
            className={[
              'md:hidden text-[10px] font-semibold px-2 py-1 rounded-md transition-colors',
              isSecondFirmMode
                ? 'bg-amber-500/20 text-amber-400 hover:bg-amber-500/30'
                : 'bg-white/10 text-slate-400 hover:bg-white/20 hover:text-white',
            ].join(' ')}
          >
            {isSecondFirmMode ? 'Exit IE1' : 'Switch Firm'}
          </button>
        </div>
      </aside>

      {showFirmModal && <SecondFirmModal onClose={() => setShowFirmModal(false)} />}
    </>
  );
}
