/**
 * Renders the real TagProfileSettings component (React 19 + jsdom) against a
 * mocked API, so the behaviour the shop actually clicks through is exercised:
 * load the tag list, switch tag, activate a tag, save changes.
 */
jest.mock('sonner', () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock('lucide-react', () => ({
  AlertTriangle: () => null,
  CheckCircle2: () => null,
  RefreshCw: () => null,
  Ruler: () => null,
  Tags: () => null,
}));
jest.mock('../utils/api', () => ({
  get: jest.fn(),
  post: jest.fn(),
  put: jest.fn(),
  del: jest.fn(),
}));

import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { get, post, put } from '../utils/api';
import TagProfileSettings from './TagProfileSettings';

global.IS_REACT_ACT_ENVIRONMENT = true;

const layout = {
  text_x_mm: 3.9,
  front: { start_y_mm: 3.0, line_step_mm: 3.1, font: '3' },
  back: {
    huid: { x_mm: 3.9, y_mm: 17.0, font: '3' },
    barcode: { x_mm: 3.9, y_mm: 20.0, type: '128', height: 34, narrow: 2, wide: 2 },
    size_text: { x_mm: 20.0, y_mm: 20.0, font: '3' },
    charges: { col1_x_mm: 3.9, col2_x_mm: 18.0, row1_y_mm: 24.0, row2_y_mm: 27.0, font: '2', max_items: 4 },
  },
  logo: { x_mm: 19.5, y_mm: 5.0, width_mm: 7.0, max_height_mm: 14.0 },
};

const tspl = {
  size_mm: [103, 36],
  gap_inch: [0.18, 0],
  direction: 1,
  density: 12,
  speed: 3,
  reference_mm: [0, 0],
  print_sets: [1, 1],
  clear_buffer: true,
};

const LIST = {
  data: {
    active: 'srk_tags',
    profiles: [
      { profile: 'srk_tags', display_name: 'SRK current tag', verified: true, is_active: true, custom: false, size_mm: [103, 36], chip: 'Alien Higgs 10' },
      { profile: 'tagway', display_name: 'Tagway tag', verified: false, is_active: false, custom: false, size_mm: [103, 36], chip: 'UNCONFIRMED', protocol: 'ISO/IEC 18000-6C, EPCglobal Class 1 Gen 2', epc_memory_bits: 96, todo_tune: ['Confirm size'] },
    ],
  },
};

const profile = (name, active) => ({
  data: {
    profile: name,
    display_name: name === 'srk_tags' ? 'SRK current tag' : 'Tagway tag',
    verified: name === 'srk_tags',
    is_active: active,
    tspl,
    epc_encoding: { prefix_hex: '4E4A' },
    layout,
    tag: { chip: 'UNCONFIRMED', protocol: 'ISO/IEC 18000-6C, EPCglobal Class 1 Gen 2', epc_memory_bits: 96 },
    TODO_TUNE: ['Confirm size'],
  },
});

function findButtonContaining(container, text) {
  return Array.from(container.querySelectorAll('button')).find((b) => b.textContent.includes(text));
}

async function render(props) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<TagProfileSettings {...props} />);
  });
  return { container, root };
}

beforeEach(() => {
  jest.clearAllMocks();
  get.mockImplementation((url) => {
    if (url === '/stock/label-profiles') return Promise.resolve(LIST);
    if (url === '/stock/label-profiles/srk_tags') return Promise.resolve(profile('srk_tags', true));
    if (url === '/stock/label-profiles/tagway') return Promise.resolve(profile('tagway', false));
    return Promise.reject(new Error(`unexpected GET ${url}`));
  });
  put.mockResolvedValue(profile('tagway', true));
});

test('loads the tag list and the active tag on mount', async () => {
  const { container, root } = await render();
  expect(get).toHaveBeenCalledWith('/stock/label-profiles');
  expect(get).toHaveBeenCalledWith('/stock/label-profiles/srk_tags');
  expect(container.textContent).toContain('SRK current tag');
  expect(container.textContent).toContain('Tagway tag');
  expect(container.textContent).toContain('PRINTING NOW');
  expect(container.textContent).toContain('tested');
  await act(async () => root.unmount());
});

