import React, { useMemo } from 'react';
import { Calendar, dateFnsLocalizer } from 'react-big-calendar';
import { format, parse, startOfWeek, getDay } from 'date-fns';
import enUS from 'date-fns/locale/en-US';
import 'react-big-calendar/lib/css/react-big-calendar.css';
import { Card } from '../ui/card';

// Setup the localizer for react-big-calendar using date-fns
const locales = {
  'en-US': enUS
};

const localizer = dateFnsLocalizer({
  format,
  parse,
  startOfWeek,
  getDay,
  locales
});

/**
 * Installment Calendar Component - Visual Schedule Display
 *
 * Smart UX Features:
 * - Month/Week/Day views for different perspectives
 * - Color-coded events (due dates, follow-ups, overdue)
 * - Click on event to view details
 * - Automatic highlighting of today's payments
 */
const InstallmentCalendar = ({
  installmentPlans = [],
  customerDebits = [],
  onSelectEvent,
  className = ''
}) => {
  // Convert installment plans and debits to calendar events
  const events = useMemo(() => {
    const calendarEvents = [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // Add installment plan events
    installmentPlans.forEach(plan => {
      if (!plan.is_active) return;

      // Next due date event
      if (plan.next_due_date) {
        const dueDate = new Date(plan.next_due_date);
        const isOverdue = dueDate < today;

        calendarEvents.push({
          id: `plan-${plan.id}-due`,
          title: `💰 Payment Due: ₹${plan.installment_amount.toLocaleString('en-IN')}`,
          start: dueDate,
          end: dueDate,
          allDay: true,
          resource: {
            type: 'installment-due',
            plan,
            isOverdue
          },
          className: isOverdue ? 'event-overdue' : 'event-due'
        });
      }

      // Follow-up reminder event
      if (plan.follow_up_date) {
        const followUpDate = new Date(plan.follow_up_date);

        calendarEvents.push({
          id: `plan-${plan.id}-followup`,
          title: `🔔 Reminder: Call customer about payment`,
          start: followUpDate,
          end: followUpDate,
          allDay: true,
          resource: {
            type: 'follow-up',
            plan
          },
          className: 'event-followup'
        });
      }
    });

    // Add customer debit (pending bill) events
    customerDebits.forEach(debit => {
      if (debit.status === 'paid') return;

      const remainingAmount = (debit.debit_amount || 0) - (debit.paid_amount || 0);
      if (remainingAmount <= 0) return;

      // Due date event
      if (debit.due_date) {
        const dueDate = new Date(debit.due_date);
        const isOverdue = dueDate < today;

        calendarEvents.push({
          id: `debit-${debit.id}-due`,
          title: `📋 Bill Due: ₹${remainingAmount.toLocaleString('en-IN')}`,
          start: dueDate,
          end: dueDate,
          allDay: true,
          resource: {
            type: 'debit-due',
            debit,
            isOverdue
          },
          className: isOverdue ? 'event-overdue' : 'event-debit-due'
        });
      }

      // Follow-up event
      if (debit.follow_up_date) {
        const followUpDate = new Date(debit.follow_up_date);

        calendarEvents.push({
          id: `debit-${debit.id}-followup`,
          title: `🔔 Reminder: Call about pending bill`,
          start: followUpDate,
          end: followUpDate,
          allDay: true,
          resource: {
            type: 'debit-follow-up',
            debit
          },
          className: 'event-followup'
        });
      }
    });

    return calendarEvents;
  }, [installmentPlans, customerDebits]);

  // Custom event styling
  const eventStyleGetter = (event) => {
    const resource = event.resource;
    let style = {
      borderRadius: '6px',
      opacity: 0.9,
      border: '2px solid',
      fontSize: '0.875rem',
      padding: '4px 8px',
      fontWeight: '600'
    };

    if (resource?.isOverdue) {
      // Overdue payments - RED
      style.backgroundColor = '#F6E4E4';
      style.borderColor = '#A83232';
      style.color = '#560C0C';
    } else if (resource?.type === 'installment-due' || resource?.type === 'debit-due') {
      // Due payments - AMBER
      style.backgroundColor = '#F5EEDC';
      style.borderColor = '#B58A3A';
      style.color = '#5C4315';
    } else if (resource?.type === 'follow-up' || resource?.type === 'debit-follow-up') {
      // Follow-up reminders - BLUE
      style.backgroundColor = '#F1E4E6';
      style.borderColor = '#7A1F2E';
      style.color = '#1e40af';
    }

    return { style };
  };

  // Handle event selection
  const handleSelectEvent = (event) => {
    if (onSelectEvent) {
      onSelectEvent(event.resource);
    }
  };

  return (
    <Card className={`p-6 bg-white border-2 border-[hsl(var(--success)/0.3)] ${className}`}>
      <div className="mb-4">
        <h3 className="text-2xl font-bold text-stone-900 dark:text-stone-100 mb-2">Payment Schedule</h3>
        <div className="flex flex-wrap gap-4 text-sm">
          <div className="flex items-center gap-2">
            <div className="w-4 h-4 rounded bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] border-2 border-[#D9C9A8] dark:border-[#4A3D2A]"></div>
            <span className="text-stone-700 dark:text-stone-300">Due Payments</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-4 h-4 rounded bg-red-200 border-2 border-[hsl(var(--destructive)/0.3)]"></div>
            <span className="text-stone-700 dark:text-stone-300">Overdue</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-4 h-4 rounded bg-blue-200 border-2 border-border"></div>
            <span className="text-stone-700 dark:text-stone-300">Follow-up Reminders</span>
          </div>
        </div>
      </div>

      <div className="calendar-container" style={{ height: '600px' }}>
        <Calendar
          localizer={localizer}
          events={events}
          startAccessor="start"
          endAccessor="end"
          style={{ height: '100%' }}
          views={['month', 'week', 'day', 'agenda']}
          defaultView="month"
          eventPropGetter={eventStyleGetter}
          onSelectEvent={handleSelectEvent}
          popup
          tooltipAccessor={(event) => event.title}
        />
      </div>

      {/* Empty state */}
      {events.length === 0 && (
        <div className="text-center py-12">
          <p className="text-stone-500 dark:text-stone-400 text-lg">No upcoming payments or reminders scheduled</p>
          <p className="text-stone-500 dark:text-stone-400 text-sm mt-2">Create installment plans or pending bills to see them here</p>
        </div>
      )}
    </Card>
  );
};

export default InstallmentCalendar;
