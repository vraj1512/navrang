import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useViewMode } from '../contexts/PanicContext';

const ProtectedRoute = ({ children, requiredRoles = null, requiredModules = null }) => {
  const { isAuthenticated, user, isLoading, hasModuleAccess } = useAuth();
  const { isRouteLimited } = useViewMode();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#D9C9A8] dark:border-[#4A3D2A] mx-auto"></div>
          <p className="mt-4 text-[#7A591D] dark:text-[#C89B4B] font-medium">Loading...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  // Layer 3: Restricted view — silently redirect to invoices (replace history entry)
  if (isRouteLimited(location.pathname)) {
    return <Navigate to="/invoices" replace />;
  }

  // Check role requirements
  // 'manager' has the same route access as 'staff' (module-based access controls what they can actually do)
  const effectiveRole = user?.role === 'manager' ? 'staff' : user?.role;

  if (requiredRoles) {
    const hasRequiredRole = Array.isArray(requiredRoles)
      ? requiredRoles.includes(effectiveRole)
      : effectiveRole === requiredRoles;

    if (!hasRequiredRole) {
      return (
        <div className="min-h-screen bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-lg p-8 max-w-md w-full text-center">
            <div className="w-16 h-16 bg-[hsl(var(--destructive)/0.08)] rounded-full flex items-center justify-center mx-auto mb-4">
              <svg className="w-8 h-8 text-destructive" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L3.732 16.5c-.77.833.192 2.5 1.732 2.5z" />
              </svg>
            </div>
            <h2 className="text-xl font-bold text-stone-900 dark:text-stone-100 mb-2">Access Denied</h2>
            <p className="text-stone-600 dark:text-stone-300 mb-6">
              You don't have permission to access this page.
              Required role: {Array.isArray(requiredRoles) ? requiredRoles.join(' or ') : requiredRoles}
            </p>
            <button
              onClick={() => window.history.back()}
              className="bg-[#B58A3A] text-white px-6 py-2 rounded-lg hover:bg-amber-700 transition-colors font-medium"
            >
              Go Back
            </button>
          </div>
        </div>
      );
    }
  }

  // Check module access requirements
  if (requiredModules) {
    const modules = Array.isArray(requiredModules) ? requiredModules : [requiredModules];
    // Intentional: ANY listed module grants access. Keep this OR semantics unless
    // every route that passes multiple modules is re-checked.
    const hasAccess = modules.some(moduleId => hasModuleAccess(moduleId));

    if (!hasAccess) {
      return (
        <div className="min-h-screen bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-lg p-8 max-w-md w-full text-center">
            <div className="w-16 h-16 bg-[hsl(var(--destructive)/0.08)] rounded-full flex items-center justify-center mx-auto mb-4">
              <svg className="w-8 h-8 text-destructive" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" />
              </svg>
            </div>
            <h2 className="text-xl font-bold text-stone-900 dark:text-stone-100 mb-2">Module Access Required</h2>
            <p className="text-stone-600 dark:text-stone-300 mb-6">
              You don't have access to this module. Please contact your administrator.
            </p>
            <button
              onClick={() => window.history.back()}
              className="bg-[#B58A3A] text-white px-6 py-2 rounded-lg hover:bg-amber-700 transition-colors font-medium"
            >
              Go Back
            </button>
          </div>
        </div>
      );
    }
  }

  return children;
};

export default ProtectedRoute;
