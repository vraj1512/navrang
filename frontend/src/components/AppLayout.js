import React, { useState, useEffect } from 'react';
import Sidebar from './Sidebar';

/**
 * AppLayout — wraps pages that need the dark sidebar.
 * On mobile: sidebar is a slide-out drawer triggered via the
 * 'navrang:open-sidebar' custom event (fired by BottomNavigation's Menu tab).
 * On desktop: sidebar is permanent.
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

      <main className="flex-1 min-w-0 overflow-auto">
        {children}
      </main>
    </div>
  );
}
