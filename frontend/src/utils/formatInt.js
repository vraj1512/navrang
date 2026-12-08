/**
 * Integer money formatter: Indian grouping, no decimals, no currency symbol.
 * Shared by billing surfaces that render bare numbers (e.g. InvoiceCard,
 * CustomerMini360). Use the ₹-prefixed helpers where a currency sign belongs.
 */
export const formatInt = n => (n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });

export default formatInt;
