/**
 * Card capture: what happens to text the OCR read but could not place.
 *
 * The request was explicit: text that fits no field must be asked about, kept,
 * and labelable — nothing the camera read should be silently dropped. These
 * tests pin that behaviour, and the rule that an unreadable photo asks for a
 * retake instead of presenting noise as "text we could not identify".
 *
 * The rules live in pure exported functions (the repo's testing convention is
 * plain logic tests rather than rendering the component).
 */

import { applyExtraLabels, interpretCaptureResponse } from './cardCapture';

const baseCard = (overrides = {}) => ({
  fields: {
    name: 'Subhash Mehta',
    firm_name: 'Satvam Gold',
    contact: '',
    alternate_contact: '',
    gst_number: '',
    address: '',
    city: 'Mumbai',
    state: 'Maharashtra',
    pin_code: '400003',
  },
  notes: '',
  extra: [],
  ...overrides,
});

describe('applyExtraLabels', () => {
  it('keeps an unlabelled leftover line as a note', () => {
    const card = baseCard({ extra: [{ text: 'Bank: HDFC 50100 12345 67', label: 'notes' }] });
    const { notes } = applyExtraLabels(card);
    expect(notes).toBe('Keep as note: Bank: HDFC 50100 12345 67');
  });

  it('uses the chosen label when keeping a line', () => {
    const card = baseCard({ extra: [{ text: 'HDFC 501001234567', label: 'bank' }] });
    const { notes } = applyExtraLabels(card);
    expect(notes).toBe('Bank / UPI details: HDFC 501001234567');
  });

  it('drops only what the human explicitly ignores', () => {
    const card = baseCard({
      extra: [
        { text: 'ignore me', label: 'ignore' },
        { text: 'keep me', label: 'notes' },
      ],
    });
    const { notes } = applyExtraLabels(card);
    expect(notes).toBe('Keep as note: keep me');
    expect(notes).not.toContain('ignore me');
  });

  it('fills the GSTIN field from a line labelled as the GSTIN, uppercased', () => {
    const card = baseCard({ extra: [{ text: '24aakfn2459a1zk', label: 'gstin' }] });
    const { fields, notes } = applyExtraLabels(card);
    expect(fields.gst_number).toBe('24AAKFN2459A1ZK');
    // It went into the field, so it is not duplicated into notes.
    expect(notes).toBe('');
  });

  it('does not overwrite a GSTIN that was already read', () => {
    const card = baseCard({
      fields: { ...baseCard().fields, gst_number: '24AAKFN2459A1ZK' },
      extra: [{ text: '27AAPFU0939F1ZV', label: 'gstin' }],
    });
    const { fields, notes } = applyExtraLabels(card);
    expect(fields.gst_number).toBe('24AAKFN2459A1ZK');
    // Still surfaced to the human rather than discarded.
    expect(notes).toBe('It is the GSTIN: 27AAPFU0939F1ZV');
  });

  it('fills the primary phone, then the second number', () => {
    const card = baseCard({
      extra: [
        { text: '9819827731', label: 'phone' },
        { text: '9900112233', label: 'phone' },
      ],
    });
    const { fields } = applyExtraLabels(card);
    expect(fields.contact).toBe('9819827731');
    expect(fields.alternate_contact).toBe('9900112233');
  });

  it('keeps a third phone number visible instead of dropping it', () => {
    const card = baseCard({
      extra: [{ text: '9000000000', label: 'phone' }],
    });
    card.fields.contact = '9819827731';
    card.fields.alternate_contact = '9900112233';
    const { notes } = applyExtraLabels(card);
    expect(notes).toBe('It is a phone number: 9000000000');
  });

  it('appends an address part rather than replacing the address', () => {
    const card = baseCard({ extra: [{ text: 'Near Kalupur Market', label: 'address' }] });
    card.fields.address = 'Shop No. 4, Mirza Street';
    const { fields } = applyExtraLabels(card);
    expect(fields.address).toBe('Shop No. 4, Mirza Street, Near Kalupur Market');
  });

  it('uses an address part as the whole address when there is none', () => {
    const card = baseCard({ extra: [{ text: 'Shop No. 4', label: 'address' }] });
    const { fields } = applyExtraLabels(card);
    expect(fields.address).toBe('Shop No. 4');
  });

  it('ignores blank lines', () => {
    const card = baseCard({ extra: [{ text: '   ', label: 'notes' }, { text: '', label: 'notes' }] });
    const { notes } = applyExtraLabels(card);
    expect(notes).toBe('');
  });

  it('keeps notes the human already typed, then appends the labelled lines', () => {
    const card = baseCard({
      notes: 'antique jadau, call Thursday',
      extra: [{ text: 'Bank: HDFC', label: 'bank' }],
    });
    const { notes } = applyExtraLabels(card);
    expect(notes).toBe('antique jadau, call Thursday\nBank / UPI details: Bank: HDFC');
  });

  it('leaves the fields untouched when there is nothing left over', () => {
    const card = baseCard();
    const { fields, notes } = applyExtraLabels(card);
    expect(fields).toEqual(card.fields);
    expect(fields).not.toBe(card.fields); // a copy, never mutated in place
    expect(notes).toBe('');
  });
});

