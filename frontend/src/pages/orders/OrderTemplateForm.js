import React, { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Card } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import {
  Plus,
  Trash2,
  Save,
  ArrowLeft,
  Lock,
  Unlock
} from 'lucide-react';
import { Badge } from '../../components/ui/badge';

/**
 * 📋 Order Template Form - Phase 16
 *
 * Create or edit order templates:
 * - Template details (name, category, description)
 * - Multiple items with specifications
 * - Public/Private visibility
 */
const OrderTemplateForm = () => {
  const navigate = useNavigate();
  const { id } = useParams();
  const isEdit = Boolean(id);

  const [loading, setLoading] = useState(false);
  const [formData, setFormData] = useState({
    template_name: '',
    template_name_english: '',
    category: 'chain',
    description: '',
    is_public: true,
    items: [
      {
        description: '',
        description_english: '',
        purity: '22K',
        estimated_weight_grams: '',
        design_notes: ''
      }
    ]
  });

  const categories = [
    { value: 'chain', label: 'Chains' },
    { value: 'ring', label: 'Rings' },
    { value: 'necklace', label: 'Necklaces' },
    { value: 'earrings', label: 'Earrings' },
    { value: 'bangles', label: 'Bangles' },
    { value: 'bridal_set', label: 'Bridal Sets' },
    { value: 'custom', label: 'Custom' },
    { value: 'other', label: 'Other' }
  ];

  const purityOptions = ['24K', '22K', '18K', '14K', '10K'];

  useEffect(() => {
    if (isEdit) {
      fetchTemplate();
    }
  }, [id]);

  const fetchTemplate = async () => {
    try {
      setLoading(true);
      const response = await fetch(`/api/order-templates/${id}`, {
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        }
      });

      const data = await response.json();

      if (response.ok && data.success) {
        setFormData({
          template_name: data.template.template_name,
          template_name_english: data.template.template_name_english || '',
          category: data.template.category,
          description: data.template.description || '',
          is_public: data.template.is_public,
          items: data.template.items || []
        });
      } else {
        toast.error('Failed to load template');
        navigate('/orders/templates');
      }
    } catch (error) {
      console.error('Error fetching template:', error);
      toast.error('Failed to load template');
      navigate('/orders/templates');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!formData.template_name || formData.items.length === 0) {
      toast.error('Please provide template name and at least one item');
      return;
    }

    setLoading(true);
    try {
      const url = isEdit ? `/api/order-templates/${id}` : '/api/order-templates';
      const method = isEdit ? 'PATCH' : 'POST';

      const response = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        },
        body: JSON.stringify(formData)
      });

      const data = await response.json();

      if (response.ok && data.success) {
        toast.success(isEdit ? 'Template updated successfully!' : 'Template created successfully!');
        navigate('/orders/templates');
      } else {
        toast.error(data.detail || `Failed to ${isEdit ? 'update' : 'create'} template`);
      }
    } catch (error) {
      console.error('Error saving template:', error);
      toast.error('Failed to save template');
    } finally {
      setLoading(false);
    }
  };

  const addItem = () => {
    setFormData({
      ...formData,
      items: [
        ...formData.items,
        {
          description: '',
          description_english: '',
          purity: '22K',
          estimated_weight_grams: '',
          design_notes: ''
        }
      ]
    });
  };

  const removeItem = (index) => {
    if (formData.items.length === 1) {
      toast.error('Template must have at least one item');
      return;
    }
    const newItems = formData.items.filter((_, i) => i !== index);
    setFormData({ ...formData, items: newItems });
  };

  const updateItem = (index, field, value) => {
    const newItems = [...formData.items];
    newItems[index] = { ...newItems[index], [field]: value };
    setFormData({ ...formData, items: newItems });
  };

  if (loading && isEdit) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-purple-50 to-pink-50 p-6 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-purple-600 mx-auto"></div>
          <p className="text-slate-600 mt-4">Loading template...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-purple-50 to-pink-50 p-6">
      {/* Header */}
      <div className="max-w-4xl mx-auto mb-6">
        <div className="flex items-center gap-4 mb-4">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate('/orders/templates')}
            className="hover:bg-white/60"
          >
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div>
            <h1 className="text-3xl font-bold text-slate-800">
              {isEdit ? '✏️ Edit Template' : '📋 Create Template'}
            </h1>
            <p className="text-slate-600 mt-1">
              {isEdit ? 'Update your order template' : 'Save a reusable order configuration'}
            </p>
          </div>
        </div>
      </div>

      {/* Form */}
      <form onSubmit={handleSubmit} className="max-w-4xl mx-auto space-y-6">
        {/* Template Details */}
        <Card className="p-6">
          <h2 className="text-xl font-bold text-slate-800 mb-4">Template Details</h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
            <div>
              <Label htmlFor="template_name">Template Name (Gujarati) *</Label>
              <Input
                id="template_name"
                type="text"
                value={formData.template_name}
                onChange={(e) => setFormData({ ...formData, template_name: e.target.value })}
                placeholder="સાંકળ / માળા"
                className="mt-1"
                required
              />
            </div>
            <div>
              <Label htmlFor="template_name_english">Template Name (English)</Label>
              <Input
                id="template_name_english"
                type="text"
                value={formData.template_name_english}
                onChange={(e) => setFormData({ ...formData, template_name_english: e.target.value })}
                placeholder="Chain / Necklace"
                className="mt-1"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
            <div>
              <Label htmlFor="category">Category *</Label>
              <select
                id="category"
                value={formData.category}
                onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                className="w-full mt-1 border border-slate-300 rounded-lg px-4 py-2 focus:ring-2 focus:ring-purple-500 focus:border-transparent"
                required
              >
                {categories.map((cat) => (
                  <option key={cat.value} value={cat.value}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="is_public">Visibility</Label>
              <div className="mt-1 flex gap-2">
                <Button
                  type="button"
                  variant={formData.is_public ? 'default' : 'outline'}
                  onClick={() => setFormData({ ...formData, is_public: true })}
                  className={formData.is_public ? 'bg-green-500 hover:bg-green-600' : ''}
                >
                  <Unlock className="h-4 w-4 mr-2" />
                  Public
                </Button>
                <Button
                  type="button"
                  variant={!formData.is_public ? 'default' : 'outline'}
                  onClick={() => setFormData({ ...formData, is_public: false })}
                  className={!formData.is_public ? 'bg-slate-500 hover:bg-slate-600' : ''}
                >
                  <Lock className="h-4 w-4 mr-2" />
                  Private
                </Button>
              </div>
            </div>
          </div>

          <div>
            <Label htmlFor="description">Description</Label>
            <textarea
              id="description"
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              placeholder="Additional details about this template..."
              className="w-full mt-1 border border-slate-300 rounded-lg px-4 py-2 focus:ring-2 focus:ring-purple-500 focus:border-transparent"
              rows={3}
            />
          </div>
        </Card>

        {/* Items */}
        <Card className="p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xl font-bold text-slate-800">Items ({formData.items.length})</h2>
            <Button
              type="button"
              onClick={addItem}
              variant="outline"
              className="border-purple-300 hover:bg-purple-50"
            >
              <Plus className="h-4 w-4 mr-2" />
              Add Item
            </Button>
          </div>

          <div className="space-y-4">
            {formData.items.map((item, index) => (
              <div key={index} className="p-4 bg-slate-50 rounded-lg border border-slate-200">
                <div className="flex items-center justify-between mb-3">
                  <Badge className="bg-purple-100 text-purple-700 border-purple-300">
                    Item {index + 1}
                  </Badge>
                  {formData.items.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => removeItem(index)}
                      className="text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <Label htmlFor={`item_${index}_description`}>Description (Gujarati) *</Label>
                    <Input
                      id={`item_${index}_description`}
                      type="text"
                      value={item.description}
                      onChange={(e) => updateItem(index, 'description', e.target.value)}
                      placeholder="વર્ણન"
                      className="mt-1"
                      required
                    />
                  </div>
                  <div>
                    <Label htmlFor={`item_${index}_description_english`}>Description (English)</Label>
                    <Input
                      id={`item_${index}_description_english`}
                      type="text"
                      value={item.description_english}
                      onChange={(e) => updateItem(index, 'description_english', e.target.value)}
                      placeholder="Description"
                      className="mt-1"
                    />
                  </div>
                  <div>
                    <Label htmlFor={`item_${index}_purity`}>Purity *</Label>
                    <select
                      id={`item_${index}_purity`}
                      value={item.purity}
                      onChange={(e) => updateItem(index, 'purity', e.target.value)}
                      className="w-full mt-1 border border-slate-300 rounded-lg px-4 py-2 focus:ring-2 focus:ring-purple-500 focus:border-transparent"
                      required
                    >
                      {purityOptions.map((purity) => (
                        <option key={purity} value={purity}>
                          {purity}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <Label htmlFor={`item_${index}_weight`}>Estimated Weight (grams)</Label>
                    <Input
                      id={`item_${index}_weight`}
                      type="number"
                      step="0.001"
                      value={item.estimated_weight_grams}
                      onChange={(e) => updateItem(index, 'estimated_weight_grams', e.target.value)}
                      placeholder="0.000"
                      className="mt-1"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <Label htmlFor={`item_${index}_design_notes`}>Design Notes</Label>
                    <Input
                      id={`item_${index}_design_notes`}
                      type="text"
                      value={item.design_notes}
                      onChange={(e) => updateItem(index, 'design_notes', e.target.value)}
                      placeholder="Special design requirements..."
                      className="mt-1"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Card>

        {/* Actions */}
        <div className="flex gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => navigate('/orders/templates')}
            className="flex-1 border-slate-300"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={loading}
            className="flex-1 bg-gradient-to-r from-purple-500 to-pink-500 hover:from-purple-600 hover:to-pink-600 text-white"
          >
            {loading ? (
              <>
                <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                Saving...
              </>
            ) : (
              <>
                <Save className="h-4 w-4 mr-2" />
                {isEdit ? 'Update Template' : 'Create Template'}
              </>
            )}
          </Button>
        </div>
      </form>
    </div>
  );
};

export default OrderTemplateForm;
