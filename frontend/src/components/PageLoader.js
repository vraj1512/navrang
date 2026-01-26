import React from 'react';
import { Loader2 } from 'lucide-react';

const PageLoader = () => {
  return (
    <div className="flex items-center justify-center h-screen w-full bg-slate-50 dark:bg-slate-900 transition-colors">
      <div className="flex flex-col items-center gap-4">
        <Loader2 className="h-12 w-12 animate-spin text-emerald-600 dark:text-emerald-400" />
        <p className="text-sm font-medium text-slate-500 dark:text-slate-400 animate-pulse">
          Loading application...
        </p>
      </div>
    </div>
  );
};

export default PageLoader;
