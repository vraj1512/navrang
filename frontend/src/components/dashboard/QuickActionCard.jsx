import React, { useState } from 'react';
import { motion, useAnimation } from 'framer-motion';
import { useNavigate } from 'react-router-dom';

/**
 * QuickActionCard - Enhanced Quick Action Card Component
 *
 * Features:
 * - 3D perspective effect on hover
 * - Particle/ripple effect on click
 * - Icon glow animation
 * - Count badge showing pending items
 * - Subtle gradient animation
 * - Keyboard shortcut hints
 * - Full accessibility with ARIA labels
 *
 * @param {Object} props - Component props
 * @param {string} props.title - Card title
 * @param {string} props.subtitle - Card subtitle/description
 * @param {React.ComponentType} props.icon - Lucide icon component
 * @param {string} props.path - Navigation path
 * @param {string} props.gradient - Tailwind gradient classes (e.g., 'from-purple-500 to-pink-500')
 * @param {number} props.badge - Optional badge count (e.g., 3 for "3 pending")
 * @param {string} props.badgeText - Optional badge text (e.g., "pending approvals")
 * @param {string} props.shortcut - Optional keyboard shortcut (e.g., "⌘K", "⌥1")
 * @param {Function} props.onClick - Optional custom click handler
 * @param {boolean} props.disabled - Whether the card is disabled
 * @param {string} props.ariaLabel - Custom ARIA label for accessibility
 */
