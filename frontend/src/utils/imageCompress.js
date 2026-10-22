/**
 * Universal image compression.
 *
 * ONE helper used by every upload path in the app (stock photos, invoice
 * photos, POS item photos, ledger attachments, supplier cards, AI scanners).
 *
 * Why: shop phones shoot 3-8MB photos. Uncompressed uploads are slow on
 * counter wifi and can exceed proxy body limits (nginx rejected >1MB with a
 * 413 "load error"). Compressing in the browser first makes uploads small and
 * fast, and gives OCR a sane, consistent pixel size.
 *
 * Deliberately has NO imports from utils/api.js so both api.js and
 * imageUpload.js can use it without a circular dependency.
 *
 * @module utils/imageCompress
 */

import imageCompression from 'browser-image-compression';

/**
 * Shared defaults. Tuned for jewellery: keep enough detail for hallmark
 * stamps and invoice text, but stay well under anything a phone produces.
 */
export const IMAGE_COMPRESS_OPTIONS = {
  maxSizeMB: 0.9,
  maxWidthOrHeight: 1800,
  useWebWorker: true,
  quality: 0.82,
  preserveExif: false,
  // Give up after a few passes rather than burning phone battery.
  maxIteration: 8,
};

/** Below this size compression is not worth the CPU / quality loss. */
const SKIP_BELOW_BYTES = 250 * 1024;

/** Formats we must not canvas-re-encode (animation / vector / heic edge cases). */
const NEVER_RECOMPRESS = /^image\/(gif|svg\+xml)$/i;

/**
 * Is this something we can safely shrink?
 * @param {File|Blob} file
 * @returns {boolean}
 */
export function isCompressibleImage(file) {
  return Boolean(
    file &&
    typeof file === 'object' &&
    typeof file.size === 'number' &&
    typeof file.type === 'string' &&
    file.type.toLowerCase().startsWith('image/') &&
    !NEVER_RECOMPRESS.test(file.type)
  );
}

/**
 * Compress an image file. Never throws and never blocks an upload: on any
 * problem it hands back the ORIGINAL file, because a working upload of a big
 * photo beats a failed upload of a small one.
 *
 * @param {File|Blob} file
 * @param {Object} [options] - overrides for IMAGE_COMPRESS_OPTIONS
 * @returns {Promise<File|Blob>} compressed file, or the original on any failure
 */
export async function compressImageFile(file, options = {}) {
  if (!isCompressibleImage(file)) return file;
  if (file.size <= SKIP_BELOW_BYTES) return file;

  try {
    const compressed = await imageCompression(file, { ...IMAGE_COMPRESS_OPTIONS, ...options });
    if (compressed && typeof compressed.size === 'number' && compressed.size < file.size) {
      return compressed;
    }
    // Compression produced something bigger (rare, e.g. tiny PNG) — keep original.
    return file;
  } catch (error) {
    console.warn('[imageCompress] compression failed, uploading original:', error?.message || error);
    return file;
  }
}

/**
 * Rebuild a FormData with every image entry compressed.
 *
 * Non-image entries (json payloads, ids, signatures) are copied through
 * untouched. Filenames are preserved so server-side logging stays meaningful.
 *
 * @param {FormData} formData
 * @param {Object} [options] - compression overrides
 * @returns {Promise<FormData>} new FormData (or the original if we cannot read it)
 */
export async function compressFormDataImages(formData, options = {}) {
  if (!formData || typeof FormData === 'undefined' || !(formData instanceof FormData)) {
    return formData;
  }
  // Older browsers: cannot introspect FormData, so pass it through untouched.
  if (typeof formData.entries !== 'function') return formData;

  const entries = Array.from(formData.entries());
  const hasImage = entries.some(([, value]) => isCompressibleImage(value));
  if (!hasImage) return formData;

  const out = new FormData();
  for (const [key, value] of entries) {
    if (!isCompressibleImage(value)) {
      out.append(key, value);
      continue;
    }
    const compressed = await compressImageFile(value, options);
    // Keep the original filename; let the browser set the (correct) mime type.
    const name = value.name || 'upload.jpg';
    if (compressed && typeof compressed.name === 'string') {
      // imageCompression already returns a correctly-named File.
      out.append(key, compressed, compressed.name || name);
    } else {
      out.append(key, compressed, name);
    }
  }
  return out;
}

export default {
  IMAGE_COMPRESS_OPTIONS,
  isCompressibleImage,
  compressImageFile,
  compressFormDataImages,
};
