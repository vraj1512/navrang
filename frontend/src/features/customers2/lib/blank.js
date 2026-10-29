// The old ERP wrote placeholders such as "NA", "N/A" and "-" into customer
// fields. They mean "not known", exactly like an empty value. Keep this list
// in step with backend/app/services/customer_directory_filters.py.
const BLANK_VALUES = new Set(['', 'na', 'n/a', '-', '--', 'null', 'none', 'nil']);

export function isBlankText(value) {
  const text = String(value ?? '').trim().toLowerCase();
  return BLANK_VALUES.has(text);
}

export default isBlankText;