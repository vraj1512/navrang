// Rules for the two profile actions in the directory drawer. Kept out of the
// components so the confirmation gate can be tested without a browser.

const ERASED_LABELS = {
  customer_debits: ['outstanding bill', 'outstanding bills'],
  installment_plans: ['installment plan', 'installment plans'],
  installment_payments: ['installment payment', 'installment payments'],
  payment_reminders: ['payment reminder', 'payment reminders'],
  sales_entries: ['sales entry', 'sales entries'],
};

const KEPT_LABELS = {
  invoices: ['GST invoice', 'GST invoices'],
  orders: ['order', 'orders'],
  advances: ['advance', 'advances'],
  customer_interactions: ['CRM note', 'CRM notes'],
  settlements: ['settlement', 'settlements'],
};

export function canConfirmDelete({ name, typedName, password, busy = false }) {
  return Boolean(!busy && name && typedName === name && password);
}

function rows(counts, labels) {
  return Object.entries(labels)
    .map(([key, [one, many]]) => {
      const count = Number(counts?.[key] || 0);
      return { key, count, label: count === 1 ? one : many };
    })
    .filter((row) => row.count > 0);
}

// Only non-zero rows: a delete dialog that lists ten zeroes teaches nothing.
export function impactGroups(impact) {
  return {
    erased: rows(impact?.erased, ERASED_LABELS),
    kept: rows(impact?.kept, KEPT_LABELS),
  };
}

export function mergeTargets(items = [], excludeId) {
  return items.filter((item) => item && item.id && item.id !== excludeId && !item.deleted_at);
}

export function summarizeImpact(rows) {
  return rows.map((row) => `${row.count} ${row.label}`).join(', ');
}