import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useSecondFirm } from '../../contexts/SecondFirmContext';
import {
  Plus,
  Edit,
  Trash2,
  Copy,
  Star,
  Search,
  RefreshCw,
  FileText,
  ArrowLeft
} from 'lucide-react';
import { get, post, del } from '../../utils/api';

const CATEGORY_COLORS = {
  chain:      'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9] border-border',
  ring:       'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9] border-border',
  necklace:   'bg-[hsl(var(--destructive)/0.08)] text-destructive border-[hsl(var(--destructive)/0.3)]',
  earrings:   'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B] border-[#D9C9A8] dark:border-[#4A3D2A]',
  bangles:    'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))] border-[hsl(var(--success)/0.3)]',
  bridal_set: 'bg-[hsl(var(--destructive)/0.08)] text-destructive border-[hsl(var(--destructive)/0.3)]',
  custom:     'bg-stone-100 text-stone-700 dark:text-stone-300 border-stone-200',
  other:      'bg-stone-100 text-stone-700 dark:text-stone-300 border-stone-200',
};

const CATEGORIES = [
  { value: 'all',       label: 'All' },
  { value: 'chain',     label: 'Chains' },
  { value: 'ring',      label: 'Rings' },
  { value: 'necklace',  label: 'Necklaces' },
  { value: 'earrings',  label: 'Earrings' },
  { value: 'bangles',   label: 'Bangles' },
  { value: 'bridal_set',label: 'Bridal Sets' },
  { value: 'custom',    label: 'Custom' },
  { value: 'other',     label: 'Other' },
];

function categoryBadge(cat) {
  return CATEGORY_COLORS[cat] || CATEGORY_COLORS.other;
}

function getPuritySummary(items) {
  if (!items || items.length === 0) return 'No items';
  const summary = items.slice(0, 2).map(it => {
    const label = it.description_english || it.description || 'Item';
    const purity = it.purity || '';
    return purity ? `${purity} ${label}` : label;
  }).join(', ');
  return items.length > 2 ? `${summary}, +${items.length - 2} more` : summary;
}

