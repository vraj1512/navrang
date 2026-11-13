import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ChevronLeft,
  Package,
  RefreshCw,
  Search,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { get } from '../utils/api';
import { toast } from 'sonner';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';

const PURITY_TABS = ['All', '24K', '22K', '20K', '18K', '14K', 'Silver'];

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

function fmtDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
  });
}

function isCanceledRequest(error) {
  return error?.name === 'CanceledError' || error?.code === 'ERR_CANCELED';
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

function transactionDetails(tx) {
  return [
    tx.supplier_name,
    tx.order_number ? `Order ${tx.order_number}` : '',
    tx.reference_number ? `Ref ${tx.reference_number}` : '',
    tx.created_by_name ? `By ${tx.created_by_name}` : '',
  ].filter(Boolean);
}

function SectionError({ message, onRetry }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-[hsl(var(--destructive)/0.3)] bg-[hsl(var(--destructive)/0.08)] px-3 py-3 text-sm text-destructive">
      <div className="flex min-w-0 items-center gap-2">
        <AlertCircle size={17} className="shrink-0" />
        <span>{message}</span>
      </div>
      <button
        type="button"
        onClick={onRetry}
        className="min-h-10 shrink-0 rounded-lg border border-[hsl(var(--destructive)/0.3)] bg-white px-3 text-xs font-semibold text-destructive"
      >
        Retry
      </button>
    </div>
  );
}

