export function toNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

export function fmtMoney(value, { compact = false } = {}) {
  const number = toNumber(value);
  if (compact) {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(number);
  }
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(number);
}

export function fmtNumber(value) {
  return new Intl.NumberFormat('en-IN').format(toNumber(value));
}

export function fmtDate(value, { long = false } = {}) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString('en-IN', long
    ? { day: '2-digit', month: 'short', year: 'numeric' }
    : { day: '2-digit', month: 'short', year: '2-digit' });
}

export function fmtPhone(value) {
  const digits = String(value || '').replace(/\D/g, '').slice(-10);
  if (digits.length !== 10) return value || '';
  return `${digits.slice(0, 5)} ${digits.slice(5)}`;
}

export function isValidPhone(value) {
  return /^[6-9]\d{9}$/.test(String(value || '').replace(/\D/g, '').slice(-10));
}

export function whatsappHref(phone) {
  return isValidPhone(phone) ? `https://wa.me/91${String(phone).replace(/\D/g, '').slice(-10)}` : '';
}

export function initials(name) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  return `${words[0][0] || ''}${words.length > 1 ? words[words.length - 1][0] : ''}`.toUpperCase();
}

export function cityLabel(item) {
  const city = String(item?.city || '').trim();
  if (city && city.toUpperCase() !== 'NA') return city;
  const village = String(item?.village || '').trim();
  if (village && village.toUpperCase() !== 'NA') return village;
  return 'Unknown';
}

export function sourceLabelList(item) {
  const tags = item?.auto_tags || [];
  const labels = [];
  if (tags.includes('old-erp')) labels.push('Omunim');
  if (tags.includes('new-erp')) labels.push('Navrang');
  if (tags.includes('merged')) labels.push('Merged');
  return labels;
}

export function csvEscape(value) {
  const text = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function downloadCsv(filename, rows) {
  const body = rows.map((row) => row.map(csvEscape).join(',')).join('\r\n');
  const blob = new Blob([`\ufeff${body}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function todaySlug() {
  return new Date().toISOString().slice(0, 10);
}
