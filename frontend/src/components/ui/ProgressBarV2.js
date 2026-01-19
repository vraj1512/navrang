import React from 'react';
import { motion } from 'framer-motion';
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
          style={{ backgroundColor: color }}
          initial={{ width: 0 }}
          animate={{ width: `${normalizedProgress}%` }}
          transition={{ duration: 0.8, ease: 'easeOut' }}
        />
      </div>
    </div>
  );
};

export default ProgressBar;
