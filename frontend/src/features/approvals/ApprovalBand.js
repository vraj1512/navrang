import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Check, Clock, X } from 'lucide-react';
import { approvalAmount, approvalLabel, approvalTypeLabel, useApprovals } from './useApprovals';

/**
 * Pending approvals for one supplier, inside the supplier ledger.
 *
 * This is the second door onto the same queue: the approvals screen lists
 * everything, this lists one supplier's requests in the place where their
 * money already is. Approving here and there call the same endpoint.
 */
const ApprovalBand = ({ supplierId, onChanged }) => {
  const navigate = useNavigate();
  const { items, loading, busyId, approve, reject } = useApprovals({ supplierId });
  const [rejecting, setRejecting] = useState(null);
  const [reason, setReason] = useState('');

  if (loading && !items.length) return null;
  if (!items.length) return null;

  const runApprove = async (approval) => {
    const ok = await approve(approval);
    if (ok) onChanged?.();
  };

  const runReject = async (approval) => {
    const ok = await reject(approval, reason);
    setRejecting(null);
    setReason('');
    if (ok) onChanged?.();
  };

  return (
    <section className="led-approvalband" aria-label="Waiting for approval">
      <div className="led-approvalhead">
        <Clock className="led-ic" style={{ width: 15, height: 15 }} />
        <strong>
          {items.length} waiting for approval
        </strong>
        <button
          type="button"
          className="led-linkbtn"
          style={{ marginLeft: 'auto', color: 'var(--led-wine)', borderColor: 'var(--led-rule)' }}
          onClick={() => navigate(`/approvals?supplier=${supplierId}`)}
        >
          Open queue
          <ArrowRight className="led-ic" style={{ width: 13, height: 13 }} />
        </button>
      </div>

      {items.map((approval) => (
        <div key={approval.id} className="led-approvalrow">
          <span className="led-tag">{approvalTypeLabel(approval)}</span>
          <span className="led-approvalmain">
            <span className="nm">{approvalLabel(approval)}</span>
            <span className="meta">
              {approvalAmount(approval)} · {approval.submitted_by_name || approval.submitted_by}
            </span>
          </span>

          {rejecting === approval.id ? (
            <span className="led-approvalreject">
              <input
                autoFocus
                value={reason}
                placeholder="Why rejected?"
                onChange={(event) => setReason(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') runReject(approval);
                  if (event.key === 'Escape') setRejecting(null);
                }}
              />
              <button
                type="button"
                className="led-act danger"
                disabled={busyId === approval.id}
                onClick={() => runReject(approval)}
              >
                Confirm
              </button>
              <button type="button" className="led-act" onClick={() => setRejecting(null)}>
                Cancel
              </button>
            </span>
          ) : (
            <span className="led-approvalacts">
              <button
                type="button"
                className="led-act"
                disabled={busyId === approval.id}
                onClick={() => {
                  setRejecting(approval.id);
                  setReason('');
                }}
              >
                <X className="led-ic" />
                Reject
              </button>
              <button
                type="button"
                className="led-act primary"
                disabled={busyId === approval.id}
                onClick={() => runApprove(approval)}
              >
                <Check className="led-ic" />
                Approve
              </button>
            </span>
          )}
        </div>
      ))}
    </section>
  );
};

export default ApprovalBand;
