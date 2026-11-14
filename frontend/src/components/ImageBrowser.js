import React, { useState, useEffect } from 'react';
import { toast } from 'sonner';
import { get } from '../utils/api';
import { Button } from './ui/button';
import { X, ImageIcon, AlertCircle } from 'lucide-react';
import { convertToApiUrl } from '../utils/imageUtils';

const ImageBrowser = ({ onSelectImage, onClose, imageType = 'all' }) => {
  const [images, setImages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('orphaned'); // 'orphaned' | 'all'

  useEffect(() => {
    fetchImages();
  }, []);

  const fetchImages = async () => {
    try {
      setLoading(true);
      const response = await get('/r2-images');
      setImages(response.data.images || []);
    } catch (error) {
      console.error('Error fetching images:', error);
      toast.error('Failed to load images from storage');
    } finally {
      setLoading(false);
    }
  };

  const handleSelectImage = (imageKey) => {
    // Return just the filename (key) - parent will handle URL conversion
    onSelectImage(imageKey);
    onClose();
  };

  const filteredImages = filter === 'orphaned'
    ? images.filter(img => img.is_orphaned)
    : images;

  // Filter by type (voucher vs jewellery)
  const typeFilteredImages = imageType === 'all'
    ? filteredImages
    : filteredImages.filter(img => {
        if (imageType === 'voucher') {
          return img.linked_entries.every(entry => entry.type === 'voucher');
        } else {
          return img.linked_entries.every(entry => entry.type === 'jewellery');
        }
      });

  return (
    <div className="fixed inset-0 bg-black/50 z-[60] flex items-center justify-center p-4">
      <div className="bg-card rounded-card shadow-card-lg max-w-6xl w-full max-h-[90vh] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b">
          <div>
            <h2 className="text-2xl font-bold text-stone-900 dark:text-stone-100">Browse Images</h2>
            <p className="text-sm text-stone-600 dark:text-stone-300 mt-1">
              Select an image from your cloud storage
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 hover:bg-stone-100 rounded-lg transition-colors"
          >
            <X className="w-6 h-6 text-stone-500 dark:text-stone-400" />
          </button>
        </div>

        {/* Filter Tabs */}
        <div className="flex gap-2 px-6 py-4 border-b bg-stone-50">
          <button
            onClick={() => setFilter('orphaned')}
            className={`px-4 py-2 rounded-lg font-medium transition-colors ${
              filter === 'orphaned'
                ? 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C0E1B] dark:text-[#E8D9C4]'
                : 'bg-white text-stone-700 dark:text-stone-300 hover:bg-stone-100'
            }`}
          >
            📦 Orphaned ({images.filter(img => img.is_orphaned).length})
          </button>
          <button
            onClick={() => setFilter('all')}
            className={`px-4 py-2 rounded-lg font-medium transition-colors ${
              filter === 'all'
                ? 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C0E1B] dark:text-[#E8D9C4]'
                : 'bg-white text-stone-700 dark:text-stone-300 hover:bg-stone-100'
            }`}
          >
            🖼️ All Images ({images.length})
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6">
          {loading ? (
            <div className="flex items-center justify-center h-64">
              <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-border"></div>
            </div>
          ) : typeFilteredImages.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-64 text-stone-500 dark:text-stone-400">
              <ImageIcon className="w-16 h-16 mb-4 text-stone-300" />
              <p className="text-lg font-medium">No {filter === 'orphaned' ? 'orphaned ' : ''}images found</p>
              <p className="text-sm mt-2">
                {filter === 'orphaned'
                  ? 'All uploaded images are being used in entries'
                  : 'No images available in storage'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
              {typeFilteredImages.map((image) => (
                <div
                  key={image.key}
                  className="group relative cursor-pointer rounded-lg overflow-hidden border-2 border-stone-200 hover:border-border transition-colors hover:shadow-lg"
                  onClick={() => handleSelectImage(image.key)}
                >
                  <img
                    src={convertToApiUrl(image.key)}
                    alt={image.key}
                    className="w-full h-48 object-cover"
                    onError={(e) => {
                      e.target.src = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="200" height="200"%3E%3Crect fill="%23f0f0f0" width="200" height="200"/%3E%3Ctext fill="%23999" x="50%25" y="50%25" text-anchor="middle" dy=".3em"%3EImage%3C/text%3E%3C/svg%3E';
                    }}
                  />
                  <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center text-white p-2">
                    <p className="text-xs font-medium text-center mb-2 truncate w-full">
                      {image.key}
                    </p>
                    <p className="text-xs mb-1">{image.size_mb} MB</p>
                    {image.is_orphaned ? (
                      <span className="bg-[#B58A3A] text-white text-xs px-2 py-1 rounded">
                        Orphaned
                      </span>
                    ) : (
                      <span className="bg-[hsl(var(--success))] text-white text-xs px-2 py-1 rounded">
                        In Use ({image.entry_count})
                      </span>
                    )}
                    <Button className="mt-2 bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] text-xs px-3 py-1">
                      Select Image
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer Info */}
        {!loading && typeFilteredImages.length > 0 && (
          <div className="px-6 py-4 bg-stone-50 border-t flex items-center justify-between">
            <div className="flex items-center gap-4 text-sm text-stone-600 dark:text-stone-300">
              <span>📊 Total: {typeFilteredImages.length} images</span>
              <span>📦 Orphaned: {typeFilteredImages.filter(img => img.is_orphaned).length}</span>
            </div>
            <Button onClick={onClose} className="bg-stone-200 hover:bg-stone-300 text-stone-700 dark:text-stone-300">
              Cancel
            </Button>
          </div>
        )}
      </div>
    </div>
  );
};

export default ImageBrowser;
