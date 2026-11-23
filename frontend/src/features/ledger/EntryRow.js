import React, { memo } from 'react';
import {
  ChevronDown,
  ClipboardCopy,
  ExternalLink,
  ImagePlus,
  IndianRupee,
  Pencil,
  Trash2,
  Undo2,
} from 'lucide-react';
import { DateControl, ReorderControls, VoucherStrip } from './atoms';
import FirmBadge from '../../components/FirmBadge';
import { grams, rupees } from './format';
import { isNangLedgerRow, nangRowSummary } from './derive';

/**
 * One goods-in row.
 *
 * Deliberately memoised: expanding a 40 row ledger must not re-render the other
 * 39. Every callback is stable on the page (useCallback), so the memo holds.
 */
const LOCKED_HINT = 'This row belongs to another firm. Switch firm to change it.';

const num = (value) => Number(value) || 0;

/**
 * Cell values for one item in the nang table
 * (Item | C pcs | S pcs | Qty | Rate ₹ | Pota ₹ | Amount ₹).
 * Nang shows piece counts, goods shows qty × rate, legacy gold-zero rows show
 * dashes and their extra_charges as the amount. Gold items keep their fine.
 */
const nangItemCells = (item) => {
  if (item.item_kind === 'nang') {
    return {
      c: rupees(num(item.c_pcs)),
      s: rupees(num(item.s_pcs)),
      qty: '—',
      rate: rupees(num(item.rate_per_pc), 2),
      pota: rupees(num(item.pota_amount), 2),
      amount: `₹${rupees(num(item.extra_charges), 2)}`,
    };
  }
  if (item.item_kind === 'goods') {
    const qty = num(item.goods_qty);
    const rate = num(item.goods_rate);
    return {
      c: '—',
      s: '—',
      qty: qty ? rupees(qty) : '—',
      rate: rate ? rupees(rate, 2) : '—',
      pota: '—',
      amount: `₹${rupees(num(item.extra_charges), 2)}`,
    };
  }
  if (!item.item_kind && !num(item.fine_payable)) {
    return { c: '—', s: '—', qty: '—', rate: '—', pota: '—', amount: `₹${rupees(num(item.extra_charges), 2)}` };
  }
  // A gold item inside a nang row: no piece data, fine stays visible.
  return { c: '—', s: '—', qty: '—', rate: '—', pota: '—', amount: `${grams(item.fine_payable)} g` };
};