export default function GoldInventory() {
  const navigate = useNavigate();
  const requestIdRef = useRef(0);
  const abortControllerRef = useRef(null);
  const [activePurity, setActivePurity] = useState('All');
  const [search, setSearch] = useState('');
  const [balances, setBalances] = useState([]);
  const [totals, setTotals] = useState({});
  const [transactions, setTransactions] = useState([]);
  const [transactionTotal, setTransactionTotal] = useState(0);
  const [trackedPurityCount, setTrackedPurityCount] = useState(0);
  const [balanceLoading, setBalanceLoading] = useState(true);
  const [transactionsLoading, setTransactionsLoading] = useState(true);
  const [balanceError, setBalanceError] = useState('');
  const [transactionsError, setTransactionsError] = useState('');
  const [accessDenied, setAccessDenied] = useState(false);

  const fetchData = useCallback(async ({ clear = false } = {}) => {
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setBalanceLoading(true);
    setTransactionsLoading(true);
    setBalanceError('');
    setTransactionsError('');
    setAccessDenied(false);
    if (clear) {
      setBalances([]);
      setTotals({});
      setTransactions([]);
    }

    const purityQuery = activePurity !== 'All'
      ? `purity=${encodeURIComponent(activePurity)}`
      : '';
    const balanceUrl = `/inventory/balance${purityQuery ? `?${purityQuery}` : ''}`;
    const transactionUrl = `/inventory/transactions?limit=50${purityQuery ? `&${purityQuery}` : ''}`;

    const isCurrentRequest = () => (
      requestId === requestIdRef.current && !controller.signal.aborted
    );
    let accessToastShown = false;
    const handleAccessDenied = (error) => {
      if (error?.response?.status !== 403 || !isCurrentRequest()) return false;
      setAccessDenied(true);
      if (!accessToastShown) {
        accessToastShown = true;
        toast.error('Access denied — ask admin to enable Inventory access for your account', {
          duration: 6000,
        });
      }
      return true;
    };

    const balancePromise = get(balanceUrl, { signal: controller.signal })
      .then((response) => {
        if (!isCurrentRequest()) return;
        const payload = response.data || response;
        if (payload?.success) {
          if (payload.balance) {
            setBalances([payload.balance]);
            setTotals({
              total_stock_grams: payload.balance.current_stock_grams || 0,
              total_available_grams: payload.balance.available_stock_grams || 0,
              total_value: payload.balance.total_value || 0,
            });
          } else {
            const nextBalances = payload.balances || [];
            setBalances(nextBalances);
            setTotals(payload.totals || {});
            if (activePurity === 'All') setTrackedPurityCount(nextBalances.length);
          }
        } else {
          setBalanceError('Could not load balances');
        }
      })
      .catch((error) => {
        if (!isCurrentRequest() || isCanceledRequest(error) || handleAccessDenied(error)) return;
        console.error('Inventory balance fetch error:', error);
        setBalanceError('Could not load balances');
        throw error;
      })
      .finally(() => {
        if (isCurrentRequest()) setBalanceLoading(false);
      });

    const transactionPromise = get(transactionUrl, { signal: controller.signal })
      .then((response) => {
        if (!isCurrentRequest()) return;
        const payload = response.data || response;
        if (payload?.success) {
          setTransactions(payload.transactions || []);
          setTransactionTotal(payload.total || (payload.transactions || []).length);
        } else {
          setTransactionsError('Could not load transactions');
        }
      })
      .catch((error) => {
        if (!isCurrentRequest() || isCanceledRequest(error) || handleAccessDenied(error)) return;
        console.error('Inventory transaction fetch error:', error);
        setTransactionsError('Could not load transactions');
        throw error;
      })
      .finally(() => {
        if (isCurrentRequest()) setTransactionsLoading(false);
      });

    const results = await Promise.allSettled([balancePromise, transactionPromise]);
    if (!isCurrentRequest()) return;
    const failedSections = results.filter((result) => result.status === 'rejected').length;
    if (failedSections === 2) {
      toast.error('Failed to load inventory data');
    }
  }, [activePurity]);

  useEffect(() => {
    fetchData({ clear: true });
    return () => abortControllerRef.current?.abort();
  }, [fetchData]);

  const normalizedSearch = search.trim().toLowerCase();
  const filteredTx = transactions.filter((tx) => {
    if (!normalizedSearch) return true;
    return [
      tx.notes,
      tx.purity,
      tx.transaction_type,
      tx.reference_number,
      tx.supplier_name,
      tx.order_number,
      tx.created_by_name,
    ].some((value) => String(value || '').toLowerCase().includes(normalizedSearch));
  });

  const loading = balanceLoading || transactionsLoading;

  if (accessDenied) {
    return (
      <AppLayout>
        <div className="flex min-h-64 flex-col items-center justify-center p-8 text-center">
          <AlertCircle size={38} className="mb-4 text-[#7A591D] dark:text-[#C89B4B]" />
          <h2 className="mb-2 text-xl font-semibold text-stone-700 dark:text-stone-300">Inventory Access Required</h2>
          <p className="max-w-sm text-sm text-stone-500 dark:text-stone-400">
            You don't have permission to view gold inventory. Ask your admin to enable
            &quot;Inventory view&quot; access for your account in User Management.
          </p>
        </div>
        <BottomNavigation />
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <div className="flex items-center justify-between border-b border-stone-100 bg-white px-4 py-3 md:hidden">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="flex min-h-11 items-center gap-1 text-sm text-stone-700 dark:text-stone-300"
          aria-label="Go back"
        >
          <ChevronLeft size={19} /> Back
        </button>
        <span className="font-bold text-stone-900 dark:text-stone-100">Gold Inventory</span>
        <button
          type="button"
          onClick={() => fetchData()}
          className="flex h-11 w-11 items-center justify-center rounded-lg border border-stone-200"
          aria-label="Refresh inventory"
        >
          <RefreshCw size={17} className={`text-stone-600 dark:text-stone-300 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      <div className="hidden items-center justify-between border-b border-stone-100 bg-white px-8 py-5 md:flex">
        <div>
          <div className="text-xl font-bold text-stone-900 dark:text-stone-100">Gold Inventory</div>
          <div className="text-sm text-stone-500 dark:text-stone-400">
            {trackedPurityCount} purity categor{trackedPurityCount === 1 ? 'y' : 'ies'} tracked
          </div>
        </div>
        <button
          type="button"
          onClick={() => fetchData()}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[hsl(var(--success))] px-4 text-sm font-semibold text-white hover:bg-[hsl(var(--success))]"
        >
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} /> Refresh
        </button>
      </div>

      <div className="px-4 py-4 pb-24 md:px-8 md:pb-8">
        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-stone-100 bg-white p-3 shadow-sm">
            <div className="mb-1 text-xs text-stone-500 dark:text-stone-400">Total Stock</div>
            <div className="break-words text-base font-bold text-stone-900 dark:text-stone-100">
              {balanceLoading ? '…' : fmtWeight(totals.total_stock_grams)}
            </div>
          </div>
          <div className="rounded-lg border border-stone-100 bg-white p-3 shadow-sm">
            <div className="mb-1 text-xs text-stone-500 dark:text-stone-400">Available</div>
            <div className="break-words text-base font-bold text-[hsl(var(--success))]">
              {balanceLoading ? '…' : fmtWeight(totals.total_available_grams)}
            </div>
          </div>
          <div className="col-span-2 rounded-lg border border-stone-100 bg-white p-3 shadow-sm sm:col-span-1">
            <div className="mb-1 text-xs text-stone-500 dark:text-stone-400">Total Value</div>
            <div className="break-words text-base font-bold text-stone-900 dark:text-stone-100">
              {balanceLoading ? '…' : fmtMoney(totals.total_value)}
            </div>
          </div>
        </div>

        <div className="no-scrollbar mb-4 flex gap-2 overflow-x-auto pb-1" aria-label="Filter by purity">
          {PURITY_TABS.map((tab) => (
            <button
              type="button"
              key={tab}
              onClick={() => setActivePurity(tab)}
              aria-pressed={activePurity === tab}
              className={`min-h-11 flex-shrink-0 whitespace-nowrap rounded-lg px-4 text-sm font-medium transition-colors ${
                activePurity === tab
                  ? 'bg-[hsl(var(--success))] text-white'
                  : 'border border-stone-200 bg-white text-stone-600 dark:text-stone-300'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        <section className="mb-5" aria-label="Inventory balances">
          {balanceError ? (
            <SectionError message={balanceError} onRetry={() => fetchData()} />
          ) : balanceLoading ? (
            <div className="py-6 text-center text-sm text-stone-500 dark:text-stone-400">Loading balances…</div>
          ) : balances.length === 0 ? (
            <div className="rounded-lg border border-dashed border-stone-200 bg-white py-6 text-center text-sm text-stone-500 dark:text-stone-400">
              No balance found for {activePurity === 'All' ? 'any purity' : activePurity}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {balances.map((balance) => (
                <div key={balance.id || balance._id || balance.purity} className="rounded-lg border border-stone-100 bg-white p-4 shadow-sm">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <div className="text-sm font-bold text-stone-900 dark:text-stone-100">{balance.purity || 'Unknown'}</div>
                    <span className="shrink-0 rounded-md bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] px-2 py-1 text-xs font-semibold text-[#7A591D] dark:text-[#C89B4B]">
                      {fmtMoney(balance.current_rate_per_gram)}/g
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-xs text-stone-600 dark:text-stone-300">
                    <div className="min-w-0">
                      <div className="text-stone-500 dark:text-stone-400">Stock</div>
                      <div className="break-words font-semibold text-stone-900 dark:text-stone-100">{fmtWeight(balance.current_stock_grams)}</div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-stone-500 dark:text-stone-400">Allocated</div>
                      <div className="break-words font-semibold text-[#7A591D] dark:text-[#C89B4B]">{fmtWeight(balance.allocated_stock_grams)}</div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-stone-500 dark:text-stone-400">Available</div>
                      <div className="break-words font-semibold text-[hsl(var(--success))]">{fmtWeight(balance.available_stock_grams)}</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <div className="relative mb-4">
          <Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-500 dark:text-stone-400" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search transactions..."
            className="min-h-11 w-full rounded-lg border border-stone-200 bg-white py-2.5 pl-10 pr-4 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
          />
        </div>

        <div className="mb-2 flex items-baseline justify-between gap-2 px-1">
          <span className="text-xs font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400">Recent Transactions</span>
          {!transactionsLoading && !transactionsError && transactions.length > 0 && (
            <span className="text-[11px] font-medium text-stone-500 dark:text-stone-400">
              {transactionTotal > transactions.length
                ? `Showing latest ${transactions.length} of ${transactionTotal}`
                : `${transactions.length} total`}
            </span>
          )}
        </div>
        {transactionsError ? (
          <SectionError message={transactionsError} onRetry={() => fetchData()} />
        ) : transactionsLoading ? (
          <div className="py-8 text-center text-sm text-stone-500 dark:text-stone-400">Loading transactions…</div>
        ) : filteredTx.length === 0 ? (
          <div className="py-8 text-center">
            <Package size={36} className="mx-auto mb-2 text-stone-300" />
            <div className="text-sm text-stone-500 dark:text-stone-400">No transactions found</div>
            <div className="mt-1 text-xs text-stone-500 dark:text-stone-400">
              {search ? 'Try a different search' : 'Inventory transactions will appear here'}
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {filteredTx.map((tx) => {
              const presentation = transactionPresentation(tx);
              const details = transactionDetails(tx);

              return (
                <div key={tx.id || tx._id} className="rounded-lg border border-stone-100 bg-white p-3 shadow-sm">
                  <div className="mb-1 flex items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                      {presentation.inbound ? (
                        <TrendingUp size={15} className="shrink-0 text-[hsl(var(--success))]" />
                      ) : (
                        <TrendingDown size={15} className="shrink-0 text-destructive" />
                      )}
                      <span className={`text-xs font-bold ${presentation.inbound ? 'text-[hsl(var(--success))]' : 'text-destructive'}`}>
                        {presentation.label}
                      </span>
                      <span className="text-xs text-stone-500 dark:text-stone-400">{tx.purity}</span>
                    </div>
                    <div className="shrink-0 text-sm font-semibold text-stone-900 dark:text-stone-100">
                      {presentation.inbound ? '+' : '-'}{fmtWeight(presentation.quantity)}
                    </div>
                  </div>
                  {tx.notes && <div className="break-words text-xs text-stone-600 dark:text-stone-300">{tx.notes}</div>}
                  {details.length > 0 && (
                    <div className="mt-1 break-words text-xs text-stone-500 dark:text-stone-400">{details.join(' · ')}</div>
                  )}
                  <div className="mt-1 text-xs text-stone-500 dark:text-stone-400">{fmtDate(tx.created_at)}</div>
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
