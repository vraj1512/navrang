import React, { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { useSecondFirm } from '../../contexts/SecondFirmContext';
import {
  Plus,
  Trash2,
  Save,
  ArrowLeft,
  Lock,
  Unlock,
  RefreshCw
} from 'lucide-react';
import { get, post, patch } from '../../utils/api';
import AppLayout from '../../components/AppLayout';

const CATEGORIES = [
  { value: 'chain',      label: 'Chains' },
  { value: 'ring',       label: 'Rings' },
  { value: 'necklace',   label: 'Necklaces' },
  { value: 'earrings',   label: 'Earrings' },
  { value: 'bangles',    label: 'Bangles' },
  { value: 'bridal_set', label: 'Bridal Sets' },
  { value: 'custom',     label: 'Custom' },
  { value: 'other',      label: 'Other' },
];

const PURITIES = ['24K', '22K', '18K', '14K', '10K', 'Silver', 'Platinum'];

const emptyItem = () => ({
  description: '',
  description_english: '',
  purity: '22K',
  estimated_weight_grams: '',
  design_notes: '',
});

const OrderTemplateForm = () => {
  const navigate = useNavigate();
  const { id } = useParams();
  const isEdit = Boolean(id);
  const { currentFirmId } = useSecondFirm();

  const [loadingTemplate, setLoadingTemplate] = useState(isEdit);
  const [saving, setSaving] = useState(false);

  const [formData, setFormData] = useState({
    template_name: '',
    template_name_english: '',
    category: 'chain',
    description: '',
    is_public: true,
    items: [emptyItem()],
  });

  // ── Load existing template for edit mode ────────────────────────────────────
  useEffect(() => {
    if (!isEdit) return;
    let cancelled = false;

    (async () => {
      try {
        const res = await get(`/order-templates/${id}`);
        const data = res.data || res;
        if (cancelled) return;

        if (data.success === false) {
          toast.error('Template not found');
          navigate('/orders/templates');
          return;
        }

        const t = data.template || data;
        setFormData({
          template_name:         t.template_name || '',
          template_name_english: t.template_name_english || '',
          category:              t.category || 'chain',
          description:           t.description || '',
          is_public:             t.is_public !== false,
          items:                 (t.items && t.items.length > 0) ? t.items : [emptyItem()],
        });
      } catch (err) {
        if (cancelled) return;
        toast.error(err?.sanitizedMessage || 'Failed to load template');
        navigate('/orders/templates');
      } finally {
        if (!cancelled) setLoadingTemplate(false);
      }
    })();

    return (
    <AppLayout>
      
    </AppLayout>
  ) => { cancelled = true; };
  }, [id, isEdit, navigate]);

  // ── Field helpers ────────────────────────────────────────────────────────────
  const setField = (key, value) => setFormData(prev => ({ ...prev, [key]: value }));

  const addItem = () => {
    if (formData.items.length >= 10) {
      toast.error('Maximum 10 items per template');
      return;
    }
    setFormData(prev => ({ ...prev, items: [...prev.items, emptyItem()] }));
  };

  const removeItem = (index) => {
    if (formData.items.length === 1) {
      toast.error('At least one item is required');
      return;
    }
    setFormData(prev => ({ ...prev, items: prev.items.filter((_, i) => i !== index) }));
  };

  const updateItem = (index, key, value) => {
    setFormData(prev => {
      const items = [...prev.items];
      items[index] = { ...items[index], [key]: value };
      return { ...prev, items };
    });
  };

  // ── Submit ───────────────────────────────────────────────────────────────────
  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!formData.template_name.trim()) {
      toast.error('Template name is required');
      return;
    }
    const validItems = formData.items.filter(it => it.description.trim() || it.description_english.trim());
    if (validItems.length === 0) {
      toast.error('At least one item with a description is required');
      return;
    }

    setSaving(true);
    try {
      const payload = { ...formData, items: validItems, firm_id: currentFirmId };
      const res = isEdit
        ? await patch(`/order-templates/${id}`, payload)
        : await post('/order-templates', payload);
      const data = res.data || res;

      if (data.success === false) {
        toast.error(data.detail || `Failed to ${isEdit ? 'update' : 'create'} template`);
        return;
      }

      toast.success(isEdit ? 'Template updated' : 'Template created');
      navigate('/orders/templates');
    } catch (err) {
      toast.error(err?.sanitizedMessage || `Failed to ${isEdit ? 'update' : 'create'} template`);
    } finally {
      setSaving(false);
    }
  };

  // ── Loading skeleton ─────────────────────────────────────────────────────────
  if (loadingTemplate) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <RefreshCw size={28} className="animate-spin text-emerald-600 mx-auto mb-3" />
          <p className="text-sm text-gray-500">Loading template...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 pb-24 md:pb-8">
      {/* Header */}
      <div className="bg-white border-b border-gray-100 px-4 md:px-6 py-4">
        <div className="max-w-3xl mx-auto flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/orders/templates')}
            className="w-9 h-9 flex items-center justify-center border border-gray-200 rounded-xl hover:bg-gray-50"
            aria-label="Back to templates"
          >
            <ArrowLeft size={17} className="text-gray-600" />
          </button>
          <div>
            <h1 className="text-xl font-bold text-gray-900">
              {isEdit ? 'Edit Template' : 'New Template'}
            </h1>
            <p className="text-sm text-gray-500 mt-0.5">
              {isEdit ? 'Update your saved order configuration' : 'Save a reusable order configuration'}
            </p>
          </div>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="max-w-3xl mx-auto px-4 md:px-6 pt-5 space-y-5">

        {/* ── Template Details ───────────────────────────────────────────────── */}
        <div className="bg-white border border-gray-200 rounded-2xl p-5">
          <h2 className="font-semibold text-gray-800 mb-4">Template Details</h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
            {/* Name (Gujarati / primary) */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1" htmlFor="template_name">
                Template Name <span className="text-red-500">*</span>
              </label>
              <input
                id="template_name"
                type="text"
                value={formData.template_name}
                onChange={e => setField('template_name', e.target.value)}
                placeholder="e.g. Daily Chain Order"
                required
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-400"
              />
            </div>

            {/* Name (English / secondary) */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1" htmlFor="template_name_english">
                Template Name (English)
              </label>
              <input
                id="template_name_english"
                type="text"
                value={formData.template_name_english}
                onChange={e => setField('template_name_english', e.target.value)}
                placeholder="Optional English name"
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-400"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
            {/* Category */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1" htmlFor="category">
                Category <span className="text-red-500">*</span>
              </label>
              <select
                id="category"
                value={formData.category}
                onChange={e => setField('category', e.target.value)}
                required
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-400"
              >
                {CATEGORIES.map(cat => (
                  <option key={cat.value} value={cat.value}>{cat.label}</option>
                ))}
              </select>
            </div>

            {/* Visibility */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Visibility
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setField('is_public', true)}
                  className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-sm font-medium border transition-colors ${
                    formData.is_public
                      ? 'bg-green-500 text-white border-green-500'
                      : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                  }`}
                >
                  <Unlock size={14} /> Public
                </button>
                <button
                  type="button"
                  onClick={() => setField('is_public', false)}
                  className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-sm font-medium border transition-colors ${
                    !formData.is_public
                      ? 'bg-slate-600 text-white border-slate-600'
                      : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                  }`}
                >
                  <Lock size={14} /> Private
                </button>
              </div>
            </div>
          </div>

          {/* Default Notes */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1" htmlFor="description">
              Default Notes / Description
            </label>
            <textarea
              id="description"
              value={formData.description}
              onChange={e => setField('description', e.target.value)}
              placeholder="Any default notes or instructions for orders created from this template..."
              rows={3}
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-400 resize-none"
            />
          </div>
        </div>

        {/* ── Items ──────────────────────────────────────────────────────────── */}
        <div className="bg-white border border-gray-200 rounded-2xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold text-gray-800">
              Items{' '}
              <span className="text-sm font-normal text-gray-400">
                ({formData.items.length} / 10)
              </span>
            </h2>
            <button
              type="button"
              onClick={addItem}
              disabled={formData.items.length >= 10}
              className="flex items-center gap-1.5 border border-emerald-300 text-emerald-700 bg-emerald-50 hover:bg-emerald-100 text-sm font-medium px-3 py-1.5 rounded-xl transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Plus size={14} /> Add Item
            </button>
          </div>

          <div className="space-y-4">
            {formData.items.map((item, index) => (
              <div key={index} className="bg-gray-50 border border-gray-200 rounded-xl p-4">
                {/* Item header */}
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-semibold text-gray-500 uppercase tracking-wide">
                    Item {index + 1}
                  </span>
                  {formData.items.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeItem(index)}
                      className="w-7 h-7 flex items-center justify-center rounded-lg text-red-500 hover:bg-red-50 transition-colors"
                      aria-label={`Remove item ${index + 1}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Description (primary) */}
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">
                      Item Type / Description <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      value={item.description}
                      onChange={e => updateItem(index, 'description', e.target.value)}
                      placeholder="e.g. Ring, Chain, Bangle"
                      className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-400 bg-white"
                    />
                  </div>

                  {/* Description (English) */}
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">
                      Description (English)
                    </label>
                    <input
                      type="text"
                      value={item.description_english}
                      onChange={e => updateItem(index, 'description_english', e.target.value)}
                      placeholder="Optional English description"
                      className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-400 bg-white"
                    />
                  </div>

                  {/* Purity */}
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">
                      Purity <span className="text-red-500">*</span>
                    </label>
                    <select
                      value={item.purity}
                      onChange={e => updateItem(index, 'purity', e.target.value)}
                      className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-400 bg-white"
                    >
                      {PURITIES.map(p => (
                        <option key={p} value={p}>{p}</option>
                      ))}
                    </select>
                  </div>

                  {/* Approximate weight */}
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">
                      Approx. Weight (grams)
                    </label>
                    <input
                      type="number"
                      step="0.001"
                      min="0"
                      value={item.estimated_weight_grams}
                      onChange={e => updateItem(index, 'estimated_weight_grams', e.target.value)}
                      placeholder="0.000"
                      className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-400 bg-white"
                    />
                  </div>

                  {/* Design notes — full width */}
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-gray-600 mb-1">
                      Design Notes
                    </label>
                    <input
                      type="text"
                      value={item.design_notes}
                      onChange={e => updateItem(index, 'design_notes', e.target.value)}
                      placeholder="Special design requirements, finish, size, etc."
                      className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-400 bg-white"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* ── Actions ────────────────────────────────────────────────────────── */}
        <div className="flex gap-3">
          <button
            type="button"
            onClick={() => navigate('/orders/templates')}
            className="flex-1 border border-gray-200 bg-white text-gray-700 font-semibold py-2.5 rounded-xl hover:bg-gray-50 transition-colors text-sm"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="flex-1 flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-400 text-white font-semibold py-2.5 rounded-xl transition-colors text-sm"
          >
            {saving ? (
              <>
                <RefreshCw size={15} className="animate-spin" />
                Saving...
              </>
            ) : (
              <>
                <Save size={15} />
                {isEdit ? 'Update Template' : 'Create Template'}
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
};

export default OrderTemplateForm;