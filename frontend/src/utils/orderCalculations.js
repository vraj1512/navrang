/**
 * Order Calculation Utilities
 *
 * Centralized business logic for order financial calculations.
 * Extracted from OrderForm.js for reusability and testability.
 *
 * @module utils/orderCalculations
 */

import { makingBillableWeight } from './makingWeight';

/**
 * Item types available for jewellery orders
 */
export const ITEM_TYPES = [
  { value: 'necklace', label: 'Necklace' },
  { value: 'necklace_set', label: 'Necklace Set' },
  { value: 'half_set', label: 'Half Set' },
  { value: 'full_set', label: 'Full Set' },
  { value: 'ring', label: 'Ring' },
  { value: 'bangles', label: 'Bangles' },
  { value: 'chain', label: 'Chain' },
  { value: 'pendant', label: 'Pendant' },
  { value: 'earrings', label: 'Earrings' },
  { value: 'tops', label: 'Tops' },
  { value: 'bracelet', label: 'Bracelet' },
  { value: 'mangalsutra', label: 'Mangalsutra' },
  { value: 'payal', label: 'Payal (Anklet)' },
  { value: 'nose_ring', label: 'Nose Ring' },
  { value: 'maang_tikka', label: 'Maang Tikka' },
  { value: 'haar', label: 'Haar' },
  { value: 'rani_haar', label: 'Rani Haar' },
  { value: 'custom', label: 'Custom' },
  { value: 'other', label: 'Other' }
];

/**
 * Gold purity options
 */
export const PURITY_OPTIONS = [
  { value: '24K', label: '24K (999)' },
  { value: '22K', label: '22K (916)' },
  { value: '20K', label: '20K' },
  { value: '18K', label: '18K (750)' },
  { value: '14K', label: '14K (585)' }
];

/**
 * Payment method options
 */
export const PAYMENT_METHODS = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI' },
  { value: 'bank', label: 'Bank Transfer' },
  { value: 'cheque', label: 'Cheque' },
  { value: 'rtgs', label: 'RTGS' },
  { value: 'neft', label: 'NEFT' },
  { value: 'gold', label: 'Old Gold' }
];

/**
 * GST rates for jewellery (default/fallback values)
 * IMPORTANT: These are fallback values only. Always fetch from backend via /api/config/tax-rates
 * Government may change GST rates, so frontend should NOT rely solely on these hardcoded values.
 */
export const DEFAULT_GST_RATES = {
  CGST: 0.015, // 1.5%
  SGST: 0.015, // 1.5%
  TOTAL: 0.03  // 3%
};

/**
 * For backward compatibility - alias to DEFAULT_GST_RATES
 * @deprecated Use fetchTaxConfig() to get current rates from backend
 */
export const GST_RATES = DEFAULT_GST_RATES;

/**
 * Format currency in Indian format (e.g., ₹1,23,456.78)
 *
 * @param {number} amount - Amount to format
 * @param {boolean} showSymbol - Whether to show ₹ symbol (default: true)
 * @returns {string} Formatted currency string
 */
