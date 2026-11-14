import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Download, Filter, LockKeyhole, Printer, RefreshCw, ShieldCheck } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { get, post } from '../utils/api';

const fmt = (value, digits = 3) => Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const integer = (value) => Number(value || 0).toLocaleString('en-IN');
const kg = (grams) => (Number(grams || 0) / 1000).toFixed(3);
const COLORS = ['#9a6b22', '#1d4e89', '#7A591D', '#185432', '#7A1F2E', '#be123c', '#5C4A3F', '#0f766e'];
const statusLabel = (status) => String(status || 'unknown').replaceAll('_', ' ');
const sum = (rows, key) => rows.reduce((total, row) => total + Number(row[key] || 0), 0);

function groupRows(rows, key) {
  const grouped = new Map();
  rows.forEach((row) => {
    const label = row[key] || 'Unknown';
    const existing = grouped.get(label) || { name: label, touch: Number(row.touch || 0), net_weight_grams: 0, fine_weight_grams: 0, piece_count: 0, item_count: 0 };
    existing.net_weight_grams += Number(row.net_weight_grams || 0);
    existing.fine_weight_grams += Number(row.fine_weight_grams || 0);
    existing.piece_count += Number(row.piece_count || 0);
    existing.item_count += Number(row.item_count || 1);
    grouped.set(label, existing);
  });
  return [...grouped.values()].sort((a, b) => b.net_weight_grams - a.net_weight_grams);
}

