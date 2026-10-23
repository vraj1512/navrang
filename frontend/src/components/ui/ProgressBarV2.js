import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { DURATION, EASE_OUT } from '../../lib/motion';
import './ProgressBarV2.css';

const ProgressBar = ({
  progress, // 0-100
  status = 'default', // 'default' | 'success' | 'warning' | 'error'
  showPercentage = true,
  height = 8,
  label,
  className,
}) => {
  const normalizedProgress = Math.min(100, Math.max(0, progress));

  const statusColors = {
    default: '#6200EE',
    success: '#4CAF50',
    warning: '#FF9800',
    error: '#B00020',
  };

  const color = statusColors[status] || statusColors.default;
  const prefersReducedMotion = useReducedMotion();

  return (
    <div className={`progress-bar-container ${className || ''}`}>
      {label && (
        <div className="progress-bar-header">
          <span className="progress-bar-label">{label}</span>
          {showPercentage && (
            <span className="progress-bar-percentage" style={{ color }}>
              {Math.round(normalizedProgress)}%
            </span>
          )}
        </div>
      )}
      <div className="progress-bar-track" style={{ height: `${height}px` }}>
        <motion.div
          className="progress-bar-fill"
          style={{ backgroundColor: color, transformOrigin: 'left center' }}
          initial={{ scaleX: 0 }}
          animate={{ scaleX: normalizedProgress / 100 }}
          transition={{ duration: prefersReducedMotion ? 0 : DURATION.slow, ease: EASE_OUT }}
        />
      </div>
    </div>
  );
};

export default ProgressBar;
