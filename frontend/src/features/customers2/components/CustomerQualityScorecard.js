import React from 'react';

// These are directory-wide facets, not counts for the current page or filters.
export default function CustomerQualityScorecard({ facets, directoryLoading, directoryError, duplicateCount, duplicatesLoading, duplicatesError, onMissingPhone, onDuplicates }) {
  const phoneAvailable = !directoryError && Number.isFinite(facets?.no_phone);
  const totalAvailable = Number.isFinite(facets?.all);
  const phonePercent = phoneAvailable && totalAvailable && facets.all > 0
    ? Math.round(((facets.all - facets.no_phone) / facets.all) * 100)
    : null;

  return (
    <section aria-labelledby="customer-quality-title" className="mt-4 rounded-[18px] border border-[#E7DCC6] bg-white p-4 shadow-[0_6px_20px_rgba(60,40,20,0.06)]">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="customer-quality-title" className="text-sm font-semibold text-[#3B2A20]">Data quality scorecard</h2>
        <p className="text-xs text-[#7E6C5C]">Directory-wide, independent of current filters</p>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl bg-[#F7F4EF] p-3">
          <h3 className="text-sm font-semibold text-[#3B2A20]">Phone coverage</h3>
          <p className="mt-1 text-sm text-[#665448]">
            {directoryLoading ? 'Loading phone coverage…' : !phoneAvailable || !totalAvailable ? 'Phone coverage unavailable' : facets.all === 0 ? 'No customers to score' : `${phonePercent}% have a usable phone · ${facets.no_phone} need attention`}
          </p>
          <button type="button" onClick={onMissingPhone} disabled={directoryLoading || !phoneAvailable || facets.no_phone === 0} className="mt-2 text-sm font-semibold text-[#8A4B19] underline disabled:opacity-50">Review phone issues</button>
          <p className="mt-1 text-xs text-[#7E6C5C]">Open a customer and edit their phone number.</p>
        </div>
        <div className="rounded-xl bg-[#F7F4EF] p-3">
          <h3 className="text-sm font-semibold text-[#3B2A20]">Possible duplicates</h3>
          <p className="mt-1 text-sm text-[#665448]">
            {duplicatesLoading ? 'Loading suggestions…' : duplicatesError ? 'Suggestions unavailable' : `${duplicateCount} suggested groups`}
          </p>
          <button type="button" onClick={onDuplicates} disabled={duplicatesLoading || Boolean(duplicatesError) || duplicateCount === 0} className="mt-2 text-sm font-semibold text-[#8A4B19] underline disabled:opacity-50">Review duplicate suggestions</button>
          <p className="mt-1 text-xs text-[#7E6C5C]">Suggestions need review before merging and may be limited.</p>
        </div>
      </div>
    </section>
  );
}
