import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Card } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import {
  Plus,
  Edit,
  Trash2,
  Copy,
  Star,
  Lock,
  Unlock,
  Search,
  Filter
} from 'lucide-react';
import { Badge } from '../../components/ui/badge';

/**
 * 📋 Order Templates Management - Phase 16
 *
 * Save and reuse common order configurations:
 * - View all templates
 * - Create/Edit/Delete templates
 * - Quick order creation from templates
 */
const OrderTemplates = () => {
  const navigate = useNavigate();
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  const categories = [
    { value: 'all', label: 'All Templates' },
    { value: 'chain', label: 'Chains' },
    { value: 'ring', label: 'Rings' },
    { value: 'necklace', label: 'Necklaces' },
    { value: 'earrings', label: 'Earrings' },
    { value: 'bangles', label: 'Bangles' },
    { value: 'bridal_set', label: 'Bridal Sets' },
    { value: 'custom', label: 'Custom' },
    { value: 'other', label: 'Other' }
  ];

  useEffect(() => {
    fetchTemplates();
  }, [selectedCategory, searchQuery]);

  const fetchTemplates = async () => {
    try {
      const params = new URLSearchParams();
      if (selectedCategory && selectedCategory !== 'all') {
        params.append('category', selectedCategory);
      }
      if (searchQuery) {
        params.append('search', searchQuery);
      }

      const response = await fetch(`/api/order-templates?${params.toString()}`, {
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        }
      });

      if (!response.ok) {
        // HTTP error (401, 403, 500, etc.)
        console.error('HTTP error:', response.status);
        toast.error(`Failed to load templates (${response.status})`);
        setTemplates([]);
        return;
      }

      const data = await response.json();

      if (data.success) {
        // Success - even if templates array is empty
        setTemplates(data.templates || []);
      } else {
        // API returned success: false
        console.error('API error:', data.detail);
        toast.error(data.detail || 'Failed to load templates');
        setTemplates([]);
      }
    } catch (error) {
      console.error('Fetch templates error:', error);
      toast.error('Network error - Failed to load templates');
      setTemplates([]);
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (templateId, templateName) => {
    if (!window.confirm(`Delete template "${templateName}"?`)) {
      return;
    }

    try {
      const response = await fetch(`/api/order-templates/${templateId}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        }
      });

      const data = await response.json();

      if (response.ok && data.success) {
        toast.success('Template deleted successfully');
        fetchTemplates();
      } else {
        toast.error(data.detail || 'Failed to delete template');
      }
    } catch (error) {
      console.error('Delete error:', error);
      toast.error('Failed to delete template');
    }
  };

  const handleUseTemplate = async (template) => {
    try {
      // Increment usage count
      await fetch(`/api/order-templates/${template.id}/use`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        }
      });

      // Navigate to create order page with template pre-filled
      navigate('/orders/create', {
        state: { template }
      });
    } catch (error) {
      console.error('Use template error:', error);
      toast.error('Failed to use template');
    }
  };

  const getCategoryBadgeColor = (category) => {
    const colors = {
      chain: 'bg-blue-100 text-blue-700 border-blue-300',
      ring: 'bg-purple-100 text-purple-700 border-purple-300',
      necklace: 'bg-pink-100 text-pink-700 border-pink-300',
      earrings: 'bg-yellow-100 text-yellow-700 border-yellow-300',
      bangles: 'bg-green-100 text-green-700 border-green-300',
      bridal_set: 'bg-rose-100 text-rose-700 border-rose-300',
      custom: 'bg-gray-100 text-gray-700 border-gray-300',
      other: 'bg-slate-100 text-slate-700 border-slate-300'
    };
    return colors[category] || 'bg-gray-100 text-gray-700 border-gray-300';
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-purple-50 to-pink-50 p-6 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-purple-600 mx-auto"></div>
          <p className="text-slate-600 mt-4">Loading templates...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-purple-50 to-pink-50 p-6">
      {/* Header */}
      <div className="max-w-7xl mx-auto mb-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold text-slate-800 flex items-center gap-3">
              📋 Order Templates
            </h1>
            <p className="text-slate-600 mt-1">
              Save and reuse common order configurations
            </p>
          </div>

          <Button
            onClick={() => navigate('/orders/templates/create')}
            className="bg-gradient-to-r from-purple-500 to-pink-500 hover:from-purple-600 hover:to-pink-600 text-white"
          >
            <Plus className="h-4 w-4 mr-2" />
            Create Template
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="max-w-7xl mx-auto mb-6">
        <Card className="p-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Category Filter */}
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                <Filter className="h-4 w-4 inline mr-1" />
                Category
              </label>
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="w-full border border-slate-300 rounded-lg px-4 py-2 focus:ring-2 focus:ring-purple-500 focus:border-transparent"
              >
                {categories.map((cat) => (
                  <option key={cat.value} value={cat.value}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Search */}
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                <Search className="h-4 w-4 inline mr-1" />
                Search
              </label>
              <input
                type="text"
                placeholder="Search templates..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full border border-slate-300 rounded-lg px-4 py-2 focus:ring-2 focus:ring-purple-500 focus:border-transparent"
              />
            </div>
          </div>
        </Card>
      </div>

      {/* Templates Grid */}
      <div className="max-w-7xl mx-auto">
        {templates.length === 0 ? (
          <Card className="p-12 text-center">
            <div className="text-6xl mb-4">📋</div>
            <h3 className="text-xl font-bold text-slate-800 mb-2">No Templates Found</h3>
            <p className="text-slate-600 mb-6">
              Create your first template to speed up order creation
            </p>
            <Button
              onClick={() => navigate('/orders/templates/create')}
              className="bg-gradient-to-r from-purple-500 to-pink-500 hover:from-purple-600 hover:to-pink-600 text-white"
            >
              <Plus className="h-4 w-4 mr-2" />
              Create Template
            </Button>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {templates.map((template) => (
              <Card key={template.id} className="p-6 hover:shadow-lg transition-shadow">
                {/* Header */}
                <div className="flex items-start justify-between mb-4">
                  <div className="flex-1">
                    <h3 className="font-bold text-lg text-slate-800 mb-1">
                      {template.template_name}
                    </h3>
                    {template.template_name_english && (
                      <p className="text-sm text-slate-500">{template.template_name_english}</p>
                    )}
                  </div>
                  <div className="flex gap-1">
                    {!template.is_public && (
                      <Lock className="h-4 w-4 text-slate-400" title="Private" />
                    )}
                    {template.is_public && (
                      <Unlock className="h-4 w-4 text-green-500" title="Public" />
                    )}
                  </div>
                </div>

                {/* Category Badge */}
                <div className="mb-3">
                  <Badge className={`${getCategoryBadgeColor(template.category)} border`}>
                    {template.category.replace('_', ' ').toUpperCase()}
                  </Badge>
                </div>

                {/* Description */}
                {template.description && (
                  <p className="text-sm text-slate-600 mb-4 line-clamp-2">
                    {template.description}
                  </p>
                )}

                {/* Stats */}
                <div className="flex items-center gap-4 text-sm text-slate-500 mb-4">
                  <div className="flex items-center gap-1">
                    <span className="font-semibold">{template.item_count}</span>
                    <span>items</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <Star className="h-4 w-4 text-yellow-500" />
                    <span className="font-semibold">{template.usage_count}</span>
                    <span>uses</span>
                  </div>
                </div>

                {/* Creator */}
                <p className="text-xs text-slate-400 mb-4">
                  By {template.created_by_name}
                </p>

                {/* Actions */}
                <div className="flex gap-2">
                  <Button
                    onClick={() => handleUseTemplate(template)}
                    className="flex-1 bg-gradient-to-r from-purple-500 to-pink-500 hover:from-purple-600 hover:to-pink-600 text-white"
                  >
                    <Copy className="h-4 w-4 mr-2" />
                    Use Template
                  </Button>
                  <Button
                    onClick={() => navigate(`/orders/templates/edit/${template.id}`)}
                    variant="outline"
                    className="border-purple-300 hover:bg-purple-50"
                  >
                    <Edit className="h-4 w-4" />
                  </Button>
                  <Button
                    onClick={() => handleDelete(template.id, template.template_name)}
                    variant="outline"
                    className="border-red-300 hover:bg-red-50 text-red-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default OrderTemplates;
