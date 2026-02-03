import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import {
  ArrowLeft, Activity, Server, Database, Clock, CheckCircle,
  XCircle, RefreshCw, Wifi, HardDrive, Cpu
} from 'lucide-react';

const API_BASE = process.env.REACT_APP_BACKEND_URL;

const APIHealthPage = () => {
  const navigate = useNavigate();
  const [health, setHealth] = useState(null);
  const [detailed, setDetailed] = useState(null);
  const [loading, setLoading] = useState(true);

  const fetchHealth = async () => {
    setLoading(true);
    try {
      const [basicRes, detailedRes] = await Promise.all([
        fetch(`${API_BASE}/api/health`).then(r => r.json()).catch(() => null),
        fetch(`${API_BASE}/api/health/detailed`, { credentials: 'include' }).then(r => r.json()).catch(() => null)
      ]);
      setHealth(basicRes);
      setDetailed(detailedRes);
    } catch (error) {
      console.error('Health check failed:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchHealth();
    const interval = setInterval(fetchHealth, 30000);
    return () => clearInterval(interval);
  }, []);

  const StatusIcon = ({ status }) => {
    if (status === 'healthy' || status === 'connected' || status === true) {
      return <CheckCircle className="h-5 w-5 text-emerald-500" />;
    }
    return <XCircle className="h-5 w-5 text-red-500" />;
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-cyan-50 dark:from-gray-900 dark:to-gray-900 p-4 md:p-6">
      <div className="max-w-4xl mx-auto">
        <div className="flex items-center gap-4 mb-6">
          <Button variant="ghost" onClick={() => navigate('/')}>
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div>
            <h1 className="text-2xl md:text-3xl font-bold text-slate-800 dark:text-white flex items-center gap-3">
              <Activity className="h-8 w-8 text-cyan-600" />
              API Health Status
            </h1>
            <p className="text-slate-600 dark:text-gray-400">System health and service status</p>
          </div>
          <Button variant="outline" onClick={fetchHealth} className="ml-auto">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        </div>

        {loading && !health ? (
          <div className="text-center py-12">Checking health...</div>
        ) : (
          <div className="space-y-6">
            <Card className={`p-6 ${health?.status === 'healthy' ? 'border-emerald-200 bg-emerald-50 dark:bg-emerald-900/20' : 'border-red-200 bg-red-50 dark:bg-red-900/20'}`}>
              <div className="flex items-center gap-4">
                <StatusIcon status={health?.status} />
                <div>
                  <h2 className="text-xl font-bold">
                    {health?.status === 'healthy' ? 'All Systems Operational' : 'System Issues Detected'}
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-gray-400">
                    {health?.service || 'Unknown Service'}
                  </p>
                </div>
              </div>
            </Card>

            <div className="grid md:grid-cols-2 gap-4">
              <Card className="p-6">
                <h3 className="font-bold mb-4 flex items-center gap-2">
                  <Database className="h-5 w-5" />
                  Database
                </h3>
                <div className="flex items-center justify-between">
                  <span>MongoDB Status</span>
                  <div className="flex items-center gap-2">
                    <StatusIcon status={detailed?.database?.mongodb} />
                    <span className="capitalize">{detailed?.database?.mongodb || 'Unknown'}</span>
                  </div>
                </div>
              </Card>

              <Card className="p-6">
                <h3 className="font-bold mb-4 flex items-center gap-2">
                  <HardDrive className="h-5 w-5" />
                  Cache
                </h3>
                <div className="flex items-center justify-between">
                  <span>Redis Status</span>
                  <div className="flex items-center gap-2">
                    <StatusIcon status={detailed?.cache?.redis} />
                    <span className="capitalize">{detailed?.cache?.redis || 'Unknown'}</span>
                  </div>
                </div>
              </Card>

              <Card className="p-6">
                <h3 className="font-bold mb-4 flex items-center gap-2">
                  <Server className="h-5 w-5" />
                  Server Info
                </h3>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span>Version</span>
                    <span className="font-mono">{detailed?.version || health?.version || '-'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Environment</span>
                    <span className="font-mono">{detailed?.environment || '-'}</span>
                  </div>
                </div>
              </Card>

              <Card className="p-6">
                <h3 className="font-bold mb-4 flex items-center gap-2">
                  <Clock className="h-5 w-5" />
                  Uptime
                </h3>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span>Server Time</span>
                    <span className="font-mono text-xs">{health?.timestamp || '-'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Uptime</span>
                    <span className="font-mono">{detailed?.uptime || '-'}</span>
                  </div>
                </div>
              </Card>
            </div>

            {detailed?.external_services && (
              <Card className="p-6">
                <h3 className="font-bold mb-4 flex items-center gap-2">
                  <Wifi className="h-5 w-5" />
                  External Services
                </h3>
                <div className="grid md:grid-cols-3 gap-4">
                  {Object.entries(detailed.external_services).map(([service, status]) => (
                    <div key={service} className="flex items-center justify-between p-3 border rounded-lg">
                      <span className="capitalize">{service.replace('_', ' ')}</span>
                      <StatusIcon status={status} />
                    </div>
                  ))}
                </div>
              </Card>
            )}

            <Card className="p-4 text-center text-sm text-slate-500">
              Auto-refreshing every 30 seconds
            </Card>
          </div>
        )}
      </div>
    </div>
  );
};

export default APIHealthPage;
