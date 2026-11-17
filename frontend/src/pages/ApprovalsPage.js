import React, { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Check, ChevronLeft, X } from 'lucide-react';
import ImageModal from '../components/ImageModal';
import { convertToApiUrl } from '../utils/imageUtils';
import '../features/ledger/ledger.css';
import {
  approvalAmount,
  approvalLabel,
  approvalSupplierId,
  approvalTypeLabel,
  useApprovals,
} from '../features/approvals/useApprovals';

/**
 * Approval queue.
 *
 * Built on the supplier-ledger shell so the two screens read as one system:
 * same top bar, same wine header, same row cards, same two columns. The left
 * column is what is waiting, the right column is the one you are deciding on.
 *
 * Every row links back to that supplier's ledger, and the ledger links here.
 * Approve and reject call the same endpoints either way.
 */

const when = (value) =>
  value
    ? new Date(value).toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';

const vouchersOf = (approval) => {
  const data = approval.data || {};
  const all = [
    ...(data.voucher_images || []),
    data.voucher_image,
    ...(data.return_images || []),
    ...(data.items || []).flatMap((item) => [...(item.jewellery_images || []), item.jewellery_image]),
  ].filter(Boolean);
  return [...new Set(all)];
};

const factsOf = (approval) => {
  const data = approval.data || {};
  const skip = new Set([
    'items', 'voucher_image', 'voucher_images', 'return_images', 'supplier_name', 'supplier_id', 'notes',
    'weight_changes', 'reason_label', 'reason',
    // Internal plumbing, never useful to the reviewer: the fingerprint is a
    // hash and the totals already appear above as the amount.
    'invoice_fingerprint', 'invoice_id', 'grand_total',
  ]);
  return Object.entries(data)
    .filter(([key, value]) => (
      !skip.has(key)
      && (typeof value === 'string' || typeof value === 'number')
      && String(value).trim() !== ''
    ))
    .slice(0, 8);
};

