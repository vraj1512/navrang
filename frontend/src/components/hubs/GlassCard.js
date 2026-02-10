import React from 'react';
import { cn } from '../../lib/utils';

/**
 * 🌟 GlassCard Component
 *
 * Glassmorphism card with animated shimmer effect
 * Supports multiple glow variants for different hubs
 */
const GlassCard = React.forwardRef(({
  className,
  children,
  variant = 'default',
  aiGlow = false,
  ...props
}, ref) => {
  const variantStyles = {
    default: '',
    order: 'order-glow',
    operations: 'operations-glow',
    finance: 'finance-glow',
    analytics: 'analytics-glow',
    admin: 'admin-glow',
    system: 'system-glow'
  };

  return (
    <div
      ref={ref}
      className={cn(
        'glass-card',
        variantStyles[variant],
        aiGlow && 'ai-glow',
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
});

GlassCard.displayName = 'GlassCard';

export default GlassCard;