const EntryRow = ({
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
  onDateSave,
  onReturnItem,
  onSettle,
  onOpenSource,
  onCopyId,
  dateDisabled,
  actionDisabled,
  highlighted,
  locked,
  nangMode,
}) => {
  const isPending = row.status === 'pending';
  // Per-row detection: explicit item_kind wins, nangMode catches legacy rows.
  const nangRow = isNangLedgerRow(row, nangMode);
  const purities = row.items
    .map((item) => (item.purity >= 99.9 ? '999' : `${Number(item.purity) || 0}K`))
    .slice(0, 4)
    .join(' · ');
  // Nang rows: backend defaults item_type to the generic 'Item', so the
  // voucher's Piece/Item description is the meaningful name there.
  const itemNames = row.items.map((item) => (nangRow
    ? (item.item_description || item.item_type || 'Item')
    : (item.item_type || item.item_description || 'Item')));

  return (
    <article className={`led-row${expanded ? ' open' : ''}${highlighted ? ' led-flash' : ''}`}>
      <div
        className="led-rowbtn"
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
        <DateControl
          value={row.date}
          label="Entry date"
          variant="rail"
          disabled={dateDisabled || locked}
          onSave={onDateSave}
        />

        <div className="led-rowmain">
          <div className="led-rowid">
            <span className="led-idtag">{row.shortId}</span>
            <FirmBadge firmId={row.firmId} />
            <span className="led-tag count">
              {row.items.length} {row.items.length === 1 ? 'item' : 'items'}
            </span>
            <span className={`led-tag ${isPending ? 'pend' : 'ok'}`}>
              {isPending ? 'Awaiting approval' : 'Approved'}
            </span>
          </div>
          <div className="led-rowline">
            {nangRow ? nangRowSummary(row) : purities || '—'}
            {row.createdBy ? ` · ${row.createdBy}` : ''}
          </div>
          <div className="led-rowtitle">
            <span className="nm">{itemNames.join(', ') || 'Entry'}</span>
          </div>
        </div>

        <div className="led-rowtot">
          {!nangRow && (
            <div className="g">
              {grams(row.fine)}
              <span className="u">g</span>
            </div>
          )}
          <div className="c">₹{rupees(row.cash)}</div>
        </div>

        <ReorderControls
          onMove={onMove}
          canMoveUp={canMoveUp}
          canMoveDown={canMoveDown}
          disabled={reorderDisabled}
        />

        <ChevronDown className="led-ic led-chev" />
      </div>

      <div className="led-rowfoot">
        <VoucherStrip
          vouchers={row.vouchers}
          photos={row.photos}
          onOpen={onOpenVoucher}
        />
        <div className="led-hoveract">
          <button
            type="button"
            className="led-hbtn gold"
            onClick={onSettle}
            disabled={actionDisabled}
            title="Record settlement"
          >
            <IndianRupee className="led-ic" />
            Settle
          </button>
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
          <button
            type="button"
            className="led-hbtn"
            onClick={onEdit}
            disabled={isPending || locked}
            aria-label="Edit entry"
            title={locked ? LOCKED_HINT : 'Edit entry'}
          >
            <Pencil className="led-ic" />
          </button>
          <button
            type="button"
            className="led-hbtn danger"
            onClick={onDelete}
            disabled={isPending || locked}
            aria-label="Delete entry"
            title={locked ? LOCKED_HINT : 'Delete entry'}
          >
            <Trash2 className="led-ic" />
          </button>
        </div>
      </div>

      <div className="led-expander">
        <div>
          <div className="led-exp-inner">
            <div className="led-tablewrap">
              {nangRow ? (
                <table className="led-items led-items-nang">
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th>C pcs</th>
                      <th>S pcs</th>
                      <th>Qty</th>
                      <th>Rate ₹</th>
                      <th>Pota ₹</th>
                      <th>Amount ₹</th>
                    </tr>
                  </thead>
                  <tbody>
                    {row.items.map((item, index) => {
                      const cells = nangItemCells(item);
                      return (
                        <tr key={`${row.id}-${index}`}>
                          <td className="nm">{item.item_description || (item.item_type !== 'Item' ? item.item_type : null) || `Item ${index + 1}`}</td>
                          <td>{cells.c}</td>
                          <td>{cells.s}</td>
                          <td>{cells.qty}</td>
                          <td>{cells.rate}</td>
                          <td>{cells.pota}</td>
                          <td className="fine">{cells.amount}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td className="nm">Total</td>
                      <td />
                      <td />
                      <td />
                      <td />
                      <td />
                      <td>₹{rupees(row.cash)}</td>
                    </tr>
                  </tfoot>
                </table>
              ) : (
              <table className="led-items">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Purity</th>
                    <th>Gross</th>
                    <th>Net</th>
                    <th>Wastage</th>
                    <th>Ghat</th>
                    <th>Fine</th>
                  </tr>
                </thead>
                <tbody>
                  {row.items.map((item, index) => (
                    <tr key={`${row.id}-${index}`}>
                      <td className="nm">{item.item_type || item.item_description || `Item ${index + 1}`}</td>
                      <td>
                        <span className="led-purity">
                          {item.purity >= 99.9 ? '999' : `${Number(item.purity) || 0}K`} · {Number(item.purity) || 0}
                        </span>
                      </td>
                      <td>{grams(item.gross_weight)}</td>
                      <td>{grams(item.net_weight)}</td>
                      <td>{Number(item.wastage_percent || 0).toFixed(2)}%</td>
                      <td>{grams(item.ghat_weight)}</td>
                      <td className="fine">{grams(item.fine_payable)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td className="nm">Total</td>
                    <td />
                    <td />
                    <td />
                    <td />
                    <td />
                    <td>{grams(row.fine)}</td>
                  </tr>
                </tfoot>
              </table>
              )}
            </div>

            <div className="led-metagrid">
              <div>
                <div className="k">{nangRow ? 'Labour / goods total' : 'Extra charges'}</div>
                <div className="v led-mono">₹{rupees(row.cash)}</div>
              </div>
              <div>
                <div className="k">Entered by</div>
                <div className="v">{row.createdBy || '—'}</div>
              </div>
              <div>
                <div className="k">Records</div>
                <div className="v led-mono">
                  {row.vouchers.length} voucher · {row.photos.length} photo
                </div>
              </div>
            </div>

            {row.notes && <div className="led-notesbox">{row.notes}</div>}

            <div className="led-actbar">
              <button type="button" className="led-act gold" onClick={onReturnItem}>
                <Undo2 className="led-ic" />
                Return item
              </button>
              <button
                type="button"
                className="led-act"
                onClick={onAttach}
                disabled={actionDisabled}
              >
                <ImagePlus className="led-ic" />
                Attach
              </button>
              <button
                type="button"
                className="led-act"
                onClick={onEdit}
                disabled={isPending || locked}
                title={locked ? LOCKED_HINT : undefined}
              >
                <Pencil className="led-ic" />
                Edit
              </button>
              <button
                type="button"
                className="led-act danger"
                onClick={onDelete}
                disabled={isPending || locked}
                title={locked ? LOCKED_HINT : undefined}
              >
                <Trash2 className="led-ic" />
                Delete
              </button>
              <span className="spacer" />
              <button type="button" className="led-act" onClick={onOpenSource}>
                <ExternalLink className="led-ic" />
                Open entry
              </button>
              <button type="button" className="led-act" onClick={onCopyId}>
                <ClipboardCopy className="led-ic" />
                Copy id
              </button>
              <button type="button" className="led-act primary" onClick={onSettle}>
                <IndianRupee className="led-ic" />
                Settle
              </button>
            </div>
          </div>
        </div>
      </div>
    </article>
  );
};

export default memo(EntryRow);
