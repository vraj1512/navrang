import React from 'react';
import { useLocation } from 'react-router-dom';

/**
 * RouteTransition — the one page-enter animation for the whole ERP.
 *
 * Keys on pathname only, so a query-string or hash change does not replay
 * the animation. The motion itself lives in styles/motion.css (.m-page) and
 * runs off the main thread, which matters while a lazy route chunk loads.
 *
 * The animation is opacity only. Animating transform on this wrapper would
 * make it the containing block for every fixed child (bottom nav, drawer,
 * search panel) while it runs, and those would visibly jump.
 *
 * Deliberately entrance-only: exit animations on 80+ lazy routes mean
 * holding the old tree in memory during navigation, and the loading state
 * is already covered by PageLoader.
 */
export default function RouteTransition({ children }) {
  const { pathname } = useLocation();
  return (
    <div key={pathname} className="m-page">
      {children}
    </div>
  );
}
