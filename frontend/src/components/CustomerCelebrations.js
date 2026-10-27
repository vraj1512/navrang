import React, { useEffect, useState } from 'react';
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

  const events = state.customers.flatMap(customer => ['birthday', 'anniversary'].flatMap(kind => {
    const day = celebrationDay(customer[kind], month);
    return day === null ? [] : [{ customer, kind, day }];
  })).sort ( (a, b) => a.day - b.day || (a.customer.name || '').localeCompare(b.customer.name || '') || a.kind.localeCompare(b.kind));

  return <section aria-label="Customer celebrations this month">
    <h2>Birthdays and anniversaries this month</h2>
    {state.loading ? <p role="status">Loading customer celebrations...</p> : state.error ? <div role="alert">
      <p>{state.error}</p><button type="button" onClick={() => setRetry(value => value + 1)}>Retry</button>
    </div> : events.length === 0 ? <p>No birthdays or anniversaries this month.</p> : <ul>
      {events.map(({ customer, kind, day }) => <li key={`${customer.id}-${kind}`}>
        <strong>{customer.name}</strong> <span>{kind === 'birthday' ? 'Birthday' : 'Anniversary'}: {day}</span>
        {customer.contact && <span> · {customer.contact}</span>}
        <p>{greetingTemplate(customer.name, kind)}</p>
      </li>)}
    </ul>}
  </section>;
}
