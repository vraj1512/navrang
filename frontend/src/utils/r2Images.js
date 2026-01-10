/**
 * 🔒 SECURE R2 Image Access Utilities
 * 
 * Handles fetching signed URLs for private R2 images/PDFs
 * Works with httpOnly cookie authentication (no JWT needed)
 */

import { get, post } from './api';

/**
 * Get a temporary signed URL for a single R2 file
 * 
 * @param {string} fileUrl - R2 file URL or object key
 * @param {number} expiresIn - URL validity in seconds (default: 1 hour)
 * @returns {Promise<string>} Temporary signed URL
 * 
 * @example
 * const signedUrl = await getSignedImageUrl('uploads/orders/design123.jpg');
 * <img src={signedUrl} alt="Design" />
 */
export async function getSignedImageUrl(fileUrl, expiresIn = 3600) {
    try {
        const response = await get(
            `/files/signed-url?file_url=${encodeURIComponent(fileUrl)}&expires_in=${expiresIn}`
        );
        return response.data.url;
    } catch (error) {
        console.error('Failed to get signed URL:', error);
        throw error;
    }
}

/**
 * Get signed URLs for multiple files at once (batch operation)
 * More efficient than calling getSignedImageUrl multiple times
 * 
 * @param {string[]} fileUrls - Array of R2 file URLs or object keys (max 50)
 * @param {number} expiresIn - URL validity in seconds
 * @returns {Promise<Object[]>} Array of {url, object_key} objects
 * 
 * @example
 * const signedUrls = await getSignedImageUrlsBatch([
 *   'uploads/orders/design1.jpg',
 *   'uploads/orders/design2.jpg'
 * ]);
 * // Returns: [
 * //   { url: 'https://...signature1', object_key: 'uploads/orders/design1.jpg' },
 * //   { url: 'https://...signature2', object_key: 'uploads/orders/design2.jpg' }
 * // ]
 */
export async function getSignedImageUrlsBatch(fileUrls, expiresIn = 3600) {
    if (!fileUrls || fileUrls.length === 0) {
        return [];
    }

    if (fileUrls.length > 50) {
        throw new Error('Maximum 50 files per batch request');
    }

    try {
        const response = await post('/files/signed-urls/batch', {
            file_urls: fileUrls,
            expires_in: expiresIn
        });
        return response.data.urls;
    } catch (error) {
        console.error('Failed to get batch signed URLs:', error);
        throw error;
    }
}

/**
 * React Hook for loading signed image URLs
 * Automatically fetches signed URLs when file list changes
 * 
 * @param {string[]} fileUrls - Array of R2 file URLs
 * @param {number} expiresIn - URL validity in seconds
 * @returns {Object} { signedUrls, loading, error }
 * 
 * @example
 * function OrderImages({ designImages }) {
 *   const { signedUrls, loading, error } = useSignedImages(designImages);
 * 
 *   if (loading) return <Spinner />;
 *   if (error) return <Error />;
 * 
 *   return signedUrls.map((url, i) => (
 *     <img key={i} src={url.url} alt="Design" />
 *   ));
 * }
 */
export function useSignedImages(fileUrls, expiresIn = 3600) {
    const [signedUrls, setSignedUrls] = React.useState([]);
    const [loading, setLoading] = React.useState(true);
    const [error, setError] = React.useState(null);

    React.useEffect(() => {
        async function loadSignedUrls() {
            if (!fileUrls || fileUrls.length === 0) {
                setSignedUrls([]);
                setLoading(false);
                return;
            }

            try {
                setLoading(true);
                setError(null);

                const urls = await getSignedImageUrlsBatch(fileUrls, expiresIn);
                setSignedUrls(urls);
            } catch (err) {
                console.error('Error loading signed URLs:', err);
                setError(err);
            } finally {
                setLoading(false);
            }
        }

        loadSignedUrls();
    }, [fileUrls, expiresIn]);

    return { signedUrls, loading, error };
}

/**
 * Download a file from R2 using signed URL
 * 
 * @param {string} fileUrl - R2 file URL or object key
 * @param {string} downloadFilename - Filename for download
 * 
 * @example
 * await downloadR2File('uploads/vouchers/receipt123.pdf', 'receipt-NJ-2026-0100.pdf');
 */
export async function downloadR2File(fileUrl, downloadFilename) {
    try {
        // Get signed URL
        const signedUrl = await getSignedImageUrl(fileUrl, 300); // 5 min expiry for downloads

        // Trigger download
        const link = document.createElement('a');
        link.href = signedUrl;
        link.download = downloadFilename || fileUrl.split('/').pop();
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);

    } catch (error) {
        console.error('Failed to download file:', error);
        throw error;
    }
}

/**
 * Check if a URL is an R2 URL that needs signing
 * 
 * @param {string} url - URL to check
 * @returns {boolean} True if URL is from R2 storage
 */
export function isR2Url(url) {
    if (!url) return false;
    return url.includes('.r2.dev') || 
           url.includes('.r2.cloudflarestorage.com') ||
           url.startsWith('uploads/'); // Object keys without domain
}

/**
 * Helper: Convert array of R2 URLs to signed URLs
 * Useful for transforming backend responses
 * 
 * @param {string[]} urls - Array of R2 URLs
 * @returns {Promise<string[]>} Array of signed URLs (same order)
 * 
 * @example
 * const order = await getOrder(orderId);
 * const signedDesignUrls = await convertToSignedUrls(order.items[0].design_images);
 */
export async function convertToSignedUrls(urls) {
    if (!urls || urls.length === 0) return [];

    const signedData = await getSignedImageUrlsBatch(urls);
    return signedData.map(item => item.url);
}

// Export React hook dependency
import React from 'react';
