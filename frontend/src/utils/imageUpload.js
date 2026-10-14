/**
 * Image Upload Utilities
 *
 * Centralized image compression and upload logic.
 * Extracted for reusability across OrderForm, JewelleryEntry, etc.
 *
 * @module utils/imageUpload
 */

import { toast } from 'sonner';
import apiClient from './api';
import { compressImageFile, IMAGE_COMPRESS_OPTIONS } from './imageCompress';

/**
 * Default compression options (single source of truth lives in imageCompress).
 */
export const DEFAULT_COMPRESSION_OPTIONS = { ...IMAGE_COMPRESS_OPTIONS };

/**
 * Maximum images per item/entry
 */
export const MAX_IMAGES_PER_ITEM = 10;

/**
 * Compress an image file. Delegates to the shared helper so every upload path
 * in the app behaves identically. Never throws: returns the original on failure.
 *
 * @param {File} file - Image file to compress
 * @param {Object} options - Compression options (optional)
 * @returns {Promise<File>} Compressed file (or the original)
 */
export async function compressImage(file, options = {}) {
  return compressImageFile(file, options);
}

/**
 * Upload an image to R2 storage
 *
 * @param {File} file - File to upload
 * @param {Object} options - Options including callbacks
 * @param {Function} options.onProgress - Progress callback (optional)
 * @returns {Promise<string|null>} Uploaded image URL or null on failure
 */
export async function uploadImage(file, options = {}) {
  if (!file) return null;

  try {
    const compressedFile = await compressImage(file);

    const formData = new FormData();
    // Use the compressed file directly: browser-image-compression already
    // returns a correctly named File with the right mime type. Re-wrapping it
    // in `new File([...], name, { type: file.type })` mislabelled JPEG output
    // as the original type (e.g. image/heic).
    formData.append('file', compressedFile, compressedFile.name || file.name || 'image.jpg');

    const response = await apiClient.post('/upload', formData, {
      onUploadProgress: options.onProgress
    });

    return response.data.url;
  } catch (error) {
    console.error('Upload error:', error);
    throw error;
  }
}

/**
 * Delete an image from R2 storage
 *
 * @param {string} imageUrl - URL of image to delete
 * @returns {Promise<boolean>} True if deleted successfully
 */
export async function deleteImage(imageUrl) {
  if (!imageUrl) return false;

  try {
    // Extract filename from URL (e.g., "/api/images/filename.jpg" -> "filename.jpg")
    const imageKey = imageUrl.split('/').pop();
    await apiClient.delete(`/upload/${imageKey}`);
    return true;
  } catch (error) {
    console.error('Failed to delete image:', error);
    return false;
  }
}

/**
 * Handle multi-image upload with validation
 *
 * @param {File} file - File to upload
 * @param {string[]} currentImages - Current images array
 * @param {Object} options - Options
 * @param {number} options.maxImages - Maximum images allowed (default: 10)
 * @param {Function} options.onSuccess - Success callback with new URL
 * @param {Function} options.onError - Error callback
 * @returns {Promise<string|null>} Uploaded URL or null
 */
export async function handleImageUpload(file, currentImages = [], options = {}) {
  const maxImages = options.maxImages || MAX_IMAGES_PER_ITEM;

  // Check max images
  if (currentImages.length >= maxImages) {
    const errorMsg = `Maximum ${maxImages} images allowed!`;
    toast.error(errorMsg);
    if (options.onError) options.onError(new Error(errorMsg));
    return null;
  }

  const loadingToastId = toast.loading('Compressing image...');

  try {
    toast.loading('Uploading to cloud...', { id: loadingToastId });

    const imageUrl = await uploadImage(file);

    if (imageUrl) {
      toast.success(`Image ${currentImages.length + 1} uploaded!`, { id: loadingToastId });
      if (options.onSuccess) options.onSuccess(imageUrl);
      return imageUrl;
    }

    throw new Error('Upload returned no URL');
  } catch (error) {
    const errorMsg = error.response?.data?.detail || 'Upload failed';
    toast.error(errorMsg, { id: loadingToastId });
    if (options.onError) options.onError(error);
    return null;
  }
}

/**
 * Remove an image from array and optionally delete from R2
 *
 * @param {string[]} images - Current images array
 * @param {number} indexToRemove - Index of image to remove
 * @param {Object} options - Options
 * @param {boolean} options.deleteFromR2 - Whether to delete from R2 (default: true)
 * @param {Function} options.onSuccess - Success callback with new images array
 * @returns {Promise<string[]>} Updated images array
 */
export async function removeImage(images, indexToRemove, options = {}) {
  const deleteFromR2 = options.deleteFromR2 !== false;
  const imageToDelete = images[indexToRemove];

  // Try to delete from R2 (best effort)
  if (deleteFromR2 && imageToDelete) {
    await deleteImage(imageToDelete);
  }

  const newImages = images.filter((_, i) => i !== indexToRemove);

  if (options.onSuccess) {
    options.onSuccess(newImages);
  }

  return newImages;
}

/**
 * Convert a File to base64 data URL for preview
 *
 * @param {File} file - File to convert
 * @returns {Promise<string>} Base64 data URL
 */
export function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

/**
 * Validate image file
 *
 * @param {File} file - File to validate
 * @param {Object} options - Validation options
 * @param {number} options.maxSizeMB - Maximum file size in MB (default: 10)
 * @param {string[]} options.allowedTypes - Allowed MIME types
 * @returns {Object} { valid: boolean, error: string|null }
 */
export function validateImageFile(file, options = {}) {
  const maxSizeMB = options.maxSizeMB || 10;
  const allowedTypes = options.allowedTypes || ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];

  if (!file) {
    return { valid: false, error: 'No file provided' };
  }

  if (!allowedTypes.includes(file.type)) {
    return { valid: false, error: `File type ${file.type} not allowed. Use: ${allowedTypes.join(', ')}` };
  }

  const sizeMB = file.size / (1024 * 1024);
  if (sizeMB > maxSizeMB) {
    return { valid: false, error: `File size ${sizeMB.toFixed(1)}MB exceeds ${maxSizeMB}MB limit` };
  }

  return { valid: true, error: null };
}

export default {
  DEFAULT_COMPRESSION_OPTIONS,
  MAX_IMAGES_PER_ITEM,
  compressImage,
  uploadImage,
  deleteImage,
  handleImageUpload,
  removeImage,
  fileToBase64,
  validateImageFile
};
