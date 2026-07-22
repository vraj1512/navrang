import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, Search, RefreshCw, TrendingUp, TrendingDown, Package } from 'lucide-react';
import { get } from '../utils/api';
import { toast } from 'sonner';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';

const PURITY_TABS = ['All', '24K', '22K', '18K', 'Silver'];

const TRANSACTION_LABELS = {
  purchase: 'Purchase',
  order_allocation: 'Order Allocation',
  order_return: 'Order Return',
  adjustment: 'Adjustment',
  wastage: 'Wastage',
  sale: 'Sale',
};

function fmtMoney(n) {
  if (!n && n !== 0) return '—';
  return `₹${Number(n).toLocaleString('en-IN')}`;
}

function fmtWeight(g) {
  if (!g && g !== 0) return '—';
  return `${Number(g).toFixed(2)}g`;
}

function transactionPresentation(tx) {
  const quantity = Number(tx.quantity_grams) || 0;
  const rawType = String(tx.transaction_type || '');

  return {
    inbound: quantity >= 0,
    label: TRANSACTION_LABELS[rawType]
      || rawType.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()),
    quantity: Math.abs(quantity),
  };
}

export default function GoldInventory() {
  const navigate = useNavigate();
  const [activePurity, setActivePurity] = useState('All');
  const [search, setSearch] = useState('');
  const [balances, setBalances] = useState([]);
  const [totals, setTotals] = useState({});
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [accessDenied, setAccessDenied] = useState(false);

  const fetchData = async () => {
    setLoading(true);
    try {
      const purityParam = activePurity !== 'All' ? `?purity=${activePurity}` : '';
      const [balanceData, txData] = await Promise.all([
        get(`/inventory/balance${purityParam}`),
        get(`/inventory/transactions?limit=50${activePurity !== 'All' ? `&purity=${activePurity}` : ''}`),
      ]);
      const balancePayload = balanceData.data || balanceData;
      const txPayload = txData.data || txData;

      setAccessDenied(false);

      if (balancePayload.success) {
        if (balancePayload.balance) {
          setBalances([balancePayload.balance]);
          setTotals({
            total_stock_grams: balancePayload.balance.current_stock_grams || 0,
            total_available_grams: balancePayload.balance.available_stock_grams || 0,
            total_value: balancePayload.balance.total_value || 0,
          });
        } else {
          setBalances(balancePayload.balances || []);
          setTotals(balancePayload.totals || {});
        }
      }

      if (txPayload.success) {
        setTransactions(txPayload.transactions || []);
      }
    } catch (error) {
      console.error('Inventory fetch error:', error);
      if (error?.response?.status === 403) {
        setAccessDenied(true);
        toast.error('Access denied — ask admin to enable Inventory access for your account', { duration: 6000 });
      } else {
        toast.error('Failed to load inventory data');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    // eslint-disable-next-line
  }, [activePurity]);

  const filteredTx = transactions.filter(tx =>
    (tx.notes || '').toLowerCase().includes(search.toLowerCase()) ||
    (tx.purity || '').toLowerCase().includes(search.toLowerCase()) ||
    (tx.transaction_type || '').toLowerCase().includes(search.toLowerCase())
  );

  const totalItems = balances.length;

  if (accessDenied) {
    return (
      <AppLayout>
        <div className="flex flex-col items-center justify-center min-h-64 text-center p-8">
          <div className="text-4xl mb-4">🔒</div>
          <h2 className="text-xl font-semibold text-slate-700 mb-2">Inventory Access Required</h2>
          <p className="text-slate-500 text-sm max-w-sm">
            You don't have permission to view gold inventory. Ask your admin to enable
            "Inventory" module access for your account in User Management.
          </p>
        </div>
        <BottomNavigation />
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      {/* Mobile header */}
      <div className="md:hidden flex items-center justify-between px-4 py-4 bg-white border-b border-gray-100">
        <button onClick={() => navigate(-1)} className="flex items-center gap-1 text-gray-700 text-sm" aria-label="Go back"><ChevronLeft size={18} /> Back</button>
        <span className="font-bold text-gray-900">Gold Inventory</span>
        <button onClick={fetchData} className="w-9 h-9 border border-gray-200 rounded-xl flex items-center justify-center" aria-label="Refresh">
          <RefreshCw size={16} className={`text-gray-600 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Desktop header */}
      <div className="hidden md:flex items-center justify-between px-8 py-5 border-b border-gray-100 bg-white">
        <div>
          <div className="font-bold text-gray-900 text-xl">Gold Inventory</div>
          <div className="text-sm text-gray-500">{totalItems} purity categor{totalItems === 1 ? 'y' : 'ies'} tracked</div>
        </div>
        <button onClick={fetchData} className="inline-flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl text-sm font-semibold">
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} /> Refresh
        </button>
      </div>

      <div className="px-4 md:px-8 py-4 pb-24 md:pb-8">
        {/* KPI cards */}
        <div className="grid grid-cols-3 gap-3 mb-4">
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-3 text-center">
            <div className="text-xs text-gray-500 mb-1">Total Stock</div>
            <div className="font-bold text-gray-900 text-sm">{fmtWeight(totals.total_stock_grams)}</div>
          </div>
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-3 text-center">
            <div className="text-xs text-gray-500 mb-1">Available</div>
            <div className="font-bold text-emerald-600 text-sm">{fmtWeight(totals.total_available_grams)}</div>
          </div>
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-3 text-center">
            <div className="text-xs text-gray-500 mb-1">Total Value</div>
            <div className="font-bold text-gray-900 text-sm">{fmtMoney(totals.total_value)}</div>
          </div>
        </div>

        {/* Purity tabs */}
        <div className="flex gap-2 overflow-x-auto no-scrollbar mb-4 pb-1">
          {PURITY_TABS.map((tab) => (
            <button
              key={tab}
              onClick={() => setActivePurity(tab)}
              className={`flex-shrink-0 px-4 py-1.5 rounded-full text-sm font-medium transition-colors whitespace-nowrap ${
                activePurity === tab ? 'bg-emerald-600 text-white' : 'bg-white border border-gray-200 text-gray-600'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        {/* Balance cards per purity */}
        {balances.length > 0 && (
          <div className="flex flex-col gap-3 mb-4">
            {balances.map((b) => (
              <div key={b.purity || b._id} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
                <div className="flex items-center justify-between mb-2">
                  <div className="font-bold text-gray-900 text-sm">{b.purity || 'Unknown'}</div>
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700">
                    {fmtMoney(b.current_rate_per_gram)}/g
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs text-gray-600">
                  <div>
                    <div className="text-gray-400">Stock</div>
                    <div className="font-semibold text-gray-900">{fmtWeight(b.current_stock_grams)}</div>
                  </div>
                  <div>
                    <div className="text-gray-400">Allocated</div>
                    <div className="font-semibold text-orange-600">{fmtWeight(b.allocated_stock_grams)}</div>
                  </div>
                  <div>
                    <div className="text-gray-400">Available</div>
                    <div className="font-semibold text-emerald-600">{fmtWeight(b.available_stock_grams)}</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Search transactions */}
        <div className="relative mb-4">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search transactions..."
            className="w-full pl-9 pr-4 py-2.5 bg-white rounded-2xl border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-300"
          />
        </div>

        {/* Recent transactions */}
        <div className="text-xs font-bold text-gray-400 tracking-wider uppercase px-1 mb-2">Recent Transactions</div>
        {loading ? (
          <div className="text-center py-8 text-gray-400 text-sm">Loading...</div>
        ) : filteredTx.length === 0 ? (
          <div className="text-center py-8">
            <Package size={36} className="mx-auto text-gray-300 mb-2" />
            <div className="text-gray-500 text-sm">No transactions found</div>
            <div className="text-gray-400 text-xs mt-1">Inventory transactions will appear here</div>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {filteredTx.map((tx) => {
              const presentation = transactionPresentation(tx);

              return (
                <div key={tx.id || tx._id} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-3">
                  <div className="flex items-center justify-between mb-1">
                    <div className="flex items-center gap-2">
                      {presentation.inbound ? (
                        <TrendingUp size={14} className="text-emerald-500" />
                      ) : (
                        <TrendingDown size={14} className="text-red-500" />
                      )}
                      <span className={`text-xs font-bold ${presentation.inbound ? 'text-emerald-600' : 'text-red-600'}`}>
                        {presentation.label}
                      </span>
                      <span className="text-xs text-gray-400">{tx.purity}</span>
                    </div>
                    <div className="font-semibold text-gray-900 text-sm">
                      {presentation.inbound ? '+' : '-'}{fmtWeight(presentation.quantity)}
                    </div>
                  </div>
                  {tx.notes && <div className="text-xs text-gray-500 truncate">{tx.notes}</div>}
                  <div className="text-xs text-gray-400 mt-1">
                    {tx.created_at ? new Date(tx.created_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' }) : ''}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <BottomNavigation />
    </AppLayout>
  );
}
