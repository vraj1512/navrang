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
    console.log('🔔 Reminder form submitted');
    onSubmit();
  };

  const itemName = itemType === 'debit'
    ? (item.description || 'Pending Bill')
    : `Installment Plan (₹${item.installment_amount?.toLocaleString('en-IN')} / ${item.frequency})`;

  return (
    <div>
      {/* Item Info Card */}
      <div className="mb-5 p-4 bg-amber-50 dark:bg-amber-900/20 rounded-lg border border-amber-200 dark:border-amber-700">
        <div className="flex items-center gap-2 mb-2">
          <Bell className="w-5 h-5 text-amber-600" />
          <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
            {itemName}
          </p>
        </div>
        {item.next_due_date && (
          <p className="text-xs text-gray-600 dark:text-gray-400">
            Next Due: {new Date(item.next_due_date).toLocaleDateString('en-IN')}
          </p>
        )}
        {item.due_date && (
          <p className="text-xs text-gray-600 dark:text-gray-400">
            Due: {new Date(item.due_date).toLocaleDateString('en-IN')}
          </p>
        )}
      </div>

      {/* Reminder Form */}
      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Follow-up Date */}
        <div>
          <Label htmlFor="reminderDate" className="text-gray-700 dark:text-gray-300 font-semibold">
            Follow-up Date *
          </Label>
          <div className="relative mt-2">
            <Calendar className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-5 w-5" />
            <Input
              id="reminderDate"
              type="date"
              value={reminderDate}
              onChange={(e) => onDateChange(e.target.value)}
              className="pl-10 h-12 border-2 dark:bg-gray-700 dark:border-gray-600 dark:text-white dark:placeholder-gray-400"
              required
              autoFocus
            />
          </div>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
            You'll receive a notification on this date to follow up on the payment
          </p>
        </div>

        {/* Action Buttons */}
        <div className="flex gap-3 pt-4">
          <Button
            type="submit"
            className="flex-1 bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 text-white h-12 font-semibold"
          >
            🔔 Set Reminder
          </Button>
          <Button
            type="button"
            onClick={onCancel}
            className="bg-gray-300 dark:bg-gray-600 hover:bg-gray-400 dark:hover:bg-gray-500 text-gray-800 dark:text-gray-100 h-12 px-6"
          >
            Cancel
          </Button>
        </div>
      </form>
    </div>
  );
};

export default ReminderContent;
