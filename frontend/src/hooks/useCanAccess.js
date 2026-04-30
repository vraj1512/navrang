import { useAuth } from '../contexts/AuthContext';
import { useViewMode, LIMITED_ROUTES } from '../contexts/PanicContext';

/**
 * Centralized permission helper.
 *
 * Usage:
 *   const canAccess = useCanAccess();
 *   if (canAccess('cash_flow')) { ... }
 *   if (canAccess({ module: 'reports', route: '/reports' })) { ... }
 *
 * Rules:
 *   - Returns false if not authenticated
 *   - Admin always has access (unless route is restricted by view-mode)
 *   - Staff/karigar: must have moduleId in user.allowed_modules
 *   - Route filtering: routes in LIMITED_ROUTES are blocked when restricted view is active
 */
export default function useCanAccess() {
  const { user, isAdmin, hasModuleAccess } = useAuth();
  const view = useViewMode?.();
  const restricted = !!view?.restricted;

  return (target) => {
    if (!user) return false;

    let moduleId = null;
    let route = null;
    if (typeof target === 'string') {
      moduleId = target;
    } else if (target && typeof target === 'object') {
      moduleId = target.module || null;
      route = target.route || null;
    }

    // Restricted view-mode blocks specific routes for everyone (incl. admin)
    if (restricted && route) {
      const blocked = LIMITED_ROUTES.some(b => route === b || route.startsWith(b + '/'));
      if (blocked) return false;
    }

    // No module gate → everyone authenticated may access
    if (!moduleId) return true;

    if (isAdmin?.()) return true;
    return !!hasModuleAccess?.(moduleId);
  };
}
