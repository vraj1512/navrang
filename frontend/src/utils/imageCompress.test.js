/**
 * Universal image compression.
 *
 * The critical property being locked in here is that compression is INVISIBLE
 * and SAFE: it must never corrupt a multipart form, and it must never be the
 * reason an upload fails. A shop worker mid-invoice must not see a new error
 * because of a performance optimisation.
 */

import imageCompression from 'browser-image-compression';
import {
  compressFormDataImages,
  compressImageFile,
  isCompressibleImage,
} from './imageCompress';

jest.mock('browser-image-compression', () => ({
  __esModule: true,
  default: jest.fn(),
}));

const makeFile = (name, type, bytes) =>
  new File([new Uint8Array(bytes)], name, { type });

const bigImage = () => makeFile('card.jpg', 'image/jpeg', 400 * 1024);
const smallImage = () => makeFile('tiny.jpg', 'image/jpeg', 10 * 1024);

beforeEach(() => {
  imageCompression.mockReset();
});

describe('isCompressibleImage', () => {
  it('accepts photos', () => {
    expect(isCompressibleImage(makeFile('a.jpg', 'image/jpeg', 10))).toBe(true);
    expect(isCompressibleImage(makeFile('a.png', 'image/png', 10))).toBe(true);
  });

  it('refuses formats that must not be re-encoded', () => {
    expect(isCompressibleImage(makeFile('a.gif', 'image/gif', 10))).toBe(false);
    expect(isCompressibleImage(makeFile('a.svg', 'image/svg+xml', 10))).toBe(false);
  });

  it('refuses non-images and junk', () => {
    expect(isCompressibleImage(makeFile('a.pdf', 'application/pdf', 10))).toBe(false);
    expect(isCompressibleImage(null)).toBe(false);
    expect(isCompressibleImage({})).toBe(false);
    expect(isCompressibleImage('not-a-file')).toBe(false);
  });
});

describe('compressImageFile', () => {
  it('does not bother compressing a file that is already small', async () => {
    const file = smallImage();
    await expect(compressImageFile(file)).resolves.toBe(file);
    expect(imageCompression).not.toHaveBeenCalled();
  });

  it('returns the compressed file when it is smaller', async () => {
    const compressed = makeFile('card.jpg', 'image/jpeg', 50 * 1024);
    imageCompression.mockResolvedValue(compressed);
    await expect(compressImageFile(bigImage())).resolves.toBe(compressed);
  });

  it('keeps the original when compression makes the file bigger', async () => {
    const file = bigImage();
    imageCompression.mockResolvedValue(makeFile('card.jpg', 'image/jpeg', 900 * 1024));
    await expect(compressImageFile(file)).resolves.toBe(file);
  });

  it('falls back to the original instead of throwing', async () => {
    // A broken image must never block the upload — a big photo that uploads
    // beats a small one that fails.
    imageCompression.mockRejectedValue(new Error('canvas exploded'));
    const file = bigImage();
    await expect(compressImageFile(file)).resolves.toBe(file);
  });

  it('ignores non-image files entirely', async () => {
    const pdf = makeFile('invoice.pdf', 'application/pdf', 500 * 1024);
    await expect(compressImageFile(pdf)).resolves.toBe(pdf);
    expect(imageCompression).not.toHaveBeenCalled();
  });
});

describe('compressFormDataImages', () => {
  it('preserves every non-image field exactly', async () => {
    imageCompression.mockResolvedValue(makeFile('card.jpg', 'image/jpeg', 40 * 1024));

    const form = new FormData();
    form.append('item_id', 'abc-123');
    form.append('note', 'antique jadau');
    form.append('file', bigImage(), 'card.jpg');

    const out = await compressFormDataImages(form);

    expect(out.get('item_id')).toBe('abc-123');
    expect(out.get('note')).toBe('antique jadau');
    expect(out.get('file').name).toBe('card.jpg');
    expect(out.get('file').size).toBe(40 * 1024);
  });

  it('returns the same form untouched when there is no image', async () => {
    const form = new FormData();
    form.append('item_id', 'abc-123');

    await expect(compressFormDataImages(form)).resolves.toBe(form);
    expect(imageCompression).not.toHaveBeenCalled();
  });

  it('never throws, even if compression blows up', async () => {
    imageCompression.mockRejectedValue(new Error('boom'));

    const form = new FormData();
    form.append('file', bigImage(), 'card.jpg');

    const out = await compressFormDataImages(form);
    expect(out.get('file').size).toBe(400 * 1024);
  });

  it('passes through values that are not FormData', async () => {
    const payload = { already: 'json' };
    await expect(compressFormDataImages(payload)).resolves.toBe(payload);
  });
});
