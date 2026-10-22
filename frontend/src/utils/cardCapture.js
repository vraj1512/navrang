/**
 * Card capture logic — the decisions, kept away from the React view.
 *
 * Two things live here because they are the parts with rules worth testing:
 * what happens to text the OCR read but could not place, and what the review
 * screen does when the server says it could not read the photo at all.
 *
 * No React and no network imports, so this module can be tested directly (the
 * repo's convention is plain logic tests rather than rendering components).
 *
 * @module utils/cardCapture
 */

/** What a leftover line of OCR text can be labelled as. */
export const EXTRA_LABELS = [
  { value: 'notes', label: 'Keep as note' },
  { value: 'bank', label: 'Bank / UPI details' },
  { value: 'gstin', label: 'It is the GSTIN' },
  { value: 'phone', label: 'It is a phone number' },
  { value: 'address', label: 'Part of the address' },
  { value: 'ignore', label: 'Ignore it' },
];

/**
 * Below this the server could not really read the photo, and returns empty
 * fields plus a retake request. Mirrors MIN_USABLE_TEXT_QUALITY on the server.
 */
export const MIN_OCR_QUALITY = 0.35;

/**
 * Fold the labelled leftover text into the supplier record.
 *
 * A line labelled as a GSTIN, phone or address part fills that field when it is
 * still empty; anything else is kept in Notes as "Label: text". A line the
 * human marks "ignore" is the only thing dropped, so nothing the camera read
 * disappears without being asked about.
 *
 * Never mutates the card it is given.
 */
export function applyExtraLabels(card) {
  const fields = { ...(card?.fields || {}) };
  const notes = [];

  (card?.extra || []).forEach(item => {
    const text = (item.text || '').trim();
    if (!text || item.label === 'ignore') return;

    if (item.label === 'gstin') {
      if (!fields.gst_number) { fields.gst_number = text.toUpperCase(); return; }
    } else if (item.label === 'phone') {
      if (!fields.contact) { fields.contact = text; return; }
      if (!fields.alternate_contact) { fields.alternate_contact = text; return; }
    } else if (item.label === 'address') {
      fields.address = fields.address ? `${fields.address}, ${text}` : text;
      return;
    }

    // Labelled, but the field it maps to is already taken: keep it visible
    // rather than quietly throwing the second value away.
    const name = EXTRA_LABELS.find(l => l.value === item.label)?.label || 'Note';
    notes.push(`${name}: ${text}`);
  });

  const combined = [card?.notes || '', ...notes].filter(Boolean).join('\n').trim();
  return { fields, notes: combined };
}

/**
 * Turn a card-capture API response into the patch the review screen applies.
 *
 * The rule that matters: when the server could not read the photo it returns
 * empty fields, and the screen must NOT offer the noise as "text we could not
 * identify". An unreadable card asks for a retake instead.
 */
export function interpretCaptureResponse(data) {
  const incoming = data?.fields || {};
  const warnings = data?.warnings || [];
  const quality = typeof data?.quality === 'number' ? data.quality : 1;
  const unreadable = quality < MIN_OCR_QUALITY;

  return {
    status: unreadable ? 'error' : 'ready',
    errorText: unreadable ? (warnings[0] || 'Could not read this card') : '',
    fields: {
      name: incoming.name || '',
      firm_name: incoming.firm_name || '',
      contact: incoming.contact || '',
      alternate_contact: incoming.alternate_contact || '',
      gst_number: incoming.gst_number || '',
      address: incoming.address || '',
      city: incoming.city || '',
      state: incoming.state || '',
      pin_code: incoming.pin_code || '',
    },
    warnings,
    // Every leftover line defaults to "keep as note": nothing is dropped unless
    // the human explicitly ignores it.
    extra: unreadable
      ? []
      : (data?.unmatched_lines || []).map(text => ({ text, label: 'notes' })),
    rawText: data?.raw_text || '',
    rawTextBack: data?.raw_text_back || '',
  };
}

export default {
  EXTRA_LABELS,
  MIN_OCR_QUALITY,
  applyExtraLabels,
  interpretCaptureResponse,
};
