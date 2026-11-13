import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft, ChevronRight, Download, ImageOff, Minus, Plus, RefreshCw, RotateCw, X,
} from 'lucide-react';
import { toast } from 'sonner';

const SUPPORTED_ROTATIONS = [0, 90, 180, 270];

function normalizeImages(images) {
  const seen = new Set();
  return (images || []).map((entry) => {
    if (typeof entry === 'string') return { url: entry, rotation: 0 };
    return {
      url: entry?.url || entry?.reference,
      rotation: Number(entry?.rotation),
    };
  }).filter((entry) => {
    if (!entry.url || seen.has(entry.url)) return false;
    seen.add(entry.url);
    return true;
  }).map((entry) => ({
    ...entry,
    rotation: SUPPORTED_ROTATIONS.includes(entry.rotation) ? entry.rotation : 0,
  }));
}

function filenameFor(title, index, url) {
  const sourceExtension = url.split('?')[0].split('.').pop()?.match(/^[a-z0-9]+$/i)?.[0] || 'jpg';
  const safeTitle = String(title || 'jewellery-image').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'jewellery-image';
  return `${safeTitle}-photo-${index + 1}.${sourceExtension}`;
}

async function rotateBlob(blob, rotation) {
  if (!rotation) return blob;
  const sourceUrl = URL.createObjectURL(blob);
  try {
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
    return await new Promise((resolve, reject) => {
      canvas.toBlob((result) => result ? resolve(result) : reject(new Error('Could not encode rotated image')), blob.type || 'image/jpeg', 0.95);
    });
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
}

export default function StockImageViewer({
  images,
  title,
  subtitle,
  onClose,
  footer,
  imageOverlay,
  initialIndex = 0,
  onRotationChange,
}) {
  const normalizedImages = useMemo(() => normalizeImages(images), [images]);
  const [index, setIndex] = useState(0);
  const [failedImages, setFailedImages] = useState(() => new Set());
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [rotationOverrides, setRotationOverrides] = useState({});
  const [showHint, setShowHint] = useState(true);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  // On a phone the natural gesture is Back. Without a history entry that leaves
  // the page entirely, so the photo viewer claims one and Back closes it.
  useEffect(() => {
    window.history.pushState({ njImageViewer: true }, '');
    const onPop = () => closeRef.current?.();
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      if (window.history.state?.njImageViewer) window.history.back();
    };
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setShowHint(false), 4000);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    const boundedIndex = Math.min(Math.max(initialIndex, 0), Math.max(normalizedImages.length - 1, 0));
    setIndex(boundedIndex);
    setFailedImages(new Set());
    setRotationOverrides({});
  }, [initialIndex, normalizedImages]);

  const currentImage = normalizedImages[index];
  const currentRotation = currentImage
    ? (rotationOverrides[currentImage.url] ?? currentImage.rotation)
    : 0;
  const currentFailed = currentImage ? failedImages.has(currentImage.url) : false;

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setDragging(false);
  }, [currentImage?.url]);

  function move(direction) {
    setIndex((current) => (current + direction + normalizedImages.length) % normalizedImages.length);
  }

  function rotateCurrentImage() {
    if (!currentImage) return;
    const nextRotation = (currentRotation + 90) % 360;
    setRotationOverrides((current) => ({ ...current, [currentImage.url]: nextRotation }));
    if (onRotationChange) {
      Promise.resolve(onRotationChange(nextRotation, index, currentImage)).catch(() => {});
    }
  }

  useEffect(() => {
    if (!normalizedImages.length) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
      if (event.key === '+' || event.key === '=') {
        event.preventDefault();
        setZoom((current) => Math.min(5, current + 0.25));
      }
      if (event.key === '-' || event.key === '_') {
        event.preventDefault();
        setZoom((current) => Math.max(0.5, current - 0.25));
      }
      if (event.key === 'r' || event.key === 'R') {
        event.preventDefault();
        rotateCurrentImage();
      }
      if (normalizedImages.length > 1 && event.key === 'ArrowLeft') {
        event.preventDefault();
        move(-1);
      }
      if (normalizedImages.length > 1 && event.key === 'ArrowRight') {
        event.preventDefault();
        move(1);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  useEffect(() => {
    if (!normalizedImages.length) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previousOverflow; };
  }, [normalizedImages.length]);

  if (!normalizedImages.length || !currentImage) return null;

  function resetView() {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    if (rotationOverrides[currentImage.url] !== undefined) {
      setRotationOverrides((current) => {
        const next = { ...current };
        delete next[currentImage.url];
        return next;
      });
      if (onRotationChange) {
        Promise.resolve(onRotationChange(currentImage.rotation, index, currentImage)).catch(() => {});
      }
    }
  }

  function handleWheel(event) {
    event.preventDefault();
    setZoom((current) => Math.max(0.5, Math.min(5, current + (event.deltaY > 0 ? -0.25 : 0.25))));
  }

  function handleMouseDown(event) {
    if (zoom <= 1) return;
    setDragging(true);
    setDragStart({ x: event.clientX - pan.x, y: event.clientY - pan.y });
  }

  function handleMouseMove(event) {
    if (!dragging || zoom <= 1) return;
    event.preventDefault();
    setPan({ x: event.clientX - dragStart.x, y: event.clientY - dragStart.y });
  }

  async function downloadCurrentImage() {
    const filename = filenameFor(title, index, currentImage.url);
    try {
      const response = await fetch(currentImage.url, { credentials: 'include' });
      if (!response.ok) throw new Error('Image download failed');
      const sourceBlob = await response.blob();
      const outputBlob = await rotateBlob(sourceBlob, currentRotation);
      const blobUrl = URL.createObjectURL(outputBlob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(blobUrl);
      toast.success('Image downloaded');
    } catch {
      const link = document.createElement('a');
      link.href = currentImage.url;
      link.download = filename;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      link.remove();
      toast.info('Opened the image for download');
    }
  }

  const transformStyle = {
    transform: `scale(${zoom}) translate(${pan.x}px, ${pan.y}px) rotate(${currentRotation}deg)`,
    transition: dragging ? 'none' : 'transform 0.2s ease-out',
    cursor: zoom > 1 ? (dragging ? 'grabbing' : 'grab') : 'default',
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/85 p-2 sm:p-5" role="presentation" onClick={onClose}>
      <span aria-hidden className={`pointer-events-none absolute left-1/2 top-4 z-10 -translate-x-1/2 rounded-full bg-white/95 px-4 py-2 text-center text-xs font-semibold text-[#5C0E1B] shadow-lg transition-opacity duration-700 ${showHint ? 'opacity-100' : 'opacity-0'}`}>
        Tap ✕ or press Back to close
      </span>
      <div className="flex max-h-[96dvh] w-full max-w-5xl flex-col overflow-hidden rounded-lg bg-card shadow-card-lg" role="dialog" aria-modal="true" aria-label={title || 'Jewellery photos'} onClick={(event) => event.stopPropagation()}>
        <header className="flex min-h-14 items-center justify-between gap-3 border-b border-[#E7D9BE] px-3 py-2 sm:px-4">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-[#241813] sm:text-base">{title || 'Jewellery photos'}</h2>
            {subtitle && <p className="mt-0.5 truncate text-xs text-[#75665D]">{subtitle}</p>}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <span className="mr-1 min-w-12 text-center text-xs font-semibold tabular-nums text-[#75665D]">{index + 1} / {normalizedImages.length}</span>
            <button type="button" onClick={() => setZoom((current) => Math.max(0.5, current - 0.25))} disabled={zoom <= 0.5} className="grid h-10 w-10 place-items-center rounded-md text-[#5C4A3F] hover:bg-[#F7F4EF] disabled:opacity-35" aria-label="Zoom out" title="Zoom out"><Minus size={17} /></button>
            <span className="hidden min-w-12 text-center text-xs font-semibold tabular-nums text-[#75665D] sm:inline">{Math.round(zoom * 100)}%</span>
            <button type="button" onClick={() => setZoom((current) => Math.min(5, current + 0.25))} disabled={zoom >= 5} className="grid h-10 w-10 place-items-center rounded-md text-[#5C4A3F] hover:bg-[#F7F4EF] disabled:opacity-35" aria-label="Zoom in" title="Zoom in"><Plus size={17} /></button>
            <button type="button" onClick={rotateCurrentImage} className="grid h-10 w-10 place-items-center rounded-md text-[#5C4A3F] hover:bg-[#F7F4EF]" aria-label="Rotate image" title={`Rotate image${currentRotation ? ` · ${currentRotation}°` : ''}`}><RotateCw size={17} /></button>
            <button type="button" onClick={downloadCurrentImage} className="grid h-10 w-10 place-items-center rounded-md text-[#5C4A3F] hover:bg-[#F7F4EF]" aria-label="Download image" title="Download image"><Download size={17} /></button>
            <button type="button" onClick={resetView} className="hidden h-10 w-10 place-items-center rounded-md text-[#5C4A3F] hover:bg-[#F7F4EF] sm:grid" aria-label="Reset image view" title="Reset view"><RefreshCw size={16} /></button>
            <button type="button" onClick={onClose} className="grid h-10 w-10 place-items-center rounded-md text-[#5C4A3F] hover:bg-[#F7F4EF]" aria-label="Close image viewer"><X size={20} /></button>
          </div>
        </header>

        <div className="relative flex min-h-0 flex-1 items-center justify-center bg-[#171310] p-2 sm:p-4" onWheel={handleWheel} onMouseDown={handleMouseDown} onMouseMove={handleMouseMove} onMouseUp={() => setDragging(false)} onMouseLeave={() => setDragging(false)}>
          {normalizedImages.length > 1 && <button type="button" onClick={() => move(-1)} className="absolute left-2 z-10 grid h-11 w-11 place-items-center rounded-md bg-black/55 text-white hover:bg-black/75 sm:left-4" aria-label="Previous image"><ChevronLeft size={26} /></button>}
          <div className="relative flex h-full min-h-[45dvh] w-full items-center justify-center overflow-hidden">
            {currentFailed ? (
              <div className="flex flex-col items-center gap-2 text-sm text-white/70"><ImageOff size={34} />Image unavailable</div>
            ) : (
              <img src={currentImage.url} alt={`${title || 'Jewellery'} photo ${index + 1}`} className="max-h-[72dvh] max-w-full select-none object-contain" style={transformStyle} onError={() => setFailedImages((current) => new Set(current).add(currentImage.url))} draggable={false} />
            )}
            {imageOverlay}
          </div>
          {normalizedImages.length > 1 && <button type="button" onClick={() => move(1)} className="absolute right-2 z-10 grid h-11 w-11 place-items-center rounded-md bg-black/55 text-white hover:bg-black/75 sm:right-4" aria-label="Next image"><ChevronRight size={26} /></button>}
        </div>

        {normalizedImages.length > 1 && (
          <div className="flex gap-2 overflow-x-auto border-t border-[#E7D9BE] bg-[#F7F4EF] px-3 py-2 sm:px-4">
            {normalizedImages.map((image, imageIndex) => (
              <button type="button" key={image.url} onClick={() => setIndex(imageIndex)} className={`h-14 w-14 shrink-0 overflow-hidden rounded-md border-2 bg-white ${imageIndex === index ? 'border-[#7A591D]' : 'border-transparent opacity-70 hover:opacity-100'}`} aria-label={`View photo ${imageIndex + 1}`}>
                <img src={image.url} alt="" className="h-full w-full object-cover" style={{ transform: `rotate(${rotationOverrides[image.url] ?? image.rotation}deg)` }} />
              </button>
            ))}
          </div>
        )}
        {footer && <footer className="border-t border-[#E7D9BE] px-4 py-3 text-xs text-[#6E5A4E]">{footer}</footer>}
      </div>
    </div>
  );
}
