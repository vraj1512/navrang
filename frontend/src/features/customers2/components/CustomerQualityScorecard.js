import React from 'react';
import { AlertTriangle, PhoneOff, ScanSearch } from 'lucide-react';

// Directory-wide numbers, not counts for the current page or filters. Kept as
// one compact strip so the list stays close to the top of the screen.
export default function CustomerQualityScorecard({
  facets,
  directoryLoading,
  directoryError,
  duplicateCount,
  duplicatesLoading,
  duplicatesError,
  onMissingPhone,
  onDuplicates,
}) {
  const phoneAvailable = !directoryError && Number.isFinite(facets?.no_phone);
  const totalAvailable = Number.isFinite(facets?.all);
  const phonePercent = phoneAvailable && totalAvailable && facets.all > 0
    ? Math.round(((facets.all - facets.no_phone) / facets.all) * 100)
    : null;

  const phoneMessage = directoryLoading
    ? 'Loading phone coverage'
    : !phoneAvailable || !totalAvailable
      ? 'Phone coverage unavailable'
      : facets.all === 0
        ? 'No customers to score'
        : `${phonePercent}% have a usable phone · ${facets.no_phone} need attention`;

  const duplicateMessage = duplicatesLoading
    ? 'Loading suggestions'
    : duplicatesError
      ? 'Suggestions unavailable'
      : `${duplicateCount} suggested ${duplicateCount === 1 ? 'group' : 'groups'}`;

  return (
    <section
      aria-labelledby="customer-quality-title"
      className="mt-3 rounded-[18px] border border-[#E7DCC6] bg-white px-4 py-3 shadow-[0_6px_20px_rgba(60,40,20,0.04)]"
    >
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
        <h2 id="customer-quality-title" className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#7E6C5C]">
          Data quality
        </h2>

        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[#5B4A3E]">
          <PhoneOff className="h-3.5 w-3.5 text-[#7E6C5C]" aria-hidden="true" />
          <span aria-live="polite">{phoneMessage}</span>
          <button
            type="button"
            onClick={onMissingPhone}
            disabled={directoryLoading || !phoneAvailable || facets?.no_phone === 0}
            className="font-semibold text-[#8A4B19] underline decoration-[#E0D4BF] underline-offset-2 transition-colors hover:decoration-[#8A4B19] disabled:cursor-not-allowed disabled:opacity-45 disabled:no-underline"
          >
            Review phone issues
          </button>
        </div>

        <span className="hidden h-4 w-px bg-[#E7DCC6] sm:block" aria-hidden="true" />

        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[#5B4A3E]">
          <AlertTriangle className={`h-3.5 w-3.5 ${duplicateCount ? 'text-[#8A1414]' : 'text-[#7E6C5C]'}`} aria-hidden="true" />
          <span aria-live="polite">{duplicateMessage}</span>
          <button
            type="button"
            onClick={onDuplicates}
            disabled={duplicatesLoading || Boolean(duplicatesError) || duplicateCount === 0}
            className="font-semibold text-[#8A4B19] underline decoration-[#E0D4BF] underline-offset-2 transition-colors hover:decoration-[#8A4B19] disabled:cursor-not-allowed disabled:opacity-45 disabled:no-underline"
          >
            Review duplicate suggestions
          </button>
        </div>

        <span className="ml-auto hidden items-center gap-1 text-[11px] text-[#7E6C5C] lg:flex">
          <ScanSearch className="h-3 w-3" aria-hidden="true" />
          Scanned across all customers
        </span>
      </div>
    </section>
  );
}