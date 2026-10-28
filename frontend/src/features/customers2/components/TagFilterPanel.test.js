import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import TagFilterPanel from './TagFilterPanel';

global.IS_REACT_ACT_ENVIRONMENT = true;

let container;
let root;

const entries = [
  { tag: 'bridal', count: 8 },
  { tag: 'follow-up', count: 5 },
  { tag: 'nri', count: 2 },
  ...Array.from({ length: 9 }, (_, index) => ({ tag: `tag-${index + 1}`, count: 1 })),
];

const render = (props = {}) => act(() => root.render(<TagFilterPanel entries={entries} onTag={jest.fn()} {...props} />));
const input = () => container.querySelector('input[aria-label="Search manual tags"]');
const buttons = () => [...container.querySelectorAll('button')];
const labelOf = (button) => (button.querySelector('span')?.textContent || button.textContent).trim();
const buttonByText = (text) => buttons().find((button) => labelOf(button) === text);

function type(value) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  act(() => {
    setter.call(input(), value);
    input().dispatchEvent(new Event('input', { bubbles: true }));
  });
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

test('filters the list as the user types and reports the match count', () => {
  render();
  expect(buttons().filter((button) => button.getAttribute('aria-pressed') !== null)).toHaveLength(10);
  type('brid');
  expect(buttonByText('Bridal')).toBeTruthy();
  expect(buttonByText('Follow up')).toBeUndefined();
  expect(container.textContent).toContain('1 tag matches');
});

test('Enter applies the only match and Escape clears the query', () => {
  const onTag = jest.fn();
  render({ onTag });
  type('nr');
  act(() => {
    input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  expect(onTag).toHaveBeenCalledWith('nri');

  act(() => {
    input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });
  expect(input().value).toBe('');
  expect(container.textContent).toContain('12 tags in use');
});

test('clicking the active tag clears the filter', () => {
  const onTag = jest.fn();
  render({ onTag, activeTag: 'nri' });
  act(() => buttonByText('Nri').click());
  expect(onTag).toHaveBeenCalledWith('');
});

test('shows the rest of the tags on request and explains an empty search', () => {
  render();
  act(() => buttonByText('Show all 12 tags (+2)').click());
  expect(container.textContent).toContain('Show fewer tags');
  type('wholesale');
  expect(container.textContent).toContain('No tag matches “wholesale”.');
  expect(buttonByText('Clear search')).toBeTruthy();
});