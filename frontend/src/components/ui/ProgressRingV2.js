import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { DURATION, EASE_IN_OUT } from '../../lib/motion';
import './ProgressRingV2.css';

const ProgressRing = ({
  progress, // 0-100
  size = 120,
  strokeWidth = 8,
  status = 'default', // 'default' | 'success' | 'warning' | 'error'
  showPercentage = true,
  label,
  className,
}) => {
  const normalizedProgress = Math.min(100, Math.max(0, progress));
  const radius = (size - strokeWidth) / 2;
  const circumference = radius * 2 * Math.PI;
  const strokeDashoffset = circumference - (normalizedProgress / 100) * circumference;

  const statusColors = {
    default: '#6200EE',
    success: '#4CAF50',
    warning: '#FF9800',
    error: '#B00020',
  };

  const color = statusColors[status] || statusColors.default;
  const prefersReducedMotion = useReducedMotion();

  return (
    <div className={`progress-ring ${className || ''}`} style={{ width: size, height: size }}>
      <svg width={size} height={size} className="progress-ring-svg">
        {/* Background circle */}
        <circle
          className="progress-ring-background"
          stroke="#e5e7eb"
          fill="transparent"
          strokeWidth={strokeWidth}
          r={radius}
          cx={size / 2}
          cy={size / 2}
        />
        {/* Progress circle */}
        <motion.circle
          className="progress-ring-progress"
          stroke={color}
          fill="transparent"
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          strokeLinecap="round"
          r={radius}
          cx={size / 2}
          cy={size / 2}
          initial={{ strokeDashoffset: circumference }}
          animate={{ strokeDashoffset }}
          transition={{ duration: prefersReducedMotion ? 0 : DURATION.slow, ease: EASE_IN_OUT }}
        />
      </svg>
      {/* Center content */}
      <div className="progress-ring-content">
        {showPercentage && (
          <div className="progress-ring-percentage" style={{ color }}>
            {Math.round(normalizedProgress)}%
          </div>
        )}
        {label && <div className="progress-ring-label">{label}</div>}
      </div>
    </div>
  );
};

export default ProgressRing;
