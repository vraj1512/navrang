import React from 'react';
import './InputV2.css';

const Input = React.forwardRef(
  (
    {
      label,
      error,
      helperText,
      className,
      fullWidth = false,
      required = false,
      ...props
    },
    ref
  ) => {
    const fullWidthClass = fullWidth ? 'input-full-width' : '';
    const errorClass = error ? 'input-error' : '';

    return (
      <div className={`input-wrapper ${fullWidthClass} ${className || ''}`}>
        {label && (
          <label className="input-label">
            {label}
            {required && <span className="input-required">*</span>}
          </label>
        )}
        <input
          ref={ref}
          className={`input ${errorClass}`}
          {...props}
        />
        {error && <span className="input-error-text">{error}</span>}
        {helperText && !error && <span className="input-helper-text">{helperText}</span>}
      </div>
    );
  }
);
Input.displayName = 'Input';

export default Input;
