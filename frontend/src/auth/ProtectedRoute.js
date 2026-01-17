import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';

const ProtectedRoute = ({ children, requiredRoles = null, requiredModules = null }) => {
  const { isAuthenticated, user, isLoading, hasModuleAccess } = useAuth();

  console.log('🛡️ ProtectedRoute: Checking access -', {
    isLoading,
    isAuthenticated,
    hasUser: !!user,
    username: user?.username,
    requiredRoles,
    requiredModules
  });

  if (isLoading) {
    console.log('🛡️ ProtectedRoute: Still loading, showing spinner');
    return (
      <div className="min-h-screen bg-gradient-to-br from-amber-50 to-orange-100 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-amber-600 mx-auto"></div>
          <p className="mt-4 text-amber-700 font-medium">Loading...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    console.log('🛡️ ProtectedRoute: NOT AUTHENTICATED, redirecting to /login');
    return <Navigate to="/login" replace />;
  }

  console.log('🛡️ ProtectedRoute: User authenticated, allowing access');

  // Check role requirements
  if (requiredRoles) {
    const hasRequiredRole = Array.isArray(requiredRoles) 
      ? requiredRoles.includes(user?.role)
      : user?.role === requiredRoles;
      
    if (!hasRequiredRole) {
      return (
        <div className="min-h-screen bg-gradient-to-br from-amber-50 to-orange-100 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-lg p-8 max-w-md w-full text-center">
            <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
              <svg className="w-8 h-8 text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L3.732 16.5c-.77.833.192 2.5 1.732 2.5z" />
              </svg>
            </div>
            <h2 className="text-xl font-bold text-gray-900 mb-2">Access Denied</h2>
            <p className="text-gray-600 mb-6">
              You don't have permission to access this page. 
              Required role: {Array.isArray(requiredRoles) ? requiredRoles.join(' or ') : requiredRoles}
            </p>
            <button
              onClick={() => window.history.back()}
              className="bg-amber-600 text-white px-6 py-2 rounded-lg hover:bg-amber-700 transition-colors font-medium"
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
    const hasAccess = modules.some(moduleId => hasModuleAccess(moduleId));
    
    if (!hasAccess) {
      return (
        <div className="min-h-screen bg-gradient-to-br from-amber-50 to-orange-100 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-lg p-8 max-w-md w-full text-center">
            <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
              <svg className="w-8 h-8 text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" />
              </svg>
            </div>
            <h2 className="text-xl font-bold text-gray-900 mb-2">Module Access Required</h2>
            <p className="text-gray-600 mb-6">
              You don't have access to this module. Please contact your administrator.
            </p>
            <button
              onClick={() => window.history.back()}
              className="bg-amber-600 text-white px-6 py-2 rounded-lg hover:bg-amber-700 transition-colors font-medium"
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