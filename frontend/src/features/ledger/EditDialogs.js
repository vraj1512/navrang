import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import apiClient from '../../utils/api';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { grams, rupees } from './format';
import { entryUpdateUrl } from './derive';
import { calcNangItemTotal, isNangItem, NANG_RATE_DEFAULT } from '../nang/nang';

/**
 * Edit dialogs, ported from the v1 ledger so this page can manage a supplier
 * without leaving it.
 *
 * Both send the FULL object the PUT endpoints expect. The server-side notes in
 * routers/settlements.py explain why: SettlementCreate carries defaults for
 * fields it does not own, and the router drops the protected ones. Sending a
 * partial body would silently reset delivery tracking on some paths.
 */

const calcFine = (item) => {
  const purity = parseFloat(item.purity) || 0;
  const net = parseFloat(item.net_weight) || 0;
  const wastage = parseFloat(item.wastage_percent) || 0;
  const ghat = parseFloat(item.ghat_weight) || 0;
  if (!net || !purity) return 0;
  if (purity >= 99.9) return parseFloat((net + ghat).toFixed(3));
  return parseFloat(((net * (purity + wastage)) / 100 + ghat).toFixed(3));
};

const Field = ({ label, children, hint }) => (
  <label style={{ display: 'block' }}>
    <span
      style={{
        display: 'block',
        fontSize: 11,
        fontWeight: 600,
        letterSpacing: '0.06em',
        textTransform: 'uppercase',
        color: 'var(--led-ink-mute)',
        marginBottom: 4,
      }}
    >
      {label}
    </span>
    {children}
    {hint && (
      <span style={{ display: 'block', fontSize: 11, color: 'var(--led-ink-mute)', marginTop: 4 }}>
        {hint}
      </span>
    )}
  </label>
);

const inputStyle = {
  width: '100%',
  height: 40,
  borderRadius: 10,
  border: '1px solid var(--led-rule, #e7dcc6)',
  padding: '0 10px',
  fontFamily: "'JetBrains Mono', monospace",
  fontSize: 13,
  color: 'var(--led-ink, #1f1612)',
  background: '#fff',
  boxSizing: 'border-box',
};

const NANG_EDIT_FIELDS = ['c_pcs', 's_pcs', 'rate_per_pc', 'pota_amount'];
const GOODS_EDIT_FIELDS = ['goods_qty', 'goods_rate'];

/** Legacy prod rows have no item_kind: gold-zero items on a nang supplier. */
const isLegacyNangItem = (item, nangMode) =>
  Boolean(nangMode) && !item?.item_kind && !Number(item?.fine_payable);

