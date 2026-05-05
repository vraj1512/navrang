import React, { useState, useEffect } from 'react';
import Sidebar from './Sidebar';
import BottomNavigation from './BottomNavigation';

/**
 * AppLayout — wraps pages that need the sidebar + bottom nav.
 * Desktop: permanent sidebar on the left.
 * Mobile:  sidebar is a slide-out drawer (triggered by BottomNavigation's Menu tab
 *          via the 'navrang:open-sidebar' custom event). BottomNavigation shows at bottom.
 */
export default function AppLayout({ children }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    const open = () => setSidebarOpen(true);
    window.addEventListener('navrang:open-sidebar', open);
    return () => window.removeEventListener('navrang:open-sidebar', open);
  }, []);

  return (
    <div className="flex min-h-screen bg-[#FAFBFC]">
      {/* Backdrop — mobile only, closes drawer on tap */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

      {/* pb-16 reserves space for the bottom nav bar on mobile */}
      <main className="flex-1 min-w-0 overflow-auto pb-16 md:pb-0">
        {children}
      </main>

      {/* Mobile bottom navigation — hidden on md+ (sidebar takes over) */}
      <BottomNavigation />
    </div>
  );
}
