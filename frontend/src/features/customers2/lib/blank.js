// The old ERP wrote placeholders such as "NA", "N/A" and "-" into customer
// fields. They mean "not known", exactly like an empty value. Keep this list
// in step with backend/app/services/customer_directory_filters.py.
const BLANK_VALUES = new Set(['', 'na', 'n/a', '-', '--', 'null', 'none', 'nil']);

export function isBlankText(value) {
  const text = String(value ?? '').trim().toLowerCase();
  return BLANK_VALUES.has(text);
}

export default isBlankText;

// Same rule as backend/customer_directory_filters.has_street: a village name
// typed into the address field is not a doorstep.
export function hasStreetText(customer) {
  const address = String(customer?.address ?? '').trim();
  if (isBlankText(address)) return false;
  let normalized = address.toLowerCase().replace(/\s+/g, ' ').trim();
  const prefixes = ['at post ', 'at ', 'post ', 'village ', 'gam ', 'taluka ', 'ta '];
  for (const prefix of prefixes) {
    if (normalized.startsWith(prefix)) {
      normalized = normalized.slice(prefix.length).trim();
      break;
    }
  }
  const village = String(customer?.village ?? '').trim().toLowerCase();
  const city = String(customer?.city ?? '').trim().toLowerCase();
  if (normalized && [village, city, `${village} ${city}`.trim()].includes(normalized)) return false;
  if (normalized && !/\d/.test(normalized) && normalized.split(' ').length === 1) return false;
  return true;
}