export const EntryEditDialog = ({ open, entry, entryId, supplierId, supplierName, onClose, onSaved, nangMode }) => {
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(entry ? JSON.parse(JSON.stringify(entry.raw)) : null);
  }, [entry]);

  const items = draft?.items || [];
  const totalFine = useMemo(
    () => items.reduce((total, item) => total + (Number(item.fine_payable) || 0), 0),
    [items]
  );
  const totalCash = useMemo(
    () => items.reduce((total, item) => total + (Number(item.extra_charges) || 0), 0),
    [items]
  );

  const patchItem = (index, field, value) => {
    setDraft((prev) => {
      const next = { ...prev, items: prev.items.map((item) => ({ ...item })) };
      const target = next.items[index];
      target[field] = value;
      if (NANG_EDIT_FIELDS.includes(field) || GOODS_EDIT_FIELDS.includes(field)) {
        // Editing piece data on a legacy row upgrades it to an explicit kind.
        if (!target.item_kind) {
          target.item_kind = GOODS_EDIT_FIELDS.includes(field) ? 'goods' : 'nang';
        }
        // Seed the standard setting rate so entering pcs on a legacy row does
        // not silently zero the money that lived in extra_charges.
        if (target.item_kind === 'nang' && !Number(target.rate_per_pc)) {
          target.rate_per_pc = NANG_RATE_DEFAULT;
        }
        target.extra_charges = calcNangItemTotal(target);
      } else if (['purity', 'net_weight', 'wastage_percent', 'ghat_weight'].includes(field)) {
        target.fine_payable = calcFine(target);
      }
      return next;
    });
  };

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      // entryId, never draft.id: the ledger row carries `entry_id`, so draft.id
      // is undefined and the PUT used to hit /jewellery-entries/undefined.
      await apiClient.put(entryUpdateUrl(entryId), {
        items: draft.items.map((item) => ({
          ...item,
          supplier_id: item.supplier_id || supplierId,
          supplier_name: item.supplier_name || supplierName,
        })),
        voucher_image: draft.voucher_image || null,
        voucher_images: draft.voucher_images || null,
        notes: draft.notes || null,
        status: draft.status,
        entry_date: draft.entry_date,
        created_at: draft.created_at,
        updated_at: draft.updated_at,
      });
      toast.success('Entry updated');
      onSaved?.();
      onClose?.();
    } catch (error) {
      const detail = error?.response?.data?.detail || error.message;
      toast.error(`Update failed: ${typeof detail === 'object' ? JSON.stringify(detail) : detail}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose?.()}>
      <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit entry {entry?.shortId}</DialogTitle>
        </DialogHeader>

        {draft && (
          <div style={{ display: 'grid', gap: 16, marginTop: 8 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <Field label="Entry date">
                <input
                  type="date"
                  style={inputStyle}
                  value={String(draft.entry_date || '').slice(0, 10)}
                  onChange={(event) => setDraft({ ...draft, entry_date: event.target.value })}
                />
              </Field>
              <Field label="Status">
                <select
                  style={inputStyle}
                  value={draft.status || 'approved'}
                  onChange={(event) => setDraft({ ...draft, status: event.target.value })}
                >
                  <option value="pending">Pending</option>
                  <option value="approved">Approved</option>
                  <option value="settled">Settled</option>
                  <option value="dispute">Dispute</option>
                </select>
              </Field>
            </div>

            {items.map((item, index) => {
              const kind = item.item_kind || (isLegacyNangItem(item, nangMode) ? 'nang' : null);
              const showNangFields = isNangItem(item) || Boolean(kind);
              return (
              <div
                key={`item-${index}`}
                style={{
                  border: '1px solid var(--led-rule)',
                  borderRadius: 12,
                  padding: 14,
                  background: 'var(--led-card-2, #fbf8f1)',
                }}
              >
                <div style={{ fontWeight: 700, marginBottom: 10, fontSize: 13 }}>
                  Item {index + 1} · {item.item_type || 'Item'}
                </div>
                {showNangFields ? (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
                    <div style={{ gridColumn: '1 / -1' }}>
                      <Field label="Description">
                        <input
                          type="text"
                          style={{ ...inputStyle, fontFamily: 'inherit' }}
                          value={item.item_description ?? ''}
                          onChange={(event) => patchItem(index, 'item_description', event.target.value)}
                        />
                      </Field>
                    </div>
                    {kind === 'goods' ? (
                      <>
                        <Field label="Qty">
                          <input
                            type="number"
                            style={inputStyle}
                            value={item.goods_qty ?? ''}
                            onChange={(event) => patchItem(index, 'goods_qty', event.target.value)}
                          />
                        </Field>
                        <Field label="Rate (₹)">
                          <input
                            type="number"
                            step="0.01"
                            style={inputStyle}
                            value={item.goods_rate ?? ''}
                            onChange={(event) => patchItem(index, 'goods_rate', event.target.value)}
                          />
                        </Field>
                      </>
                    ) : (
                      <>
                        <Field label="C pcs">
                          <input
                            type="number"
                            style={inputStyle}
                            value={item.c_pcs ?? ''}
                            onChange={(event) => patchItem(index, 'c_pcs', event.target.value)}
                          />
                        </Field>
                        <Field label="S pcs">
                          <input
                            type="number"
                            style={inputStyle}
                            value={item.s_pcs ?? ''}
                            onChange={(event) => patchItem(index, 's_pcs', event.target.value)}
                          />
                        </Field>
                        <Field label="Rate ₹/pc">
                          <input
                            type="number"
                            step="0.01"
                            style={inputStyle}
                            value={item.rate_per_pc ?? ''}
                            onChange={(event) => patchItem(index, 'rate_per_pc', event.target.value)}
                          />
                        </Field>
                        <Field label="Pota (₹)">
                          <input
                            type="number"
                            step="0.01"
                            style={inputStyle}
                            value={item.pota_amount ?? ''}
                            onChange={(event) => patchItem(index, 'pota_amount', event.target.value)}
                          />
                        </Field>
                      </>
                    )}
                    <Field label="Amount (₹)" hint="Auto-calculated. Read only.">
                      <input
                        type="number"
                        readOnly
                        style={{ ...inputStyle, background: 'var(--led-gold-soft, #ebdcb6)' }}
                        value={item.extra_charges ?? ''}
                      />
                    </Field>
                  </div>
                ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
                  <Field label="Purity %">
                    <input
                      type="number"
                      step="0.01"
                      style={inputStyle}
                      value={item.purity ?? ''}
                      onChange={(event) => patchItem(index, 'purity', parseFloat(event.target.value) || 0)}
                    />
                  </Field>
                  <Field label="Gross weight">
                    <input
                      type="number"
                      step="0.001"
                      style={inputStyle}
                      value={item.gross_weight ?? ''}
                      onChange={(event) =>
                        patchItem(index, 'gross_weight', parseFloat(event.target.value) || 0)
                      }
                    />
                  </Field>
                  <Field label="Net weight">
                    <input
                      type="number"
                      step="0.001"
                      style={inputStyle}
                      value={item.net_weight ?? ''}
                      onChange={(event) =>
                        patchItem(index, 'net_weight', parseFloat(event.target.value) || 0)
                      }
                    />
                  </Field>
                  <Field label="Wastage %">
                    <input
                      type="number"
                      step="0.01"
                      style={inputStyle}
                      value={item.wastage_percent ?? ''}
                      onChange={(event) =>
                        patchItem(index, 'wastage_percent', parseFloat(event.target.value) || 0)
                      }
                    />
                  </Field>
                  <Field label="Ghat weight">
                    <input
                      type="number"
                      step="0.001"
                      style={inputStyle}
                      value={item.ghat_weight ?? 0}
                      onChange={(event) =>
                        patchItem(index, 'ghat_weight', parseFloat(event.target.value) || 0)
                      }
                    />
                  </Field>
                  <Field label="Fine payable" hint="Auto-calculated. Read only.">
                    <input
                      type="number"
                      readOnly
                      style={{ ...inputStyle, background: 'var(--led-gold-soft, #ebdcb6)' }}
                      value={item.fine_payable ?? ''}
                    />
                  </Field>
                  <Field label="Extra charges (₹)" hint="Cash owed on this item.">
                    <input
                      type="number"
                      step="0.01"
                      style={inputStyle}
                      value={item.extra_charges ?? ''}
                      onChange={(event) =>
                        patchItem(index, 'extra_charges', parseFloat(event.target.value) || 0)
                      }
                    />
                  </Field>
                </div>
                )}
              </div>
              );
            })}

            <Field label="Notes">
              <textarea
                style={{ ...inputStyle, height: 70, padding: 10, fontFamily: 'inherit' }}
                value={draft.notes || ''}
                onChange={(event) => setDraft({ ...draft, notes: event.target.value })}
              />
            </Field>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                borderTop: '1px solid var(--led-rule)',
                paddingTop: 14,
              }}
            >
              {nangMode ? (
                <span style={{ fontSize: 13, fontWeight: 700 }}>
                  Total: <span className="led-mono">₹{rupees(totalCash)}</span>
                </span>
              ) : (
                <span style={{ fontSize: 13, fontWeight: 700 }}>
                  Fine total: <span className="led-mono">{grams(totalFine)} g</span>
                </span>
              )}
              <span style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
                <button type="button" className="led-btn led-btn-outline" onClick={onClose}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="led-btn led-btn-wine"
                  onClick={save}
                  disabled={saving}
                >
                  {saving ? 'Saving…' : 'Save entry'}
                </button>
              </span>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

export const SettlementEditDialog = ({ open, settlement, supplierId, supplierName, onClose, onSaved }) => {
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(settlement ? { ...settlement.raw } : null);
  }, [settlement]);

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    const type = draft.settlement_type || settlement?.settlementType;
    try {
      const body = {
        supplier_id: draft.supplier_id || supplierId,
        supplier_name: supplierName || draft.supplier_name,
        settlement_type: type,
        amount: parseFloat(draft.amount) || 0,
        notes: draft.notes || null,
        settlement_date: draft.settlement_date || draft.date,
        rate_per_gram:
          type === 'rate_cut' || type === 'money_to_fine'
            ? parseFloat(draft.rate_per_gram) || null
            : null,
        cash_paid:
          type === 'rate_cut' || type === 'money_to_fine'
            ? parseFloat(draft.cash_paid) || null
            : type === 'money'
              ? parseFloat(draft.cash_paid) || parseFloat(draft.amount) || 0
              : null,
        payment_method: (type === 'rate_cut' || type === 'money') ? draft.payment_method || null : null,
      };
      await apiClient.put(`/settlements/${draft.id}`, body);
      toast.success('Settlement updated. Balances recalculated.');
      onSaved?.();
      onClose?.();
    } catch (error) {
      const detail = error?.response?.data?.detail || error.message;
      toast.error(typeof detail === 'object' ? JSON.stringify(detail) : String(detail));
    } finally {
      setSaving(false);
    }
  };

  const type = draft?.settlement_type || settlement?.settlementType;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose?.()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit {settlement?.shortId}</DialogTitle>
        </DialogHeader>

        {draft && (
          <div style={{ display: 'grid', gap: 14, marginTop: 8 }}>
            <Field
              label={
                type === 'money'
                  ? 'Cash amount (₹)'
                  : type === 'rate_cut'
                    ? 'Grams to convert'
                    : type === 'money_to_fine'
                      ? 'Fine grams (g)'
                      : 'Fine metal (g)'
              }
            >
              <input
                type="number"
                step="0.001"
                style={inputStyle}
                value={draft.amount ?? ''}
                onChange={(event) => setDraft({ ...draft, amount: event.target.value })}
              />
            </Field>

            {(type === 'rate_cut' || type === 'money_to_fine') && (
              <>
                <Field label="Rate per gram (₹)">
                  <input
                    type="number"
                    step="0.01"
                    style={inputStyle}
                    value={draft.rate_per_gram ?? ''}
                    onChange={(event) => setDraft({ ...draft, rate_per_gram: event.target.value })}
                  />
                </Field>
                <Field label={type === 'money_to_fine' ? 'Cash converted (₹)' : 'Cash paid on this rate cut (₹)'}>
                  <input
                    type="number"
                    step="0.01"
                    style={inputStyle}
                    value={draft.cash_paid ?? ''}
                    onChange={(event) => setDraft({ ...draft, cash_paid: event.target.value })}
                  />
                </Field>
                {(type === 'rate_cut' || type === 'money') && (
                  <Field label="Payment method">
                    <select
                      style={inputStyle}
                      value={draft.payment_method || ''}
                      onChange={(event) => setDraft({ ...draft, payment_method: event.target.value || null })}
                    >
                      <option value="">Select payment method...</option>
                      <option value="rtgs">Bank Transfer (RTGS)</option>
                      <option value="cash">Cash</option>
                    </select>
                  </Field>
                )}
              </>
            )}

            {type === 'money' && (
              <Field label="Cash paid (₹)" hint="Defaults to the amount above.">
                <input
                  type="number"
                  step="0.01"
                  style={inputStyle}
                  value={draft.cash_paid ?? ''}
                  onChange={(event) => setDraft({ ...draft, cash_paid: event.target.value })}
                />
              </Field>
            )}

            <Field label="Notes">
              <textarea
                style={{ ...inputStyle, height: 64, padding: 10, fontFamily: 'inherit' }}
                value={draft.notes || ''}
                onChange={(event) => setDraft({ ...draft, notes: event.target.value })}
              />
            </Field>

            <div style={{ fontSize: 11.5, color: 'var(--led-ink-mute)', lineHeight: 1.5 }}>
              Amounts can change here. The <b>date</b> cannot: use the date pill on the row so the
              change is audit-logged separately. Current amount ₹{rupees(draft.amount)}.
            </div>

            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button type="button" className="led-btn led-btn-outline" onClick={onClose}>
                Cancel
              </button>
              <button type="button" className="led-btn led-btn-wine" onClick={save} disabled={saving}>
                {saving ? 'Saving…' : 'Save settlement'}
              </button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};
