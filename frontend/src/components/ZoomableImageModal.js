import React, { useEffect, useState, useRef, useCallback } from 'react';
import { Button } from './ui/button';
import { toast } from 'sonner';
import {
  ZoomIn,
  ZoomOut,
  RotateCw,
  Download,
  X,
  Maximize2,
  Restart
} from 'lucide-react';

const ZoomableImageModal = ({ imageUrl, onClose, title = "Image Preview" }) => {
  const [imageError, setImageError] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const containerRef = useRef(null);
  const imageRef = useRef(null);

  // Reset zoom and position
  const resetView = useCallback(() => {
    setZoom(1);
    setRotation(0);
    setPosition({ x: 0, y: 0 });
  }, []);

  // Zoom functions
  const zoomIn = useCallback(() => {
    setZoom(prev => Math.min(prev + 0.25, 5));
  }, []);

  const zoomOut = useCallback(() => {
    setZoom(prev => Math.max(prev - 0.25, 0.5));
  }, []);

  // Rotate function
  const rotate = useCallback(() => {
    setRotation(prev => (prev + 90) % 360);
  }, []);

  // Download image
  const downloadImage = useCallback(async () => {
    try {
      const response = await fetch(imageUrl);
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `image-${Date.now()}.jpg`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
      toast.success('Image downloaded successfully!');
    } catch (error) {
      // If direct download fails, try opening in new tab
      window.open(imageUrl, '_blank');
    }
  }, [imageUrl]);

  // Handle mouse wheel zoom
  const handleWheel = useCallback((e) => {
    e.preventDefault();
    if (e.deltaY < 0) {
      zoomIn();
    } else {
      zoomOut();
    }
  }, [zoomIn, zoomOut]);

  // Handle drag start
  const handleMouseDown = useCallback((e) => {
    if (zoom > 1) {
      setIsDragging(true);
      setDragStart({
        x: e.clientX - position.x,
        y: e.clientY - position.y
      });
    }
  }, [zoom, position]);

  // Handle drag move
  const handleMouseMove = useCallback((e) => {
    if (isDragging) {
      e.preventDefault();
      setPosition({
        x: e.clientX - dragStart.x,
        y: e.clientY - dragStart.y
      });
    }
  }, [isDragging, dragStart]);

  // Handle drag end
  const handleMouseUp = useCallback(() => {
    setIsDragging(false);
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e) => {
      switch (e.key) {
        case 'Escape':
          onClose();
          break;
        case '+':
        case '=':
          zoomIn();
          break;
        case '-':
        case '_':
          zoomOut();
          break;
        case 'r':
        case 'R':
          rotate();
          break;
        case '0':
          resetView();
          break;
        case 'ArrowUp':
          e.preventDefault();
          setPosition(prev => ({ ...prev, y: prev.y + 50 }));
          break;
        case 'ArrowDown':
          e.preventDefault();
          setPosition(prev => ({ ...prev, y: prev.y - 50 }));
          break;
        case 'ArrowLeft':
          e.preventDefault();
          setPosition(prev => ({ ...prev, x: prev.x + 50 }));
          break;
        case 'ArrowRight':
          e.preventDefault();
          setPosition(prev => ({ ...prev, x: prev.x - 50 }));
          break;
        default:
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, zoomIn, zoomOut, rotate, resetView]);

  // Prevent body scroll when modal is open
  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = 'unset';
    };
  }, []);

  // Clean up drag event listeners
  useEffect(() => {
    if (isDragging) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
      return () => {
        window.removeEventListener('mousemove', handleMouseMove);
        window.removeEventListener('mouseup', handleMouseUp);
      };
    }
  }, [isDragging, handleMouseMove, handleMouseUp]);

  if (!imageUrl) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="relative w-full h-full flex flex-col bg-white dark:bg-gray-900 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header - Mobile Optimized */}
        <div className="flex items-center justify-between px-3 py-2 sm:px-4 sm:py-3 bg-gradient-to-r from-purple-600 to-pink-600 dark:from-purple-800 dark:to-pink-800 shrink-0">
          <h3 className="text-sm sm:text-lg font-semibold text-white truncate pr-2 max-w-[200px] sm:max-w-xs">{title}</h3>
          <div className="flex items-center gap-1 sm:gap-2">
            <Button
              onClick={downloadImage}
              className="bg-white/20 hover:bg-white/30 text-white p-2 sm:px-3 sm:py-2 rounded-lg text-sm backdrop-blur-sm touch-manipulation"
              title="Download image"
            >
              <Download className="w-4 h-4 sm:mr-1 sm:w-4 sm:h-4" />
              <span className="hidden sm:inline text-sm">Download</span>
            </Button>
            <Button
              onClick={onClose}
              className="bg-white hover:bg-gray-100 dark:bg-gray-200 dark:hover:bg-gray-300 text-gray-800 dark:text-gray-900 p-2 sm:px-3 sm:py-2 rounded-lg text-sm font-medium touch-manipulation"
              title="Close (ESC)"
            >
              <X className="w-4 h-4 sm:mr-1 sm:w-4 sm:h-4" />
              <span className="hidden sm:inline text-sm">Close</span>
            </Button>
          </div>
        </div>

        {/* Toolbar - Horizontal Scroll on Mobile */}
        <div className="flex items-center justify-between px-2 sm:px-3 py-2 border-b dark:border-gray-700 bg-gray-50 dark:bg-gray-800 shrink-0 gap-2 overflow-x-auto">
          <div className="flex items-center gap-1 sm:gap-2">
            <Button
              onClick={zoomOut}
              disabled={zoom <= 0.5}
              className="p-2 sm:p-2 bg-white dark:bg-gray-700 hover:bg-gray-100 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed touch-manipulation shrink-0"
              title="Zoom out"
            >
              <ZoomOut className="w-4 h-4" />
            </Button>
            <span className="px-2 sm:px-3 py-1 bg-white dark:bg-gray-700 rounded-lg text-xs sm:text-sm font-medium text-gray-700 dark:text-gray-200 min-w-[50px] sm:min-w-[60px] text-center shrink-0">
              {Math.round(zoom * 100)}%
            </span>
            <Button
              onClick={zoomIn}
              disabled={zoom >= 5}
              className="p-2 sm:p-2 bg-white dark:bg-gray-700 hover:bg-gray-100 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed touch-manipulation shrink-0"
              title="Zoom in"
            >
              <ZoomIn className="w-4 h-4" />
            </Button>
            <Button
              onClick={rotate}
              className="p-2 sm:p-2 bg-white dark:bg-gray-700 hover:bg-gray-100 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 rounded-lg touch-manipulation shrink-0"
              title="Rotate"
            >
              <RotateCw className="w-4 h-4" />
            </Button>
            <Button
              onClick={resetView}
              className="p-2 sm:p-2 bg-white dark:bg-gray-700 hover:bg-gray-100 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 rounded-lg touch-manipulation shrink-0"
              title="Reset"
            >
              <Restart className="w-4 h-4" />
            </Button>
          </div>
          <div className="text-[10px] sm:text-xs text-gray-500 dark:text-gray-400 whitespace-nowrap shrink-0">
            {zoom > 1 ? 'Drag to pan' : 'Scroll to zoom'}
          </div>
        </div>

        {/* Image Container */}
        <div
          ref={containerRef}
          className="flex-1 overflow-hidden bg-gray-100 dark:bg-gray-950 flex items-center justify-center relative cursor-grab active:cursor-grabbing"
          onWheel={handleWheel}
        >
          {imageError ? (
            <div className="text-center p-8">
              <div className="text-6xl mb-4">❌</div>
              <h3 className="text-xl font-semibold text-gray-900 dark:text-gray-100 mb-2">Image Not Found</h3>
              <p className="text-gray-600 dark:text-gray-400">This image may have been deleted or the URL is incorrect.</p>
            </div>
          ) : (
            <div
              className="transition-transform duration-200 ease-out"
              style={{
                transform: `scale(${zoom}) translate(${position.x}px, ${position.y}px) rotate(${rotation}deg)`,
                transformOrigin: 'center center',
                cursor: zoom > 1 ? (isDragging ? 'grabbing' : 'grab') : 'default'
              }}
              onMouseDown={handleMouseDown}
            >
              <img
                ref={imageRef}
                src={imageUrl}
                alt={title || "Jewellery or voucher image preview"}
                className="max-w-full max-h-[calc(100vh-140px)] sm:max-h-[calc(100vh-140px)] object-contain rounded-lg shadow-lg pointer-events-none"
                loading="lazy"
                draggable={false}
                onClick={() => {
                  // Tap to zoom: if at 1x, zoom to 2x; if > 1x, reset to 1x
                  if (zoom === 1) {
                    setZoom(2);
                  } else {
                    setZoom(1);
                    setPosition({ x: 0, y: 0 });
                  }
                }}
                onError={() => {
                  setImageError(true);
                  toast.error('Image failed to load - it may have been deleted');
                }}
              />
            </div>
          )}
        </div>

        {/* Footer with shortcuts - Hidden on mobile for space */}
        <div className="hidden sm:flex items-center justify-between px-3 py-2 border-t dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-xs text-gray-500 dark:text-gray-400 shrink-0">
          <div className="flex flex-wrap gap-2">
            <span><kbd className="px-1.5 py-0.5 bg-gray-200 dark:bg-gray-700 rounded text-[10px]">ESC</kbd> Close</span>
            <span><kbd className="px-1.5 py-0.5 bg-gray-200 dark:bg-gray-700 rounded text-[10px]">+/-</kbd> Zoom</span>
            <span><kbd className="px-1.5 py-0.5 bg-gray-200 dark:bg-gray-700 rounded text-[10px]">R</kbd> Rotate</span>
          </div>
          <a
            href={imageUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-blue-600 dark:text-blue-400 hover:underline font-medium flex items-center gap-1 text-xs"
          >
            <Maximize2 className="w-3 h-3" />
            Open in New Tab
          </a>
        </div>
      </div>
    </div>
  );
};

export default ZoomableImageModal;
