import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import apiClient from '../../utils/api';

/**
 * Pending approvals, either for the whole firm or for one supplier.
 *
 * One hook for both entry points: the approvals queue reads it unfiltered, the
 * supplier ledger reads it with a supplier_id. Same data, same actions, so they
 * cannot drift apart.
 */

export const approvalLabel = (approval) => {
  if (approval.type === 'jewellery_entry') {
    return approval.data?.items?.[0]?.supplier_name || 'Jewellery entry';
  }
  if (approval.type === 'ie1_huid_sale') return approval.data?.customer_name || 'HUID sale';
  if (approval.type === 'stock_weight_change') return approval.data?.customer_name || 'Weight change';
  return approval.data?.supplier_name || approval.data?.supplier_id || 'Settlement';
};

export const approvalAmount = (approval) => {
  const data = approval.data || {};
  if (approval.type === 'jewellery_entry') {
    const fine = (data.items || []).reduce((total, item) => total + (Number(item.fine_payable) || 0), 0);
    return `${fine.toFixed(3)} g`;
  }
  if (approval.type === 'supplier_return') return `${(Number(data.fine_metal_returned) || 0).toFixed(3)} g`;
  if (approval.type === 'ie1_huid_sale') return `₹${(Number(data.grand_total) || 0).toLocaleString('en-IN')}`;
  if (approval.type === 'stock_weight_change') {
    const grams = (data.weight_changes || []).reduce((total, change) => total + Math.abs(Number(change.difference_grams) || 0), 0);
    return `₹${(Number(data.grand_total) || 0).toLocaleString('en-IN')} · ${grams.toFixed(3)} g`;
  }
  // A payment deletion carries no amount: it removes one. Saying 0.000 g would
  // read like a zero-value settlement.
  if (approval.type === 'payment_deletion') return '—';
  if (data.settlement_type === 'money') return `₹${(Number(data.amount) || 0).toLocaleString('en-IN')}`;
  if (data.settlement_type === 'money_to_fine') {
    return `₹${(Number(data.cash_paid) || 0).toLocaleString('en-IN')} → +${(Number(data.amount) || 0).toFixed(3)} g`;
  }
  return `${(Number(data.amount) || 0).toFixed(3)} g`;
};

export const approvalSupplierId = (approval) => {
  if (approval.type === 'jewellery_entry') return (approval.data?.items || [])[0]?.supplier_id || null;
  return approval.data?.supplier_id || null;
};

const TYPE_LABEL = {
  jewellery_entry: 'Entry',
  settlement: 'Settlement',
  supplier_return: 'Return',
  ie1_huid_sale: 'HUID sale',
  stock_weight_change: 'Weight change',
  payment_deletion: 'Payment deletion',
};

export const approvalTypeLabel = (approval) => TYPE_LABEL[approval.type] || 'Approval';

const errorText = (error, fallback) => {
  // Axios reports a failed request as "Network Error". On this stack that is
  // usually a 500 whose response the browser could not read (no CORS headers),
  // not a dead connection, so never show the bare axios wording.
  if (error && !error.response) {
    return `${fallback}. The server did not answer properly — try again, and if it repeats tell an admin to check the server logs.`;
  }
  const detail = error?.response?.data?.detail || error?.message;
  return detail ? (typeof detail === 'object' ? JSON.stringify(detail) : String(detail)) : fallback;
};

export const useApprovals = ({ supplierId = null } = {}) => {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await apiClient.get('/approvals', {
        params: { status: 'pending', page_size: 100, ...(supplierId ? { supplier_id: supplierId } : {}) },
      });
      setItems(response.data?.items || []);
    } catch (err) {
      setError(errorText(err, 'Could not load approvals'));
    } finally {
      setLoading(false);
    }
  }, [supplierId]);

  useEffect(() => {
    load();
  }, [load]);

  const approve = useCallback(
    async (approval) => {
      setBusyId(approval.id);
      try {
        await apiClient.post(`/approvals/${approval.id}/approve`);
        toast.success(`${approvalTypeLabel(approval)} approved`);
        await load();
        return true;
      } catch (err) {
        // Four-eyes rule and stale rows both surface here as a clear message.
        toast.error(errorText(err, 'Could not approve'));
        return false;
      } finally {
        setBusyId(null);
      }
    },
    [load]
  );

  const reject = useCallback(
    async (approval, reason) => {
      setBusyId(approval.id);
      try {
        await apiClient.post(`/approvals/${approval.id}/reject`, {
          reason: reason?.trim() || 'No reason provided',
        });
        toast.success(`${approvalTypeLabel(approval)} rejected`);
        await load();
        return true;
      } catch (err) {
        toast.error(errorText(err, 'Could not reject'));
        return false;
      } finally {
        setBusyId(null);
      }
    },
    [load]
  );

  return { items, loading, error, busyId, reload: load, approve, reject };
};

export default useApprovals;
