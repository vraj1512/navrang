# Modal System Migration Guide

## Overview

The new ModalContext system eliminates all event propagation issues by managing modals centrally. **No more instant close bugs!**

## ✅ Already Done

1. ✅ Created `/frontend/src/contexts/ModalContext.js` - Centralized modal manager
2. ✅ Wrapped app with `<ModalProvider>` in `App.js`
3. ✅ Created modal content components in `/frontend/src/components/customer-installments/modal-contents/`:
   - `DebitPaymentContent.js`
   - `InstallmentPaymentContent.js`
   - `ReminderContent.js`
   - `VoucherContent.js`

## 📋 Migration Steps for CustomerInstallments.js

### Step 1: Import the hook (DONE)

```javascript
import { useModal } from '../contexts/ModalContext';
```

### Step 2: Use the hook (DONE)

```javascript
const { openModal, closeModal } = useModal();
```

### Step 3: Replace old modal patterns

#### OLD WAY (Event propagation issues):
```javascript
const handleRecordPayment = (plan) => {
  setTimeout(() => {
    setPlanPaymentContext({
      plan,
      form: { ... }
    });
  }, 300); // Still had race conditions!
};

// Render old modal
<InstallmentPaymentModal
  isOpen={!!planPaymentContext}
  plan={planPaymentContext?.plan}
  paymentForm={planPaymentContext?.form}
  onClose={() => setPlanPaymentContext(null)}
/>
```

#### NEW WAY (No propagation issues):
```javascript
const handleRecordPayment = (plan) => {
  // No setTimeout needed!
  const [paymentForm, setPaymentForm] = useState({
    plan_id: plan.id,
    amount: plan.installment_amount?.toString() || '',
    payment_date: new Date().toISOString().split('T')[0],
    payment_type: 'regular',
    payment_method: 'cash',
    notes: ''
  });

  const modalId = openModal(
    <InstallmentPaymentContent
      plan={plan}
      paymentForm={paymentForm}
      onFormChange={(field, value) => {
        setPaymentForm(prev => ({ ...prev, [field]: value }));
      }}
      onSubmit={() => {
        // Handle payment submission
        handleSubmitPayment(paymentForm);
        closeModal(modalId);
      }}
      onCancel={() => closeModal(modalId)}
    />,
    {
      title: '💰 Record Installment Payment',
      size: 'md',
      closeOnBackdrop: false // Prevent accidental closes
    }
  );
};

// NO MODAL COMPONENT IN RENDER - ModalContext handles it!
```

### Step 4: Update specific handlers

#### Debit Payment Modal

```javascript
const handleDebitPayment = (debit) => {
  const [paymentForm, setPaymentForm] = useState({
    payment_amount: '',
    payment_date: new Date().toISOString().split('T')[0],
    payment_method: 'cash',
    notes: ''
  });

  const modalId = openModal(
    <DebitPaymentContent
      debit={debit}
      paymentForm={paymentForm}
      onFormChange={(field, value) => {
        setPaymentForm(prev => ({ ...prev, [field]: value }));
      }}
      onSubmit={async () => {
        try {
          await recordDebitPayment(debit.id, paymentForm);
          toast.success('Payment recorded successfully!');
          await fetchCustomerDebits(selectedCustomer.id);
          closeModal(modalId);
        } catch (error) {
          toast.error('Failed to record payment');
        }
      }}
      onCancel={() => closeModal(modalId)}
    />,
    {
      title: '💰 Record Debit Payment',
      size: 'md',
      closeOnBackdrop: false
    }
  );
};
```

#### Reminder Modal

```javascript
const handleSetReminder = (type, item) => {
  const [reminderDate, setReminderDate] = useState('');

  const modalId = openModal(
    <ReminderContent
      item={item}
      itemType={type}
      reminderDate={reminderDate}
      onDateChange={setReminderDate}
      onSubmit={async () => {
        try {
          const endpoint = type === 'debit'
            ? `/customer-debits/${item.id}`
            : `/installment-plans/${item.id}`;

          await put(endpoint, { follow_up_date: reminderDate });
          toast.success('Reminder set successfully!');
          closeModal(modalId);

          // Refresh data
          if (type === 'debit') {
            await fetchCustomerDebits(selectedCustomer.id);
          } else {
            await fetchInstallmentPlans(selectedCustomer.id);
          }
        } catch (error) {
          toast.error('Failed to set reminder');
        }
      }}
      onCancel={() => closeModal(modalId)}
    />,
    {
      title: '🔔 Set Follow-up Reminder',
      size: 'md',
      closeOnBackdrop: true
    }
  );
};
```