function downloadCsv(rows) {
  const headers = ['Tag', 'Item', 'Category', 'Subcategory', 'Purity', 'Touch', 'Status', 'Pieces', 'Gross grams', 'Less grams', 'Packaging grams', 'Ghat grams', 'Net grams', 'OG grams', 'Fine grams', 'Batch', 'Supplier', 'Location', 'Shelf', 'Storage box', 'BIS Hallmark'];
  const values = rows.map((row) => [row.tag_number, row.item_name, row.category, row.subcategory, row.purity, row.touch, row.status, row.piece_count, row.gross_weight_grams, row.less_weight_grams, row.packaging_weight_grams, row.melting_ghat_grams, row.net_weight_grams, row.og_net_weight_grams != null && Number(row.og_net_weight_grams) > 0 ? row.og_net_weight_grams : '', row.fine_weight_grams, row.batch_id, row.supplier_name, row.location, row.shelf, row.storage_location_name, row.has_bis_hallmark ? 'Yes' : 'No']);
  const csv = [headers, ...values].map((line) => line.map((value) => { const text = String(value ?? ''); return /[",\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text; }).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a'); link.href = url; link.download = 'navrang-gold-stock-report.csv'; link.click(); URL.revokeObjectURL(url);
}

export default function StockReport() {
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [token, setToken] = useState('');
  const [report, setReport] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [purityFilter, setPurityFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');

  const unlock = async (event) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const response = await post('/stock-report/unlock', { password });
      const nextToken = response.data.access_token; setToken(nextToken); setPassword('');
      const reportResponse = await get('/stock-report', { headers: { 'X-Stock-Report-Token': nextToken } }); setReport(reportResponse.data);
    } catch (err) { setError(err.response?.data?.detail || 'The stock report could not be unlocked.'); }
    finally { setBusy(false); }
  };

  const refresh = async () => {
    if (!token) return; setBusy(true); setError('');
    try { const response = await get('/stock-report', { headers: { 'X-Stock-Report-Token': token } }); setReport(response.data); }
    catch (err) { setError(err.response?.data?.detail || 'The stock report could not be refreshed.'); }
    finally { setBusy(false); }
  };

  if (!report) return <UnlockView navigate={navigate} password={password} setPassword={setPassword} unlock={unlock} busy={busy} error={error} />;

  const items = report.item_details || [];
  const purities = [...new Set(items.map((row) => row.purity).filter(Boolean))].sort();
  const statuses = [...new Set(items.map((row) => row.status).filter(Boolean))].sort();
  const categories = [...new Set(items.map((row) => row.category).filter(Boolean))].sort();
  const filteredItems = items.filter((row) => (purityFilter === 'all' || row.purity === purityFilter) && (statusFilter === 'all' || row.status === statusFilter) && (categoryFilter === 'all' || row.category === categoryFilter));
  const filteredPurity = groupRows(filteredItems, 'purity');
  const statusData = groupRows(filteredItems, 'status').map((row) => ({ ...row, name: statusLabel(row.name) }));
  const categoryData = groupRows(filteredItems, 'category').slice(0, 12);
  const net = sum(filteredItems, 'net_weight_grams');
  const fine = sum(filteredItems, 'fine_weight_grams');
  const gross = sum(filteredItems, 'gross_weight_grams');
  const less = sum(filteredItems, 'less_weight_grams') + sum(filteredItems, 'packaging_weight_grams') + sum(filteredItems, 'melting_ghat_grams');
  const pieces = sum(filteredItems, 'piece_count');
  const avgPiece = pieces ? net / pieces : 0;
  const deductionRatio = gross ? (less / gross) * 100 : 0;
  const largestCategory = categoryData[0];
  const largestPurity = filteredPurity[0];
  const bisCount = filteredItems.filter((row) => row.has_bis_hallmark).length;

  return <div className="p-4 md:p-8 space-y-6 max-w-[1480px] mx-auto print:p-0"><header className="flex flex-wrap items-start justify-between gap-4"><div><button type="button" onClick={() => navigate('/command-center')} className="inline-flex items-center gap-2 text-sm text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-stone-100 mb-3 print:hidden"><ArrowLeft size={16} />Back to Command Center</button><div className="flex items-center gap-2"><ShieldCheck className="text-[hsl(var(--success))]" size={22} /><h1 className="font-display text-2xl md:text-3xl font-bold text-stone-900 dark:text-stone-100">Gold Stock Study</h1></div><p className="text-sm text-stone-500 dark:text-stone-400 mt-1">Owner and CA review | Current gold stock excluding sold and melted pieces | Generated {new Date(report.generated_at).toLocaleString('en-IN')}</p></div><div className="flex gap-2 print:hidden"><button onClick={() => window.print()} className="inline-flex items-center gap-2 border border-stone-300 rounded-md px-3 py-2 text-sm font-medium"><Printer size={16} />Print</button><button onClick={() => downloadCsv(filteredItems)} className="inline-flex items-center gap-2 border border-stone-300 rounded-md px-3 py-2 text-sm font-medium"><Download size={16} />CSV</button><button onClick={refresh} disabled={busy} className="inline-flex items-center gap-2 bg-stone-900 text-white rounded-md px-3 py-2 text-sm font-medium"><RefreshCw size={16} className={busy ? 'animate-spin' : ''} />Refresh</button></div></header>

    {report.data_quality_warnings && report.data_quality_warnings.length > 0 && (
      <section className="bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] border border-[#D9C9A8] dark:border-[#4A3D2A] rounded-lg p-4 print:block">
        <div className="flex items-start gap-3">
          <AlertTriangle size={20} className="text-[#7A591D] dark:text-[#C89B4B] mt-0.5 flex-shrink-0" />
          <div>
            <h3 className="text-sm font-semibold text-[#7A591D] dark:text-[#C89B4B] mb-1">CA Review: Data Quality Notes</h3>
            <ul className="text-sm text-[#7A591D] dark:text-[#C89B4B] space-y-1">
              {report.data_quality_warnings.map((w, i) => (
                <li key={i}>• {w.message}</li>
              ))}
            </ul>
            <p className="text-xs text-[#7A591D] dark:text-[#C89B4B] mt-2">These items are included in weight totals but may need documentation review.</p>
          </div>
        </div>
      </section>
    )}

    <section className="bg-card border border-stone-200 rounded-lg p-4 print:hidden"><div className="flex items-center gap-2 text-sm font-semibold text-stone-800 dark:text-stone-100 mb-3"><Filter size={16} />Study filters</div><div className="grid grid-cols-1 sm:grid-cols-3 gap-3"><Select label="Purity" value={purityFilter} onChange={setPurityFilter} options={purities} /><Select label="Status" value={statusFilter} onChange={setStatusFilter} options={statuses} labels={statuses.map(statusLabel)} /><Select label="Category" value={categoryFilter} onChange={setCategoryFilter} options={categories} /></div></section>

    <div className="grid grid-cols-2 lg:grid-cols-5 gap-3"><Stat label="Net gold" value={kg(net)} unit="kg" sub={fmt(net) + ' g'} /><Stat label="Fine equivalent" value={kg(fine)} unit="kg" sub={fmt(fine) + ' g'} /><Stat label="Gross" value={kg(gross)} unit="kg" sub={fmt(gross) + ' g'} /><Stat label="Pieces" value={integer(pieces)} unit="pieces" sub={integer(filteredItems.length) + ' stock rows'} /><Stat label="Avg per piece" value={fmt(avgPiece)} unit="g" sub={fmt(deductionRatio, 1) + '% deductions'} /></div>

    <section className="grid grid-cols-1 xl:grid-cols-3 gap-4"><Panel title="Gold by purity" subtitle="Net weight distribution"><div className="h-[300px]">{filteredPurity.length ? <ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={filteredPurity} dataKey="net_weight_grams" nameKey="name" cx="50%" cy="46%" outerRadius={94} innerRadius={48} paddingAngle={2}>{filteredPurity.map((row, i) => <Cell key={row.name} fill={COLORS[i % COLORS.length]} />)}</Pie><Tooltip formatter={(value) => [fmt(value) + ' g', 'Net weight']} /><Legend /></PieChart></ResponsiveContainer> : <Empty />}</div></Panel><Panel title="Stock status" subtitle="Where the physical stock currently sits"><div className="h-[300px]">{statusData.length ? <ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={statusData} dataKey="net_weight_grams" nameKey="name" cx="50%" cy="46%" outerRadius={94} innerRadius={48} paddingAngle={2}>{statusData.map((row, i) => <Cell key={row.name} fill={COLORS[(i + 2) % COLORS.length]} />)}</Pie><Tooltip formatter={(value) => [fmt(value) + ' g', 'Net weight']} /><Legend /></PieChart></ResponsiveContainer> : <Empty />}</div></Panel><Panel title="Owner insights" subtitle="Decision points from the current stock"><div className="space-y-3 text-sm"><Insight label="Largest purity holding" value={largestPurity ? largestPurity.name + ' | ' + kg(largestPurity.net_weight_grams) + ' kg' : 'No data'} /><Insight label="Largest category" value={largestCategory ? largestCategory.name + ' | ' + kg(largestCategory.net_weight_grams) + ' kg' : 'No data'} /><Insight label="Average physical piece" value={fmt(avgPiece) + ' g net'} /><Insight label="Deductions against gross" value={fmt(less) + ' g | ' + fmt(deductionRatio, 1) + '%'} /><Insight label="BIS-hallmarked rows" value={integer(bisCount) + ' of ' + integer(filteredItems.length)} /><Insight label="Study scope" value={purityFilter === 'all' && statusFilter === 'all' && categoryFilter === 'all' ? 'Complete current stock' : 'Filtered selection'} /></div></Panel></section>

    <Panel title="Category weight analysis" subtitle="Top categories by net gold weight"><div className="h-[340px]">{categoryData.length ? <ResponsiveContainer width="100%" height="100%"><BarChart data={categoryData} layout="vertical" margin={{ top: 8, right: 24, left: 50, bottom: 8 }}><CartesianGrid strokeDasharray="3 3" horizontal={false} /><XAxis type="number" tickFormatter={(value) => kg(value) + ' kg'} /><YAxis type="category" dataKey="name" width={110} tick={{ fontSize: 11 }} /><Tooltip formatter={(value) => [fmt(value) + ' g', 'Net weight']} /><Bar dataKey="net_weight_grams" fill="#9a6b22" radius={[0, 4, 4, 0]} /></BarChart></ResponsiveContainer> : <Empty />}</div></Panel>

    <section className="grid grid-cols-1 xl:grid-cols-2 gap-4"><Panel title="Purity and touch ledger" subtitle="Totals for CA reconciliation"><Table><thead><tr><Th>Purity</Th><Th>Touch</Th><Th>Items</Th><Th>Pieces</Th><Th>Net g</Th><Th>Fine g</Th></tr></thead><tbody>{filteredPurity.map((row) => <tr key={row.name} className="border-t border-stone-100"><Td strong>{row.name}</Td><Td>{fmt(row.touch || 0, 0)}</Td><Td>{integer(row.item_count)}</Td><Td>{integer(row.piece_count)}</Td><Td>{fmt(row.net_weight_grams)}</Td><Td strong>{fmt(row.fine_weight_grams)}</Td></tr>)}</tbody></Table></Panel><Panel title="Status ledger" subtitle="Net gold and physical count by status"><Table><thead><tr><Th>Status</Th><Th>Items</Th><Th>Pieces</Th><Th>Net g</Th><Th>Net kg</Th></tr></thead><tbody>{statusData.map((row) => <tr key={row.name} className="border-t border-stone-100"><Td strong>{row.name}</Td><Td>{integer(row.item_count)}</Td><Td>{integer(row.piece_count)}</Td><Td>{fmt(row.net_weight_grams)}</Td><Td>{kg(row.net_weight_grams)}</Td></tr>)}</tbody></Table></Panel></section>

    <Panel title="Item-level stock register" subtitle={integer(filteredItems.length) + ' rows in current study'}><div className="overflow-x-auto max-h-[560px]"><Table><thead className="sticky top-0 z-10 bg-stone-50"><tr><Th>Tag</Th><Th>Item / category</Th><Th>Purity</Th><Th>Status</Th><Th>Pieces</Th><Th>Gross g</Th><Th>Less g</Th><Th>Net g</Th><Th>Fine g</Th><Th>Location</Th><Th>Shelf / box</Th><Th>BIS</Th></tr></thead><tbody>{filteredItems.map((row, i) => <tr key={row.tag_number || i} className="border-t border-stone-100"><Td strong>{row.tag_number || '-'}</Td><Td><div className="font-medium">{row.item_name}</div><div className="text-xs text-stone-500 dark:text-stone-400">{row.category}{row.subcategory ? ' / ' + row.subcategory : ''}</div></Td><Td>{row.purity}<div className="text-xs text-stone-500 dark:text-stone-400">{fmt(row.touch, 0)}</div></Td><Td>{statusLabel(row.status)}</Td><Td>{integer(row.piece_count)}</Td><Td>{fmt(row.gross_weight_grams)}</Td><Td>{fmt(Number(row.less_weight_grams) + Number(row.packaging_weight_grams) + Number(row.melting_ghat_grams))}</Td><Td strong>{fmt(row.net_weight_grams)}</Td><Td>{fmt(row.fine_weight_grams)}</Td><Td>{row.location || '-'}</Td><Td>{row.shelf || row.storage_location_name || '-'}</Td><Td>{row.has_bis_hallmark ? 'Yes' : '-'}</Td></tr>)}</tbody></Table></div></Panel>
    <p className="text-xs text-stone-500 dark:text-stone-400 print:mt-4">Method note: net weight is the stock record's gross weight after recorded deductions. Fine equivalent is net weight multiplied by touch / 1000. This is a weight statement, not a market valuation; CA valuation should use the approved reporting-date rate and accounting policy.</p>{error && <p className="text-sm text-destructive">{error}</p>}</div>;
}

function UnlockView({ navigate, password, setPassword, unlock, busy, error }) { return <div className="max-w-xl mx-auto p-4 md:p-8"><button type="button" onClick={() => navigate('/command-center')} className="inline-flex items-center gap-2 text-sm text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-stone-100 mb-4"><ArrowLeft size={16} />Back to Command Center</button><div className="bg-card border border-[#D9C9A8] dark:border-[#4A3D2A] rounded-lg shadow-sm p-6 md:p-8"><div className="flex items-start gap-3 mb-6"><div className="p-2 rounded-lg bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B]"><LockKeyhole size={22} /></div><div><h1 className="font-display text-xl font-bold text-stone-900 dark:text-stone-100">Admin Stock Report</h1><p className="text-sm text-stone-500 dark:text-stone-400 mt-1">Professional gold stock study for owner, CA, and family review.</p></div></div><div className="flex gap-2 p-3 bg-[hsl(var(--destructive)/0.08)] border border-[hsl(var(--destructive)/0.3)] rounded-lg text-sm text-destructive mb-5"><AlertTriangle size={18} className="shrink-0 mt-0.5" /><span>Admin-only, separately password-protected, read-only report. It includes weight, purity, stock status, deductions, charts, and item detail.</span></div><form onSubmit={unlock} className="space-y-4"><label className="block text-sm font-medium text-stone-700 dark:text-stone-300">Report password<input autoFocus type="password" value={password} onChange={(event) => setPassword(event.target.value)} className="mt-1 w-full border border-stone-300 rounded-md px-3 py-2.5" autoComplete="off" /></label><button disabled={busy || !password} className="w-full bg-stone-900 text-white rounded-md py-2.5 font-medium disabled:opacity-50">{busy ? 'Verifying...' : 'Unlock report'}</button></form>{error && <p className="text-sm text-destructive mt-4">{error}</p>}</div></div>; }
function Select({ label, value, onChange, options, labels = options }) { return <label className="text-sm text-stone-700 dark:text-stone-300">{label}<select value={value} onChange={(event) => onChange(event.target.value)} className="mt-1 w-full border border-stone-300 rounded-md px-3 py-2 bg-card"><option value="all">All</option>{options.map((option, index) => <option key={option} value={option}>{labels[index] || option}</option>)}</select></label>; }
function Panel({ title, subtitle, children }) { return <section className="bg-card border border-stone-200 rounded-lg overflow-hidden"><div className="px-4 py-3 border-b border-stone-200"><h2 className="font-semibold text-stone-900 dark:text-stone-100">{title}</h2>{subtitle && <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">{subtitle}</p>}</div><div className="p-4">{children}</div></section>; }
function Table({ children }) { return <table className="w-full text-sm min-w-[720px]">{children}</table>; }
function Th({ children }) { return <th className="text-left px-3 py-2 text-xs uppercase tracking-wide text-stone-500 dark:text-stone-400 whitespace-nowrap">{children}</th>; }
function Td({ children, strong }) { return <td className={'px-3 py-2 whitespace-nowrap ' + (strong ? 'font-semibold text-stone-900 dark:text-stone-100' : 'text-stone-700 dark:text-stone-300')}>{children}</td>; }
function Stat({ label, value, unit, sub }) { return <div className="bg-card border border-stone-200 rounded-lg p-4"><p className="text-xs uppercase tracking-wide text-stone-500 dark:text-stone-400">{label}</p><p className="text-2xl font-bold text-stone-900 dark:text-stone-100 mt-1">{value} <span className="text-sm font-medium text-stone-500 dark:text-stone-400">{unit}</span></p><p className="text-xs text-stone-500 dark:text-stone-400 mt-1">{sub}</p></div>; }
function Insight({ label, value }) { return <div className="flex items-start justify-between gap-3 border-b border-stone-100 pb-2"><span className="text-stone-500 dark:text-stone-400">{label}</span><strong className="text-right text-stone-900 dark:text-stone-100">{value}</strong></div>; }
function Empty() { return <div className="h-full grid place-items-center text-sm text-stone-500 dark:text-stone-400">No data for the selected filters.</div>; }
