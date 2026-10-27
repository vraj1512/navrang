/**
 * Image URL Utilities
 * Converts R2 direct URLs to authenticated API URLs
 */

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || 'http://localhost:8000';

/**
 * Extract filename from any image URL format
 * Handles: R2 URLs, API URLs, relative paths, just filenames
 *
 * @param {string} imageUrl - Any image URL format
 * @returns {string} - Just the filename
 *
 * @example
 * extractFilename("https://images.nj.zexus.co/file.jpg") // "file.jpg"
 * extractFilename("/api/images/file.jpg") // "file.jpg"
 * extractFilename("/uploads/file.jpg") // "file.jpg"
 * extractFilename("file.jpg") // "file.jpg"
 */
function extractFilename(imageUrl) {
  if (!imageUrl) return null;

  // If it's an API URL, extract filename from the path
  if (imageUrl.includes('/api/images/')) {
    // Extract everything after /api/images/
    const parts = imageUrl.split('/api/images/');
    return parts[parts.length - 1];
  }

  // For all other formats, just get the last part after the last /
  const filename = imageUrl.split('/').pop();

  // Remove any query parameters
  return filename.split('?')[0];
}

/**
 * Convert R2 public URL to authenticated API URL
 *
 * @param {string} imageUrl - Original image URL (R2 public URL, API URL, or filename)
 * @returns {string} - Authenticated API URL
 *
 * @example
 * // Old R2 URL
 * convertToApiUrl("https://images.nj.zexus.co/20251223_070215_abc.jpg")
 * // Returns: "http://localhost:8000/api/images/20251223_070215_abc.jpg"
 *
 * // Already API URL
 * convertToApiUrl("/api/images/file.jpg")
 * // Returns: "http://localhost:8000/api/images/file.jpg"
 *
 * // Relative path (old format)
 * convertToApiUrl("/uploads/file.jpg")
 * // Returns: "http://localhost:8000/api/images/file.jpg"
 *
 * // Just filename
 * convertToApiUrl("file.jpg")
 * // Returns: "http://localhost:8000/api/images/file.jpg"
 *
 * // Null/undefined
 * convertToApiUrl(null)
 * // Returns: null
 */
export function convertToApiUrl(imageUrl) {
  if (!imageUrl) return null;

  try {
    // Extract just the filename (handles all formats)
    const filename = extractFilename(imageUrl);

    if (!filename) {
      console.warn('Could not extract filename from URL:', imageUrl);
      return null;
    }

    // Return authenticated API URL with just the filename
    return `${BACKEND_URL}/api/images/${filename}`;
  } catch (error) {
    console.error('Error converting image URL:', imageUrl, error);
    return null;
  }
}

/**
 * Fetch the actual bytes of a stored image.
 *
 * convertToApiUrl points at /api/images/{key}, which redirects to a presigned R2
 * URL. R2 answers without CORS headers, so a browser can render that URL in an
 * <img> but cannot read it: fetch(), canvas.toBlob() and Web Share file
 * attachments all fail. /api/images/{key}/file streams the bytes from our own
 * origin instead. Use this whenever the bytes themselves are needed.
 */
export async function fetchImageFile(imageUrl, filename = 'photo.jpg') {
  const key = extractFilename(imageUrl);
  if (!key) return null;
  try {
    const response = await fetch(`${BACKEND_URL}/api/images/${encodeURIComponent(key)}/file`, {
      credentials: 'include',
    });
    if (!response.ok) return null;
    const blob = await response.blob();
    if (!blob.type.startsWith('image/')) return null;
    return new File([blob], filename, { type: blob.type });
  } catch {
    return null;
  }
}

/**
 * Convert array of R2 URLs to API URLs
 *
 * @param {string[]} imageUrls - Array of image URLs
 * @returns {string[]} - Array of authenticated API URLs
 */
export function convertToApiUrls(imageUrls) {
  if (!imageUrls || !Array.isArray(imageUrls)) return [];
  return imageUrls.map(url => convertToApiUrl(url)).filter(url => url !== null);
}

/**
 * Get image key from URL (filename only)
 * Used for deletion and R2 management
 *
 * @param {string} imageUrl - Full image URL (any format)
 * @returns {string} - Image key (filename only, for R2 operations)
 *
 * @example
 * getImageKey("https://images.nj.zexus.co/20251223_070215_abc.jpg")
 * // Returns: "20251223_070215_abc.jpg"
 *
 * getImageKey("/api/images/20251223_070215_abc.jpg")
 * // Returns: "20251223_070215_abc.jpg"
 *
 * getImageKey("/uploads/file.jpg")
 * // Returns: "file.jpg"
 */
export function getImageKey(imageUrl) {
  if (!imageUrl) return null;
  return extractFilename(imageUrl);
}
