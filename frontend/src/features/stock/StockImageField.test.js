import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import imageCompression from 'browser-image-compression';
import { postFormData } from '../../utils/api';
import StockImageField from './StockImageField';

jest.mock('browser-image-compression', () => jest.fn());
jest.mock('../../utils/api', () => ({ postFormData: jest.fn() }));
jest.mock('../../utils/imageUtils', () => ({
  convertToApiUrl: (url) => (url ? `preview:${url}` : null),
}));
jest.mock('sonner', () => ({
  toast: {
    error: jest.fn(),
    loading: jest.fn(() => 'stock-image-toast'),
    success: jest.fn(),
  },
}));

describe('StockImageField', () => {
  let container;
  let root;

  beforeAll(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterAll(() => {
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    imageCompression.mockReset();
    postFormData.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  test('matches Jewellery Entry compression settings before upload', async () => {
    const onChange = jest.fn();
    const original = new File(['original'], 'ring.jpg', { type: 'image/jpeg' });
    const compressed = new Blob(['compressed'], { type: 'image/jpeg' });
    imageCompression.mockResolvedValue(compressed);
    postFormData.mockResolvedValue({ url: '/api/images/ring.jpg' });

    await act(async () => {
      root.render(<StockImageField label="Jewellery photo" value="" onChange={onChange} />);
    });

    const input = container.querySelector('input[type="file"]');
    Object.defineProperty(input, 'files', { configurable: true, value: [original] });

    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(imageCompression).toHaveBeenCalledWith(original, {
      maxSizeMB: 1,
      maxWidthOrHeight: 1920,
      useWebWorker: true,
      quality: 0.85,
      preserveExif: false,
    });
    expect(postFormData).toHaveBeenCalledWith('/upload', expect.any(FormData));
    expect(onChange).toHaveBeenCalledWith('/api/images/ring.jpg');
  });

  test('renders an authenticated preview for an uploaded image', async () => {
    await act(async () => {
      root.render(
        <StockImageField
          label="Supplier tag photo"
          value="/api/images/tag.jpg"
          onChange={jest.fn()}
        />,
      );
    });

    const preview = container.querySelector('img');
    expect(preview.getAttribute('src')).toBe('preview:/api/images/tag.jpg');
    expect(preview.getAttribute('alt')).toBe('Supplier tag photo 1');
  });
});
