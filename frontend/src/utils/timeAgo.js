/**
 * Compact "time ago" label for a date-like input.
 * Returns '' for missing/invalid dates so callers can render nothing safely.
 */
export const timeAgo = d => {
  try {
    if (!d) return '';
    const t = new Date(d).getTime();
    if (!Number.isFinite(t)) return '';
    const diff = (Date.now() - t) / 60000;
    if (!Number.isFinite(diff)) return '';
    if (diff < 1) return 'just now';
    if (diff < 60) return `${Math.round(diff)}m ago`;
    if (diff < 1440) return `${Math.round(diff / 60)}h ago`;
    return `${Math.round(diff / 1440)}d ago`;
  } catch { return ''; }
};

export default timeAgo;
