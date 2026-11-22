import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import imageCompression from 'browser-image-compression';
import { del, postFormData } from '../../utils/api';
import { IMAGE_COMPRESS_OPTIONS } from '../../utils/imageCompress';
import StockImageField from './StockImageField';

jest.mock('browser-image-compression', () => jest.fn());
jest.mock('../../utils/api', () => ({ del: jest.fn(), postFormData: jest.fn() }));
jest.mock('../../utils/imageUtils', () => ({
  convertToApiUrl: (url) => (url ? `preview:${url}` : null),
  getImageKey: (url) => url?.split('/').pop() || null,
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
    del.mockReset();
    postFormData.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  test('compresses through the shared app-wide settings before upload', async () => {
    const onChange = jest.fn();
    const original = new File([new Uint8Array(300 * 1024)], 'ring.jpg', { type: 'image/jpeg' });
    const compressed = new File(['compressed'], 'ring.jpg', { type: 'image/jpeg' });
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

    expect(imageCompression).toHaveBeenCalledWith(original, IMAGE_COMPRESS_OPTIONS);
    expect(postFormData).toHaveBeenCalledWith('/upload', expect.any(FormData));
    expect(onChange).toHaveBeenCalledWith('/api/images/ring.jpg');
  });

  test('a 25MB phone photo is compressed and uploaded, not rejected', async () => {
    const onChange = jest.fn();
    const big = new File(['x'], 's25-ultra.jpg', { type: 'image/jpeg' });
    Object.defineProperty(big, 'size', { value: 25 * 1024 * 1024 });
    const compressed = new File(['small'], 's25-ultra.jpg', { type: 'image/jpeg' });
    imageCompression.mockResolvedValue(compressed);
    postFormData.mockResolvedValue({ url: '/api/images/s25-ultra.jpg' });

    await act(async () => {
      root.render(<StockImageField label="Jewellery photo" value="" onChange={onChange} />);
    });
    const input = container.querySelector('input[type="file"]');
    Object.defineProperty(input, 'files', { configurable: true, value: [big] });
    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(imageCompression).toHaveBeenCalled();
    expect(postFormData).toHaveBeenCalledWith('/upload', expect.any(FormData));
    expect(onChange).toHaveBeenCalledWith('/api/images/s25-ultra.jpg');
  });

  test('only rejects when the photo is STILL over 10MB after compression', async () => {
    const onChange = jest.fn();
    const big = new File(['x'], 'huge.jpg', { type: 'image/jpeg' });
    Object.defineProperty(big, 'size', { value: 25 * 1024 * 1024 });
    // Compression fails: shared helper returns the original untouched.
    imageCompression.mockRejectedValue(new Error('canvas failed'));

    await act(async () => {
      root.render(<StockImageField label="Jewellery photo" value="" onChange={onChange} />);
    });
    const input = container.querySelector('input[type="file"]');
    Object.defineProperty(input, 'files', { configurable: true, value: [big] });
    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(postFormData).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
    const { toast } = require('sonner');
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining('still over 10 MB after compression'),
      expect.anything(),
    );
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

  test('rotates a selected jewellery photo and reports its saved orientation', async () => {
    const onRotationsChange = jest.fn();

    await act(async () => {
      root.render(
        <StockImageField
          label="Jewellery photo"
          value={['/api/images/ring.jpg']}
          rotations={[90]}
          onChange={jest.fn()}
          onRotationsChange={onRotationsChange}
          multiple
        />,
      );
    });

    const rotateButton = container.querySelector('button[aria-label="Rotate Jewellery photo 1"]');
    expect(rotateButton).not.toBeNull();
    expect(container.querySelector('img').style.transform).toBe('rotate(90deg)');

    await act(async () => { rotateButton.click(); });
    expect(onRotationsChange).toHaveBeenCalledWith([180]);
  });

  test('deletes a removed draft upload from cloud storage', async () => {
    const onChange = jest.fn();
    del.mockResolvedValue({ success: true });

    await act(async () => {
      root.render(
        <StockImageField
          label="Jewellery photo"
          value={['/api/images/ring.jpg']}
          onChange={onChange}
          multiple
          deleteOnRemove
        />,
      );
    });

    await act(async () => {
      container.querySelector('button[aria-label="Remove Jewellery photo"]').click();
      await Promise.resolve();
    });

    expect(onChange).toHaveBeenCalledWith([]);
    expect(del).toHaveBeenCalledWith('/upload/ring.jpg');
  });

  test('retake replaces the old photo and deletes it from cloud storage', async () => {
    const onChange = jest.fn();
    const replacement = new File(['new'], 'tag-back.jpg', { type: 'image/jpeg' });
    imageCompression.mockResolvedValue(replacement);
    postFormData.mockResolvedValue({ url: '/api/images/tag-back.jpg' });
    del.mockResolvedValue({ success: true });

    await act(async () => {
      root.render(
        <StockImageField
          label="Supplier tag photo"
          value={['/api/images/tag-front.jpg']}
          onChange={onChange}
          multiple
          max={2}
        />,
      );
    });

    await act(async () => {
      container.querySelector('button[aria-label="Retake Supplier tag photo 1"]').click();
    });

    const input = container.querySelector('input[type="file"]');
    Object.defineProperty(input, 'files', { configurable: true, value: [replacement] });

    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(onChange).toHaveBeenCalledWith(['/api/images/tag-back.jpg']);
    expect(del).toHaveBeenCalledWith('/upload/tag-front.jpg');
  });
});