const QuickActionCard = ({
  title,
  subtitle,
  icon: Icon,
  path,
  gradient = 'from-emerald-500 to-cyan-500',
  badge,
  badgeText,
  shortcut,
  onClick,
  disabled = false,
  ariaLabel,
}) => {
  const navigate = useNavigate();
  const [ripples, setRipples] = useState([]);
  const [isPressed, setIsPressed] = useState(false);

  // Parse gradient colors for animations
  const gradientColors = gradient.match(/from-(\w+)-(\d+)\s+to-(\w+)-(\d+)/);
  const fromColor = gradientColors?.[1] || 'emerald';
  const toColor = gradientColors?.[3] || 'cyan';

  const handleClick = (e) => {
    if (disabled) return;

    // Create ripple effect
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const newRipple = {
      id: Date.now(),
      x,
      y,
    };

    setRipples([...ripples, newRipple]);

    // Remove ripple after animation
    setTimeout(() => {
      setRipples((prev) => prev.filter((r) => r.id !== newRipple.id));
    }, 600);

    // Handle navigation or custom click
    if (onClick) {
      onClick();
    } else if (path) {
      navigate(path);
    }
  };

  // Default ARIA label
  const defaultAriaLabel = `${title}${badge ? ` (${badge} ${badgeText || 'items'})` : ''}${shortcut ? `. Press ${shortcut}` : ''}`;
  const finalAriaLabel = ariaLabel || defaultAriaLabel;

  return (
    <motion.div
      className="relative"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: 'easeOut' }}
      whileHover="hover"
      whileTap="tap"
      variants={{
        hover: {
          scale: 1.05,
          rotateY: 5,
          rotateX: 5,
          transition: { duration: 0.2, ease: 'easeOut' }
        },
        tap: { scale: 0.98 }
      }}
      style={{ perspective: 1000 }}
    >
      <motion.button
        onClick={handleClick}
        disabled={disabled}
        aria-label={finalAriaLabel}
        role="button"
        tabIndex={disabled ? -1 : 0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleClick(e);
          }
        }}
        className={`
          relative w-full overflow-hidden rounded-2xl
          bg-gradient-to-br ${gradient}
          p-5 md:p-6 text-left
          transform-gpu
          transition-all duration-300 ease-out
          ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}
          focus:outline-none focus:ring-4 focus:ring-white/30 focus:ring-offset-2
          shadow-lg hover:shadow-2xl
        `}
        whileHover={{
          boxShadow: `0 25px 50px -12px rgba(var(--${fromColor}-500), 0.4)`,
        }}
        onHoverStart={() => setIsPressed(true)}
        onHoverEnd={() => setIsPressed(false)}
      >
        {/* Animated gradient background overlay */}
        <motion.div
          className="absolute inset-0 bg-gradient-to-br from-white/20 to-transparent"
          animate={{
            opacity: isPressed ? [0, 0.3, 0] : 0,
          }}
          transition={{
            duration: 0.6,
            repeat: Infinity,
            repeatDelay: 2,
          }}
        />

        {/* Ripple effects */}
        {ripples.map((ripple) => (
          <motion.div
            key={ripple.id}
            className="absolute bg-white/30 rounded-full pointer-events-none"
            style={{
              left: ripple.x,
              top: ripple.y,
              width: 0,
              height: 0,
            }}
            initial={{
              scale: 0,
              opacity: 0.5,
            }}
            animate={{
              scale: 4,
              opacity: 0,
            }}
            transition={{
              duration: 0.6,
              ease: 'easeOut',
            }}
          />
        ))}

        {/* Shimmer effect */}
        <motion.div
          className="absolute inset-0 bg-gradient-to-r from-transparent via-white/20 to-transparent -skew-x-12"
          animate={{
            x: ['-200%', '200%'],
          }}
          transition={{
            duration: 3,
            repeat: Infinity,
            repeatDelay: 4,
            ease: 'linear',
          }}
        />

        {/* Content container */}
        <div className="relative z-10">
          {/* Badge */}
          {badge !== undefined && badge > 0 && (
            <motion.div
              initial={{ scale: 0, rotate: -180 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{
                type: 'spring',
                stiffness: 200,
                damping: 15,
                delay: 0.2,
              }}
              className="absolute -top-2 -right-2 bg-white text-red-500 text-xs font-bold px-2.5 py-1 rounded-full shadow-lg flex items-center gap-1"
            >
              <span className="animate-pulse">●</span>
              {badge}
            </motion.div>
          )}

          {/* Icon with glow animation */}
          <motion.div
            className="bg-white/20 backdrop-blur-sm p-3 md:p-4 rounded-2xl w-fit mb-4"
            animate={{
              boxShadow: isPressed
                ? [`0 0 20px rgba(255, 255, 255, 0.3)`, `0 0 40px rgba(255, 255, 255, 0.5)`, `0 0 20px rgba(255, 255, 255, 0.3)`]
                : '0 0 20px rgba(255, 255, 255, 0.2)',
            }}
            transition={{
              duration: 2,
              repeat: Infinity,
              ease: 'easeInOut',
            }}
          >
            <motion.div
              animate={{
                rotate: [0, 5, -5, 5, 0],
                scale: [1, 1.1, 1],
              }}
              transition={{
                duration: 0.5,
                repeat: Infinity,
                repeatDelay: 3,
              }}
            >
              <Icon className="h-7 w-7 md:h-8 md:w-8 text-white" />
            </motion.div>
          </motion.div>

          {/* Title */}
          <motion.h3
            className="text-lg md:text-xl font-bold text-white mb-1 drop-shadow-lg"
            animate={{
              x: isPressed ? [0, 2, -2, 0] : 0,
            }}
            transition={{
              duration: 0.3,
              ease: 'easeInOut',
            }}
          >
            {title}
          </motion.h3>

          {/* Subtitle */}
          <p className="text-xs md:text-sm text-white/90 font-medium drop-shadow">
            {subtitle}
          </p>

          {/* Badge text below subtitle */}
          {badgeText && badge !== undefined && badge > 0 && (
            <motion.p
              initial={{ opacity: 0, y: 5 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.3 }}
              className="text-xs text-white/80 mt-2 font-semibold"
            >
              {badge} {badgeText}
            </motion.p>
          )}

          {/* Keyboard shortcut */}
          {shortcut && (
            <motion.div
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.4 }}
              className="absolute bottom-3 right-3 bg-white/20 backdrop-blur-sm px-2 py-1 rounded-md text-xs text-white/90 font-mono font-semibold border border-white/30"
            >
              {shortcut}
            </motion.div>
          )}
        </div>

        {/* Decorative elements */}
        <motion.div
          className="absolute -bottom-8 -right-8 w-24 h-24 bg-white/10 rounded-full blur-2xl"
          animate={{
            scale: [1, 1.2, 1],
            opacity: [0.3, 0.5, 0.3],
          }}
          transition={{
            duration: 4,
            repeat: Infinity,
            ease: 'easeInOut',
          }}
        />

        <motion.div
          className="absolute -top-8 -left-8 w-20 h-20 bg-white/10 rounded-full blur-xl"
          animate={{
            scale: [1, 1.3, 1],
            opacity: [0.2, 0.4, 0.2],
          }}
          transition={{
            duration: 3,
            repeat: Infinity,
            ease: 'easeInOut',
            delay: 1,
          }}
        />

        {/* Hover overlay */}
        <motion.div
          className="absolute inset-0 bg-gradient-to-br from-black/0 via-transparent to-black/0 pointer-events-none"
          initial={false}
          animate={{
            opacity: isPressed ? 0.1 : 0,
          }}
          transition={{ duration: 0.2 }}
        />
      </motion.button>

      {/* Focus ring (keyboard navigation) */}
      <style>{`
        .QuickActionCard:focus-visible {
          outline: none;
          box-shadow: 0 0 0 4px rgba(255, 255, 255, 0.5), 0 0 0 6px rgba(16, 185, 129, 0.5);
        }
      `}</style>
    </motion.div>
  );
};

export default QuickActionCard;
