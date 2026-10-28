import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { get, getApiErrorMessage } from '../utils/api';

// Dates are calendar dates, not instants: do not parse them through UTC.
export function celebrationDay(value, month) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, m, day] = value.split('-').map(Number);
  const date = new Date(0);
  date.setFullYear(year, m - 1, day);
  if (year < 1 || date.getFullYear() !== year || date.getMonth() !== m - 1 || date.getDate() !== day || m !== month) return null;
  return day;
}

export function greetingTemplate(name, kind) {
  return kind === 'birthday'
    ? `Happy birthday, ${name}! Wishing you a wonderful year ahead.`
    : `Happy anniversary, ${name}! Wishing you many more happy years together.`;
}

export default function CustomerCelebrations({ month = new Date().getMonth() + 1 }) {
  const [state, setState] = useState({ loading: true, customers: [], error: '' });
  const [retry, setRetry] = useState(0);
  const [copied, setCopied] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setState({ loading: true, customers: [], error: '' });
      try {
        let page = 1;
        let totalPages = 1;
        const customers = [];
        do {
          const response = await get('/customers', { params: { page, page_size: 500 }, signal: controller.signal });
          const data = response.data;
          if (!Array.isArray(data?.customers) || !Number.isInteger(data.total_pages) || data.total_pages < 0) {
            throw new Error('Invalid customer response');
          }
          customers.push(...data.customers);
          totalPages = data.total_pages;
          page += 1;
        } while (page <= totalPages);
        if (!controller.signal.aborted) setState({ loading: false, customers, error: '' });
      } catch (error) {
        if (!controller.signal.aborted) setState({ loading: false, customers: [], error: getApiErrorMessage(error, 'Unable to load customers.') });
      }
    }
    load();
    return () => controller.abort();
  }, [retry]);

  useEffect(() => {
    if (!copied) return undefined;
    const timer = window.setTimeout(() => setCopied(''), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const events = useMemo(() => state.customers.flatMap((customer) => ['birthday', 'anniversary'].flatMap((kind) => {
    const day = celebrationDay(customer[kind], month);
    return day === null ? [] : [{ customer, kind, day }];
  })).sort((a, b) => a.day - b.day || (a.customer.name || '').localeCompare(b.customer.name || '') || a.kind.localeCompare(b.kind)), [state.customers, month]);

  const copyGreeting = async (event) => {
    const text = greetingTemplate(event.customer.name, event.kind);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(`${event.customer.id}-${event.kind}`);
    } catch {
      // Clipboard can be blocked outside a secure context. The greeting stays visible.
    }
  };

  return (
    <section aria-label="Customer celebrations this month" className="text-[12px] text-[#2B1B12]">
      <h2 className="sr-only">Birthdays and anniversaries this month</h2>
      {state.loading ? (
        <p role="status" className="text-[11px] text-[#7E6C5C]">Loading customer celebrations...</p>
      ) : state.error ? (
        <div role="alert" className="rounded-xl border border-[#DCC3C3] bg-[#FBF1F1] px-3 py-2 text-[11px] text-[#8A1414]">
          <p>{state.error}</p>
          <button
            type="button"
            onClick={() => setRetry((value) => value + 1)}
            className="mt-1 font-semibold underline underline-offset-2"
          >
            Retry
          </button>
        </div>
      ) : events.length === 0 ? (
        <p className="text-[11px] text-[#7E6C5C]">No birthdays or anniversaries this month.</p>
      ) : (
        <ul className="divide-y divide-[#EFE6D6]">
          {events.map(({ customer, kind, day }) => {
            const key = `${customer.id}-${kind}`;
            const label = kind === 'birthday' ? 'Birthday' : 'Anniversary';
            return (
              <li key={key} className="flex items-start justify-between gap-3 py-2 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <div className="truncate text-[12px] font-semibold text-[#1F1612]">{customer.name}</div>
                  <div className="text-[11px] text-[#7E6C5C]">
                    {label}: {day}{customer.contact ? ` · ${customer.contact}` : ''}
                  </div>
                  <p className="mt-1 text-[11px] leading-4 text-[#5B4A3E]">{greetingTemplate(customer.name, kind)}</p>
                </div>
                <button
                  type="button"
                  onClick={() => copyGreeting({ customer, kind })}
                  aria-label={`Copy ${label.toLowerCase()} greeting for ${customer.name}`}
                  className="inline-flex min-h-7 shrink-0 items-center gap-1 rounded-lg border border-[#D8CDBB] bg-white px-2 text-[11px] font-medium text-[#5B4A3E] transition-colors hover:border-[#B58A3A] hover:text-[#5C0E1B]"
                >
                  {copied === key ? <Check className="h-3 w-3 text-[#1F6A3F]" aria-hidden="true" /> : <Copy className="h-3 w-3" aria-hidden="true" />}
                  {copied === key ? 'Copied' : 'Copy'}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}