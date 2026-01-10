/**
 * Notification Scheduler for Installment & Pending Bill Reminders
 *
 * Features:
 * - IST timezone handling
 * - Notification window: 11am - 8pm IST
 * - Due date reminders
 * - Follow-up date reminders
 * - OneSignal integration
 */

/**
 * Get current time in IST
 */
export const getISTTime = () => {
  const now = new Date();
  // Convert to IST (UTC+5:30)
  const istOffset = 5.5 * 60 * 60 * 1000; // 5 hours 30 minutes in milliseconds
  const istTime = new Date(now.getTime() + istOffset);
  return istTime;
};

/**
 * Check if current time is within notification window (11am - 8pm IST)
 */
export const isWithinNotificationWindow = () => {
  const istTime = getISTTime();
  const hour = istTime.getUTCHours(); // Use UTC hours because we already converted to IST

  console.log(`⏰ Current IST hour: ${hour}:${istTime.getUTCMinutes()}`);

  // Between 11am (11) and 8pm (20)
  return hour >= 11 && hour < 20;
};

/**
 * Format IST time for display
 */
export const formatISTTime = (date) => {
  const istDate = new Date(date);
  return istDate.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short'
  });
};

/**
 * Check if date is today
 */
export const isToday = (dateString) => {
  if (!dateString) return false;

  const today = new Date();
  const checkDate = new Date(dateString);

  return (
    checkDate.getDate() === today.getDate() &&
    checkDate.getMonth() === today.getMonth() &&
    checkDate.getFullYear() === today.getFullYear()
  );
};

/**
 * Check if date is upcoming (within next 3 days)
 */
export const isUpcoming = (dateString) => {
  if (!dateString) return false;

  const today = new Date();
  const checkDate = new Date(dateString);
  const diffTime = checkDate - today;
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

  return diffDays >= 0 && diffDays <= 3;
};

/**
 * Check if date is overdue
 */
export const isOverdue = (dateString) => {
  if (!dateString) return false;

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const checkDate = new Date(dateString);
  checkDate.setHours(0, 0, 0, 0);

  return checkDate < today;
};

/**
 * Send OneSignal notification
 */
export const sendNotification = async (title, message, data = {}) => {
  try {
    console.log('📤 Sending notification:', { title, message, data });

    // Check if browser supports notifications
    if (!('Notification' in window)) {
      console.warn('⚠️ Browser does not support notifications');
      return { success: false, error: 'Notifications not supported' };
    }

    // Request permission if needed
    if (Notification.permission === 'default') {
      await Notification.requestPermission();
    }

    // Send browser notification
    if (Notification.permission === 'granted') {
      new Notification(title, {
        body: message,
        icon: '/navrang-logo.png',
        badge: '/navrang-logo.png',
        tag: data.tag || 'payment-reminder',
        requireInteraction: false,
        vibrate: [200, 100, 200],
        ...data
      });

      // Also try OneSignal if available
      if (typeof window.OneSignal !== 'undefined') {
        try {
          // OneSignal local notification (works on mobile)
          window.OneSignal.push(() => {
            window.OneSignal.showNativePrompt();
          });
        } catch (err) {
          console.log('OneSignal not ready, using browser notification only');
        }
      }

      return { success: true };
    } else {
      console.warn('⚠️ Notification permission denied');
      return { success: false, error: 'Permission denied' };
    }
  } catch (error) {
    console.error('❌ Notification error:', error);
    return { success: false, error: error.message };
  }
};

/**
 * Check and send due date reminders for installments
 */
export const checkInstallmentReminders = async (installmentPlans, customers) => {
  if (!isWithinNotificationWindow()) {
    console.log('⏰ Outside notification window (11am-8pm IST), skipping reminders');
    return [];
  }

  const reminders = [];

  for (const plan of installmentPlans) {
    // Skip inactive plans
    if (!plan.is_active) continue;

    // Skip fully paid plans
    if (plan.remaining_amount <= 0) continue;

    // Get the customer
    const customer = customers.find(c => c.id === plan.customer_id);
    if (!customer) continue;

    // Check follow-up date first (higher priority)
    if (plan.follow_up_date && isToday(plan.follow_up_date)) {
      const message = `Follow-up: ${customer.name} - Installment payment of ₹${plan.installment_amount?.toLocaleString('en-IN')} was postponed. Please call to collect!`;

      await sendNotification(
        '🔔 Follow-up Reminder',
        message,
        {
          tag: `followup-installment-${plan.id}`,
          customerId: customer.id,
          planId: plan.id
        }
      );

      reminders.push({
        type: 'followup',
        customerName: customer.name,
        amount: plan.installment_amount,
        date: plan.follow_up_date,
        contact: customer.contact
      });
    }
    // Then check regular due date
    else if (isToday(plan.next_due_date) || isOverdue(plan.next_due_date)) {
      const message = `${customer.name} - Installment of ₹${plan.installment_amount?.toLocaleString('en-IN')} is ${isOverdue(plan.next_due_date) ? 'OVERDUE' : 'due today'}. Please call to collect payment.`;

      await sendNotification(
        isOverdue(plan.next_due_date) ? '🚨 Overdue Payment' : '💰 Payment Due Today',
        message,
        {
          tag: `installment-${plan.id}`,
          customerId: customer.id,
          planId: plan.id
        }
      );

      reminders.push({
        type: isOverdue(plan.next_due_date) ? 'overdue' : 'due',
        customerName: customer.name,
        amount: plan.installment_amount,
        date: plan.next_due_date,
        contact: customer.contact
      });
    }
    // Upcoming reminder (1 day before)
    else if (isUpcoming(plan.next_due_date)) {
      const checkDate = new Date(plan.next_due_date);
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);

      if (checkDate.toDateString() === tomorrow.toDateString()) {
        const message = `${customer.name} - Installment of ₹${plan.installment_amount?.toLocaleString('en-IN')} is due tomorrow. You may want to send a reminder.`;

        await sendNotification(
          '📅 Payment Due Tomorrow',
          message,
          {
            tag: `upcoming-installment-${plan.id}`,
            customerId: customer.id,
            planId: plan.id
          }
        );

        reminders.push({
          type: 'upcoming',
          customerName: customer.name,
          amount: plan.installment_amount,
          date: plan.next_due_date,
          contact: customer.contact
        });
      }
    }
  }

  return reminders;
};

