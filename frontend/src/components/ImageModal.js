import React, { useEffect, useState, useRef } from 'react';
import { Button } from './ui/button';
import { Download, RotateCw } from 'lucide-react';
import { toast } from 'sonner';
import { fetchImageFile } from '../utils/imageUtils';

const ImageModal = ({ imageUrl, onClose, title = "Image Preview", initialRotation = 0, onRotationChange }) => {
  const [imageError, setImageError] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [rotation, setRotation] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const imageRef = useRef(null);
  const scrollYRef = useRef(0); // Persist scroll position across renders

  const persistRotation = (nextRotation) => {
    setRotation(nextRotation);
    if (onRotationChange) {
      Promise.resolve(onRotationChange(nextRotation)).catch(() => {});
    }
  };

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setRotation([0, 90, 180, 270].includes(initialRotation) ? initialRotation : 0);
    setIsDragging(false);
  }, [imageUrl, initialRotation]);

  useEffect(() => {
    const handleEscape = (e) => {
      if (e.key === 'Escape') {
        onClose();
      }
      if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        setRotation(prev => {
          const nextRotation = (prev + 90) % 360;
          if (onRotationChange) {
            Promise.resolve(onRotationChange(nextRotation)).catch(() => {});
          }
          return nextRotation;
        });
      }
      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        setZoom(prev => Math.min(5, prev + 0.25));
      }
      if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        setZoom(prev => Math.max(0.5, prev - 0.25));
      }
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault();
        const panAmount = 50 * zoom;
        if (e.key === 'ArrowUp') setPan(prev => ({ ...prev, y: prev.y + panAmount }));
        if (e.key === 'ArrowDown') setPan(prev => ({ ...prev, y: prev.y - panAmount }));
        if (e.key === 'ArrowLeft') setPan(prev => ({ ...prev, x: prev.x + panAmount }));
        if (e.key === 'ArrowRight') setPan(prev => ({ ...prev, x: prev.x - panAmount }));
      }
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [onClose, onRotationChange, zoom]);

  useEffect(() => {
    // Store current scroll position to prevent scroll-to-top bug
    scrollYRef.current = window.scrollY;
    document.body.style.overflow = 'hidden';
    document.body.style.position = 'fixed';
    document.body.style.top = `-${scrollYRef.current}px`;
    document.body.style.width = '100%';

    return () => {
      // Remove fixed positioning first
      document.body.style.overflow = '';
      document.body.style.position = '';
      document.body.style.top = '';
      document.body.style.width = '';

      // Use requestAnimationFrame + setTimeout to ensure scroll restoration
      // happens AFTER React finishes its re-render and browser processes style changes
      // Also use behavior: 'instant' to override CSS scroll-behavior: smooth
      const savedScrollY = scrollYRef.current;
      requestAnimationFrame(() => {
        setTimeout(() => {
          window.scrollTo({
            top: savedScrollY,
            left: 0,
            behavior: 'instant'
          });
        }, 0);
      });
    };
  }, []);

  const handleWheel = (e) => {
    e.preventDefault();
    const delta = e.deltaY > 0 ? -0.25 : 0.25;
    setZoom(prev => Math.max(0.5, Math.min(5, prev + delta)));
  };

  const handleMouseDown = (e) => {
    if (zoom > 1) {
      setIsDragging(true);
      setDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
    }
  };

  const handleMouseMove = (e) => {
    if (isDragging && zoom > 1) {
      e.preventDefault();
      setPan({ x: e.clientX - dragStart.x, y: e.clientY - dragStart.y });
    }
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    persistRotation(0);
  };

  const zoomIn = () => setZoom(prev => Math.min(5, prev + 0.25));
  const zoomOut = () => setZoom(prev => Math.max(0.5, prev - 0.25));
  const rotateImage = () => setRotation(prev => {
    const nextRotation = (prev + 90) % 360;
    if (onRotationChange) {
      Promise.resolve(onRotationChange(nextRotation)).catch(() => {});
    }
    return nextRotation;
  });
  const downloadImage = async () => {
    const extension = imageUrl.split('?')[0].split('.').pop()?.match(/^[a-z0-9]+$/i)?.[0] || 'jpg';
    const filename = `${String(title || 'image-preview').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'image-preview'}.${extension}`;

    try {
      // imageUrl redirects to R2, which sends no CORS headers, so a plain
      // fetch() cannot read the bytes. The streaming route serves them from our
      // own origin and works for downloads.
      const sourceBlob = await fetchImageFile(imageUrl, filename);
      if (!sourceBlob) throw new Error('Image download failed');
      let downloadBlob = sourceBlob;

      // The saved orientation must also be reflected in the downloaded file,
      // not only in the on-screen CSS transform.
      if (rotation !== 0) {
        const sourceUrl = URL.createObjectURL(sourceBlob);
        const sourceImage = new Image();
        sourceImage.src = sourceUrl;
        await new Promise((resolve, reject) => {
          sourceImage.onload = resolve;
          sourceImage.onerror = reject;
        });
        const quarterTurn = rotation === 90 || rotation === 270;
        const canvas = document.createElement('canvas');
        canvas.width = quarterTurn ? sourceImage.naturalHeight : sourceImage.naturalWidth;
        canvas.height = quarterTurn ? sourceImage.naturalWidth : sourceImage.naturalHeight;
        const context = canvas.getContext('2d');
        context.translate(canvas.width / 2, canvas.height / 2);
        context.rotate((rotation * Math.PI) / 180);
        context.drawImage(sourceImage, -sourceImage.naturalWidth / 2, -sourceImage.naturalHeight / 2);
        downloadBlob = await new Promise((resolve, reject) => {
          canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Could not encode rotated image')), sourceBlob.type || 'image/jpeg', 0.95);
        });
        URL.revokeObjectURL(sourceUrl);
      }

      const blobUrl = URL.createObjectURL(downloadBlob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(blobUrl);
      toast.success('Image downloaded');
    } catch (error) {
      const link = document.createElement('a');
      link.href = imageUrl;
      link.download = filename;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      link.remove();
      toast.info('Opened the image for download');
    }
  };

  if (!imageUrl) return null;

  const transformStyle = {
    transform: `scale(${zoom}) translate(${pan.x}px, ${pan.y}px) rotate(${rotation}deg)`,
    transition: isDragging ? 'none' : 'transform 0.3s ease-out',
    cursor: zoom > 1 ? (isDragging ? 'grabbing' : 'grab') : 'default'
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4"
      onClick={onClose}
    >
      <div
        className="relative max-w-6xl max-h-[90vh] w-full h-full flex flex-col bg-white dark:bg-stone-900 rounded-lg shadow-card-lg overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between p-4 border-b dark:border-stone-700 bg-primary">
          <h3 className="text-xl font-semibold text-white">{title}</h3>
          <div className="flex gap-2">
            <Button onClick={resetView} className="bg-white/20 hover:bg-white/30 text-white px-3 py-2 rounded-lg font-medium text-sm">Reset</Button>
            <Button onClick={rotateImage} title="Rotate image" aria-label="Rotate image" className="bg-white/20 hover:bg-white/30 text-white px-3 py-2 rounded-lg font-medium text-sm"><RotateCw size={16} /></Button>
            <Button onClick={downloadImage} title="Download image" aria-label="Download image" className="bg-white/20 hover:bg-white/30 text-white px-3 py-2 rounded-lg font-medium text-sm"><Download size={16} /></Button>
            <Button onClick={onClose} className="bg-card hover:bg-stone-100 text-stone-800 dark:text-stone-100 px-4 py-2 rounded-lg font-medium">Close</Button>
          </div>
        </div>

        <div
          className="flex-1 overflow-hidden p-4 bg-stone-100 dark:bg-stone-800 flex items-center justify-center relative"
          onWheel={handleWheel}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
        >
          {imageError ? (
            <div className="text-center p-8">
              <div className="text-6xl mb-4">❌</div>
              <h3 className="text-xl font-semibold text-stone-900 dark:text-white mb-2">Image Not Found</h3>
              <p className="text-stone-600 dark:text-stone-400">This image may have been deleted or URL is incorrect.</p>
            </div>
          ) : (
            <div className="relative w-full h-full flex items-center justify-center overflow-hidden">
              <img
                ref={imageRef}
                src={imageUrl}
                alt={title || "Jewellery or voucher image preview"}
                className="max-w-full max-h-full object-contain rounded-lg shadow-lg"
                loading="lazy"
                style={transformStyle}
                onError={() => {
                  setImageError(true);
                  toast.error('Image failed to load - it may have been deleted');
                }}
                draggable={false}
              />
            </div>
          )}
        </div>

        <div className="flex items-center justify-between p-4 border-t dark:border-stone-700 bg-stone-50 dark:bg-stone-900">
          <div className="flex items-center gap-2">
            <Button onClick={zoomOut} disabled={zoom <= 0.5} className="bg-stone-200 dark:bg-stone-700 hover:bg-stone-300 dark:hover:bg-stone-600 text-stone-800 dark:text-white px-3 py-2 rounded font-medium">−</Button>
            <span className="text-sm font-medium text-stone-700 dark:text-stone-300 min-w-[60px] text-center">{Math.round(zoom * 100)}%</span>
            <Button onClick={zoomIn} disabled={zoom >= 5} className="bg-stone-200 dark:bg-stone-700 hover:bg-stone-300 dark:hover:bg-stone-600 text-stone-800 dark:text-white px-3 py-2 rounded font-medium">+</Button>
          </div>
          <div className="flex items-center gap-4">
            <a href={imageUrl} target="_blank" rel="noopener noreferrer" className="text-[#5C4A3F] dark:text-[#CBBBA9] hover:text-[#5C4A3F] dark:hover:text-[#CBBBA9] font-medium">Open in New Tab</a>
            <Button onClick={onClose} className="bg-stone-600 dark:bg-stone-700 hover:bg-stone-700 dark:hover:bg-stone-600 text-white px-6 py-2">Close</Button>
          </div>
        </div>

        <div className="absolute bottom-20 left-1/2 -translate-x-1/2 bg-black/70 text-white px-4 py-2 rounded-full text-xs pointer-events-none">
          ESC: Close | +/-: Zoom | R: Rotate | Arrows: Pan | Drag to pan when zoomed
        </div>
      </div>
    </div>
  );
};

export default ImageModal;
