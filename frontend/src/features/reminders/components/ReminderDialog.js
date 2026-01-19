import React, { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogFooter,
} from '../../../components/ui/DialogV2';
import Input from '../../../components/ui/InputV2';
import Button from '../../../components/ui/ButtonCustom';
import './ReminderDialog.css';

const ReminderDialog = ({ open, onOpenChange, item, onSave, isLoading }) => {
  const [followUpDate, setFollowUpDate] = useState('');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (item && open) {
      // Set current follow-up date if exists
      setFollowUpDate(item.follow_up_date || '');
      setNotes('');
    }
  }, [item, open]);

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!followUpDate) {
      return;
    }

    try {
      await onSave(item.id, followUpDate, notes);
      setFollowUpDate('');
      setNotes('');
      onOpenChange(false);
    } catch (error) {
      console.error('Reminder save failed:', error);
    }
  };

  const handleClose = () => {
    setFollowUpDate('');
    setNotes('');
    onOpenChange(false);
  };

  if (!item) return null;

  const itemType = item.installment_amount ? 'Installment Plan' : 'Debit';
  const customerName = item.customer_name || 'Unknown Customer';

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent
        title="Set Follow-up Reminder"
        description={`${itemType} for ${customerName}`}
        size="sm"
      >
        <form onSubmit={handleSubmit} className="reminder-form">
          {/* Item Summary */}
          <div className="reminder-summary">
            <div className="reminder-summary-item">
              <span className="summary-label">Customer:</span>
              <span className="summary-value">{customerName}</span>
            </div>
            <div className="reminder-summary-item">
              <span className="summary-label">Type:</span>
              <span className="summary-value">{itemType}</span>
            </div>
            {item.remaining_amount && (
              <div className="reminder-summary-item">
                <span className="summary-label">Remaining:</span>
                <span className="summary-value">₹{item.remaining_amount.toLocaleString('en-IN')}</span>
              </div>
            )}
          </div>

          {/* Follow-up Date */}
          <Input
            label="Follow-up Date"
            type="date"
            value={followUpDate}
            onChange={(e) => setFollowUpDate(e.target.value)}
            min={new Date().toISOString().split('T')[0]}
            helperText="Choose a date to follow up with the customer"
            required
            fullWidth
            autoFocus
          />

          {/* Notes */}
          <div className="input-wrapper" style={{ width: '100%' }}>
            <label className="input-label">Notes (Optional)</label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Add notes about this reminder..."
              className="reminder-notes-textarea"
              rows={3}
            />
          </div>

          {/* Footer Actions */}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={handleClose}
              disabled={isLoading}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={isLoading}
              disabled={isLoading || !followUpDate}
            >
              Set Reminder
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default ReminderDialog;
