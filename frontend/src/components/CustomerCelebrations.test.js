jest.mock('../utils/api', () => ({
  get: jest.fn(),
  getApiErrorMessage: (_error, fallback) => fallback,
}));

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { get } from '../utils/api';
import CustomerCelebrations, { celebrationDay } from './CustomerCelebrations';

global.IS_REACT_ACT_ENVIRONMENT = true;
let container, root;
beforeEach(() => {
  get.mockReset();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

test('loads every authorized page and shows both greetings in day order', async () => {
  get.mockResolvedValueOnce({ data: { customers: [{ id: 'a', name: 'Asha', birthday: '1990-10-20', anniversary: '2010-10-03' }], total_pages: 2 } })
    .mockResolvedValueOnce({ data: { customers: [{ id: 'b', name: 'Bob', birthday: '2001-09-01' }], total_pages: 2 } });
  await act(async () => root.render(<CustomerCelebrations month={10} />));
  expect(get).toHaveBeenCalledTimes(2);
  expect(get.mock.calls[1][1].params).toEqual({ page: 2, page_size: 500 });
  expect(get.mock.calls[0][1].signal).toBeDefined();
  expect(container.querySelectorAll('li')).toHaveLength(2);
  expect(container.querySelectorAll('li')[0].textContent).toContain('Anniversary: 3');
  expect(container.textContent).toContain('Happy birthday, Asha!');
  expect(container.textContent).toContain('Happy anniversary, Asha!');
  expect(container.textContent).not.toContain('Bob');
});

test('shows loading, failure, and allows retry to empty state', async () => {
  let reject;
  get.mockImplementationOnce(() => new Promise((_, r) => { reject = r; }))
    .mockResolvedValueOnce({ data: { customers: [], total_pages: 0 } });
  await act(async () => root.render(<CustomerCelebrations month={10} />));
  expect(container.querySelector('[role=status]')).not.toBeNull();
  await act(async () => reject(new Error('no access')));
  expect(container.querySelector('[role=alert]').textContent).toContain('Unable to load');
  await act(async () => container.querySelector('button').click());
  expect(container.textContent).toContain('No birthdays or anniversaries');
});

test('validates calendar dates without timezone shifts', () => {
  expect(celebrationDay('2000-02-29', 2)).toBe(29);
  expect(celebrationDay('2001-02-29', 2)).toBeNull();
  expect(celebrationDay('2000-13-01', 1)).toBeNull();
  expect(celebrationDay(null, 2)).toBeNull();
});

test('aborts an in-flight request on unmount', async () => {
  get.mockImplementation(() => new Promise(() => {}));
  await act(async () => root.render(<CustomerCelebrations />));
  const signal = get.mock.calls[0][1].signal;
  await act(async () => root.unmount());
  expect(signal.aborted).toBe(true);
  root = createRoot(container);
});
