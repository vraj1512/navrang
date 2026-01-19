import React from 'react';
import { motion } from 'framer-motion';
import './CardV2.css';

const Card = React.forwardRef(
  (
    {
      children,
      className,
      elevation = 1,
      hover = false,
      onClick,
      interactive = false,
      ...props
    },
    ref
  ) => {
    const isInteractive = interactive || !!onClick;

    const elevationClass = `card-elevation-${elevation}`;
    const hoverClass = hover ? 'card-hover' : '';
    const interactiveClass = isInteractive ? 'card-interactive' : '';

    const CardComponent = isInteractive ? motion.div : 'div';

    const motionProps = isInteractive
      ? {
          whileHover: { scale: 1.02 },
          whileTap: { scale: 0.98 },
          transition: { duration: 0.2 },
        }
      : {};

    return (
      <CardComponent
        ref={ref}
        className={`card ${elevationClass} ${hoverClass} ${interactiveClass} ${className || ''}`}
        onClick={onClick}
        {...motionProps}
        {...props}
      >
        {children}
      </CardComponent>
    );
  }
);
Card.displayName = 'Card';

const CardHeader = React.forwardRef(({ className, ...props }, ref) => (
  <div ref={ref} className={`card-header ${className || ''}`} {...props} />
));
CardHeader.displayName = 'CardHeader';

const CardTitle = React.forwardRef(({ className, ...props }, ref) => (
  <h3 ref={ref} className={`card-title ${className || ''}`} {...props} />
));
CardTitle.displayName = 'CardTitle';

const CardDescription = React.forwardRef(({ className, ...props }, ref) => (
  <p ref={ref} className={`card-description ${className || ''}`} {...props} />
));
CardDescription.displayName = 'CardDescription';

const CardContent = React.forwardRef(({ className, ...props }, ref) => (
  <div ref={ref} className={`card-content ${className || ''}`} {...props} />
));
CardContent.displayName = 'CardContent';

const CardFooter = React.forwardRef(({ className, ...props }, ref) => (
  <div ref={ref} className={`card-footer ${className || ''}`} {...props} />
));
CardFooter.displayName = 'CardFooter';

export { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter };
