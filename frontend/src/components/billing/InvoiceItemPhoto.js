import React, { useEffect, useMemo, useState } from 'react';

/**
 * Invoice line photo, with a fallback to the line's other photos.
 *
 * An invoice stores the photo reference that was current when the bill was
 * written. Images get replaced and purged, so that reference can point at an
 * object that no longer exists in storage and the browser paints a broken
 * image, which reads as "this bill has no photo". The line's later photos are
 * usually still there, so try them in order and only give up when every one of
 * them fails.
 */
export default function InvoiceItemPhoto({ item, className, alt, onClick, fallback = null }) {
  const candidates = useMemo(
    () => Array.from(new Set([item?.item_image, ...(item?.item_images || [])].filter(Boolean))),
    [item?.item_image, item?.item_images]
  );
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setAttempt(0);
  }, [candidates.join('|')]);

  const reference = candidates[attempt];
  if (!reference) return fallback;

  return (
    <img
      src={`${process.env.REACT_APP_BACKEND_URL}${reference}`}
      alt={alt}
      className={className}
      onClick={onClick}
      onError={() => setAttempt((current) => current + 1)}
      data-photo-source={reference}
    />
  );
}