const OrderTemplates = () => {
  const navigate = useNavigate();
  const { currentFirmId } = useSecondFirm();
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [deletingId, setDeletingId] = useState(null);

  const fetchTemplates = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (categoryFilter && categoryFilter !== 'all') params.append('category', categoryFilter);
      if (search.trim()) params.append('search', search.trim());
      params.append('firm_id', currentFirmId);
      const res = await get(`/order-templates?${params.toString()}`);
      const data = res.data || res;
      setTemplates(data.templates || []);
    } catch (err) {
      toast.error('Failed to load templates');
      setTemplates([]);
    } finally {
      setLoading(false);
    }
  }, [categoryFilter, search, currentFirmId]);

  useEffect(() => {
    const timer = setTimeout(fetchTemplates, search ? 350 : 0);
    return () => clearTimeout(timer);
  }, [fetchTemplates, search, categoryFilter]); // eslint-disable-line

  const handleDelete = async (template) => {
    if (!window.confirm(`Delete template "${template.template_name}"? This cannot be undone.`)) return;
    setDeletingId(template.id);
    try {
      const res = await del(`/order-templates/${template.id}`);
      const data = res.data || res;
      if (data.success !== false) {
        toast.success('Template deleted');
        setTemplates(prev => prev.filter(t => t.id !== template.id));
      } else {
        toast.error(data.detail || 'Failed to delete template');
      }
    } catch (err) {
      toast.error(err?.sanitizedMessage || 'Failed to delete template');
    } finally {
      setDeletingId(null);
    }
  };

  const handleUseTemplate = async (template) => {
    try {
      // Fire-and-forget usage increment — don't block navigation on failure
      post(`/order-templates/${template.id}/use`, {}).catch(() => {});
      navigate('/orders/new', { state: { template, firm_id: currentFirmId } });
    } catch (err) {
      toast.error('Failed to open template');
    }
  };

  // Inline client-side search filter for snappy UX while API call is in flight
  const visible = search.trim()
    ? templates.filter(t =>
        (t.template_name || '').toLowerCase().includes(search.toLowerCase()) ||
        (t.template_name_english || '').toLowerCase().includes(search.toLowerCase())
      )
    : templates;

  return (
    <div className="min-h-screen bg-stone-50 pb-24 md:pb-8">
      {/* Header */}
      <div className="bg-card border-b border-stone-100 px-4 md:px-6 py-4">
        <div className="max-w-5xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              onClick={() => navigate('/orders')}
              className="p-2 rounded-lg text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-100 transition-colors"
              aria-label="Back to orders"
            >
              <ArrowLeft size={20} />
            </button>
            <div>
              <h1 className="font-display text-xl font-bold text-stone-900 dark:text-stone-100">Order Templates</h1>
              <p className="text-sm text-stone-500 dark:text-stone-400 mt-0.5">
                Save and reuse common order configurations
              </p>
            </div>
          </div>
          <button
            onClick={() => navigate('/orders/templates/create')}
            className="flex items-center gap-2 bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white px-4 py-2 rounded-xl text-sm font-semibold transition-colors"
          >
            <Plus size={16} />
            <span className="hidden sm:inline">New Template</span>
            <span className="sm:hidden">New</span>
          </button>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 md:px-6 pt-4">
        {/* Search + refresh */}
        <div className="flex gap-2 mb-3">
          <div className="relative flex-1">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-500 dark:text-stone-400" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search templates..."
              className="w-full pl-9 pr-4 py-2 border border-stone-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-ring focus:border-[hsl(var(--success)/0.3)]"
            />
          </div>
          <button
            onClick={fetchTemplates}
            className="w-10 h-10 border border-stone-200 rounded-xl flex items-center justify-center bg-card hover:bg-stone-50"
            title="Refresh"
          >
            <RefreshCw size={15} className={`text-stone-500 dark:text-stone-400 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* Category filter pills */}
        <div className="flex gap-2 overflow-x-auto no-scrollbar mb-4">
          {CATEGORIES.map(cat => (
            <button
              key={cat.value}
              onClick={() => setCategoryFilter(cat.value)}
              className={`flex-shrink-0 px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors ${
                categoryFilter === cat.value
                  ? 'bg-stone-800 text-white'
                  : 'bg-white border border-stone-200 text-stone-600 dark:text-stone-300 hover:bg-stone-50'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {/* Loading */}
        {loading && templates.length === 0 && (
          <div className="flex flex-col items-center justify-center py-20 text-stone-500 dark:text-stone-400">
            <RefreshCw size={24} className="animate-spin mb-3" />
            <span className="text-sm">Loading templates...</span>
          </div>
        )}

        {/* Empty state */}
        {!loading && visible.length === 0 && (
          <div className="flex flex-col items-center justify-center py-20 text-stone-500 dark:text-stone-400">
            <FileText size={36} className="mb-3 opacity-40" />
            <span className="text-sm font-medium text-stone-600 dark:text-stone-300">
              {search ? 'No templates match your search' : 'No templates yet'}
            </span>
            <span className="text-xs mt-1">
              {search
                ? 'Try a different search term or clear the filter'
                : 'Create one to save time on repeat orders'}
            </span>
            {!search && (
              <button
                onClick={() => navigate('/orders/templates/create')}
                className="mt-4 bg-[hsl(var(--success))] text-white px-4 py-2 rounded-xl text-sm font-semibold"
              >
                Create Template
              </button>
            )}
          </div>
        )}

        {/* Template cards */}
        {visible.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {visible.map(template => {
              const catColor = categoryBadge(template.category);
              const itemSummary = getPuritySummary(template.items);
              const itemCount = template.item_count ?? (template.items ? template.items.length : 0);

              return (
                <div
                  key={template.id}
                  className="bg-card border border-stone-200 rounded-card p-4 hover:shadow-card transition-shadow flex flex-col"
                >
                  {/* Top row: name + category badge */}
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="flex-1 min-w-0">
                      <h3 className="font-bold text-stone-900 dark:text-stone-100 text-base leading-tight truncate">
                        {template.template_name}
                      </h3>
                      {template.template_name_english && (
                        <p className="text-xs text-stone-500 dark:text-stone-400 truncate mt-0.5">
                          {template.template_name_english}
                        </p>
                      )}
                    </div>
                    <span className={`flex-shrink-0 text-xs font-medium px-2.5 py-0.5 rounded-full border ${catColor}`}>
                      {(template.category || 'other').replace('_', ' ').toUpperCase()}
                    </span>
                  </div>

                  {/* Item summary */}
                  <p className="text-sm text-stone-600 dark:text-stone-300 mb-1">
                    <span className="font-semibold text-stone-800 dark:text-stone-100">{itemCount}</span>{' '}
                    {itemCount === 1 ? 'item' : 'items'}
                    {itemCount > 0 && (
                      <span className="text-stone-500 dark:text-stone-400"> — {itemSummary}</span>
                    )}
                  </p>

                  {/* Description */}
                  {template.description && (
                    <p className="text-xs text-stone-500 dark:text-stone-400 line-clamp-2 mb-2">
                      {template.description}
                    </p>
                  )}

                  {/* Stats row */}
                  <div className="flex items-center gap-3 text-xs text-stone-500 dark:text-stone-400 mb-3 mt-auto">
                    <span className="flex items-center gap-1">
                      <Star size={12} className="text-[#7A591D] dark:text-[#C89B4B] fill-[#C89B4B]" />
                      {template.usage_count ?? 0} uses
                    </span>
                    {template.created_by_name && (
                      <span>by {template.created_by_name}</span>
                    )}
                    {!template.is_public && (
                      <span className="ml-auto text-stone-500 dark:text-stone-400 italic">Private</span>
                    )}
                  </div>

                  {/* Action buttons */}
                  <div className="flex gap-2 pt-2 border-t border-stone-100">
                    <button
                      onClick={() => handleUseTemplate(template)}
                      className="flex-1 flex items-center justify-center gap-1.5 bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white text-sm font-semibold py-2 rounded-xl transition-colors"
                    >
                      <Copy size={14} />
                      Use Template
                    </button>
                    <button
                      onClick={() => navigate(`/orders/templates/edit/${template.id}`)}
                      className="w-9 h-9 flex items-center justify-center border border-stone-200 rounded-xl hover:bg-stone-50 text-stone-600 dark:text-stone-300"
                      title="Edit template"
                      aria-label="Edit template"
                    >
                      <Edit size={15} />
                    </button>
                    <button
                      onClick={() => handleDelete(template)}
                      disabled={deletingId === template.id}
                      className="w-9 h-9 flex items-center justify-center border border-[hsl(var(--destructive)/0.3)] rounded-xl hover:bg-[hsl(var(--destructive)/0.08)] text-destructive disabled:opacity-50"
                      title="Delete template"
                      aria-label="Delete template"
                    >
                      {deletingId === template.id
                        ? <RefreshCw size={14} className="animate-spin" />
                        : <Trash2 size={15} />
                      }
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default OrderTemplates;
