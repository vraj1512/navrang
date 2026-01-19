import React from 'react';
import './SelectV2.css';

const Select = React.forwardRef(
  (
    {
      label,
      error,
      helperText,
      options = [],
      className,
      fullWidth = false,
      required = false,
      placeholder,
      ...props
    },
    ref
  ) => {
    const fullWidthClass = fullWidth ? 'select-full-width' : '';
    const errorClass = error ? 'select-error' : '';

    return (
      <div className={`select-wrapper ${fullWidthClass} ${className || ''}`}>
        {label && (
          <label className="select-label">
            {label}
            {required && <span className="select-required">*</span>}
          </label>
        )}
        <select
          ref={ref}
          className={`select ${errorClass}`}
          {...props}
        >
          {placeholder && <option value="">{placeholder}</option>}
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        {error && <span className="select-error-text">{error}</span>}
        {helperText && !error && <span className="select-helper-text">{helperText}</span>}
      </div>
    );
  }
);
Select.displayName = 'Select';

export default Select;
