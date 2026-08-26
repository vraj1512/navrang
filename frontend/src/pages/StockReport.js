import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, LockKeyhole, RefreshCw, ShieldCheck } from 'lucide-react';
import { get, post } from '../utils/api';

const fmt = (value, digits = 3) => Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const kg = (grams) => (Number(grams || 0) / 1000).toFixed(3);

export default function StockReport() {
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [token, setToken] = useState('');
  const [report, setReport] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const unlock = async (event) => {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      const response = await post('/stock-report/unlock', { password });
      const nextToken = response.data.access_token;
      setToken(nextToken);
      setPassword('');
      const reportResponse = await get('/stock-report', { headers: { 'X-Stock-Report-Token': nextToken } });
      setReport(reportResponse.data);
    } catch (err) {
      setError(err.response?.data?.detail || 'The stock report could not be unlocked.');
    } finally { setBusy(false); }
  };

  const refresh = async () => {
    if (!token) return;
    setBusy(true); setError('');
    try {
      const response = await get('/stock-report', { headers: { 'X-Stock-Report-Token': token } });
      setReport(response.data);
    } catch (err) { setError(err.response?.data?.detail || 'The stock report could not be refreshed.'); }
    finally { setBusy(false); }
  };

  if (!report) return (
    <div className="max-w-xl mx-auto p-4 md:p-8">
      <button type="button" onClick={() => navigate('/command-center')} className="inline-flex items-center gap-2 text-sm text-gray-600 hover:text-gray-900 mb-4"><ArrowLeft size={16} />Back to Command Center</button>
      <div className="bg-white border border-amber-200 rounded-lg shadow-sm p-6 md:p-8">
        <div className="flex items-start gap-3 mb-6"><div className="p-2 rounded-lg bg-amber-50 text-amber-700"><LockKeyhole size={22} /></div><div><h1 className="text-xl font-bold text-gray-900">Admin Stock Report</h1><p className="text-sm text-gray-500 mt-1">Gold weight and purity report for family and CA review.</p></div></div>
        <div className="flex gap-2 p-3 bg-red-50 border border-red-100 rounded-lg text-sm text-red-800 mb-5"><AlertTriangle size={18} className="shrink-0 mt-0.5" /><span>This report is restricted to admins and protected by a separate report password. It is read-only.</span></div>
        <form onSubmit={unlock} className="space-y-4"><label className="block text-sm font-medium text-gray-700">Report password<input autoFocus type="password" value={password} onChange={(e) => setPassword(e.target.value)} className="mt-1 w-full border border-gray-300 rounded-md px-3 py-2.5" autoComplete="off" /></label><button disabled={busy || !password} className="w-full bg-gray-900 text-white rounded-md py-2.5 font-medium disabled:opacity-50">{busy ? 'Verifying...' : 'Unlock report'}</button></form>
        {error && <p className="text-sm text-red-600 mt-4">{error}</p>}
      </div>
    </div>
  );

  const t = report.totals || {};
  return <div className="p-4 md:p-8 space-y-6 max-w-7xl mx-auto"><div className="flex flex-wrap items-center justify-between gap-3"><div><button type="button" onClick={() => navigate('/command-center')} className="inline-flex items-center gap-2 text-sm text-gray-600 hover:text-gray-900 mb-3"><ArrowLeft size={16} />Back to Command Center</button><div className="flex items-center gap-2"><ShieldCheck className="text-emerald-600" size={22} /><h1 className="text-2xl font-bold text-gray-900">Gold Stock Report</h1></div><p className="text-sm text-gray-500 mt-1">Current gold stock, excluding sold and melted pieces. Generated {new Date(report.generated_at).toLocaleString('en-IN')}</p></div><button onClick={refresh} disabled={busy} className="inline-flex items-center gap-2 border border-gray-300 rounded-md px-3 py-2 text-sm font-medium"><RefreshCw size={16} className={busy ? 'animate-spin' : ''} />Refresh</button></div><div className="grid grid-cols-2 lg:grid-cols-4 gap-3"><Stat label="Net gold" value={kg(t.net_weight_grams)} unit="kg" sub={fmt(t.net_weight_grams) + ' g'} /><Stat label="Fine gold equivalent" value={kg(t.fine_weight_grams)} unit="kg" sub={fmt(t.fine_weight_grams) + ' g'} /><Stat label="Gross weight" value={kg(t.gross_weight_grams)} unit="kg" sub={fmt(t.gross_weight_grams) + ' g'} /><Stat label="Pieces / items" value={Number(t.piece_count || 0).toLocaleString('en-IN')} unit="pieces" sub={Number(t.item_count || 0).toLocaleString('en-IN') + ' stock rows'} /></div><section className="bg-white border border-gray-200 rounded-lg overflow-hidden"><div className="px-4 py-3 border-b border-gray-200"><h2 className="font-semibold text-gray-900">Purity summary</h2></div><div className="overflow-x-auto"><table className="w-full text-sm"><thead className="bg-gray-50 text-gray-600"><tr><th className="text-left px-4 py-3">Purity</th><th className="text-right px-4 py-3">Touch</th><th className="text-right px-4 py-3">Items</th><th className="text-right px-4 py-3">Pieces</th><th className="text-right px-4 py-3">Net grams</th><th className="text-right px-4 py-3">Fine grams</th></tr></thead><tbody>{(report.by_purity || []).map((row) => <tr key={row.purity} className="border-t border-gray-100"><td className="px-4 py-3 font-medium">{row.purity}</td><td className="px-4 py-3 text-right">{fmt(row.touch, 0)}</td><td className="px-4 py-3 text-right">{row.item_count}</td><td className="px-4 py-3 text-right">{row.piece_count}</td><td className="px-4 py-3 text-right">{fmt(row.net_weight_grams)}</td><td className="px-4 py-3 text-right font-medium">{fmt(row.fine_weight_grams)}</td></tr>)}</tbody></table></div></section><section className="bg-white border border-gray-200 rounded-lg overflow-hidden"><div className="px-4 py-3 border-b border-gray-200"><h2 className="font-semibold text-gray-900">Detailed breakdown</h2></div><div className="overflow-x-auto"><table className="w-full text-sm"><thead className="bg-gray-50 text-gray-600"><tr><th className="text-left px-4 py-3">Category</th><th className="text-left px-4 py-3">Purity / status</th><th className="text-right px-4 py-3">Items</th><th className="text-right px-4 py-3">Pieces</th><th className="text-right px-4 py-3">Gross g</th><th className="text-right px-4 py-3">Deductions g</th><th className="text-right px-4 py-3">Net g</th></tr></thead><tbody>{(report.details || []).map((row, i) => <tr key={i} className="border-t border-gray-100"><td className="px-4 py-3">{row.category}</td><td className="px-4 py-3">{row.purity} / {row.status}</td><td className="px-4 py-3 text-right">{row.item_count}</td><td className="px-4 py-3 text-right">{row.piece_count}</td><td className="px-4 py-3 text-right">{fmt(row.gross_weight_grams)}</td><td className="px-4 py-3 text-right">{fmt(Number(row.less_weight_grams) + Number(row.packaging_weight_grams) + Number(row.melting_ghat_grams))}</td><td className="px-4 py-3 text-right font-semibold">{fmt(row.net_weight_grams)}</td></tr>)}</tbody></table></div></section><p className="text-xs text-gray-500">This report is a stock-weight statement, not a market-value statement. Gold value should be calculated separately using the approved rate for the reporting date.</p></div>;
}

function Stat({ label, value, unit, sub }) { return <div className="bg-white border border-gray-200 rounded-lg p-4"><p className="text-xs uppercase tracking-wide text-gray-500">{label}</p><p className="text-2xl font-bold text-gray-900 mt-1">{value} <span className="text-sm font-medium text-gray-500">{unit}</span></p><p className="text-xs text-gray-500 mt-1">{sub}</p></div>; }
