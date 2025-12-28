import React, { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Card } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import {
  ArrowLeft,
  Play,
  Pause,
  Trash2,
  Users,
  MessageSquare,
  CheckCircle2,
  XCircle,
  Clock,
  AlertCircle,
  TrendingUp,
  RefreshCw,
  FileText
} from 'lucide-react';

/**
 * 📊 Campaign Detail & Progress
 *
 * Real-time campaign monitoring with:
 * - Live progress tracking
 * - Recipient list with status
 * - Campaign controls (start/pause/resume)
 * - Activity logs
 */
const CampaignDetail = () => {
  const navigate = useNavigate();
  const { campaignId } = useParams();
  const [campaign, setCampaign] = useState(null);
  const [progress, setProgress] = useState(null);
  const [recipients, setRecipients] = useState([]);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState('overview');
  const [autoRefresh, setAutoRefresh] = useState(null);

  useEffect(() => {
    fetchCampaignDetails();
    fetchRecipients();
    fetchLogs();

    // Auto-refresh when campaign is running
    const interval = setInterval(() => {
      if (campaign?.status === 'running') {
        fetchCampaignDetails();
        fetchRecipients();
      }
    }, 5000); // Refresh every 5 seconds

    setAutoRefresh(interval);

    return () => {
      if (interval) clearInterval(interval);
    };
  }, [campaignId]);

  const fetchCampaignDetails = async () => {
    try {
      const response = await fetch(`/api/bulk-whatsapp/campaigns/${campaignId}`, {
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        }
      });

      const data = await response.json();

      if (response.ok && data.success) {
        setCampaign(data.campaign);
        setProgress(data.progress);
      }
    } catch (error) {
      console.error('Fetch campaign error:', error);
    }
  };

  const fetchRecipients = async (status = null) => {
    try {
      const url = status
        ? `/api/bulk-whatsapp/campaigns/${campaignId}/recipients?status=${status}&limit=100`
        : `/api/bulk-whatsapp/campaigns/${campaignId}/recipients?limit=100`;

      const response = await fetch(url, {
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        }
      });

      const data = await response.json();

      if (response.ok && data.success) {
        setRecipients(data.recipients);
      }
    } catch (error) {
      console.error('Fetch recipients error:', error);
    }
  };

  const fetchLogs = async () => {
    try {
      const response = await fetch(`/api/bulk-whatsapp/campaigns/${campaignId}/logs?limit=50`, {
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        }
      });

      const data = await response.json();

      if (response.ok && data.success) {
        setLogs(data.logs);
      }
    } catch (error) {
      console.error('Fetch logs error:', error);
    }
  };

  const handleStartCampaign = async () => {
    setLoading(true);
    try {
      const response = await fetch(`/api/bulk-whatsapp/campaigns/${campaignId}/start`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        }
      });

      const data = await response.json();

      if (response.ok && data.success) {
        toast.success('🚀 Campaign started successfully!');
        fetchCampaignDetails();
      } else {
        toast.error(data.detail || 'Failed to start campaign');
      }
    } catch (error) {
      console.error('Start campaign error:', error);
      toast.error('Failed to start campaign');
    } finally {
      setLoading(false);
    }
  };

  const handlePauseCampaign = async () => {
    setLoading(true);
    try {
      const response = await fetch(`/api/bulk-whatsapp/campaigns/${campaignId}/pause`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        }
      });

      const data = await response.json();

      if (response.ok && data.success) {
        toast.success('⏸️ Campaign paused');
        fetchCampaignDetails();
      } else {
        toast.error(data.detail || 'Failed to pause campaign');
      }
    } catch (error) {
      console.error('Pause campaign error:', error);
      toast.error('Failed to pause campaign');
    } finally {
      setLoading(false);
    }
  };

  const handleResumeCampaign = async () => {
    setLoading(true);
    try {
      const response = await fetch(`/api/bulk-whatsapp/campaigns/${campaignId}/resume`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        }
      });

      const data = await response.json();

      if (response.ok && data.success) {
        toast.success('▶️ Campaign resumed');
        fetchCampaignDetails();
      } else {
        toast.error(data.detail || 'Failed to resume campaign');
      }
    } catch (error) {
      console.error('Resume campaign error:', error);
      toast.error('Failed to resume campaign');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteCampaign = async () => {
    if (!confirm(`Are you sure you want to delete campaign "${campaign.name}"? This cannot be undone!`)) {
      return;
    }

    setLoading(true);
    try {
      const response = await fetch(`/api/bulk-whatsapp/campaigns/${campaignId}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        }
      });

      const data = await response.json();

      if (response.ok && data.success) {
        toast.success('Campaign deleted');
        navigate('/bulk-whatsapp');
      } else {
        toast.error(data.detail || 'Failed to delete campaign');
      }
    } catch (error) {
      console.error('Delete campaign error:', error);
      toast.error('Failed to delete campaign');
    } finally {
      setLoading(false);
    }
  };

  const getStatusBadge = (status) => {
    const badges = {
      draft: <Badge variant="secondary">Draft</Badge>,
      ready: <Badge className="bg-blue-100 text-blue-700">Ready</Badge>,
      running: <Badge className="bg-green-100 text-green-700 animate-pulse">Running</Badge>,
      paused: <Badge className="bg-amber-100 text-amber-700">Paused</Badge>,
      completed: <Badge className="bg-emerald-100 text-emerald-700">Completed</Badge>,
      failed: <Badge className="bg-red-100 text-red-700">Failed</Badge>
    };
    return badges[status] || <Badge>{status}</Badge>;
  };

  const getMessageStatusBadge = (status) => {
    const badges = {
      pending: <Badge variant="secondary" className="text-xs">Pending</Badge>,
      sending: <Badge className="bg-blue-100 text-blue-700 text-xs">Sending...</Badge>,
      sent: <Badge className="bg-green-100 text-green-700 text-xs">Sent</Badge>,
      failed: <Badge className="bg-red-100 text-red-700 text-xs">Failed</Badge>
    };
    return badges[status] || <Badge className="text-xs">{status}</Badge>;
  };

  if (!campaign) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-green-50 to-emerald-50 p-6 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-green-600 mx-auto"></div>
          <p className="text-slate-600 mt-4">Loading campaign...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-green-50 to-emerald-50 p-6">
      {/* Header */}
      <div className="max-w-7xl mx-auto mb-6">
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
            <div className="flex items-center gap-3 mb-2">
              <h1 className="text-3xl font-bold text-slate-800">
                {campaign.name}
              </h1>
              {getStatusBadge(campaign.status)}
            </div>
            <p className="text-slate-600">
              {campaign.description || 'No description'}
            </p>
          </div>

          {/* Campaign Controls */}
          <div className="flex gap-3">
            {campaign.status === 'ready' && (
              <Button
                onClick={handleStartCampaign}
                disabled={loading}
                className="bg-gradient-to-r from-green-500 to-emerald-600 hover:from-green-600 hover:to-emerald-700 text-white"
              >
                <Play className="h-4 w-4 mr-2" />
                Start Campaign
              </Button>
            )}

            {campaign.status === 'running' && (
              <Button
                onClick={handlePauseCampaign}
                disabled={loading}
                variant="outline"
                className="border-amber-300 hover:bg-amber-50"
              >
                <Pause className="h-4 w-4 mr-2" />
                Pause
              </Button>
            )}

            {campaign.status === 'paused' && (
              <Button
                onClick={handleResumeCampaign}
                disabled={loading}
                className="bg-gradient-to-r from-green-500 to-emerald-600 hover:from-green-600 hover:to-emerald-700 text-white"
              >
                <Play className="h-4 w-4 mr-2" />
                Resume
              </Button>
            )}

            {campaign.status !== 'running' && (
              <Button
                onClick={handleDeleteCampaign}
                disabled={loading}
                variant="outline"
                className="border-red-300 hover:bg-red-50 text-red-600"
              >
                <Trash2 className="h-4 w-4 mr-2" />
                Delete
              </Button>
            )}

            <Button
              onClick={fetchCampaignDetails}
              variant="outline"
            >
              <RefreshCw className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>

      {/* Stats Cards */}
      <div className="max-w-7xl mx-auto mb-6 grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card className="p-4 border-2 border-blue-200 bg-blue-50/50">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-slate-600">Total Recipients</p>
              <p className="text-2xl font-bold text-slate-800">{campaign.total_recipients}</p>
            </div>
            <Users className="h-8 w-8 text-blue-600" />
          </div>
        </Card>

        <Card className="p-4 border-2 border-green-200 bg-green-50/50">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-slate-600">Sent</p>
              <p className="text-2xl font-bold text-green-700">{campaign.messages_sent}</p>
            </div>
            <CheckCircle2 className="h-8 w-8 text-green-600" />
          </div>
        </Card>

        <Card className="p-4 border-2 border-red-200 bg-red-50/50">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-slate-600">Failed</p>
              <p className="text-2xl font-bold text-red-700">{campaign.messages_failed}</p>
            </div>
            <XCircle className="h-8 w-8 text-red-600" />
          </div>
        </Card>

        <Card className="p-4 border-2 border-amber-200 bg-amber-50/50">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-slate-600">Pending</p>
              <p className="text-2xl font-bold text-amber-700">{campaign.messages_pending}</p>
            </div>
            <Clock className="h-8 w-8 text-amber-600" />
          </div>
        </Card>
      </div>

      {/* Progress Bar */}
      {progress && (
        <div className="max-w-7xl mx-auto mb-6">
          <Card className="p-6 border-2">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <TrendingUp className="h-5 w-5 text-green-600" />
                <span className="font-semibold text-slate-800">Campaign Progress</span>
              </div>
              <span className="text-2xl font-bold text-green-600">{progress.progress_percentage}%</span>
            </div>
            <div className="w-full bg-gray-200 rounded-full h-4 overflow-hidden">
              <div
                className="bg-gradient-to-r from-green-500 to-emerald-600 h-4 rounded-full transition-all duration-500"
                style={{ width: `${progress.progress_percentage}%` }}
              ></div>
            </div>
            <p className="text-sm text-slate-600 mt-2">
              {campaign.messages_sent} of {campaign.total_recipients} messages sent
            </p>
          </Card>
        </div>
      )}

      {/* Tabs */}
      <div className="max-w-7xl mx-auto mb-6">
        <div className="flex gap-2 border-b border-slate-200">
          <button
            className={`px-4 py-2 font-semibold ${activeTab === 'overview' ? 'border-b-2 border-green-600 text-green-600' : 'text-slate-600'}`}
            onClick={() => setActiveTab('overview')}
          >
            Overview
          </button>
          <button
            className={`px-4 py-2 font-semibold ${activeTab === 'recipients' ? 'border-b-2 border-green-600 text-green-600' : 'text-slate-600'}`}
            onClick={() => setActiveTab('recipients')}
          >
            Recipients ({recipients.length})
          </button>
          <button
            className={`px-4 py-2 font-semibold ${activeTab === 'logs' ? 'border-b-2 border-green-600 text-green-600' : 'text-slate-600'}`}
            onClick={() => setActiveTab('logs')}
          >
            Activity Logs
          </button>
        </div>
      </div>

      {/* Tab Content */}
      <div className="max-w-7xl mx-auto">
        {activeTab === 'overview' && (
          <Card className="p-6 border-2">
            <h3 className="font-bold text-lg mb-4">Campaign Details</h3>
            <div className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <p className="text-slate-600">Message Template:</p>
                <div className="mt-1 p-3 bg-slate-50 rounded border whitespace-pre-wrap font-mono text-xs">
                  {campaign.message_template}
                </div>
              </div>
              <div className="space-y-3">
                <div>
                  <p className="text-slate-600">Connected WhatsApp:</p>
                  <p className="font-semibold">{campaign.whatsapp_number || 'Not set'}</p>
                </div>
                <div>
                  <p className="text-slate-600">Delay Between Messages:</p>
                  <p className="font-semibold">{campaign.delay_between_messages}s</p>
                </div>
                <div>
                  <p className="text-slate-600">Self-Message Interval:</p>
                  <p className="font-semibold">Every {campaign.self_message_interval} messages</p>
                </div>
                <div>
                  <p className="text-slate-600">Created By:</p>
                  <p className="font-semibold">{campaign.created_by_name || 'Unknown'}</p>
                </div>
                <div>
                  <p className="text-slate-600">Created At:</p>
                  <p className="font-semibold">{new Date(campaign.created_at).toLocaleString()}</p>
                </div>
              </div>
            </div>
          </Card>
        )}

        {activeTab === 'recipients' && (
          <Card className="p-6 border-2">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-lg">Recipients List</h3>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => fetchRecipients(null)}>All</Button>
                <Button size="sm" variant="outline" onClick={() => fetchRecipients('sent')}>Sent</Button>
                <Button size="sm" variant="outline" onClick={() => fetchRecipients('failed')}>Failed</Button>
                <Button size="sm" variant="outline" onClick={() => fetchRecipients('pending')}>Pending</Button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="text-left p-3">Name</th>
                    <th className="text-left p-3">Phone</th>
                    <th className="text-left p-3">Message</th>
                    <th className="text-left p-3">Status</th>
                    <th className="text-left p-3">Sent At</th>
                  </tr>
                </thead>
                <tbody>
                  {recipients.map((recipient) => (
                    <tr key={recipient.id} className="border-b">
                      <td className="p-3">{recipient.first_name} {recipient.last_name}</td>
                      <td className="p-3 font-mono">{recipient.phone}</td>
                      <td className="p-3 max-w-xs truncate">{recipient.message_text}</td>
                      <td className="p-3">{getMessageStatusBadge(recipient.message_status)}</td>
                      <td className="p-3 text-xs text-slate-600">
                        {recipient.sent_at ? new Date(recipient.sent_at).toLocaleString() : '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}

        {activeTab === 'logs' && (
          <Card className="p-6 border-2">
            <h3 className="font-bold text-lg mb-4">Activity Logs</h3>
            <div className="space-y-3">
              {logs.map((log) => (
                <div key={log.id} className="flex gap-3 p-3 bg-slate-50 rounded">
                  <FileText className="h-5 w-5 text-slate-400 flex-shrink-0" />
                  <div className="flex-1">
                    <p className="text-sm text-slate-800">{log.message}</p>
                    <p className="text-xs text-slate-500 mt-1">
                      {new Date(log.created_at).toLocaleString()}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>
    </div>
  );
};

export default CampaignDetail;
