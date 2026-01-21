import React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import './DialogV2.css';

const Dialog = DialogPrimitive.Root;
const DialogTrigger = DialogPrimitive.Trigger;
const DialogPortal = DialogPrimitive.Portal;

const DialogOverlay = React.forwardRef(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={`dialog-overlay ${className || ''}`}
    {...props}
  />
));
DialogOverlay.displayName = 'DialogOverlay';

// Helper to separate footer from other children
const separateFooter = (children) => {
  let footer = null;
  const otherChildren = [];

  React.Children.forEach(children, (child) => {
    if (React.isValidElement(child) && child.type?.displayName === 'DialogFooter') {
      footer = child;
    } else {
      otherChildren.push(child);
    }
  });

  return { footer, otherChildren };
};

const DialogContent = React.forwardRef(
  ({ className, children, title, description, size = 'md', showClose = true, ...props }, ref) => {
    const sizeClasses = {
      sm: 'dialog-content-sm',
      md: 'dialog-content-md',
      lg: 'dialog-content-lg',
      xl: 'dialog-content-xl',
      full: 'dialog-content-full'
    };

    // Separate footer from other children
    const { footer, otherChildren } = separateFooter(children);

    return (
      <DialogPortal>
        <AnimatePresence>
          <DialogOverlay asChild>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
            />
          </DialogOverlay>
          <DialogPrimitive.Content
            ref={ref}
            className={`dialog-content ${sizeClasses[size]} ${className || ''}`}
            asChild
            {...props}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.98 }}
              transition={{ duration: 0.15 }}
            >
              {/* Header - Fixed at top */}
              {(title || showClose) && (
                <div className="dialog-header">
                  <div className="dialog-header-content">
                    {title && (
                      <DialogPrimitive.Title className="dialog-title">
                        {title}
                      </DialogPrimitive.Title>
                    )}
                    {description && (
                      <DialogPrimitive.Description className="dialog-description">
                        {description}
                      </DialogPrimitive.Description>
                    )}
                  </div>
                  {showClose && (
                    <DialogPrimitive.Close className="dialog-close">
                      <X className="w-5 h-5" />
                      <span className="sr-only">Close</span>
                    </DialogPrimitive.Close>
                  )}
                </div>
              )}

              {/* Body - Scrollable, contains everything except footer */}
              <div className="dialog-body">
                {otherChildren}
              </div>

              {/* Footer - Fixed at bottom, OUTSIDE the scrollable body */}
              {footer}
            </motion.div>
          </DialogPrimitive.Content>
        </AnimatePresence>
      </DialogPortal>
    );
  }
);
DialogContent.displayName = 'DialogContent';

const DialogHeader = ({ className, ...props }) => (
  <div className={`dialog-section-header ${className || ''}`} {...props} />
);
DialogHeader.displayName = 'DialogHeader';

const DialogFooter = ({ className, children, ...props }) => (
  <div className={`dialog-footer ${className || ''}`} {...props}>
    {children}
  </div>
);
DialogFooter.displayName = 'DialogFooter';

const DialogTitle = DialogPrimitive.Title;
const DialogDescription = DialogPrimitive.Description;
const DialogClose = DialogPrimitive.Close;

export {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
  DialogClose,
};
