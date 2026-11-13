import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { get, post, del, getApiFirmId, getApiFirmToken } from '../utils/api';
import { useAuth } from '../contexts/AuthContext';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';
import { ArrowLeft, Download, Package, Truck, CheckCircle, Trash2 } from 'lucide-react';

const fmtDate = (value) => {
  if (!value) return '—';
  try {
    return new Date(value).toLocaleDateString('en-IN', {
      day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    });
  } catch {
    return String(value).slice(0, 16).replace('T', ' ');
  }
};

const fmtMoney = (value) => new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', maximumFractionDigits: 2,
}).format(Number(value || 0));

export default function BringBackChallanDetail() {
  const { challanId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [challan, setChallan] = useState(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const response = await get(`/bring-back-challans/${challanId}`);
      setChallan(response.data || {});
    } catch (error) {
      toast.error(error?.sanitizedMessage || 'Failed to load challan');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [challanId]);

  const firmQuery = () => {
    const firmId = getApiFirmId();
    const firmToken = getApiFirmToken();
    return firmId === 'IE1' ? `?firm_id=IE1&firm_token=${encodeURIComponent(firmToken)}` : '';
  };

  const downloadPdf = () => {
    window.open(
      `${process.env.REACT_APP_BACKEND_URL}/api/bring-back-challans/${challanId}/pdf${firmQuery()}`,
      '_blank',
      'noopener,noreferrer',
    );
  };

  const handleMarkDelivered = async () => {
    if (!window.confirm('Mark this challan as delivered? This action confirms receipt without QR code scan.')) return;
    setActionLoading(true);
    try {
      await post(`/bring-back-challans/${challanId}/admin-mark-delivered`);
      toast.success('Challan marked as delivered');
      await load();
    } catch (error) {
      toast.error(error?.sanitizedMessage || 'Failed to mark delivered');
    } finally {
      setActionLoading(false);
    }
  };

  const handleSoftDelete = async () => {
    if (!window.confirm('Soft-delete this challan? It will be moved to Trash and can be restored later.')) return;
    setActionLoading(true);
    try {
      await del(`/bring-back-challans/${challanId}`);
      toast.success('Challan moved to trash');
      navigate('/bring-back-challan');
    } catch (error) {
      toast.error(error?.sanitizedMessage || 'Failed to delete challan');
    } finally {
      setActionLoading(false);
    }
  };

  if (loading) {
    return <AppLayout><div className="p-8 text-center text-stone-500 dark:text-stone-400">Loading...</div><BottomNavigation /></AppLayout>;
  }
  if (!challan) return null;

  const totalWeight = (challan.items || []).reduce((sum, item) => sum + (Number(item.weight_grams) || 0), 0);
  const delivered = challan.delivery_status === 'delivered';
  const isAdmin = user?.role === 'admin';

  return (
    <AppLayout>
      <div className="max-w-3xl mx-auto px-4 py-4 pb-24 md:pb-6">
        <div className="flex items-start justify-between gap-3 mb-5">
          <div className="flex items-start gap-3 min-w-0">
            <button onClick={() => navigate('/bring-back-challan')} className="mt-0.5 p-1.5 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-700" aria-label="Back to bring back challans">
              <ArrowLeft className="h-5 w-5 text-stone-600 dark:text-stone-300" />
            </button>
            <div className="min-w-0">
              <h1 className="font-mono text-lg font-bold text-stone-900 dark:text-white break-all">{challan.challan_number}</h1>
              <p className="text-sm text-stone-500 dark:text-stone-400 mt-1">{challan.supplier_name}</p>
            </div>
          </div>
          <span className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-semibold ${delivered ? 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))]' : 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#9C7530] dark:text-[#C89B4B]'}`}>
            {delivered ? 'Delivered' : 'Pending'}
          </span>
        </div>

        <div className="flex flex-wrap gap-2 mb-5">
          <button onClick={downloadPdf} className="inline-flex items-center gap-2 px-3 py-2 text-sm font-semibold bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] rounded-lg">
            <Download className="h-4 w-4" /> Download stamped PDF
          </button>
          {isAdmin && !delivered && (
            <button 
              onClick={handleMarkDelivered} 
              disabled={actionLoading}
              className="inline-flex items-center gap-2 px-3 py-2 text-sm font-semibold bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg"
            >
              <CheckCircle className="h-4 w-4" /> Mark Delivered
            </button>
          )}
          {isAdmin && (
            <button 
              onClick={handleSoftDelete} 
              disabled={actionLoading}
              className="inline-flex items-center gap-2 px-3 py-2 text-sm font-semibold bg-destructive hover:bg-destructive disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg"
            >
              <Trash2 className="h-4 w-4" /> Delete
            </button>
          )}
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <section className="border border-stone-200 dark:border-stone-700 rounded-xl p-4 bg-white dark:bg-stone-800">
            <h2 className="text-xs font-bold uppercase text-stone-500 dark:text-stone-400 mb-3">Route</h2>
            <div className="text-sm text-stone-700 dark:text-stone-200 space-y-2">
              <p><span className="text-stone-500 dark:text-stone-400">From:</span> <strong>{challan.supplier_name}</strong></p>
              <p className="whitespace-pre-line text-stone-600 dark:text-stone-300">{challan.supplier_address || 'Supplier address not recorded'}</p>
              <p><span className="text-stone-500 dark:text-stone-400">To:</span> <strong>Navrang Jewellers</strong></p>
            </div>
          </section>

          <section className="border border-stone-200 dark:border-stone-700 rounded-xl p-4 bg-white dark:bg-stone-800">
            <h2 className="text-xs font-bold uppercase text-stone-500 dark:text-stone-400 mb-3 flex items-center gap-2"><Truck className="h-4 w-4" /> Carrier</h2>
            <div className="text-sm text-stone-700 dark:text-stone-200 space-y-2">
              <p><strong>{challan.delivery_person_name}</strong></p>
              <p>{challan.delivery_person_phone || 'No phone recorded'}</p>
              <p><span className="text-stone-500 dark:text-stone-400">Vehicle:</span> {challan.vehicle_number || 'Not recorded'}</p>
              <p><span className="text-stone-500 dark:text-stone-400">Created:</span> {fmtDate(challan.created_at)}</p>
            </div>
          </section>
        </div>

        <section className="mt-4 border border-stone-200 dark:border-stone-700 rounded-xl overflow-hidden bg-white dark:bg-stone-800">
          <div className="p-4 border-b border-stone-200 dark:border-stone-700 flex items-center justify-between">
            <h2 className="text-sm font-bold text-stone-900 dark:text-white flex items-center gap-2"><Package className="h-4 w-4" /> Items</h2>
            <span className="text-sm font-semibold text-[#5C4A3F] dark:text-[#CBBBA9]">{totalWeight.toFixed(3)} g</span>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-stone-50 dark:bg-stone-700/50 text-left text-xs text-stone-500 dark:text-stone-400">
                <tr><th className="px-4 py-3">Description</th><th className="px-4 py-3">Purity</th><th className="px-4 py-3 text-right">Weight</th><th className="px-4 py-3 text-right">Qty</th></tr>
              </thead>
              <tbody>
                {(challan.items || []).map((item, index) => (
                  <tr key={`${item.description}-${index}`} className="border-t border-stone-100 dark:border-stone-700">
                    <td className="px-4 py-3 text-stone-800 dark:text-stone-100">{item.description}</td>
                    <td className="px-4 py-3 text-stone-600 dark:text-stone-300">{item.purity}</td>
                    <td className="px-4 py-3 text-right text-stone-800 dark:text-stone-100">{Number(item.weight_grams || 0).toFixed(3)} g</td>
                    <td className="px-4 py-3 text-right text-stone-800 dark:text-stone-100">{item.quantity}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="mt-4 grid gap-4 md:grid-cols-2">
          <div className="border border-border rounded-xl p-4 bg-muted">
            <p className="text-xs font-bold uppercase text-[#5C4A3F] dark:text-[#A08D7B]">Insurance Value</p>
            <p className="mt-1 text-xl font-bold text-[#5C4A3F] dark:text-purple-100">{fmtMoney(challan.insurance_value)}</p>
          </div>
          <div className="border border-stone-200 dark:border-stone-700 rounded-xl p-4 bg-white dark:bg-stone-800">
            <p className="text-xs font-bold uppercase text-stone-500 dark:text-stone-400">Payment Voucher</p>
            {challan.is_paid ? <p className="mt-1 text-sm font-semibold text-stone-900 dark:text-white">{fmtMoney(challan.payment_amount)} via {challan.payment_mode || 'Not recorded'}</p> : <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">No supplier payment recorded</p>}
          </div>
        </section>

        {challan.remarks && (
          <section className="mt-4 border border-stone-200 dark:border-stone-700 rounded-xl p-4 bg-white dark:bg-stone-800">
            <h2 className="text-xs font-bold uppercase text-stone-500 dark:text-stone-400 mb-2">Remarks</h2>
            <p className="text-sm whitespace-pre-line text-stone-700 dark:text-stone-200">{challan.remarks}</p>
          </section>
        )}

        {delivered && <p className="mt-4 text-sm text-[hsl(var(--success))]">Confirmed {fmtDate(challan.delivered_at)}{challan.delivery_confirmed_by ? ` by ${challan.delivery_confirmed_by}` : ''}.</p>}
      </div>
      <BottomNavigation />
    </AppLayout>
  );
}
