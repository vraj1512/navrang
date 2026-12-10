import React, { memo, useState } from 'react';
import {
  ChevronDown,
  ClipboardCopy,
  Download,
  FileText,
  ImagePlus,
  IndianRupee,
  Link2,
  Pencil,
  Repeat,
  Scale,
  Trash2,
  Undo2,
} from 'lucide-react';
import { DateControl, ReorderControls, VoucherStrip } from './atoms';
import FirmBadge from '../../components/FirmBadge';
import apiClient from '../../utils/api';
import { formatDate, grams, rate, rupees } from './format';

const LOCKED_HINT = 'This row belongs to another firm. Switch firm to change it.';

const KIND_META = {
  metal: { icon: Scale, label: 'Fine metal', tint: 'metal' },
  rate: { icon: Repeat, label: 'Rate cut', tint: 'rate' },
  m2f: { icon: Repeat, label: 'Money to fine', tint: 'rate' },
  cash: { icon: IndianRupee, label: 'Cash payment', tint: 'cash' },
  ret: { icon: Undo2, label: 'Return', tint: 'ret' },
};

/**
 * One settled-out row. Four settlement types (plus returns) share this shell:
 *
 *   fine metal  removes grams of fine
 *   rate cut    removes grams AND adds their cash equivalent (then maybe pays it)
 *   money→fine  removes rupees AND adds the grams they were converted into
 *   cash        removes rupees
 *   return      removes grams because goods went back
 *
 * A rate cut is a translation, not a payment, so its row always states all
 * three facts: grams out, cash added, cash paid.
 */
