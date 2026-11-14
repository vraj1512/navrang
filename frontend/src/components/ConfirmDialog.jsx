import React from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from './ui/alert-dialog';

/**
 * Accessible confirmation dialog component (WCAG 2.1 AA compliant)
 * Replaces window.confirm() with proper ARIA labels and keyboard navigation
 *
 * @example
 * const [isOpen, setIsOpen] = useState(false);
 * <ConfirmDialog
 *   open={isOpen}
 *   onOpenChange={setIsOpen}
 *   title="Delete User"
 *   description="Are you sure you want to delete this user? This action cannot be undone."
 *   onConfirm={handleDelete}
 *   confirmText="Delete"
 *   confirmVariant="destructive"
 * />
 */
const ConfirmDialog = ({
  open,
  onOpenChange,
  title,
  description,
  onConfirm,
  onCancel,
  confirmText = "Confirm",
  cancelText = "Cancel",
  confirmVariant = "default",
}) => {
  const handleConfirm = () => {
    onConfirm();
    onOpenChange(false);
  };

  const handleCancel = () => {
    if (onCancel) onCancel();
    onOpenChange(false);
  };

  const confirmButtonClass = {
    default: "bg-[#5C0E1B] hover:bg-[#7A1F2E] text-[#F7EFDD] dark:bg-[#7A1F2E] dark:hover:bg-[#8E2A3A]",
    destructive: "bg-destructive hover:bg-destructive/90 text-destructive-foreground",
    warning: "bg-[#7A591D] hover:bg-[#8A6828] text-[#F7EFDD] dark:bg-[#C89B4B] dark:hover:bg-[#D4AC60] dark:text-[#241C18]",
  }[confirmVariant] || "bg-[#5C0E1B] hover:bg-[#7A1F2E] text-[#F7EFDD] dark:bg-[#7A1F2E] dark:hover:bg-[#8E2A3A]";

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent
        role="alertdialog"
        aria-labelledby="confirm-dialog-title"
        aria-describedby="confirm-dialog-description"
      >
        <AlertDialogHeader>
          <AlertDialogTitle id="confirm-dialog-title" className="font-display text-foreground">
            {title || 'Are you sure?'}
          </AlertDialogTitle>
          <AlertDialogDescription id="confirm-dialog-description" className="text-muted-foreground whitespace-pre-line">
            {description || 'Please confirm this action.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={handleCancel} className="border-border hover:bg-muted">
            {cancelText}
          </AlertDialogCancel>
          <AlertDialogAction onClick={handleConfirm} className={confirmButtonClass}>
            {confirmText}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

export default ConfirmDialog;
