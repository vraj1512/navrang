import React from 'react';
import { Download, MoreHorizontal, Plus, Printer, RefreshCw, Search, UserPlus, X } from 'lucide-react';
import { fmtNumber } from '../lib/format';
import { BTN_PRIMARY, FOCUS } from '../theme';

function closeMenu(event) {
  const details = event.currentTarget.closest('details');
  if (details) details.open = false;
}

export default function DirectoryMasthead({
  total,
  oldCount,
  familyCount,
  query,
  onQuery,
  onNew,
  onExport,
  onPrint,
  onRefresh,
  onRepair,
  repairing,
  exporting,
  printing,
}) {
  return (
    <header className="sticky top-0 z-30 border-b border-[#E7DCC6] bg-[#F7F4EF]/95 backdrop-blur">
      <div className="mx-auto max-w-[1440px] px-4 pb-3 pt-4 md:px-8 md:pb-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#7E6C5C]">
              <span className="sm:hidden">Customer ledger</span>
              <span className="hidden sm:inline">Navrang / Customer ledger</span>
            </div>
            <h1 className="mt-0.5 font-['Space_Grotesk'] text-[28px] font-semibold leading-none tracking-[-0.035em] text-[#1F1612] md:text-[34px]">
              Customers
            </h1>
            <p className="mt-2 text-[12px] leading-5 text-[#7E6C5C] md:text-[13px]">
              {fmtNumber(total)} active profiles, {fmtNumber(oldCount)} from Omunim, {fmtNumber(familyCount)} in households.
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button type="button" onClick={onNew} className={`${BTN_PRIMARY} ${FOCUS} px-3 md:px-4`}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">New customer</span>
              <span className="sm:hidden">New</span>
            </button>

            <details className="relative">
              <summary
                className={`grid h-10 w-10 cursor-pointer list-none place-items-center rounded-xl border border-[#D8CDBB] bg-white text-[#5B4A3E] transition-colors hover:border-[#B58A3A] ${FOCUS}`}
                aria-label="More customer actions"
              >
                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
              </summary>
              <div className="absolute right-0 z-50 mt-2 w-60 rounded-[14px] border border-[#E7DCC6] bg-white p-1.5 shadow-[0_18px_40px_-16px_rgba(43,27,18,0.45)]">
                <button
                  type="button"
                  onClick={(event) => { closeMenu(event); onExport(); }}
                  disabled={exporting}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] text-[#2B1B12] hover:bg-[#FBF8F1] disabled:opacity-50"
                >
                  <Download className="h-4 w-4 text-[#7E6C5C]" aria-hidden="true" />
                  {exporting ? 'Building spreadsheet...' : 'Excel (filtered view)'}
                </button>
                <button
                  type="button"
                  onClick={(event) => { closeMenu(event); onPrint(); }}
                  disabled={printing}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] text-[#2B1B12] hover:bg-[#FBF8F1] disabled:opacity-50"
                >
                  <Printer className="h-4 w-4 text-[#7E6C5C]" aria-hidden="true" />
                  {printing ? 'Building roster...' : 'Print roster (PDF)'}
                </button>
                <button
                  type="button"
                  onClick={(event) => { closeMenu(event); onRefresh(); }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] text-[#2B1B12] hover:bg-[#FBF8F1]"
                >
                  <RefreshCw className="h-4 w-4 text-[#7E6C5C]" aria-hidden="true" />
                  Refresh list
                </button>
                <div className="my-1 h-px bg-[#EFE6D6]" />
                <button
                  type="button"
                  onClick={(event) => { closeMenu(event); onRepair(); }}
                  disabled={repairing}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] text-[#2B1B12] hover:bg-[#FBF8F1] disabled:opacity-50"
                >
                  <UserPlus className="h-4 w-4 text-[#7E6C5C]" aria-hidden="true" />
                  {repairing ? 'Scanning bills...' : 'Add missing from bills'}
                </button>
              </div>
            </details>
          </div>
        </div>

        <div className="relative mt-3 max-w-[520px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7E6C5C]" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            placeholder="Search name, phone, father, city or tag"
            aria-label="Search customers"
            className="h-11 w-full rounded-xl border border-[#E0D4BF] bg-[#FFFDF8] pl-9 pr-9 text-sm text-[#1F1612] placeholder:text-[#7E6C5C] focus:border-[#B58A3A] focus:outline-none focus:ring-2 focus:ring-[#B58A3A]/25"
          />
          {query && (
            <button
              type="button"
              onClick={() => onQuery('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full text-[#7E6C5C] hover:bg-[#F0E8D6]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
