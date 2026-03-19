import React from 'react';
import Sidebar from './Sidebar';

/**
 * AppLayout — wraps pages that need the dark sidebar.
 * On mobile the sidebar is hidden and BottomNavigation takes over.
 */
export default function AppLayout({ children }) {
  return (
    <div className="flex min-h-screen bg-[#FAFBFC]">
      <Sidebar />
      <main className="flex-1 min-w-0 overflow-auto">
        {children}
      </main>
    </div>
  );
}
