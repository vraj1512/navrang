import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Card } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Textarea } from '../../components/ui/textarea';
import {
  ArrowLeft,
  MessageSquare,
  Sparkles,
  Clock,
  Bell,
  Info,
  Zap
} from 'lucide-react';
import { Badge } from '../../components/ui/badge';

/**
 * 📨 Create New Bulk WhatsApp Campaign
 *
 * Wati-style campaign creation with:
 * - Message template with variable helper
 * - Connected WhatsApp number
 * - Anti-ban settings (delays, self-message interval)
 */
const CreateCampaign = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);

  const [formData, setFormData] = useState({
    name: '',
    description: '',
    message_template: '',
    whatsapp_number: '',
    delay_between_messages: 3,
    self_message_interval: 10
  });

  const handleChange = (field, value) => {
    setFormData(prev => ({
      ...prev,
      [field]: value
    }));
  };

  const insertVariable = (variable) => {
    const textarea = document.getElementById('message_template');
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const text = formData.message_template;
    const newText = text.substring(0, start) + variable + text.substring(end);

    setFormData(prev => ({
      ...prev,
      message_template: newText
    }));

    // Focus back to textarea
    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + variable.length, start + variable.length);
    }, 0);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    // Validation
    if (!formData.name.trim()) {
      toast.error('Please enter campaign name');
      return;
    }

    if (!formData.message_template.trim()) {
      toast.error('Please enter message template');
      return;
    }

    if (!formData.whatsapp_number.trim()) {
      toast.error('Please enter your connected WhatsApp number');
      return;
    }

    setLoading(true);

    try {
      const response = await fetch('/api/bulk-whatsapp/campaigns', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        },
        body: JSON.stringify(formData)
      });

      const data = await response.json();

      if (response.ok && data.success) {
        toast.success('Campaign created successfully!');
        // Navigate to upload Excel page
        navigate(`/bulk-whatsapp/campaigns/${data.campaign.id}/upload`);
      } else {
        toast.error(data.detail || 'Failed to create campaign');
      }
    } catch (error) {
      console.error('Create campaign error:', error);
      toast.error('Failed to create campaign');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-green-50 to-emerald-50 p-6">
      {/* Header */}
      <div className="max-w-4xl mx-auto mb-6">
        <Button
          variant="ghost"
          onClick={() => navigate('/bulk-whatsapp')}
          className="mb-4"
        >
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back to Campaigns
        </Button>

        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold text-slate-800 flex items-center gap-3">
              <MessageSquare className="h-8 w-8 text-green-600" />
              Create New Campaign
            </h1>
            <p className="text-slate-600 mt-1">
              Setup your bulk WhatsApp marketing campaign
            </p>
          </div>

          <Badge className="bg-gradient-to-r from-green-500 to-emerald-500 text-white px-4 py-2">
            <Sparkles className="h-4 w-4 mr-2" />
            AI-Powered
          </Badge>
        </div>
      </div>

      {/* Form */}
      <form onSubmit={handleSubmit}>
        <div className="max-w-4xl mx-auto space-y-6">
          {/* Basic Info Card */}
          <Card className="p-6 border-2">
            <h2 className="text-xl font-bold text-slate-800 mb-4 flex items-center gap-2">
              <Info className="h-5 w-5 text-blue-600" />
              Campaign Details
            </h2>

            <div className="space-y-4">
              <div>
                <Label htmlFor="name">Campaign Name *</Label>
                <Input
                  id="name"
                  placeholder="e.g., New Year 2025 Wishes"
                  value={formData.name}
                  onChange={(e) => handleChange('name', e.target.value)}
                  className="mt-1"
                  required
                />
              </div>

              <div>
                <Label htmlFor="description">Description (Optional)</Label>
                <Textarea
                  id="description"
                  placeholder="Brief description of this campaign..."
                  value={formData.description}
                  onChange={(e) => handleChange('description', e.target.value)}
                  className="mt-1"
                  rows={3}
                />
              </div>
            </div>
          </Card>

          {/* Message Template Card */}
          <Card className="p-6 border-2 border-green-200 bg-green-50/50">
            <h2 className="text-xl font-bold text-slate-800 mb-4 flex items-center gap-2">
              <MessageSquare className="h-5 w-5 text-green-600" />
              Message Template
            </h2>

            {/* Template Variables Helper */}
            <div className="mb-4 p-4 bg-white rounded-lg border border-green-200">
              <p className="text-sm text-slate-600 mb-3">
                <strong>Insert Variables:</strong> Click to add personalized fields
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => insertVariable('{fn}')}
                  className="border-green-300 hover:bg-green-50"
                >
                  {'{fn}'} - First Name
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => insertVariable('{ln}')}
                  className="border-green-300 hover:bg-green-50"
                >
                  {'{ln}'} - Last Name
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => insertVariable('{phone}')}
                  className="border-green-300 hover:bg-green-50"
                >
                  {'{phone}'} - Phone
                </Button>
              </div>
              <p className="text-xs text-slate-500 mt-2">
                💡 Tip: Any custom column from your Excel can be used as {'{column_name}'}
              </p>
            </div>

            <div>
              <Label htmlFor="message_template">Message Template *</Label>
              <Textarea
                id="message_template"
                placeholder="Hey {fn}, Happy New Year from Navrang Jewellers! 🎉&#10;&#10;Check out our latest collection...&#10;&#10;Visit us today!"
                value={formData.message_template}
                onChange={(e) => handleChange('message_template', e.target.value)}
                className="mt-1 font-mono"
                rows={6}
                required
              />
              <p className="text-sm text-slate-500 mt-2">
                Character count: <strong>{formData.message_template.length}</strong>
                {formData.message_template.length > 1000 && (
                  <span className="text-red-500 ml-2">⚠️ Message too long!</span>
                )}
              </p>
            </div>

            {/* Preview */}
            {formData.message_template && (
              <div className="mt-4 p-4 bg-white rounded-lg border border-green-200">
                <p className="text-sm font-semibold text-slate-700 mb-2">Preview:</p>
                <div className="text-sm text-slate-600 whitespace-pre-wrap">
                  {formData.message_template
                    .replace(/{fn}/g, 'Rakesh')
                    .replace(/{ln}/g, 'Patel')
                    .replace(/{phone}/g, '+919876543210')}
                </div>
              </div>
            )}
          </Card>

          {/* WhatsApp Settings Card */}
          <Card className="p-6 border-2 border-blue-200 bg-blue-50/50">
            <h2 className="text-xl font-bold text-slate-800 mb-4 flex items-center gap-2">
              <Bell className="h-5 w-5 text-blue-600" />
              WhatsApp Configuration
            </h2>

            <div className="space-y-4">
              <div>
                <Label htmlFor="whatsapp_number">Your Connected WhatsApp Number *</Label>
                <Input
                  id="whatsapp_number"
                  type="tel"
                  placeholder="+917600003038"
                  value={formData.whatsapp_number}
                  onChange={(e) => handleChange('whatsapp_number', e.target.value)}
                  className="mt-1"
                  required
                />
                <p className="text-xs text-slate-500 mt-1">
                  ⚠️ IMPORTANT: This must be the number connected to WhatsApp Web. Self-messages will be sent to this number.
                </p>
              </div>
            </div>
          </Card>

          {/* Anti-Ban Settings Card */}
          <Card className="p-6 border-2 border-amber-200 bg-amber-50/50">
            <h2 className="text-xl font-bold text-slate-800 mb-4 flex items-center gap-2">
              <Zap className="h-5 w-5 text-amber-600" />
              Anti-Ban Protection
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <Label htmlFor="delay_between_messages">
                  <Clock className="h-4 w-4 inline mr-1" />
                  Delay Between Messages (seconds)
                </Label>
                <Input
                  id="delay_between_messages"
                  type="number"
                  min="2"
                  max="5"
                  value={formData.delay_between_messages}
                  onChange={(e) => handleChange('delay_between_messages', parseInt(e.target.value))}
                  className="mt-1"
                  required
                />
                <p className="text-xs text-slate-500 mt-1">
                  Recommended: 2-3 seconds to avoid rate limiting
                </p>
              </div>

              <div>
                <Label htmlFor="self_message_interval">
                  <Bell className="h-4 w-4 inline mr-1" />
                  Self-Message Interval
                </Label>
                <Input
                  id="self_message_interval"
                  type="number"
                  min="5"
                  max="20"
                  value={formData.self_message_interval}
                  onChange={(e) => handleChange('self_message_interval', parseInt(e.target.value))}
                  className="mt-1"
                  required
                />
                <p className="text-xs text-slate-500 mt-1">
                  Send self-message every N customer messages (e.g., 10 = after every 10th message)
                </p>
              </div>
            </div>

            <div className="mt-4 p-3 bg-white rounded-lg border border-amber-300">
              <p className="text-sm text-amber-800">
                <strong>🛡️ How Anti-Ban Works:</strong>
              </p>
              <ul className="text-xs text-amber-700 mt-2 space-y-1 ml-4 list-disc">
                <li>Messages sent with {formData.delay_between_messages}s delay between each</li>
                <li>After every {formData.self_message_interval} customer messages, a message is sent to your own number ({formData.whatsapp_number || 'your connected number'})</li>
                <li>This mimics natural WhatsApp usage and reduces ban risk</li>
                <li>You can pause/resume campaign anytime</li>
              </ul>
            </div>
          </Card>

          {/* Action Buttons */}
          <div className="flex justify-end gap-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => navigate('/bulk-whatsapp')}
              disabled={loading}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              className="bg-gradient-to-r from-green-500 to-emerald-600 hover:from-green-600 hover:to-emerald-700 text-white"
              disabled={loading}
            >
              {loading ? (
                <>Creating Campaign...</>
              ) : (
                <>
                  Create & Upload Recipients
                  <ArrowLeft className="h-4 w-4 ml-2 rotate-180" />
                </>
              )}
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
};

export default CreateCampaign;