const ApprovalsPage = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const supplierId = searchParams.get('supplier');

  const { items, loading, error, busyId, reload, approve, reject } = useApprovals({ supplierId });
  const [selectedId, setSelectedId] = useState(null);
  const [reason, setReason] = useState('');
  const [image, setImage] = useState(null);
  // Below 1024px the two ledger columns collapse to one; without these tabs the
  // whole queue was display:none on a phone, leaving the page blank.
  const [mobileColumn, setMobileColumn] = useState('queue');

  const selected = useMemo(
    () => items.find((item) => item.id === selectedId) || items[0] || null,
    [items, selectedId]
  );

  const supplierOfSelected = selected ? approvalSupplierId(selected) : null;

  const decide = async (approval, action) => {
    const ok = action === 'approve' ? await approve(approval) : await reject(approval, reason);
    if (ok) {
      setReason('');
      setSelectedId(null);
      reload();
    }
  };

  return (
    <div className="ledger-v2">
      <div className="led-topbar">
        <div className="led-topbar-in">
          <button
            type="button"
            className="led-iconbtn"
            aria-label="Back"
            onClick={() => navigate(-1)}
          >
            <ChevronLeft className="led-ic" />
          </button>
          <div className="led-titleblock">
            <div className="led-kicker">Navrang Jewellers · Approvals</div>
            <h1>Waiting for approval</h1>
            <div className="led-switcher" style={{ cursor: 'default' }}>
              {supplierId ? 'Filtered to one supplier' : 'Every supplier'}
            </div>
          </div>
          <button
            type="button"
            className="led-btn led-btn-outline"
            onClick={() => navigate('/notifications?tab=payment_reminders')}
          >
            Reminders
          </button>
          {supplierId && (
            <button
              type="button"
              className="led-btn led-btn-outline"
              onClick={() => navigate(`/ledger?supplier=${supplierId}`)}
            >
              Open ledger
            </button>
          )}
        </div>
      </div>

      <div className="led-shell">
        <section className="led-bridge" aria-label="Approval backlog">
          <div className="led-bridge-top">
            <div>
              <h2>
                {loading ? '…' : items.length}
                <span className="led-bpill owed" style={{ marginLeft: 12 }}>
                  {items.length === 1 ? 'request' : 'requests'}
                </span>
              </h2>
              <div className="led-bsub">
                Approving applies the document to the supplier's books and posts it to the ledger.
                Rejecting cancels it and removes its images.
              </div>
            </div>
          </div>
        </section>

        {error && (
          <div className="led-errbar">
            {error}
            <button type="button" className="led-btn led-btn-outline" onClick={reload} disabled={loading}>
              {loading ? 'Retrying…' : 'Try again'}
            </button>
          </div>
        )}

        <div className="led-columns" style={{ marginTop: 18 }}>
          <div className="led-mobtabs" role="tablist" aria-label="Approvals column">
            <button
              type="button"
              role="tab"
              aria-selected={mobileColumn === 'queue'}
              className={mobileColumn === 'queue' ? 'on' : ''}
              onClick={() => setMobileColumn('queue')}
            >
              Queue <span className="cnt">{items.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileColumn === 'review'}
              className={mobileColumn === 'review' ? 'on' : ''}
              onClick={() => setMobileColumn('review')}
            >
              Review
            </button>
          </div>
          <section className={`led-col${mobileColumn === 'queue' ? ' active' : ''}`} aria-labelledby="approvals-queue">
            <div className="led-colhead">
              <div className="led-colhead-top">
                <div>
                  <h3 id="approvals-queue">Queue</h3>
                  <div className="led-colsub">All pending</div>
                </div>
                <div className="led-coltot">
                  {items.length} pending
                  <br />
                  <b>{supplierId ? 'one supplier' : 'all suppliers'}</b>
                </div>
              </div>
            </div>
            <div className="led-colscroll">
              {loading && items.length === 0 && (
                <>
                  <div className="led-skel" />
                  <div className="led-skel" />
                </>
              )}
              {!loading && items.length === 0 && (
                <div className="led-empty">
                  <h4>Nothing waiting</h4>
                  <p>New entries, settlements and returns that need a second pair of eyes land here.</p>
                </div>
              )}
              {items.map((approval) => (
                <button
                  key={approval.id}
                  type="button"
                  className={`led-row led-approvalcard${selected?.id === approval.id ? ' open' : ''}`}
                  onClick={() => { setSelectedId(approval.id); setMobileColumn('review'); }}
                  style={{ display: 'block', width: '100%', textAlign: 'left', cursor: 'pointer', border: 0 }}
                >
                  <div className="led-approvalrow">
                    <span className="led-tag">{approvalTypeLabel(approval)}</span>
                    <span className="led-approvalmain">
                      <span className="nm">{approvalLabel(approval)}</span>
                      <span className="meta">
                        {approvalAmount(approval)} · {approval.submitted_by_name || approval.submitted_by} ·{' '}
                        {when(approval.submitted_at)}
                      </span>
                    </span>
                    <ArrowRight className="led-ic" style={{ width: 15, height: 15 }} />
                  </div>
                </button>
              ))}
            </div>
          </section>

          <section className={`led-col${mobileColumn === 'review' ? ' active' : ''}`} aria-labelledby="approvals-review">
            <div className="led-colhead">
              <div className="led-colhead-top">
                <div>
                  <h3 id="approvals-review">Review</h3>
                  <div className="led-colsub">
                    {selected ? `${approvalTypeLabel(selected)} · ${approvalLabel(selected)}` : 'Nothing selected'}
                  </div>
                </div>
              </div>
            </div>
            <div className="led-colscroll">
              {!selected && (
                <div className="led-empty">
                  <h4>Pick a request</h4>
                  <p>The detail and the approve / reject controls appear here.</p>
                </div>
              )}

              {selected && (
                <article className="led-row open">
                  <div className="led-exp-inner" style={{ borderTop: 0 }}>
                    <div className="led-metagrid">
                      <div>
                        <div className="k">Amount</div>
                        <div className="v led-mono">{approvalAmount(selected)}</div>
                      </div>
                      <div>
                        <div className="k">Submitted by</div>
                        <div className="v">{selected.submitted_by_name || selected.submitted_by}</div>
                      </div>
                      <div>
                        <div className="k">Submitted at</div>
                        <div className="v led-mono">{when(selected.submitted_at)}</div>
                      </div>
                    </div>

                    {(selected.data?.items || []).length > 0 && (
                      <div className="led-tablewrap" style={{ marginTop: 16 }}>
                        <table className="led-items">
                          <thead>
                            <tr>
                              <th>Item</th>
                              <th>Purity</th>
                              <th>Net</th>
                              <th>Fine</th>
                            </tr>
                          </thead>
                          <tbody>
                            {selected.data.items.map((item, index) => (
                              <tr key={index}>
                                <td className="nm">{item.item_type || item.item_description || `Item ${index + 1}`}</td>
                                <td>{Number(item.purity) || 0}</td>
                                <td>{Number(item.net_weight || 0).toFixed(3)}</td>
                                <td className="fine">{Number(item.fine_payable || 0).toFixed(3)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {selected.type === 'stock_weight_change' && (selected.data?.weight_changes || []).length > 0 && (
                      <div style={{ marginTop: 16 }}>
                        <div className="led-colsub" style={{ marginBottom: 8 }}>
                          {selected.data?.reason_label || 'Weight change'}
                          {selected.data?.note ? ` · ${selected.data.note}` : ''}
                        </div>
                        <div className="led-tablewrap">
                          <table className="led-items">
                            <thead>
                              <tr>
                                <th>Tag</th>
                                <th className="hidden sm:table-cell">Item</th>
                                <th>Stock net</th>
                                <th>Bill net</th>
                                <th>Change</th>
                              </tr>
                            </thead>
                            <tbody>
                              {(selected.data.weight_changes || []).map((change) => {
                                const delta = Number(change.difference_grams) || 0;
                                return (
                                  <tr key={change.barcode}>
                                    <td className="nm">#{change.tag_number}</td>
                                    <td className="hidden sm:table-cell">{change.description}</td>
                                    <td className="led-mono">{Number(change.stock_net_weight || 0).toFixed(3)} g</td>
                                    <td className="led-mono">{Number(change.billed_net_weight || 0).toFixed(3)} g</td>
                                    <td className="fine" style={{ color: delta < 0 ? 'var(--led-red, #8F3A2B)' : undefined }}>
                                      {delta > 0 ? '+' : ''}{delta.toFixed(3)} g
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                        <div className="led-colsub" style={{ marginTop: 8 }}>
                          Approving sets the tag to the bill weight, keeps the original weight beside it, and finalizes this bill.
                        </div>
                      </div>
                    )}

                    {factsOf(selected).length > 0 && (
                      <div className="led-metagrid" style={{ marginTop: 16 }}>
                        {factsOf(selected).map(([key, value]) => (
                          <div key={key}>
                            <div className="k">{key.replace(/_/g, ' ')}</div>
                            <div className="v">{String(value)}</div>
                          </div>
                        ))}
                      </div>
                    )}

                    {selected.data?.notes && <div className="led-notesbox">{selected.data.notes}</div>}

                    {vouchersOf(selected).length > 0 && (
                      <div className="led-thumbs" style={{ marginTop: 16 }}>
                        {vouchersOf(selected).map((url, index) => (
                          <button
                            key={`${url}-${index}`}
                            type="button"
                            className="led-thumb"
                            aria-label={`Open page ${index + 1}`}
                            onClick={() => setImage({ url: convertToApiUrl(url), index })}
                          >
                            <i />
                            <i />
                            <i />
                            <i />
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="led-actbar">
                      <button
                        type="button"
                        className="led-act danger"
                        disabled={busyId === selected.id}
                        onClick={() => decide(selected, 'reject')}
                      >
                        <X className="led-ic" />
                        Reject
                      </button>
                      <button
                        type="button"
                        className="led-act primary"
                        disabled={busyId === selected.id}
                        onClick={() => decide(selected, 'approve')}
                      >
                        <Check className="led-ic" />
                        Approve
                      </button>
                      <span className="spacer" />
                      {supplierOfSelected && (
                        <button
                          type="button"
                          className="led-act"
                          onClick={() => navigate(`/ledger?supplier=${supplierOfSelected}`)}
                        >
                          Open supplier ledger
                        </button>
                      )}
                    </div>

                    <div style={{ marginTop: 12 }}>
                      <input
                        aria-label="Rejection reason"
                        style={{ width: '100%', height: 40, borderRadius: 10, border: '1px solid var(--led-rule)', padding: '0 12px', fontSize: 13 }}
                        placeholder="Rejection reason (optional)"
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                      />
                    </div>
                  </div>
                </article>
              )}
            </div>
          </section>
        </div>
      </div>

      {image && (
        <ImageModal
          imageUrl={image.url}
          title="Voucher"
          onClose={() => setImage(null)}
        />
      )}
    </div>
  );
};

export default ApprovalsPage;