export function formatCurrency(amount, showSymbol = true) {
  if (amount === null || amount === undefined || isNaN(amount)) {
    return showSymbol ? '₹0' : '0';
  }

  const formatted = new Intl.NumberFormat('en-IN', {
    style: showSymbol ? 'currency' : 'decimal',
    currency: 'INR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  }).format(amount);

  return formatted;
}

/**
 * Calculate making charges for an item
 *
 * @param {Object} item - Item with making charge details
 * @returns {number} Calculated making charges
 */
export function calculateMakingCharges(item) {
  const weight = parseFloat(item.estimated_weight_grams) || 0;

  if (item.making_charge_type === 'per_gram') {
    return makingBillableWeight(weight) * (parseFloat(item.making_rate_per_gram) || 0);
  }

  return parseFloat(item.making_charges_fixed) || parseFloat(item.making_charges) || 0;
}

/**
 * Calculate item total
 *
 * @param {Object} item - Item with weight, rate, and charges
 * @returns {number} Total item value
 */
export function calculateItemTotal(item) {
  const weight = parseFloat(item.estimated_weight_grams) || 0;
  const rate = parseFloat(item.locked_gold_rate) || 0;
  const goldValue = weight * rate;
  const makingCharges = calculateMakingCharges(item);
  const stoneCharges = parseFloat(item.stone_charges) || 0;
  const hallmarkCharges = parseFloat(item.hallmark_charges) || 0;
  const otherCharges = parseFloat(item.other_charges) || 0;

  return goldValue + makingCharges + stoneCharges + hallmarkCharges + otherCharges;
}

/**
 * Calculate complete order totals including GST/Hallmark
 *
 * @param {Array} items - Array of order items
 * @param {Object} orderData - Order configuration (discount, GST settings)
 * @param {Object} gstRates - Optional custom GST rates from backend config (defaults to DEFAULT_GST_RATES)
 * @returns {Object} Calculated totals
 */
export function calculateOrderTotals(items, orderData = {}, gstRates = null) {
  // Use provided GST rates or fall back to defaults
  const rates = gstRates || DEFAULT_GST_RATES;
  
  // Calculate subtotal from all items
  const subtotal = items.reduce((sum, item) => sum + (item.item_total || calculateItemTotal(item)), 0);

  // Calculate discount
  const discountAmount = orderData.discount_percent
    ? subtotal * (parseFloat(orderData.discount_percent) / 100)
    : parseFloat(orderData.discount_amount) || 0;

  const afterDiscount = Math.max(0, subtotal - discountAmount);

  // GST or Hallmark Charges
  let cgst = 0;
  let sgst = 0;
  let hallmarkCharges = 0;

  if (orderData.gst_applicable) {
    cgst = afterDiscount * rates.CGST;
    sgst = afterDiscount * rates.SGST;
  } else {
    hallmarkCharges = parseFloat(orderData.hallmark_charges) || 0;
  }

  const totalGst = cgst + sgst;
  const grandTotal = afterDiscount + cgst + sgst + hallmarkCharges;

  // Calculate total weight
  const totalWeight = items.reduce((sum, item) => {
    const weight = parseFloat(item.estimated_weight_grams) || 0;
    const quantity = parseInt(item.quantity) || 1;
    return sum + (weight * quantity);
  }, 0);

  return {
    subtotal: Math.round(subtotal * 100) / 100,
    discountAmount: Math.round(discountAmount * 100) / 100,
    afterDiscount: Math.round(afterDiscount * 100) / 100,
    cgst: Math.round(cgst * 100) / 100,
    sgst: Math.round(sgst * 100) / 100,
    totalGst: Math.round(totalGst * 100) / 100,
    hallmarkCharges: Math.round(hallmarkCharges * 100) / 100,
    grandTotal: Math.round(grandTotal * 100) / 100,
    totalWeight: Math.round(totalWeight * 1000) / 1000, // 3 decimal places for weight
    itemCount: items.length,
    gstRatesUsed: {
      cgst: rates.CGST,
      sgst: rates.SGST,
      total: rates.TOTAL
    }
  };
}

/**
 * Get rate for a specific purity from today's rates
 *
 * @param {Object} todayRate - Object with rate_22k, rate_24k, etc.
 * @param {string} purity - Purity like "22K", "24K", etc.
 * @returns {number|null} Rate for the purity or null if not found
 */
export function getRateForPurity(todayRate, purity) {
  if (!todayRate) return null;

  const purityKey = `rate_${purity.toLowerCase()}`;
  return todayRate[purityKey] || null;
}

/**
 * Validate order item before adding
 *
 * @param {Object} item - Item to validate
 * @returns {Object} { valid: boolean, errors: string[] }
 */
export function validateOrderItem(item) {
  const errors = [];

  if (!item.item_type) {
    errors.push('Item type is required');
  }

  const weight = parseFloat(item.estimated_weight_grams);
  if (!weight || weight <= 0) {
    errors.push('Weight must be greater than 0');
  }
  if (weight > 5000) {
    errors.push('Weight cannot exceed 5000 grams');
  }

  const rate = parseFloat(item.locked_gold_rate);
  if (!rate || rate <= 0) {
    errors.push('Gold rate must be greater than 0');
  }
  if (rate > 100000) {
    errors.push('Gold rate cannot exceed ₹100,000/gram');
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

/**
 * Validate order data before submission
 *
 * @param {Object} data - Order data including customer, items, etc.
 * @returns {Object} { valid: boolean, errors: string[] }
 */
export function validateOrder(data) {
  const errors = [];

  // Customer validation
  if (!data.selectedCustomer && !data.newCustomer?.name) {
    errors.push('Customer is required');
  }

  if (!data.selectedCustomer && data.newCustomer) {
    if (!data.newCustomer.phone || data.newCustomer.phone.length < 10) {
      errors.push('Valid phone number is required');
    }
  }

  // Items validation
  if (!data.items || data.items.length === 0) {
    errors.push('At least one item is required');
  }

  // Delivery date validation
  if (!data.orderData?.expected_delivery_date) {
    errors.push('Expected delivery date is required');
  } else {
    const deliveryDate = new Date(data.orderData.expected_delivery_date);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (deliveryDate < today) {
      errors.push('Delivery date cannot be in the past');
    }
  }

  // Discount validation
  if (data.orderData?.discount_percent && data.orderData?.discount_amount) {
    errors.push('Cannot have both percentage and fixed discount');
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

export default {
  ITEM_TYPES,
  PURITY_OPTIONS,
  PAYMENT_METHODS,
  GST_RATES,
  formatCurrency,
  calculateMakingCharges,
  calculateItemTotal,
  calculateOrderTotals,
  getRateForPurity,
  validateOrderItem,
  validateOrder
};
