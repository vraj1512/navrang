import React from 'react';
import { motion } from 'framer-motion';
import './ButtonCustom.css';

const Button = React.forwardRef(
  (
    {
      children,
      className,
      variant = 'primary', // 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger'
      size = 'md', // 'sm' | 'md' | 'lg'
      disabled = false,
      loading = false,
      fullWidth = false,
      type = 'button',
      ...props
    },
    ref
  ) => {
    const variantClass = `btn-${variant}`;
    const sizeClass = `btn-${size}`;
    const fullWidthClass = fullWidth ? 'btn-full-width' : '';
    const disabledClass = disabled || loading ? 'btn-disabled' : '';

    return (
      <motion.button
        ref={ref}
        type={type}
        className={`btn ${variantClass} ${sizeClass} ${fullWidthClass} ${disabledClass} ${className || ''}`}
        disabled={disabled || loading}
        whileHover={!disabled && !loading ? { scale: 1.02 } : {}}
        whileTap={!disabled && !loading ? { scale: 0.98 } : {}}
        transition={{ duration: 0.15 }}
        {...props}
      >
        {loading && (
          <svg className="btn-spinner" viewBox="0 0 24 24">
            <circle className="btn-spinner-circle" cx="12" cy="12" r="10" />
          </svg>
        )}
        {children}
      </motion.button>
    );
  }
);
Button.displayName = 'Button';

export default Button;