#### Voucher Modal

```javascript
const handleShowVoucher = (voucherUrl, paymentData) => {
  const modalId = openModal(
    <VoucherContent
      voucherUrl={voucherUrl}
      onDownload={() => {
        // Download voucher
        const link = document.createElement('a');
        link.href = voucherUrl;
        link.download = `payment-voucher-${Date.now()}.png`;
        link.click();
        toast.success('Voucher downloaded!');
      }}
      onShare={() => {
        // Share via WhatsApp
        shareToWhatsAppWithImage(voucherUrl, paymentData);
        toast.success('Opening WhatsApp...');
      }}
      onClose={() => closeModal(modalId)}
    />,
    {
      title: 'Payment Voucher Generated! 🎉',
      size: 'lg',
      closeOnBackdrop: true
    }
  );
};
```

## 🔥 Key Benefits

1. **No more event propagation issues** - Modals rendered at root level
2. **No setTimeout hacks needed** - Built-in 500ms protection
3. **Automatic z-index management** - Stack modals properly
4. **ESC key support** - Close modals with keyboard
5. **Body scroll locking** - Prevents background scrolling
6. **Consistent styling** - All modals look the same
7. **Centralized state** - Easy to debug with `activeModals` count

## 🚀 Quick Migration Checklist

For each modal in CustomerInstallments.js:

- [ ] Find `setState` calls that open modals (e.g., `setPlanPaymentContext`)
- [ ] Replace with `openModal()` call with content component
- [ ] Move form state inside handler function (local to modal)
- [ ] Replace `onClose` with `closeModal(modalId)`
- [ ] Remove old modal component from render
- [ ] Test: Click button → modal opens and stays open!

## 🐛 Debugging

Check console for modal lifecycle logs:
- `🟢 ModalManager: Opening modal` - Modal opened
- `✅ Modal ready for interactions` - Protection window ended
- `🔴 Backdrop clicked - closing modal` - User clicked outside
- `❌ Close button clicked` - User clicked X

If modal still closes instantly:
1. Check if you're calling `closeModal()` immediately after `openModal()`
2. Check if form submission is triggering page reload (add `e.preventDefault()`)
3. Check browser console for JavaScript errors

## 📝 Example: Full Migration of One Handler

### Before (OLD):
```javascript
// State
const [planPaymentContext, setPlanPaymentContext] = useState(null);

// Handler
const onRecordPayment = (plan) => {
  setTimeout(() => {
    setPlanPaymentContext({
      plan,
      form: { ... }
    });
  }, 600);
};

// Render
<InstallmentPaymentModal
  isOpen={!!planPaymentContext}
  plan={planPaymentContext?.plan}
  paymentForm={planPaymentContext?.form}
  onFormChange={(field, value) => setPlanPaymentContext(prev => ({...prev, form: {...prev.form, [field]: value}}))}
  onSubmit={handleRecordPayment}
  onClose={() => setPlanPaymentContext(null)}
/>
```

### After (NEW):
```javascript
// NO STATE NEEDED!

// Handler
const onRecordPayment = (plan) => {
  let paymentForm = {
    plan_id: plan.id,
    amount: plan.installment_amount?.toString() || '',
    payment_date: new Date().toISOString().split('T')[0],
    payment_type: 'regular',
    payment_method: 'cash',
    notes: ''
  };

  const modalId = openModal(
    <InstallmentPaymentContent
      plan={plan}
      paymentForm={paymentForm}
      onFormChange={(field, value) => {
        paymentForm = { ...paymentForm, [field]: value };
      }}
      onSubmit={async () => {
        await handleSubmitPayment(paymentForm);
        closeModal(modalId);
      }}
      onCancel={() => closeModal(modalId)}
    />,
    { title: '💰 Record Payment', size: 'md', closeOnBackdrop: false }
  );
};

// NO MODAL IN RENDER!
```

## 🎯 Next Steps

1. Test existing old modals still work (they will, both systems coexist)
2. Migrate one modal handler at a time
3. Remove old modal state variables after migration
4. Remove old modal components from render after all handlers migrated
5. Delete old modal component files (DebitPaymentModal.js, etc.)

## ❓ Questions?

- **Can I use both systems?** Yes! Old and new modals work side by side during migration.
- **Do I need to update all modals at once?** No, migrate one at a time.
- **What if modal content needs to update?** Use React state inside the content component.
- **Can modals stack?** Yes! Open multiple modals, they'll stack with proper z-index.

---

**Bottom Line**: No more setTimeout hacks, no more propagation bugs. Just clean, reliable modals. 🎉
