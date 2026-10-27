import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import CustomerQualityScorecard from './CustomerQualityScorecard';

global.IS_REACT_ACT_ENVIRONMENT = true;

let container;
let root;
const props = () => ({ facets: { all: 10, no_phone: 3 }, duplicateCount: 2, onMissingPhone: jest.fn(), onDuplicates: jest.fn() });
const render = (values) => act(() => root.render(<CustomerQualityScorecard {...values} />));
const button = (name) => [...container.querySelectorAll('button')].find((item) => item.textContent === name);

beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container); });
afterEach(() => { act(() => root.unmount()); container.remove(); });

test('shows directory-wide scores and routes both actions', () => {
  const values = props();
  render(values);
  expect(container.textContent).toContain('70% have a usable phone · 3 need attention');
  expect(container.textContent).toContain('2 suggested groups');
  act(() => button('Review phone issues').click());
  act(() => button('Review duplicate suggestions').click());
  expect(values.onMissingPhone).toHaveBeenCalledTimes(1);
  expect(values.onDuplicates).toHaveBeenCalledTimes(1);
});

test('does not report a score for empty, loading, or failed data', () => {
  const values = props();
  render({ ...values, facets: { all: 0, no_phone: 0 }, duplicateCount: 0 });
  expect(container.textContent).toContain('No customers to score');
  expect(button('Review phone issues').disabled).toBe(true);
  expect(button('Review duplicate suggestions').disabled).toBe(true);
  render({ ...values, directoryLoading: true, duplicatesLoading: true });
  expect(container.textContent).toContain('Loading phone coverage');
  expect(button('Review duplicate suggestions').disabled).toBe(true);
  render({ ...values, directoryError: 'failed', duplicatesError: 'failed' });
  expect(container.textContent).toContain('Phone coverage unavailable');
  expect(container.textContent).toContain('Suggestions unavailable');
  expect(button('Review phone issues').disabled).toBe(true);
});