/**
 * Check and send due date reminders for pending bills
 */
export const checkPendingBillReminders = async (debits, customers) => {
  if (!isWithinNotificationWindow()) {
    console.log('⏰ Outside notification window (11am-8pm IST), skipping reminders');
    return [];
  }

  const reminders = [];

  for (const debit of debits) {
    // Skip fully paid debits
    const remaining = (debit.debit_amount || 0) - (debit.paid_amount || 0);
    if (remaining <= 0) continue;

    // Get the customer
    const customer = customers.find(c => c.id === debit.customer_id);
    if (!customer) continue;

    // Check follow-up date first (higher priority)
    if (debit.follow_up_date && isToday(debit.follow_up_date)) {
      const message = `Follow-up: ${customer.name} - Pending bill of ₹${remaining.toLocaleString('en-IN')} was postponed. Please call to collect!`;

      await sendNotification(
        '🔔 Follow-up Reminder',
        message,
        {
          tag: `followup-debit-${debit.id}`,
          customerId: customer.id,
          debitId: debit.id
        }
      );

      reminders.push({
        type: 'followup',
        customerName: customer.name,
        amount: remaining,
        date: debit.follow_up_date,
        contact: customer.contact,
        description: debit.description
      });
    }
    // Then check regular due date
    else if (debit.due_date && (isToday(debit.due_date) || isOverdue(debit.due_date))) {
      const message = `${customer.name} - Pending bill of ₹${remaining.toLocaleString('en-IN')} is ${isOverdue(debit.due_date) ? 'OVERDUE' : 'due today'}. ${debit.description || 'Payment pending'}.`;

      await sendNotification(
        isOverdue(debit.due_date) ? '🚨 Overdue Bill' : '💰 Bill Due Today',
        message,
        {
          tag: `debit-${debit.id}`,
          customerId: customer.id,
          debitId: debit.id
        }
      );

      reminders.push({
        type: isOverdue(debit.due_date) ? 'overdue' : 'due',
        customerName: customer.name,
        amount: remaining,
        date: debit.due_date,
        contact: customer.contact,
        description: debit.description
      });
    }
    // Upcoming reminder (1 day before)
    else if (debit.due_date && isUpcoming(debit.due_date)) {
      const checkDate = new Date(debit.due_date);
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);

      if (checkDate.toDateString() === tomorrow.toDateString()) {
        const message = `${customer.name} - Pending bill of ₹${remaining.toLocaleString('en-IN')} is due tomorrow. ${debit.description || ''}`;

        await sendNotification(
          '📅 Bill Due Tomorrow',
          message,
          {
            tag: `upcoming-debit-${debit.id}`,
            customerId: customer.id,
            debitId: debit.id
          }
        );

        reminders.push({
          type: 'upcoming',
          customerName: customer.name,
          amount: remaining,
          date: debit.due_date,
          contact: customer.contact,
          description: debit.description
        });
      }
    }
  }

  return reminders;
};

/**
 * Main reminder check - call this periodically
 */
export const checkAllReminders = async (installmentPlans, pendingBills, customers) => {
  console.log('🔔 Checking reminders at', formatISTTime(new Date()));

  const installmentReminders = await checkInstallmentReminders(installmentPlans, customers);
  const pendingBillReminders = await checkPendingBillReminders(pendingBills, customers);

  const allReminders = [...installmentReminders, ...pendingBillReminders];

  if (allReminders.length > 0) {
    console.log(`✅ Sent ${allReminders.length} reminders:`, allReminders);
  } else {
    console.log('✅ No reminders due at this time');
  }

  return allReminders;
};

/**
 * Schedule reminder checks every hour during business hours
 */
export const startReminderScheduler = (installmentPlans, pendingBills, customers) => {
  console.log('🚀 Starting reminder scheduler (checks every hour during 11am-8pm IST)');

  // Check immediately
  checkAllReminders(installmentPlans, pendingBills, customers);

  // Then check every hour
  const intervalId = setInterval(() => {
    checkAllReminders(installmentPlans, pendingBills, customers);
  }, 60 * 60 * 1000); // Every hour

  return intervalId;
};

/**
 * Stop reminder scheduler
 */
export const stopReminderScheduler = (intervalId) => {
  if (intervalId) {
    clearInterval(intervalId);
    console.log('⏹️ Stopped reminder scheduler');
  }
};