test('switching tag loads its settings and shows the untested warning', async () => {
  const { container, root } = await render();
  const tagwayCard = findButtonContaining(container, 'Tagway tag');
  await act(async () => {
    tagwayCard.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  expect(get).toHaveBeenCalledWith('/stock/label-profiles/tagway');
  expect(container.textContent).toContain('This tag is not tested yet');
  expect(container.textContent).toContain('Confirm size');
  expect(container.textContent).toContain('Learn from the working SRK tag');
  expect(container.textContent).toContain('Copy SRK layout');
  await act(async () => root.unmount());
});

test('activating a tag PUTs the profile name the backend expects', async () => {
  const { container, root } = await render();
  const tagwayCard = findButtonContaining(container, 'Tagway tag');
  await act(async () => {
    tagwayCard.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  const useBtn = findButtonContaining(container, 'Use this tag for printing');
  await act(async () => {
    useBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  expect(put).toHaveBeenCalledWith('/stock/label-profiles/active', { name: 'tagway' });
  await act(async () => root.unmount());
});

test('saving sends size, layout and tag facts in the shape the backend validates', async () => {
  const { container, root } = await render();
  const saveBtn = findButtonContaining(container, 'Saved');
  await act(async () => {
    saveBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  expect(put).toHaveBeenCalledTimes(1);
  const [url, payload] = put.mock.calls[0];
  expect(url).toBe('/stock/label-profiles/srk_tags');
  expect(payload.tspl.size_mm).toEqual([103, 36]);
  expect(payload.tspl.clear_buffer).toBe(true);
  expect(payload.layout.back.barcode.height).toBe(34);
  expect(payload.tag.protocol).toBe('ISO/IEC 18000-6C, EPCglobal Class 1 Gen 2');
  expect(payload.tag.chip).toBe('UNCONFIRMED');
  expect(payload.verified).toBe(true);
  await act(async () => root.unmount());
});

test('renders safely when a tag has no layout, tag facts or to-do list', async () => {
  get.mockImplementation((url) => {
    if (url === '/stock/label-profiles') {
      return Promise.resolve({
        data: {
          active: 'fresh',
          profiles: [
            { profile: 'fresh', display_name: 'Fresh tag', verified: false, is_active: true, custom: true, size_mm: [60, 30], chip: null, todo_tune: [] },
          ],
        },
      });
    }
    if (url === '/stock/label-profiles/fresh') {
      return Promise.resolve({
        data: { profile: 'fresh', display_name: 'Fresh tag', verified: false, is_active: true, tspl: { size_mm: [60, 30] } },
      });
    }
    return Promise.reject(new Error(`unexpected GET ${url}`));
  });

  const { container, root } = await render();
  expect(container.textContent).toContain('Fresh tag');
  expect(container.textContent).toContain('60');
  // no to-do list means no warning banner, and nothing crashed
  expect(container.textContent).not.toContain('This tag is not tested yet');
  await act(async () => root.unmount());
});

test('preview button posts to the preview endpoint and shows the printer data', async () => {
  post.mockResolvedValue({
    data: { rfid_epc: '4E4A00014001', tspl: 'SIZE 103.0 mm,36.0 mm\nPRINT 1,1\n' },
  });
  const { container, root } = await render();
  const button = findButtonContaining(container, 'Show saved printer commands');
  await act(async () => {
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  expect(post).toHaveBeenCalledWith('/stock/label-profiles/srk_tags/preview', {});
  expect(container.textContent).toContain('RFID code to write');
  expect(container.textContent).toContain('4E4A00014001');
  await act(async () => root.unmount());
});

test('creating a tag posts the name and source profile', async () => {
  post.mockImplementation((url) => {
    if (url === '/stock/label-profiles') return Promise.resolve({ data: { profile: 'tagway_68x26' } });
    return Promise.reject(new Error(`unexpected POST ${url}`));
  });
  const { container, root } = await render();

  const addButton = findButtonContaining(container, 'Add a new tag');
  await act(async () => {
    addButton.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });

  const input = container.querySelector('input[placeholder="e.g. Tagway 68x26"]');
  const setValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    setValue.call(input, 'Tagway 68x26');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });

  const createButton = findButtonContaining(container, 'Create');
  await act(async () => {
    createButton.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });

  expect(post).toHaveBeenCalledWith(
    '/stock/label-profiles',
    expect.objectContaining({ name: 'Tagway 68x26', copy_from: 'srk_tags' })
  );
  await act(async () => root.unmount());
});

test('size fields are described as the printer size, not the sticker', async () => {
  get.mockImplementation((url) => {
    if (url === '/stock/label-profiles') {
      return Promise.resolve({
        data: {
          active: 'srk_tags',
          profiles: [
            { profile: 'srk_tags', display_name: 'SRK current tag', verified: true, is_active: true, custom: false, size_mm: [103, 36] },
          ],
        },
      });
    }
    return Promise.resolve({
      data: {
        profile: 'srk_tags',
        display_name: 'SRK current tag',
        verified: true,
        is_active: true,
        tspl,
        layout,
        tag: {
          chip: 'Alien Higgs 10',
          physical: { label_width_mm: 71.0, label_length_mm: 36.0, liner_width_mm: 80.0 },
        },
      },
    });
  });

  const { container, root } = await render();
  expect(container.textContent).toContain('STEP 2 — Change the physical roll settings');
  expect(container.textContent).toContain('Printer width (mm)');
  // must not claim the 103mm printer value is the sticker's own size
  expect(container.textContent).not.toContain('the sticker itself');
  // and must show the supplier's real sticker spec as reference
  expect(container.textContent).toContain('71');
  expect(container.textContent).toContain('80 mm liner');
  await act(async () => root.unmount());
});

test('copies the verified SRK layout into Tagway without saving automatically', async () => {
  const { container, root } = await render();
  const tagwayCard = findButtonContaining(container, 'Tagway tag');
  await act(async () => {
    tagwayCard.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  const copyButton = findButtonContaining(container, 'Copy SRK layout');
  await act(async () => {
    copyButton.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  expect(container.textContent).toContain('Live preview is showing unsaved edits. Save before printing.');
  expect(put).not.toHaveBeenCalled();
  await act(async () => root.unmount());
});

test('renders the to-scale preview caption with the tag size', async () => {
  const { container, root } = await render();
  expect(container.textContent).toContain('103');
  expect(container.textContent).toContain('Live preview');
  expect(container.textContent).toContain('Live preview matches the saved profile.');
  await act(async () => root.unmount());
});
