import React from 'react';
import { IndianRupee, Info, Plus, TrendingUp } from 'lucide-react';
import { balanceStatus, STATUS_WORD } from './atoms';
import { grams, rupees } from './format';

/**
 * The one dark surface on the screen, and the only place the balance is stated.
 *
 * Everything here is read straight from the server's totals, and the arithmetic
 * line is built from the same sums the server used, so the bridge can never
 * disagree with the rows.
 */
const BalanceBridge = ({
  supplier,
  totals,
  loading,
  onAddEntry,
  onRecordSettlement,
  onOpenCalculation,
  canEdit,
  nangMode,
}) => {
  const fineStatus = balanceStatus(totals.finePending);
  const cashStatus = balanceStatus(totals.cashPending);
  const overall = fineStatus === 'owed' || cashStatus === 'owed'
    ? 'owed'
    : fineStatus === 'excess' || cashStatus === 'excess'
      ? 'excess'
      : 'clear';

  const fineEquation = `${grams(totals.entriesFine)} − ${grams(totals.settledFine)} − ${grams(
    totals.returnedFine
  )}${totals.fineFromMoney ? ` + ${grams(totals.fineFromMoney)}` : ''}`;

  const cashEquation = `${rupees(totals.entriesCash)} + ${rupees(totals.rateCutCash)} − ${rupees(
    totals.cashPaid + totals.rateCutPaid + (totals.cashToFinePaid || 0)
  )}`;

  return (
    <section className="led-bridge" aria-label="Open balance">
      <div className="led-bridge-top">
        <div>
          <h2>
            {supplier?.name || 'Supplier'}
            {!loading && (
              <span className={`led-bstatus ${overall}`}>
                <span className={`led-dot ${overall}`} />
                {STATUS_WORD[overall]}
              </span>
            )}
          </h2>
          <div className="led-bsub">
            {[
              nangMode ? 'Nang setting · labour & goods' : null,
              supplier?.contact,
              supplier?.gstin ? `GSTIN ${supplier.gstin}` : null,
              `${totals.counts.entries} entries`,
              `${totals.counts.settlements + totals.counts.returns} settled`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </div>
        </div>

        <div className="led-bactions">
          {canEdit && (
            <button type="button" className="led-btn led-btn-ghost-dark" onClick={onAddEntry}>
              <Plus className="led-ic led-ic-sm" />
              Add entry
            </button>
          )}
          {canEdit && (
            <button type="button" className="led-btn led-btn-gold" onClick={onRecordSettlement}>
              <IndianRupee className="led-ic led-ic-sm" />
              Record settlement
            </button>
          )}
        </div>
      </div>

      <div className={`led-bstats${nangMode ? ' nang' : ''}`}>
        {!nangMode && (
        <div className="led-bs">
          <div className="led-bs-lbl">Fine metal · 999</div>
          <div className="led-bs-val">
            {loading ? '…' : grams(Math.abs(totals.finePending))}
            <span className="u">g</span>
          </div>
          <div className="led-bs-meta">
            <span className={`led-dot ${fineStatus}`} />
            {STATUS_WORD[fineStatus]} · {Math.round(totals.fineClearedPct)}% cleared
          </div>
          {fineStatus !== 'clear' && totals.entriesFine > 0 && (
            <div className="led-bar">
              <i style={{ width: `${Math.min(100, Math.max(0, totals.fineClearedPct))}%` }} />
            </div>
          )}
        </div>
        )}

        <div className="led-bs">
          <div className="led-bs-lbl">{nangMode ? 'Cash payable' : 'Cash'}</div>
          <div className="led-bs-val">
            <span className="u">₹</span>
            {loading ? '…' : rupees(Math.abs(totals.cashPending))}
          </div>
          <div className="led-bs-meta">
            <span className={`led-dot ${cashStatus}`} />
            {STATUS_WORD[cashStatus]} · {Math.round(totals.cashClearedPct)}% cleared
          </div>
          {cashStatus !== 'clear' && totals.entriesCash + totals.rateCutCash > 0 && (
            <div className="led-bar">
              <i style={{ width: `${Math.min(100, Math.max(0, totals.cashClearedPct))}%` }} />
            </div>
          )}
        </div>

        <div className="led-bs led-eq">
          <div className="led-bs-lbl">How this is calculated</div>
          {!nangMode && (
          <div className="led-eqrow">
            <span className="k">Fine</span>
            <span className="f">{loading ? '…' : fineEquation}</span>
            <b>= {grams(totals.finePending)} g</b>
          </div>
          )}
          <div className="led-eqrow">
            <span className="k">Cash</span>
            <span className="f">{loading ? '…' : `₹${cashEquation}`}</span>
            <b>= ₹{rupees(totals.cashPending)}</b>
          </div>
          <button type="button" className="led-linkbtn" onClick={onOpenCalculation}>
            <TrendingUp className="led-ic led-ic-sm" />
            Open full arithmetic
          </button>
        </div>
      </div>

      <div className="led-bs-meta" style={{ marginTop: 14, position: 'relative' }}>
        <Info className="led-ic led-ic-sm" style={{ width: 13, height: 13 }} />
        Left and right are independent streams. A payment clears the running balance, not a specific
        delivery.
      </div>
    </section>
  );
};

export default BalanceBridge;
