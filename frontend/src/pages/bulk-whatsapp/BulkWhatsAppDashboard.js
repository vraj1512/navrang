import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Card } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { get, post } from '../../utils/api';
import {
  MessageSquare,
  Plus,
  Play,
  Pause,
  Trash2,
  Users,
  CheckCircle2,
  XCircle,
  Clock,
  Upload,
  FileSpreadsheet,
  TrendingUp,
  Activity,
  AlertCircle,
  Eye,
  RefreshCw
} from 'lucide-react';

/**
 * 📨 BULK WHATSAPP MARKETING DASHBOARD
 *
 * Professional Wati-style interface for managing bulk WhatsApp campaigns
 */
const BulkWhatsAppDashboard = () => {
  const navigate = useNavigate();
  const [campaigns, setCampaigns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState({
    total: 0,
    running: 0,
    completed: 0,
    failed: 0
  });

  useEffect(() => {
    fetchCampaigns();
  }, []);

  const fetchCampaigns = async () => {
    try {
      setLoading(true);
      const response = await get('/bulk-whatsapp/campaigns');

      if (response.data.success) {
        const campaignData = response.data.campaigns;
        setCampaigns(campaignData);

        // Calculate stats
        const stats = {
          total: campaignData.length,
          running: campaignData.filter(c => c.status === 'running').length,
          completed: campaignData.filter(c => c.status === 'completed').length,
          failed: campaignData.filter(c => c.status === 'failed').length
        };
        setStats(stats);
      }
    } catch (error) {
      console.error('Error fetching campaigns:', error);
      toast.error('Failed to load campaigns');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteCampaign = async (campaignId, campaignName) => {
    if (!window.confirm(`Delete campaign "${campaignName}"? This cannot be undone!`)) {
      return;
    }

    try {
      await post(`/bulk-whatsapp/campaigns/${campaignId}`, {}, 'DELETE');
      toast.success('Campaign deleted successfully');
      fetchCampaigns();
    } catch (error) {
      toast.error('Failed to delete campaign');
    }
  };

  const handleStartCampaign = async (campaignId, campaignName) => {
    try {
      const response = await post(`/bulk-whatsapp/campaigns/${campaignId}/start`);
      if (response.data.success) {
        toast.success(`Campaign "${campaignName}" started successfully!`);
        fetchCampaigns();
      } else {
        toast.error(response.data.detail || 'Failed to start campaign');
      }
    } catch (error) {
      console.error('Error starting campaign:', error);
      toast.error('Failed to start campaign');
    }
  };

  const handlePauseCampaign = async (campaignId, campaignName) => {
    try {
      const response = await post(`/bulk-whatsapp/campaigns/${campaignId}/pause`);
      if (response.data.success) {
        toast.success(`Campaign "${campaignName}" paused`);
        fetchCampaigns();
      } else {
        toast.error(response.data.detail || 'Failed to pause campaign');
      }
    } catch (error) {
      console.error('Error pausing campaign:', error);
      toast.error('Failed to pause campaign');
    }
  };

  const handleResumeCampaign = async (campaignId, campaignName) => {
    try {
      const response = await post(`/bulk-whatsapp/campaigns/${campaignId}/resume`);
      if (response.data.success) {
        toast.success(`Campaign "${campaignName}" resumed!`);
        fetchCampaigns();
      } else {
        toast.error(response.data.detail || 'Failed to resume campaign');
      }
    } catch (error) {
      console.error('Error resuming campaign:', error);
      toast.error('Failed to resume campaign');
    }
  };

  const getStatusColor = (status) => {
    const colors = {
      draft: 'bg-gray-100 text-gray-700 border-gray-300',
      ready: 'bg-blue-100 text-blue-700 border-blue-300',
      running: 'bg-green-100 text-green-700 border-green-300',
      paused: 'bg-yellow-100 text-yellow-700 border-yellow-300',
      completed: 'bg-emerald-100 text-emerald-700 border-emerald-300',
      failed: 'bg-red-100 text-red-700 border-red-300'
    };
    return colors[status] || colors.draft;
  };

  const getStatusIcon = (status) => {
    const icons = {
      draft: Clock,
      ready: Upload,
      running: Play,
      paused: Pause,
      completed: CheckCircle2,
      failed: XCircle
    };
    const Icon = icons[status] || Clock;
    return <Icon className="h-4 w-4" />;
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-green-50 to-emerald-50 p-6">
      {/* Header */}
      <div className="max-w-7xl mx-auto mb-8">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-4xl font-bold text-slate-800 flex items-center gap-3">
              <MessageSquare className="h-10 w-10 text-green-600" />
              Bulk WhatsApp Marketing
            </h1>
            <p className="text-slate-600 mt-2">
              Professional bulk messaging with smart anti-ban protection
            </p>
          </div>

          <Button
            size="lg"
            className="bg-gradient-to-r from-green-500 to-emerald-600 hover:from-green-600 hover:to-emerald-700 text-white shadow-lg"
            onClick={() => navigate('/bulk-whatsapp/create')}
          >
            <Plus className="h-5 w-5 mr-2" />
            New Campaign
          </Button>
        </div>
      </div>

      {/* Stats Cards */}
      <div className="max-w-7xl mx-auto mb-8">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
          <Card className="p-6 bg-white border-2 border-slate-200">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-slate-600 mb-1">Total Campaigns</p>
                <p className="text-3xl font-bold text-slate-800">{stats.total}</p>
              </div>
              <div className="bg-slate-100 p-3 rounded-lg">
                <FileSpreadsheet className="h-8 w-8 text-slate-600" />
              </div>
            </div>
          </Card>

          <Card className="p-6 bg-white border-2 border-green-200">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-green-600 mb-1">Running</p>
                <p className="text-3xl font-bold text-green-700">{stats.running}</p>
              </div>
              <div className="bg-green-100 p-3 rounded-lg">
                <Activity className="h-8 w-8 text-green-600 animate-pulse" />
              </div>
            </div>
          </Card>

          <Card className="p-6 bg-white border-2 border-emerald-200">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-emerald-600 mb-1">Completed</p>
                <p className="text-3xl font-bold text-emerald-700">{stats.completed}</p>
              </div>
              <div className="bg-emerald-100 p-3 rounded-lg">
                <CheckCircle2 className="h-8 w-8 text-emerald-600" />
              </div>
            </div>
          </Card>

          <Card className="p-6 bg-white border-2 border-red-200">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-red-600 mb-1">Failed</p>
                <p className="text-3xl font-bold text-red-700">{stats.failed}</p>
              </div>
              <div className="bg-red-100 p-3 rounded-lg">
                <AlertCircle className="h-8 w-8 text-red-600" />
              </div>
            </div>
          </Card>
        </div>
      </div>

      {/* Campaigns List */}
      <div className="max-w-7xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-2xl font-bold text-slate-800">Your Campaigns</h2>
          <Button
            variant="outline"
            onClick={fetchCampaigns}
            className="border-2"
          >
            <RefreshCw className="h-4 w-4 mr-2" />
            Refresh
          </Button>
        </div>

        {loading ? (
          <div className="text-center py-12">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-green-600 mx-auto"></div>
            <p className="text-slate-600 mt-4">Loading campaigns...</p>
          </div>
        ) : campaigns.length === 0 ? (
          <Card className="p-12 text-center bg-white border-2 border-dashed border-slate-300">
            <MessageSquare className="h-16 w-16 text-slate-400 mx-auto mb-4" />
            <h3 className="text-xl font-bold text-slate-700 mb-2">No campaigns yet</h3>
            <p className="text-slate-600 mb-6">
              Create your first bulk WhatsApp campaign to get started
            </p>
            <Button
              className="bg-green-600 hover:bg-green-700"
              onClick={() => navigate('/bulk-whatsapp/create')}
            >
              <Plus className="h-4 w-4 mr-2" />
              Create Campaign
            </Button>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-6">
            {campaigns.map((campaign) => (
              <Card
                key={campaign.id}
                className="bg-white border-2 border-slate-200 hover:border-green-300 transition-all"
              >
                <div className="p-6">
                  <div className="flex items-start justify-between mb-4">
                    <div className="flex-1">
                      <div className="flex items-center gap-3 mb-2">
                        <h3 className="text-xl font-bold text-slate-800">
                          {campaign.name}
                        </h3>
                        <Badge className={`border ${getStatusColor(campaign.status)}`}>
                          <span className="flex items-center gap-1">
                            {getStatusIcon(campaign.status)}
                            {campaign.status.charAt(0).toUpperCase() + campaign.status.slice(1)}
                          </span>
                        </Badge>
                      </div>
                      {campaign.description && (
                        <p className="text-slate-600 mb-3">{campaign.description}</p>
                      )}
                      <div className="flex items-center gap-6 text-sm text-slate-600">
                        <span className="flex items-center gap-1">
                          <Users className="h-4 w-4" />
                          {campaign.total_recipients} recipients
                        </span>
                        <span className="flex items-center gap-1">
                          <CheckCircle2 className="h-4 w-4 text-green-600" />
                          {campaign.messages_sent} sent
                        </span>
                        <span className="flex items-center gap-1">
                          <XCircle className="h-4 w-4 text-red-600" />
                          {campaign.messages_failed} failed
                        </span>
                        <span className="flex items-center gap-1">
                          <Clock className="h-4 w-4 text-yellow-600" />
                          {campaign.messages_pending} pending
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {/* Start button - show for draft, ready, and paused campaigns */}
                      {(campaign.status === 'ready' || campaign.status === 'draft') && (
                        <Button
                          size="sm"
                          className="bg-green-600 hover:bg-green-700 text-white"
                          onClick={() => handleStartCampaign(campaign.id, campaign.name)}
                        >
                          <Play className="h-4 w-4 mr-1" />
                          Start
                        </Button>
                      )}

                      {/* Resume button - show for paused campaigns */}
                      {campaign.status === 'paused' && (
                        <Button
                          size="sm"
                          className="bg-green-600 hover:bg-green-700 text-white"
                          onClick={() => handleResumeCampaign(campaign.id, campaign.name)}
                        >
                          <Play className="h-4 w-4 mr-1" />
                          Resume
                        </Button>
                      )}

                      {/* Pause button - show for running campaigns */}
                      {campaign.status === 'running' && (
                        <Button
                          size="sm"
                          className="bg-yellow-600 hover:bg-yellow-700 text-white"
                          onClick={() => handlePauseCampaign(campaign.id, campaign.name)}
                        >
                          <Pause className="h-4 w-4 mr-1" />
                          Pause
                        </Button>
                      )}

                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => navigate(`/bulk-whatsapp/${campaign.id}`)}
                      >
                        <Eye className="h-4 w-4 mr-1" />
                        View
                      </Button>

                      {(campaign.status === 'draft' || campaign.status === 'ready' || campaign.status === 'paused' || campaign.status === 'completed' || campaign.status === 'failed') && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="text-red-600 hover:text-red-700 border-red-300"
                          onClick={() => handleDeleteCampaign(campaign.id, campaign.name)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </div>

                  {/* Progress Bar */}
                  {campaign.total_recipients > 0 && (
                    <div className="mt-4">
                      <div className="flex items-center justify-between text-sm mb-2">
                        <span className="text-slate-600">Progress</span>
                        <span className="font-semibold text-slate-800">
                          {Math.round((campaign.messages_sent / campaign.total_recipients) * 100)}%
                        </span>
                      </div>
                      <div className="w-full bg-slate-200 rounded-full h-2.5">
                        <div
                          className="bg-gradient-to-r from-green-500 to-emerald-600 h-2.5 rounded-full transition-all"
                          style={{
                            width: `${(campaign.messages_sent / campaign.total_recipients) * 100}%`
                          }}
                        ></div>
                      </div>
                    </div>
                  )}

                  {/* Message Template Preview */}
                  <div className="mt-4 p-3 bg-slate-50 rounded-lg border border-slate-200">
                    <p className="text-xs text-slate-500 mb-1">Message Template:</p>
                    <p className="text-sm text-slate-700 font-medium">
                      {campaign.message_template}
                    </p>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default BulkWhatsAppDashboard;
