/**
 * Image URL Utilities
 * Converts R2 direct URLs to authenticated API URLs
 */

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || 'http://localhost:8000';

/**
 * Convert R2 public URL to authenticated API URL
 *
 * @param {string} imageUrl - Original image URL (R2 public URL or API URL)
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
 * // Null/undefined
 * convertToApiUrl(null)
 * // Returns: null
 */
export function convertToApiUrl(imageUrl) {
  if (!imageUrl) return null;

  // Already an API URL (starts with /api/images/)
  if (imageUrl.startsWith('/api/images/')) {
    return `${BACKEND_URL}${imageUrl}`;
  }

  // Already a full API URL (contains /api/images/)
  if (imageUrl.includes('/api/images/')) {
    return imageUrl;
  }

  // R2 public URL (https://images.nj.zexus.co/filename.jpg)
  // Extract filename from URL
  const filename = imageUrl.split('/').pop();

  if (!filename) {
    console.warn('Invalid image URL:', imageUrl);
    return null;
  }

  // Return authenticated API URL
  return `${BACKEND_URL}/api/images/${filename}`;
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
 * Used for deletion and management
 *
 * @param {string} imageUrl - Full image URL
 * @returns {string} - Image key (filename)
 *
 * @example
 * getImageKey("https://images.nj.zexus.co/20251223_070215_abc.jpg")
 * // Returns: "20251223_070215_abc.jpg"
 *
 * getImageKey("/api/images/20251223_070215_abc.jpg")
 * // Returns: "20251223_070215_abc.jpg"
 */
export function getImageKey(imageUrl) {
  if (!imageUrl) return null;
  return imageUrl.split('/').pop();
}
