import React, { useEffect, useState } from 'react';
import { Button } from './ui/button';
import { toast } from 'sonner';

const ImageModal = ({ imageUrl, onClose, title = "Image Preview" }) => {
  const [imageError, setImageError] = useState(false);
  // Close modal on ESC key
  useEffect(() => {
    const handleEscape = (e) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [onClose]);

  // Prevent body scroll when modal is open
  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = 'unset';
    };
  }, []);

  if (!imageUrl) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-75 p-4"
      onClick={onClose}
    >
      <div
        className="relative max-w-6xl max-h-[90vh] w-full h-full flex flex-col bg-white rounded-lg shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b bg-gradient-to-r from-purple-600 to-pink-600">
          <h3 className="text-xl font-semibold text-white">{title}</h3>
          <Button
            onClick={onClose}
            className="bg-white hover:bg-gray-100 text-gray-800 px-4 py-2 rounded-lg font-medium"
          >
            ✕ Close
          </Button>
        </div>

        {/* Image Container */}
        <div className="flex-1 overflow-auto p-4 bg-gray-100 flex items-center justify-center">
          {imageError ? (
            <div className="text-center p-8">
              <div className="text-6xl mb-4">❌</div>
              <h3 className="text-xl font-semibold text-gray-900 mb-2">Image Not Found</h3>
              <p className="text-gray-600">This image may have been deleted or the URL is incorrect.</p>
            </div>
          ) : (
            <img
              src={imageUrl}
              alt={title || "Jewellery or voucher image preview"}
              className="max-w-full max-h-full object-contain rounded-lg shadow-lg"
              loading="lazy"
              style={{ maxHeight: 'calc(90vh - 120px)' }}
              onError={() => {
                setImageError(true);
                toast.error('Image failed to load - it may have been deleted');
              }}
            />
          )}
        </div>

        {/* Footer with actions */}
        <div className="flex items-center justify-between p-4 border-t bg-gray-50">
          <a
            href={imageUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-blue-600 hover:text-blue-800 font-medium"
          >
            🔗 Open in New Tab
          </a>
          <Button
            onClick={onClose}
            className="bg-gray-600 hover:bg-gray-700 text-white px-6 py-2"
          >
            Close
          </Button>
        </div>
      </div>
    </div>
  );
};

export default ImageModal;
