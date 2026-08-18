import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, ImageOff, X } from 'lucide-react';

export default function StockImageViewer({
  images,
  title,
  subtitle,
  onClose,
  footer,
  imageOverlay,
  initialIndex = 0,
}) {
  const normalizedImages = useMemo(
    () => Array.from(new Set((images || []).filter(Boolean))),
    [images],
  );
  const [index, setIndex] = useState(0);
  const [failedImages, setFailedImages] = useState(() => new Set());

  useEffect(() => {
    const boundedIndex = Math.min(Math.max(initialIndex, 0), Math.max(normalizedImages.length - 1, 0));
    setIndex(boundedIndex);
    setFailedImages(new Set());
  }, [initialIndex, normalizedImages]);

  useEffect(() => {
    if (!normalizedImages.length) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
      if (normalizedImages.length <= 1) return;
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        setIndex((current) => (current - 1 + normalizedImages.length) % normalizedImages.length);
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        setIndex((current) => (current + 1) % normalizedImages.length);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [normalizedImages.length, onClose]);

  useEffect(() => {
    if (!normalizedImages.length) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previousOverflow; };
  }, [normalizedImages.length]);

  if (!normalizedImages.length) return null;

  const currentImage = normalizedImages[index];
  const currentFailed = failedImages.has(currentImage);
  const move = (direction) => {
    setIndex((current) => (current + direction + normalizedImages.length) % normalizedImages.length);
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/85 p-2 sm:p-5"
      role="presentation"
      onClick={onClose}
    >
      <div
        className="flex max-h-[96dvh] w-full max-w-5xl flex-col overflow-hidden rounded-lg bg-white shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-label={title || 'Jewellery photos'}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex min-h-14 items-center justify-between gap-3 border-b border-[#E7D9BE] px-3 py-2 sm:px-4">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-[#241813] sm:text-base">{title || 'Jewellery photos'}</h2>
            {subtitle && <p className="mt-0.5 truncate text-xs text-[#75665D]">{subtitle}</p>}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="min-w-12 text-center text-xs font-semibold tabular-nums text-[#75665D]">
              {index + 1} / {normalizedImages.length}
            </span>
            <button type="button" onClick={onClose} className="grid h-10 w-10 place-items-center rounded-md text-[#5C4A3F] hover:bg-[#F7F4EF]" aria-label="Close image viewer">
              <X size={20} />
            </button>
          </div>
        </header>

        <div className="relative flex min-h-0 flex-1 items-center justify-center bg-[#171310] p-2 sm:p-4">
          {normalizedImages.length > 1 && (
            <button type="button" onClick={() => move(-1)} className="absolute left-2 z-10 grid h-11 w-11 place-items-center rounded-md bg-black/55 text-white hover:bg-black/75 sm:left-4" aria-label="Previous image">
              <ChevronLeft size={26} />
            </button>
          )}

          <div className="relative flex h-full min-h-[45dvh] w-full items-center justify-center overflow-hidden">
            {currentFailed ? (
              <div className="flex flex-col items-center gap-2 text-sm text-white/70"><ImageOff size={34} />Image unavailable</div>
            ) : (
              <img
                src={currentImage}
                alt={`${title || 'Jewellery'} photo ${index + 1}`}
                className="max-h-[72dvh] max-w-full object-contain"
                onError={() => setFailedImages((current) => new Set(current).add(currentImage))}
              />
            )}
            {imageOverlay}
          </div>

          {normalizedImages.length > 1 && (
            <button type="button" onClick={() => move(1)} className="absolute right-2 z-10 grid h-11 w-11 place-items-center rounded-md bg-black/55 text-white hover:bg-black/75 sm:right-4" aria-label="Next image">
              <ChevronRight size={26} />
            </button>
          )}
        </div>

        {normalizedImages.length > 1 && (
          <div className="flex gap-2 overflow-x-auto border-t border-[#E7D9BE] bg-[#F7F4EF] px-3 py-2 sm:px-4">
            {normalizedImages.map((image, imageIndex) => (
              <button
                type="button"
                key={image}
                onClick={() => setIndex(imageIndex)}
                className={`h-14 w-14 shrink-0 overflow-hidden rounded-md border-2 bg-white ${imageIndex === index ? 'border-[#9C7530]' : 'border-transparent opacity-70 hover:opacity-100'}`}
                aria-label={`View photo ${imageIndex + 1}`}
              >
                <img src={image} alt="" className="h-full w-full object-cover" />
              </button>
            ))}
          </div>
        )}

        {footer && <footer className="border-t border-[#E7D9BE] px-4 py-3 text-xs text-[#6E5A4E]">{footer}</footer>}
      </div>
    </div>
  );
}
