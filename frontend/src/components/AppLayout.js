import React, { useState, useEffect } from 'react';
import Sidebar from './Sidebar';
import BottomNavigation from './BottomNavigation';
import CommandPalette from './CommandPalette';

/**
 * AppLayout — wraps pages that need the sidebar + bottom nav.
 * Desktop: permanent sidebar on the left.
 * Mobile:  sidebar is a slide-out drawer (triggered by BottomNavigation's Menu tab
 *          via the 'navrang:open-sidebar' custom event). BottomNavigation shows at bottom.
 */
export default function AppLayout({ children, hideBottomNavigation = false }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    const open = () => setSidebarOpen(true);
    window.addEventListener('navrang:open-sidebar', open);
    return () => window.removeEventListener('navrang:open-sidebar', open);
  }, []);

  return (
    <div className="flex min-h-screen bg-background">
      {/* Backdrop — mobile only, closes drawer on tap */}
      {sidebarOpen && (
        <div
          className="m-backdrop fixed inset-0 z-40 bg-black/50 md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

      <main className={`min-w-0 flex-1 overflow-auto ${hideBottomNavigation ? 'pb-0' : 'pb-bottom-nav'}`}>
        {children}
      </main>

      {/* Mobile bottom navigation — hidden on md+ (sidebar takes over) */}
      {!hideBottomNavigation && <BottomNavigation />}

      <CommandPalette />
    </div>
  );
}
