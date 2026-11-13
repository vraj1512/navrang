/**
 * Reminder Modal Content
 * Used with ModalContext for setting follow-up reminders
 */

import React from 'react';
import { Calendar, Bell } from 'lucide-react';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';

const ReminderContent = ({ item, itemType, reminderDate, onDateChange, onSubmit, onCancel }) => {
  const handleSubmit = (e) => {
    e.preventDefault();
    e.stopPropagation();
    onSubmit();
  };

  const itemName = itemType === 'debit'
    ? (item.description || 'Pending Bill')
    : `Installment Plan (₹${item.installment_amount?.toLocaleString('en-IN')} / ${item.frequency})`;

  return (
    <div>
      {/* Item Info Card */}
      <div className="mb-5 p-4 bg-[#E9D9B4]/40 dark:bg-amber-900/20 rounded-lg border border-[#D9C9A8] dark:border-amber-700">
        <div className="flex items-center gap-2 mb-2">
          <Bell className="w-5 h-5 text-[#7A591D] dark:text-[#C89B4B]" />
          <p className="text-sm font-medium text-stone-900 dark:text-stone-100">
            {itemName}
          </p>
        </div>
        {item.next_due_date && (
          <p className="text-xs text-stone-600 dark:text-stone-400">
            Next Due: {new Date(item.next_due_date).toLocaleDateString('en-IN')}
          </p>
        )}
        {item.due_date && (
          <p className="text-xs text-stone-600 dark:text-stone-400">
            Due: {new Date(item.due_date).toLocaleDateString('en-IN')}
          </p>
        )}
      </div>

      {/* Reminder Form */}
      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Follow-up Date */}
        <div>
          <Label htmlFor="reminderDate" className="text-stone-700 dark:text-stone-300 font-semibold">
            Follow-up Date *
          </Label>
          <div className="relative mt-2">
            <Calendar className="absolute left-3 top-1/2 transform -translate-y-1/2 text-stone-500 dark:text-stone-400 h-5 w-5" />
            <Input
              id="reminderDate"
              type="date"
              value={reminderDate}
              onChange={(e) => onDateChange(e.target.value)}
              className="pl-10 h-12 border-2 dark:bg-stone-700 dark:border-stone-600 dark:text-white dark:placeholder-stone-400"
              required
              autoFocus
            />
          </div>
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
            You'll receive a notification on this date to follow up on the payment
          </p>
        </div>

        {/* Action Buttons */}
        <div className="flex gap-3 pt-4">
          <Button
            type="submit"
            className="flex-1 bg-primary text-white h-12 font-semibold"
          >
            🔔 Set Reminder
          </Button>
          <Button
            type="button"
            onClick={onCancel}
            className="bg-stone-300 dark:bg-stone-600 hover:bg-stone-400 dark:hover:bg-stone-500 text-stone-800 dark:text-stone-100 h-12 px-6"
          >
            Cancel
          </Button>
        </div>
      </form>
    </div>
  );
};

export default ReminderContent;
