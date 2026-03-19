import React from 'react';
import { ChevronLeft } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

interface PageShellProps {
  /** Page title shown in header */
  title: string;
  /** Optional subtitle / breadcrumb */
  subtitle?: string;
  /** Show back button — defaults to true when backTo is specified */
  backTo?: string;
  /** Extra elements rendered in the header right side (buttons, badges, etc.) */
  headerRight?: React.ReactNode;
  /** Optional sticky top-bar content — full-width section below the title bar */
  topBar?: React.ReactNode;
  /** Main page content */
  children: React.ReactNode;
  /** Use amber/gold colour scheme (Gold Rate screens) */
  amber?: boolean;
  className?: string;
  /** Remove default px/py padding from content area */
  noPadding?: boolean;
}

/**
 * PageShell — Navrang ERP page layout wrapper.
 * Renders a top bar with title + optional back button + right actions,
 * followed by scrollable content area on a #FAFBFC background.
 *
 * Design reference: all desktop screens (SMydA, kqFBu, oet3v, etc.)
 *
 * Usage:
 *   <PageShell title="Customers" backTo="/" headerRight={<NewCustomerBtn />}>
 *     <DataTable ... />
 *   </PageShell>
 */
const PageShell: React.FC<PageShellProps> = ({
  title,
  subtitle,
  backTo,
  headerRight,
  topBar,
  children,
  amber = false,
  className = '',
  noPadding = false,
}) => {
  const navigate = useNavigate();
  const accentBorder = amber ? 'border-amber-500' : 'border-emerald-500';
  const backBtnHover = amber ? 'hover:bg-amber-50 text-amber-700' : 'hover:bg-emerald-50 text-emerald-700';
  const subtitleColor = amber ? 'text-amber-600' : 'text-slate-500';

  return (
    <div className={`min-h-screen bg-[#FAFBFC] flex flex-col ${className}`}>
      {/* ── Top Header Bar ── */}
      <div
        className={`bg-white border-b border-slate-200 sticky top-0 z-30`}
        style={{ borderTopWidth: 0 }}
      >
        {/* Coloured accent line at top */}
        <div className={`h-0.5 w-full ${amber ? 'bg-amber-500' : 'bg-emerald-500'}`} />

        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 py-3 sm:py-4 min-h-[56px]">
            {/* Back button */}
            {backTo && (
              <button
                onClick={() => navigate(backTo)}
                className={`flex-shrink-0 p-2 rounded-lg transition-colors no-min-tap ${backBtnHover}`}
                aria-label="Go back"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}

            {/* Title + subtitle */}
            <div className="flex-1 min-w-0">
              <h1 className="text-lg sm:text-xl font-bold text-slate-900 leading-tight truncate">
                {title}
              </h1>
              {subtitle && (
                <p className={`text-xs sm:text-sm ${subtitleColor} truncate`}>{subtitle}</p>
              )}
            </div>

            {/* Right-side actions */}
            {headerRight && (
              <div className="flex-shrink-0 flex items-center gap-2">{headerRight}</div>
            )}
          </div>
        </div>

        {/* Optional sticky sub-bar (pipeline bar, step progress, tabs, etc.) */}
        {topBar && <div className="border-t border-slate-100">{topBar}</div>}
      </div>

      {/* ── Content ── */}
      <main
        className={`flex-1 w-full max-w-[1600px] mx-auto ${noPadding ? '' : 'px-4 sm:px-6 lg:px-8 py-5 sm:py-6'}`}
      >
        {children}
      </main>
    </div>
  );
};

export default PageShell;
