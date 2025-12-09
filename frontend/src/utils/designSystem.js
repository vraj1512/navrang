/**
 * Design System - LuxeLoom Inspired
 *
 * Consistent design tokens for the entire application
 * Based on modern e-commerce UI patterns with rich green theme
 */

export const colors = {
  // Primary - Rich Green (LuxeLoom style)
  primary: {
    50: '#f0fdf4',
    100: '#dcfce7',
    200: '#bbf7d0',
    300: '#86efac',
    400: '#4ade80',
    500: '#22c55e',  // Main green
    600: '#16a34a',
    700: '#15803d',  // Deep green
    800: '#166534',
    900: '#14532d',  // Darkest green
    dark: '#0F5132', // LuxeLoom dark green
  },

  // Secondary - Elegant Gold/Amber for jewellery theme
  secondary: {
    50: '#fffbeb',
    100: '#fef3c7',
    200: '#fde68a',
    300: '#fcd34d',
    400: '#fbbf24',
    500: '#f59e0b',
    600: '#d97706',
    700: '#b45309',
    800: '#92400e',
    900: '#78350f',
  },

  // Status colors
  success: '#22c55e',
  warning: '#f59e0b',
  error: '#ef4444',
  info: '#3b82f6',

  // Neutrals
  gray: {
    50: '#f9fafb',
    100: '#f3f4f6',
    200: '#e5e7eb',
    300: '#d1d5db',
    400: '#9ca3af',
    500: '#6b7280',
    600: '#4b5563',
    700: '#374151',
    800: '#1f2937',
    900: '#111827',
  },
};

export const spacing = {
  xs: '0.5rem',    // 8px
  sm: '0.75rem',   // 12px
  md: '1rem',      // 16px
  lg: '1.5rem',    // 24px
  xl: '2rem',      // 32px
  '2xl': '3rem',   // 48px
  '3xl': '4rem',   // 64px
};

export const borderRadius = {
  sm: '0.375rem',  // 6px
  md: '0.5rem',    // 8px
  lg: '0.75rem',   // 12px
  xl: '1rem',      // 16px
  '2xl': '1.5rem', // 24px
  full: '9999px',  // Circular
};

export const shadows = {
  sm: '0 1px 2px 0 rgb(0 0 0 / 0.05)',
  md: '0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)',
  lg: '0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)',
  xl: '0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1)',
  '2xl': '0 25px 50px -12px rgb(0 0 0 / 0.25)',
  green: '0 10px 15px -3px rgb(34 197 94 / 0.3)',
};

export const typography = {
  fontFamily: {
    sans: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
    serif: "'Playfair Display', Georgia, serif",
  },
  fontSize: {
    xs: '0.75rem',    // 12px
    sm: '0.875rem',   // 14px
    base: '1rem',     // 16px
    lg: '1.125rem',   // 18px
    xl: '1.25rem',    // 20px
    '2xl': '1.5rem',  // 24px
    '3xl': '1.875rem',// 30px
    '4xl': '2.25rem', // 36px
  },
};

// Component-specific styles
export const components = {
  card: {
    base: 'bg-white rounded-xl shadow-md hover:shadow-xl transition-shadow duration-300 border border-gray-200',
    primary: 'bg-gradient-to-br from-green-50 to-emerald-50 border-green-200',
    secondary: 'bg-gradient-to-br from-amber-50 to-yellow-50 border-amber-200',
  },

  button: {
    primary: 'bg-gradient-to-r from-green-600 to-green-700 hover:from-green-700 hover:to-green-800 text-white font-medium py-2 px-4 rounded-lg shadow-md hover:shadow-lg transition-all duration-200',
    secondary: 'bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white font-medium py-2 px-4 rounded-lg shadow-md hover:shadow-lg transition-all duration-200',
    outline: 'border-2 border-green-600 text-green-700 hover:bg-green-50 font-medium py-2 px-4 rounded-lg transition-all duration-200',
    ghost: 'text-green-700 hover:bg-green-50 font-medium py-2 px-4 rounded-lg transition-all duration-200',
  },

  badge: {
    success: 'bg-green-100 text-green-800 border border-green-300 px-3 py-1 rounded-full text-sm font-semibold',
    warning: 'bg-amber-100 text-amber-800 border border-amber-300 px-3 py-1 rounded-full text-sm font-semibold',
    error: 'bg-red-100 text-red-800 border border-red-300 px-3 py-1 rounded-full text-sm font-semibold',
    info: 'bg-blue-100 text-blue-800 border border-blue-300 px-3 py-1 rounded-full text-sm font-semibold',
    neutral: 'bg-gray-100 text-gray-800 border border-gray-300 px-3 py-1 rounded-full text-sm font-semibold',
  },
};

// Timeline styles
export const timeline = {
  connector: 'absolute left-6 top-0 bottom-0 w-0.5 bg-gradient-to-b from-green-200 via-green-400 to-green-200',
  dot: {
    base: 'absolute left-3 w-6 h-6 rounded-full border-4 border-white shadow-md z-10',
    entry: 'bg-gradient-to-br from-amber-400 to-amber-600',
    settlement: 'bg-gradient-to-br from-green-400 to-green-600',
    pending: 'bg-gradient-to-br from-gray-300 to-gray-400',
  },
};

// Progress bar styles
export const progress = {
  container: 'w-full bg-gray-200 rounded-full h-3 overflow-hidden',
  bar: {
    low: 'bg-gradient-to-r from-red-400 to-red-600 h-full rounded-full transition-all duration-500',
    medium: 'bg-gradient-to-r from-amber-400 to-amber-600 h-full rounded-full transition-all duration-500',
    high: 'bg-gradient-to-r from-green-400 to-green-600 h-full rounded-full transition-all duration-500',
  },
};

export default {
  colors,
  spacing,
  borderRadius,
  shadows,
  typography,
  components,
  timeline,
  progress,
};
