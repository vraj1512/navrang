import React from 'react';
import { X } from 'lucide-react';
import { grams, rupees } from './format';

/**
 * The arithmetic, the same numbers the bridge shows, with the middle terms
 * expanded. This is the screen that answers "why is the balance this number?".
 */
const CalculationDrawer = ({ open, onClose, totals, supplier }) => {
  if (!open) return null;

  const {
    entriesFine,
    settledFine,
    returnedFine,
    entriesCash,
    rateCutCash,
    rateCutPaid,
    cashPaid,
    counts,
    finePending,
    cashPending,
  } = totals;

  return (
    <>
      <div className="led-scrim on" onClick={onClose} aria-hidden="true" />
      <aside className="led-drawer on" role="dialog" aria-modal="true" aria-label="Balance arithmetic">
        <div className="led-drawer-h">
          <div style={{ flex: 1 }}>
            <h3>How the balance is calculated</h3>
            <p>{supplier?.name || 'Supplier'}</p>
          </div>
          <button type="button" className="led-iconbtn" onClick={onClose} aria-label="Close">
            <X className="led-ic" />
          </button>
        </div>

        <div className="led-drawer-b">
          <div className="led-calcblock">
            <h4>Fine metal (999 equivalent)</h4>
            <div className="led-calcline">
              <span className="nm">From {counts.entries} entries</span>
              <span className="amt plus">+{grams(entriesFine)} g</span>
            </div>
            <div className="led-calcline">
              <span className="nm">Fine metal and rate-cut payments</span>
              <span className="amt minus">−{grams(settledFine)} g</span>
            </div>
            <div className="led-calcline">
              <span className="nm">Returns ({counts.returns})</span>
              <span className="amt minus">−{grams(returnedFine)} g</span>
            </div>
            <div className="led-calctotal">
              <span className="nm">Outstanding fine</span>
              <span className="amt">{grams(finePending)} g</span>
            </div>
          </div>

          <div className="led-calcblock">
            <h4>Cash</h4>
            <div className="led-calcline">
              <span className="nm">Extra charges on entries</span>
              <span className="amt plus">+₹{rupees(entriesCash)}</span>
            </div>
            <div className="led-calcline">
              <span className="nm">Rate-cut conversion</span>
              <span className="amt plus">+₹{rupees(rateCutCash)}</span>
            </div>
            <div className="led-calcline">
              <span className="nm">Cash paid on rate cuts</span>
              <span className="amt minus">−₹{rupees(rateCutPaid)}</span>
            </div>
            <div className="led-calcline">
              <span className="nm">Cash payments</span>
              <span className="amt minus">−₹{rupees(cashPaid)}</span>
            </div>
            <div className="led-calctotal">
              <span className="nm">Outstanding cash</span>
              <span className="amt">₹{rupees(cashPending)}</span>
            </div>
          </div>

          <div className="led-calcblock">
            <h4>Rows</h4>
            <div className="led-calcline">
              <span className="nm">Entries</span>
              <span className="amt">{counts.entries}</span>
            </div>
            <div className="led-calcline">
              <span className="nm">Settlements</span>
              <span className="amt">{counts.settlements}</span>
            </div>
            <div className="led-calcline">
              <span className="nm">Returns</span>
              <span className="amt">{counts.returns}</span>
            </div>
          </div>

          <p style={{ fontSize: 12, color: 'var(--led-ink-mute)', lineHeight: 1.6, margin: '14px 0 0' }}>
            A rate cut is a translation, not a payment. It removes grams of fine metal and adds the
            cash equivalent at the agreed rate. If that cash was paid on the same day it appears
            twice, once as added and once as paid, so the net cash effect is zero.
          </p>
        </div>
      </aside>
    </>
  );
};

export default CalculationDrawer;
