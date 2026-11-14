import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { get, post, patch } from '../utils/api';
import { toast } from 'sonner';
import AppLayout from '../components/AppLayout';
import TagProfileSettings from '../components/TagProfileSettings';
import { ArrowLeft, Printer, Hash, AlertTriangle, CheckCircle2, RefreshCw } from 'lucide-react';

/**
 * StockSystemSettings — admin-only controls for stock entry and printing.
 *
 * Features:
 * 1. Print Mode Toggle — disable tag printing system-wide for pre-printed tags
 * 2. Bulk Print Tags — queue print jobs for multiple existing stock items
 * 3. Reset Tag Counter — reset tag number sequence (safety checks included)
 */
export default function StockSystemSettings() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [printMode, setPrintMode] = useState(null);
  const [updatingPrintMode, setUpdatingPrintMode] = useState(false);

  const [bulkTags, setBulkTags] = useState('');
  const [bulkPrinting, setBulkPrinting] = useState(false);
  const [bulkResult, setBulkResult] = useState(null);

  const [counterValue, setCounterValue] = useState('');
  const [resettingCounter, setResettingCounter] = useState(false);
  const [counterResult, setCounterResult] = useState(null);

  useEffect(() => {
    loadPrintMode();
  }, []);

  const loadPrintMode = async () => {
    try {
      const res = await get('/stock/settings/print-mode');
      setPrintMode(res.data);
    } catch (err) {
      toast.error('Failed to load print mode setting');
    } finally {
      setLoading(false);
    }
  };

  const togglePrintMode = async () => {
    setUpdatingPrintMode(true);
    try {
      const res = await patch('/stock/settings/print-mode', { enabled: !printMode.print_mode_enabled });
      setPrintMode(res.data);
      toast.success(res.data.print_mode_enabled ? 'Print mode enabled' : 'Print mode disabled');
    } catch (err) {
      toast.error('Failed to update print mode');
    } finally {
      setUpdatingPrintMode(false);
    }
  };

  const handleBulkPrint = async () => {
    const tags = bulkTags.split(/[\s,]+/).map(t => t.trim()).filter(Boolean).map(Number).filter(n => !isNaN(n));
    if (tags.length === 0) {
      toast.error('Enter at least one tag number');
      return;
    }
    if (tags.length > 500) {
      toast.error('Maximum 500 tags per batch');
      return;
    }

    setBulkPrinting(true);
    setBulkResult(null);
    try {
      const res = await post('/stock/print-jobs/bulk', { tag_numbers: tags });
      setBulkResult(res.data);
      if (res.data.print_mode_disabled) {
        toast.warning('Print mode is disabled — no jobs queued');
      } else if (res.data.queued > 0) {
        toast.success(`Queued ${res.data.queued} print jobs`);
      } else {
        toast.info('No jobs queued (all skipped or failed)');
      }
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Bulk print failed');
    } finally {
      setBulkPrinting(false);
    }
  };

  const handleResetCounter = async () => {
    const val = parseInt(counterValue, 10);
    if (isNaN(val) || val < 14000) {
      toast.error('Enter a valid number >= 14000');
      return;
    }

    if (!window.confirm(`Reset tag counter to ${val}? This is irreversible.`)) {
      return;
    }

    setResettingCounter(true);
    setCounterResult(null);
    try {
      const res = await post('/stock/settings/reset-tag-counter', { new_value: val });
      setCounterResult(res.data);
      toast.success(`Counter reset to ${val}`);
      setCounterValue('');
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Counter reset failed');
      setCounterResult(null);
    } finally {
      setResettingCounter(false);
    }
  };

  if (loading) {
    return (
      <AppLayout>
        <div className="flex items-center justify-center h-64">
          <RefreshCw size={32} className="animate-spin text-stone-500 dark:text-stone-400" />
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      {/* Header */}
      <div className="flex items-center gap-3 px-4 md:px-6 py-4 border-b border-stone-100 bg-card sticky top-0 z-30">
        <button onClick={() => navigate('/admin')} className="w-10 h-10 -ml-2 flex items-center justify-center rounded-lg hover:bg-stone-100 active:bg-stone-200">
          <ArrowLeft size={18} className="text-stone-600 dark:text-stone-300" />
        </button>
        <div className="flex-1">
          <h1 className="font-display font-bold text-stone-900 dark:text-stone-100 text-lg">Stock System Settings</h1>
          <p className="text-xs text-stone-500 dark:text-stone-400">Print mode, bulk print, tag counter</p>
        </div>
      </div>

      <div className="px-4 md:px-6 py-4 pb-24 md:pb-8 space-y-6 max-w-3xl">

        {/* PRINT MODE TOGGLE */}
        <section className="bg-card border border-stone-200 rounded-xl p-4">
          <div className="flex items-start gap-3 mb-3">
            <div className="w-10 h-10 rounded-lg bg-[#F1ECE3] dark:bg-[#2A231D] flex items-center justify-center flex-shrink-0">
              <Printer size={20} className="text-[#5C4A3F] dark:text-[#CBBBA9]" />
            </div>
            <div className="flex-1">
              <h2 className="text-sm font-bold text-stone-900 dark:text-stone-100">Print Mode</h2>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                Disable printing system-wide to enter items with pre-printed tags. When off, stock entry and import skip tag printing entirely.
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between p-3 bg-stone-50 rounded-lg border border-stone-200">
            <div className="flex items-center gap-2">
              {printMode?.print_mode_enabled ? (
                <CheckCircle2 size={18} className="text-[hsl(var(--success))]" />
              ) : (
                <AlertTriangle size={18} className="text-[#7A591D] dark:text-[#C89B4B]" />
              )}
              <span className="text-sm font-semibold text-stone-700 dark:text-stone-300">
                {printMode?.print_mode_enabled ? 'Printing Enabled' : 'Printing Disabled'}
              </span>
            </div>
            <button
              onClick={togglePrintMode}
              disabled={updatingPrintMode}
              className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${
                printMode?.print_mode_enabled
                  ? 'bg-[#B58A3A] hover:bg-[#9C7530] text-white'
                  : 'bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white'
              } disabled:opacity-50`}
            >
              {updatingPrintMode ? 'Updating…' : (printMode?.print_mode_enabled ? 'Disable' : 'Enable')}
            </button>
          </div>

          {printMode?.updated_by && (
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-2">
              Last updated by {printMode.updated_by} on {new Date(printMode.updated_at).toLocaleString('en-IN')}
            </p>
          )}
        </section>

        {/* TAG / LABEL SIZE + PROFILE */}
        <TagProfileSettings />

        {/* BULK PRINT TAGS */}
        <section className="bg-card border border-stone-200 rounded-xl p-4">
          <div className="flex items-start gap-3 mb-3">
            <div className="w-10 h-10 rounded-lg bg-[hsl(var(--success)/0.08)] flex items-center justify-center flex-shrink-0">
              <Printer size={20} className="text-[hsl(var(--success))]" />
            </div>
            <div className="flex-1">
              <h2 className="text-sm font-bold text-stone-900 dark:text-stone-100">Bulk Print Tags</h2>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                Queue print jobs for multiple existing stock items. Enter tag numbers separated by spaces or commas.
              </p>
            </div>
          </div>

          <textarea
            value={bulkTags}
            onChange={(e) => setBulkTags(e.target.value)}
            placeholder="14726 14727 14728, 14729, 14730..."
            className="w-full p-3 border border-stone-200 rounded-lg text-sm font-mono resize-none focus:outline-none focus:ring-2 focus:ring-ring"
            rows={4}
          />

          <button
            onClick={handleBulkPrint}
            disabled={bulkPrinting || !bulkTags.trim()}
            className="mt-3 w-full px-4 py-3 bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white rounded-lg text-sm font-semibold disabled:opacity-50"
          >
            {bulkPrinting ? 'Queueing…' : 'Queue Print Jobs'}
          </button>

          {bulkResult && (
            <div className="mt-3 p-3 bg-stone-50 rounded-lg border border-stone-200 text-xs space-y-2">
              {bulkResult.print_mode_disabled && (
                <div className="flex items-center gap-2 text-[#7A591D] dark:text-[#C89B4B]">
                  <AlertTriangle size={14} />
                  <span className="font-semibold">Print mode is disabled</span>
                </div>
              )}
              <div className="grid grid-cols-3 gap-2 text-center">
                <div>
                  <div className="font-bold text-[hsl(var(--success))] text-lg">{bulkResult.queued}</div>
                  <div className="text-stone-500 dark:text-stone-400">Queued</div>
                </div>
                <div>
                  <div className="font-bold text-[#7A591D] dark:text-[#C89B4B] text-lg">{bulkResult.skipped}</div>
                  <div className="text-stone-500 dark:text-stone-400">Skipped</div>
                </div>
                <div>
                  <div className="font-bold text-destructive text-lg">{bulkResult.failed}</div>
                  <div className="text-stone-500 dark:text-stone-400">Failed</div>
                </div>
              </div>
              {bulkResult.failed_items?.length > 0 && (
                <details className="mt-2">
                  <summary className="cursor-pointer text-stone-600 dark:text-stone-300 font-semibold">Failed items</summary>
                  <ul className="mt-2 space-y-1">
                    {bulkResult.failed_items.map((item, idx) => (
                      <li key={idx} className="text-destructive">
                        Tag {item.tag_number}: {item.reason}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )}
        </section>

        {/* RESET TAG COUNTER */}
        <section className="bg-card border border-[hsl(var(--destructive)/0.3)] rounded-xl p-4">
          <div className="flex items-start gap-3 mb-3">
            <div className="w-10 h-10 rounded-lg bg-[hsl(var(--destructive)/0.08)] flex items-center justify-center flex-shrink-0">
              <Hash size={20} className="text-destructive" />
            </div>
            <div className="flex-1">
              <h2 className="text-sm font-bold text-stone-900 dark:text-stone-100">Reset Tag Counter</h2>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                Reset the tag number sequence. Use this after deleting wrongly-entered stock to reuse those tag numbers. Safety check enforced: new value must be greater than the highest existing tag.
              </p>
            </div>
          </div>

          <div className="p-3 bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] border border-[#D9C9A8] dark:border-[#4A3D2A] rounded-lg mb-3">
            <div className="flex items-start gap-2">
              <AlertTriangle size={16} className="text-[#7A591D] dark:text-[#C89B4B] flex-shrink-0 mt-0.5" />
              <p className="text-xs text-[#7A591D] dark:text-[#C89B4B]">
                <strong>Warning:</strong> This is irreversible. The counter will start issuing new tag numbers from the value you set.
              </p>
            </div>
          </div>

          <input
            type="number"
            value={counterValue}
            onChange={(e) => setCounterValue(e.target.value)}
            placeholder="Enter new counter value (e.g., 14756)"
            className="w-full p-3 border border-stone-200 rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-red-500"
            min={14000}
          />

          <button
            onClick={handleResetCounter}
            disabled={resettingCounter || !counterValue.trim()}
            className="mt-3 w-full px-4 py-3 bg-destructive hover:bg-destructive text-white rounded-lg text-sm font-semibold disabled:opacity-50"
          >
            {resettingCounter ? 'Resetting…' : 'Reset Counter'}
          </button>

          {counterResult && (
            <div className="mt-3 p-3 bg-[hsl(var(--success)/0.08)] border border-[hsl(var(--success)/0.3)] rounded-lg text-xs space-y-2 text-[hsl(var(--success))]">
              <div className="flex items-center gap-2">
                <CheckCircle2 size={14} />
                <span className="font-semibold">Counter reset successful</span>
              </div>
              <ul className="space-y-1 ml-5 list-disc">
                <li>Old value: {counterResult.old_value}</li>
                <li>New value: {counterResult.new_value}</li>
                <li>Highest existing tag: {counterResult.highest_existing_tag}</li>
              </ul>
            </div>
          )}
        </section>

      </div>
    </AppLayout>
  );
}