const SettlementRow = ({
  row,
  expanded,
  onToggle,
  onMove,
  canMoveUp,
  canMoveDown,
  reorderDisabled,
  onEdit,
  onDelete,
  onAttach,
  onOpenVoucher,
  onDownloadPdf,
  onDateSave,
  onJumpToEntry,
  onCopyId,
  dateDisabled,
  actionDisabled,
  highlighted,
  locked,
}) => {
  const meta = KIND_META[row.kind] || KIND_META.cash;
  const Icon = meta.icon;
  const isReturn = row.kind === 'ret';
  const isRateCut = row.kind === 'rate';
  const isPaymentRow = row.kind === 'rate' || row.kind === 'cash';
  const [editingPaymentMethod, setEditingPaymentMethod] = useState(false);
  const isMoneyToFine = row.kind === 'm2f';
  const missingRate = isRateCut && !row.ratePerGram;

  const fineOut = row.kind === 'metal' || isRateCut || isReturn;

  return (
    <article className={`led-row${expanded ? ' open' : ''}${highlighted ? ' led-flash' : ''}`}>
      <div
        className="led-rowbtn led-srowbtn"
        role="button"
        tabIndex={0}
        aria-expanded={expanded}
        onClick={onToggle}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onToggle();
          }
        }}
      >
        <div className={`led-typeic ${meta.tint}`}>
          <Icon className="led-ic" />
        </div>

        <div className="led-rowmain">
          <div className="led-rowid">
            <span className="led-idtag">{row.shortId}</span>
            <FirmBadge firmId={row.firmId} />
            <span className={`led-tag${isReturn ? ' ret' : ''}`}>{meta.label}</span>
            {isRateCut && row.cashPaid > 0 && <span className="led-tag ok">Paid</span>}
            {isPaymentRow && row.paymentMethod === 'rtgs' && <span className="led-tag rtgs">RTGS</span>}
            {isPaymentRow && row.paymentMethod === 'cash' && <span className="led-tag cash-pm">Cash</span>}
            {isPaymentRow && !editingPaymentMethod && (
              <button
                type="button"
                className="led-tag-edit"
                title="Change payment method"
                onClick={(e) => { e.stopPropagation(); setEditingPaymentMethod(true); }}
              >
                <Pencil size={11} />
              </button>
            )}
            {isPaymentRow && editingPaymentMethod && (
              <select
                className="led-pm-select"
                value={row.paymentMethod || ''}
                onClick={(e) => e.stopPropagation()}
                onChange={async (e) => {
                  e.stopPropagation();
                  const val = e.target.value || null;
                  try {
                    await apiClient.patch(`/settlements/${row.id}/payment-method`, { payment_method: val });
                    row.paymentMethod = val;
                  } catch (err) {
                    console.error('Failed to update payment method', err);
                  }
                  setEditingPaymentMethod(false);
                }}
                onBlur={() => setEditingPaymentMethod(false)}
                autoFocus
              >
                <option value="">Select...</option>
                <option value="rtgs">Bank Transfer (RTGS)</option>
                <option value="cash">Cash</option>
              </select>
            )}
            {missingRate && <span className="led-tag pend">Rate missing</span>}
          </div>
          <div className="led-rowline">
            <DateControl
              value={row.date}
              label={isReturn ? 'Return date' : 'Settlement date'}
              onSave={onDateSave}
              disabled={dateDisabled || locked}
            />
            {isReturn && row.entryShortId ? (
              <>
                {' · '}
                <button
                  type="button"
                  className="led-inlinedate"
                  onClick={(event) => {
                    event.stopPropagation();
                    onJumpToEntry?.(row.entryId);
                  }}
                >
                  <Link2 className="led-ic" />
                  {row.entryShortId}
                </button>
              </>
            ) : null}
          </div>
          <div className="led-rowtitle">
            <span className="sub">{headline(row)}</span>
          </div>
        </div>

        <div className="led-rowtot">
          {isMoneyToFine ? (
            <div className="g pos">
              +{grams(row.amount)}
              <span className="u">g</span>
            </div>
          ) : fineOut ? (
            <div className="g neg">
              −{grams(row.amount)}
              <span className="u">g</span>
            </div>
          ) : (
            <div className="g pos">−₹{rupees(row.amount)}</div>
          )}
          {isRateCut && row.cashEquivalent ? (
            <div className="c">₹{rupees(row.cashEquivalent)}</div>
          ) : null}
          {isMoneyToFine ? (
            <div className="c">−₹{rupees(row.cashPaid || 0)}</div>
          ) : null}
        </div>

        <ReorderControls
          onMove={onMove}
          canMoveUp={canMoveUp}
          canMoveDown={canMoveDown}
          disabled={reorderDisabled}
        />

        <ChevronDown className="led-ic led-chev" />
      </div>

      <div className="led-rowfoot led-srowfoot">
        <VoucherStrip
          vouchers={row.vouchers}
          photos={row.photos}
          onOpen={onOpenVoucher}
        />
        <div className="led-hoveract">
          <button
            type="button"
            className="led-hbtn"
            onClick={onAttach}
            disabled={actionDisabled}
            aria-label="Attach voucher"
            title="Attach voucher"
          >
            <ImagePlus className="led-ic" />
          </button>
          {!isReturn && (
            <button
              type="button"
              className="led-hbtn"
              onClick={onEdit}
              disabled={locked}
              aria-label="Edit settlement"
              title={locked ? LOCKED_HINT : 'Edit settlement'}
            >
              <Pencil className="led-ic" />
            </button>
          )}
          <button
            type="button"
            className="led-hbtn danger"
            onClick={onDelete}
            disabled={locked}
            aria-label="Delete row"
            title={locked ? LOCKED_HINT : 'Delete row'}
          >
            <Trash2 className="led-ic" />
          </button>
        </div>
        {isReturn && onJumpToEntry && row.entryShortId ? (
          <button
            type="button"
            className="led-act"
            onClick={(event) => {
              event.stopPropagation();
              onJumpToEntry(row.entryId);
            }}
          >
            <Link2 className="led-ic" />
            Jump to entry
          </button>
        ) : null}
        {isRateCut && (
          <>
            <span className="led-effect trans">
              ⇄ {grams(row.amount)} g → ₹{rupees(row.cashEquivalent || 0)}
            </span>
            {row.cashPaid > 0 && (
              <span className="led-effect neg">cash paid ₹{rupees(row.cashPaid)}</span>
            )}
          </>
        )}
        {isMoneyToFine && (
          <span className="led-effect trans">
            ₹{rupees(row.cashPaid || 0)} → +{grams(row.amount)} g fine
          </span>
        )}
      </div>

      <div className="led-expander">
        <div>
          <div className="led-exp-inner">
            <div className="led-metagrid">
              {isRateCut && (
                <>
                  <div>
                    <div className="k">Rate per gram</div>
                    <div className="v led-mono">{row.ratePerGram ? rate(row.ratePerGram) : 'missing'}</div>
                  </div>
                  <div>
                    <div className="k">Cash equivalent</div>
                    <div className="v led-mono">₹{rupees(row.cashEquivalent || 0)}</div>
                  </div>
                  <div>
                    <div className="k">Cash paid</div>
                    <div className="v led-mono">₹{rupees(row.cashPaid || 0)}</div>
                  </div>
                  <div>
                    <div className="k">Net effect</div>
                    <div className="v led-mono">
                      fine −{grams(row.amount)} g · cash ₹
                      {rupees((row.cashEquivalent || 0) - (row.cashPaid || 0))}
                    </div>
                  </div>
                  {row.cashPaid < (row.cashEquivalent || 0) && (
                    <div>
                      <div className="k">Cash remaining</div>
                      <div className="v led-mono">₹{rupees((row.cashEquivalent || 0) - (row.cashPaid || 0))}</div>
                    </div>
                  )}
                </>
              )}

              {isMoneyToFine && (
                <>
                  <div>
                    <div className="k">Rate per gram</div>
                    <div className="v led-mono">{row.ratePerGram ? rate(row.ratePerGram) : '—'}</div>
                  </div>
                  <div>
                    <div className="k">Cash converted</div>
                    <div className="v led-mono">₹{rupees(row.cashPaid || 0)}</div>
                  </div>
                  <div>
                    <div className="k">Net effect</div>
                    <div className="v led-mono">
                      fine +{grams(row.amount)} g · cash −₹{rupees(row.cashPaid || 0)}
                    </div>
                  </div>
                </>
              )}

              {isReturn && (
                <>
                  <div>
                    <div className="k">Reason</div>
                    <div className="v">{row.reason || '—'}</div>
                  </div>
                  <div>
                    <div className="k">Item</div>
                    <div className="v">{row.itemDescription || '—'}</div>
                  </div>
                  <div>
                    <div className="k">Courier</div>
                    <div className="v">{row.courier || '—'}</div>
                  </div>
                  <div>
                    <div className="k">Tracking</div>
                    <div className="v led-mono">{row.tracking || '—'}</div>
                  </div>
                </>
              )}

              {row.kind === 'metal' && (
                <>
                  <div>
                    <div className="k">Courier</div>
                    <div className="v">{row.courier || '—'}</div>
                  </div>
                  <div>
                    <div className="k">Insurance</div>
                    <div className="v led-mono">
                      {row.insuranceValue ? `₹${rupees(row.insuranceValue)}` : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="k">Date</div>
                    <div className="v led-mono">{formatDate(row.date)}</div>
                  </div>
                </>
              )}

              {row.kind === 'cash' && (
                <>
                  <div>
                    <div className="k">Amount</div>
                    <div className="v led-mono">₹{rupees(row.amount)}</div>
                  </div>
                  <div>
                    <div className="k">Date</div>
                    <div className="v led-mono">{formatDate(row.date)}</div>
                  </div>
                </>
              )}
            </div>

            {row.notes && <div className="led-notesbox">{row.notes}</div>}

            <div className="led-actbar">
              {onDownloadPdf && (
                <button type="button" className="led-act" onClick={onDownloadPdf}>
                  <Download className="led-ic" />
                  {isReturn ? 'Return PDF' : 'Voucher PDF'}
                </button>
              )}
              {row.vouchers.length > 0 && (
                <button
                  type="button"
                  className="led-act"
                  onClick={() => onOpenVoucher(row.vouchers[0], 'voucher', 0)}
                >
                  <FileText className="led-ic" />
                  Voucher
                </button>
              )}
              <button type="button" className="led-act" onClick={onAttach} disabled={actionDisabled}>
                <ImagePlus className="led-ic" />
                Attach
              </button>
              {!isReturn && (
                <button
                  type="button"
                  className="led-act"
                  onClick={onEdit}
                  disabled={locked}
                  title={locked ? LOCKED_HINT : undefined}
                >
                  <Pencil className="led-ic" />
                  Edit
                </button>
              )}
              <button
                type="button"
                className="led-act danger"
                onClick={onDelete}
                disabled={locked}
                title={locked ? LOCKED_HINT : undefined}
              >
                <Trash2 className="led-ic" />
                Delete
              </button>
              <span className="spacer" />
              <button type="button" className="led-act" onClick={onCopyId}>
                <ClipboardCopy className="led-ic" />
                Copy id
              </button>
            </div>
          </div>
        </div>
      </div>
    </article>
  );
};

const headline = (row) => {
  if (row.kind === 'rate') {
    return `${grams(row.amount)} g @ ${row.ratePerGram ? rate(row.ratePerGram) : 'rate missing'}`;
  }
  if (row.kind === 'm2f') {
    return `₹${rupees(row.cashPaid || 0)} → +${grams(row.amount)} g${
      row.ratePerGram ? ` @ ${rate(row.ratePerGram)}/g` : ''
    }`;
  }
  if (row.kind === 'metal') {
    return row.courier ? `${row.courier}${row.insuranceValue ? ` · insured ₹${rupees(row.insuranceValue)}` : ''}` : 'Fine metal payment';
  }
  if (row.kind === 'ret') {
    return `${row.reason || 'Returned'}${row.itemDescription ? ` · ${row.itemDescription}` : ''}`;
  }
  return row.notes || 'Cash payment';
};

export default memo(SettlementRow);
