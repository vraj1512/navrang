/**
 * Shared motion values for framer-motion callers.
 *
 * Mirror of src/styles/motion.css. Import from here instead of typing a
 * cubic-bezier or a duration: the CSS utilities and the JS variants must
 * move at the same speed, or the app feels like two apps.
 */

/** Entrances and exits. */
export const EASE_OUT = [0.23, 1, 0.32, 1];
/** Things moving across the screen (morphs, shared layouts). */
export const EASE_IN_OUT = [0.77, 0, 0.175, 1];
/** iOS-like drawer / sheet curve. */
export const EASE_DRAWER = [0.32, 0.72, 0, 1];

/** Seconds, because framer-motion speaks seconds. */
export const DURATION = {
  press: 0.12,
  fast: 0.16,
  base: 0.2,
  slow: 0.26,
  drawer: 0.32,
};

/** Apple-style spring: easier to reason about than mass/stiffness. */
export const SPRING = { type: 'spring', duration: 0.5, bounce: 0.2 };

/** Page / route entrance. Movement is 8px, matching --motion-rise. */
export const pageVariants = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0, transition: { duration: DURATION.base, ease: EASE_OUT } },
  exit: { opacity: 0, y: -4, transition: { duration: DURATION.fast, ease: EASE_OUT } },
};

/** Centred dialog content. Never scale(0) — nothing appears from nothing. */
export const dialogVariants = {
  initial: { opacity: 0, scale: 0.96 },
  animate: { opacity: 1, scale: 1, transition: { duration: DURATION.base, ease: EASE_OUT } },
  exit: { opacity: 0, scale: 0.96, transition: { duration: DURATION.fast, ease: EASE_OUT } },
};

export const overlayVariants = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: { duration: DURATION.base, ease: EASE_OUT } },
  exit: { opacity: 0, transition: { duration: DURATION.fast, ease: EASE_OUT } },
};

/**
 * Side drawer. Full transform strings — the x/y/scale shorthands are not
 * hardware accelerated and drop frames while the app is busy.
 */
export const drawerRightVariants = {
  initial: { transform: 'translateX(100%)' },
  animate: { transform: 'translateX(0)', transition: { duration: DURATION.drawer, ease: EASE_DRAWER } },
  exit: { transform: 'translateX(100%)', transition: { duration: DURATION.base, ease: EASE_OUT } },
};

export const drawerLeftVariants = {
  initial: { transform: 'translateX(-100%)' },
  animate: { transform: 'translateX(0)', transition: { duration: DURATION.drawer, ease: EASE_DRAWER } },
  exit: { transform: 'translateX(-100%)', transition: { duration: DURATION.base, ease: EASE_OUT } },
};

/** Bottom sheet — enters and exits through the bottom. */
export const sheetVariants = {
  initial: { transform: 'translateY(100%)' },
  animate: { transform: 'translateY(0)', transition: { duration: DURATION.drawer, ease: EASE_DRAWER } },
  exit: { transform: 'translateY(100%)', transition: { duration: DURATION.base, ease: EASE_OUT } },
};

/** Toast / inline notice. Transitions, not keyframes: they retarget. */
export const toastVariants = {
  initial: { opacity: 0, transform: 'translateY(8px)' },
  animate: { opacity: 1, transform: 'translateY(0)', transition: { duration: DURATION.base, ease: EASE_OUT } },
  exit: { opacity: 0, transform: 'translateY(8px)', transition: { duration: DURATION.fast, ease: EASE_OUT } },
};

/** Stagger helpers (framer calls staggerChildren, not delayChildren). */
export const staggerContainer = (step = 0.04) => ({
  animate: { transition: { staggerChildren: step } },
});

export const staggerItem = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0, transition: { duration: DURATION.base, ease: EASE_OUT } },
};

/** Single transition shorthand for one-off props. */
export const tFast = { duration: DURATION.fast, ease: EASE_OUT };
export const tBase = { duration: DURATION.base, ease: EASE_OUT };
