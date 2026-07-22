function stockIdentity(item) {
  const value = item?.barcode ?? item?.item_id;
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function positiveNumber(value) {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) && parsed > 0;
}

export function getTrackedStockIssue(item, existingItems = []) {
  const identity = stockIdentity(item);
  if (!identity) return '';

  if (existingItems.some(existing => stockIdentity(existing) === identity)) {
    return `Stock tag #${identity} is already on this bill.`;
  }
  if (!positiveNumber(item?.metal_rate)) {
    return `Gold rate is unavailable for stock tag #${identity}. Update gold rates before adding it.`;
  }
  return '';
}

export function findTrackedStockIssue(items = []) {
  const accepted = [];
  for (const item of items) {
    const issue = getTrackedStockIssue(item, accepted);
    if (issue) return issue;
    accepted.push(item);
  }
  return '';
}

export function clampAdvanceAmount(value, billTotal) {
  const amount = Number.parseFloat(value);
  const total = Number.parseFloat(billTotal);
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  if (!Number.isFinite(total) || total <= 0) return 0;
  return Math.min(amount, total);
}
