/**
 * Where "/" and every "back to dashboard" control should land for a role.
 *
 * The legacy `/dashboard` page is the owner's admin dashboard: for staff and
 * karigars it only redirects, which made every "Dash" button look dead. One
 * helper keeps the app shell, the sidebar and the bottom bar in agreement.
 */
export function roleHomePath(user) {
  if (!user) return '/login';
  if (user.role === 'admin') return '/command-center';
  if (user.role === 'karigar') return '/karigar-dashboard';
  return '/staff-dashboard';
}

export default roleHomePath;
