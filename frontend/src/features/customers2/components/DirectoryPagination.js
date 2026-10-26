import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { fmtNumber } from '../lib/format';

function pageNumbers(current, total) {
  if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1);
  const values = new Set([1, total, current - 1, current, current + 1]);
  if (current <= 3) [2, 3, 4].forEach((value) => values.add(value));
  if (current >= total - 2) [total - 3, total - 2, total - 1].forEach((value) => values.add(value));
  const sorted = Array.from(values).filter((value) => value >= 1 && value <= total).sort((a, b) => a - b);
  const out = [];
  sorted.forEach((value, index) => {
    if (index && value - sorted[index - 1] > 1) out.push('...');
    out.push(value);
  });
  return out;
}

export default function DirectoryPagination({
  page,
  pageSize,
  total,
  totalPages,
  onPage,
  onPageSize,
  loading,
}) {
  const safeTotal = total || 0;
  const from = safeTotal ? (page - 1) * pageSize + 1 : 0;
  const to = Math.min(page * pageSize, safeTotal);
  const pages = pageNumbers(page, Math.max(1, totalPages));

  return (
    <div className="flex flex-col gap-2 border-t border-[#E7DCC6] bg-[#FBF8F1] px-3 py-2.5 text-[11px] text-[#7E6C5C] sm:flex-row sm:items-center sm:justify-between md:px-4">
      <div className="flex items-center gap-2">
        <span>
          Showing <span className="font-mono font-semibold text-[#1F1612]">{fmtNumber(from)}-{fmtNumber(to)}</span> of{' '}
          <span className="font-mono font-semibold text-[#1F1612]">{fmtNumber(safeTotal)}</span>
        </span>
        <span className="hidden h-3 w-px bg-[#E0D4BF] sm:block" />
        <label className="hidden items-center gap-1.5 sm:flex">
          <span className="sr-only">Rows per page</span>
          <select
            value={pageSize}
            onChange={(event) => onPageSize(Number(event.target.value))}
            disabled={loading}
            className="h-7 rounded-lg border border-[#D8CDBB] bg-white px-1.5 text-[11px] text-[#5B4A3E] focus:border-[#B58A3A] focus:outline-none"
          >
            <option value={50}>50 rows</option>
            <option value={100}>100 rows</option>
            <option value={200}>200 rows</option>
          </select>
        </label>
      </div>

      <nav className="flex items-center gap-1" aria-label="Customer directory pages">
        <button
          type="button"
          onClick={() => onPage(page - 1)}
          disabled={page <= 1 || loading}
          className="grid h-7 w-7 place-items-center rounded-lg border border-[#D8CDBB] bg-white text-[#5B4A3E] transition-colors hover:border-[#B58A3A] disabled:cursor-not-allowed disabled:opacity-40"
          aria-label="Previous page"
        >
          <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        {pages.map((value, index) => (
          value === '...' ? (
            <span key={`gap-${index}`} className="px-1 text-[#7E6C5C]">...</span>
          ) : (
            <button
              key={value}
              type="button"
              onClick={() => onPage(value)}
              disabled={loading}
              aria-current={value === page ? 'page' : undefined}
              className={`grid h-7 min-w-7 place-items-center rounded-lg border px-1.5 font-mono text-[11px] transition-colors ${
                value === page
                  ? 'border-[#5C0E1B] bg-[#5C0E1B] text-[#FFFDF8]'
                  : 'border-[#D8CDBB] bg-white text-[#5B4A3E] hover:border-[#B58A3A]'
              }`}
            >
              {value}
            </button>
          )
        ))}
        <button
          type="button"
          onClick={() => onPage(page + 1)}
          disabled={page >= totalPages || loading}
          className="grid h-7 w-7 place-items-center rounded-lg border border-[#D8CDBB] bg-white text-[#5B4A3E] transition-colors hover:border-[#B58A3A] disabled:cursor-not-allowed disabled:opacity-40"
          aria-label="Next page"
        >
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </nav>
    </div>
  );
}
