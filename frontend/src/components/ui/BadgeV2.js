import React from 'react';
import './BadgeV2.css';

const Badge = ({
  children,
  variant = 'default', // 'default' | 'success' | 'warning' | 'error' | 'info'
  size = 'md', // 'sm' | 'md' | 'lg'
  className,
  ...props
}) => {
  const variantClass = `badge-${variant}`;
  const sizeClass = `badge-${size}`;

  return (
    <span className={`badge ${variantClass} ${sizeClass} ${className || ''}`} {...props}>
      {children}
    </span>
  );
};

export default Badge;