describe('interpretCaptureResponse', () => {
  const goodResponse = {
    quality: 0.83,
    fields: {
      firm_name: 'Satvam Gold',
      name: 'Subhash Mehta',
      contact: '9819827731',
      alternate_contact: null,
      gst_number: null,
      address: 'Shop No. 4, Mirza Street',
      city: 'Mumbai',
      state: 'Maharashtra',
      pin_code: '400003',
    },
    unmatched_lines: ['Bank: HDFC 50100 12345 67'],
    warnings: [],
    raw_text: 'Satvam Gold',
    raw_text_back: '',
  };

  it('reads a good response as ready and fills the fields', () => {
    const patch = interpretCaptureResponse(goodResponse);
    expect(patch.status).toBe('ready');
    expect(patch.errorText).toBe('');
    expect(patch.fields.firm_name).toBe('Satvam Gold');
    expect(patch.fields.city).toBe('Mumbai');
  });

  it('turns nulls into empty strings so the inputs stay controlled', () => {
    const patch = interpretCaptureResponse(goodResponse);
    expect(patch.fields.gst_number).toBe('');
    expect(patch.fields.alternate_contact).toBe('');
  });

  it('offers every leftover line, defaulted to keeping it', () => {
    const patch = interpretCaptureResponse(goodResponse);
    expect(patch.extra).toEqual([{ text: 'Bank: HDFC 50100 12345 67', label: 'notes' }]);
  });

  it('asks for a retake on an unreadable photo and presents no junk text', () => {
    const patch = interpretCaptureResponse({
      quality: 0.0,
      fields: { firm_name: null, name: null, contact: null },
      unmatched_lines: ['SS RSA EESSESA SG SSS', 'SARS EVR SSS WSS'],
      warnings: ['Could not read this card — the photo was too dark, blurred or at an awkward angle. Please retake it flat, straight and well lit.'],
    });
    expect(patch.status).toBe('error');
    expect(patch.errorText).toMatch(/retake/i);
    // The whole point: noise must not be offered as unidentified text.
    expect(patch.extra).toEqual([]);
    expect(patch.fields.firm_name).toBe('');
  });

  it('treats a response with no quality as readable, not as a failure', () => {
    const patch = interpretCaptureResponse({ fields: { firm_name: 'OM GEMS' } });
    expect(patch.status).toBe('ready');
    expect(patch.fields.firm_name).toBe('OM GEMS');
  });

  it('survives an empty response without throwing', () => {
    const patch = interpretCaptureResponse({});
    expect(patch.status).toBe('ready');
    expect(patch.fields.firm_name).toBe('');
    expect(patch.extra).toEqual([]);
    expect(patch.rawText).toBe('');
  });
});
