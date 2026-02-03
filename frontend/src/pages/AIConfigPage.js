import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { get } from '../utils/api';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import {
  ArrowLeft, Sparkles, Mic, Camera, CheckCircle, XCircle,
  Globe, Cpu, RefreshCw
} from 'lucide-react';

const AIConfigPage = () => {
  const navigate = useNavigate();
  const [config, setConfig] = useState(null);
  const [loading, setLoading] = useState(true);

  const fetchConfig = async () => {
    try {
      setLoading(true);
      const response = await get('/ai/config');
      setConfig(response.data);
    } catch (error) {
      toast.error('Failed to fetch AI configuration');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchConfig();
  }, []);

  const StatusBadge = ({ active, label }) => (
    <div className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-sm font-medium ${
      active 
        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400' 
        : 'bg-slate-100 text-slate-500 dark:bg-gray-700 dark:text-gray-400'
    }`}>
      {active ? <CheckCircle className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
      {label}
    </div>
  );

  return (
    <div className="min-h-screen bg-gradient-to-br from-purple-50 to-pink-50 dark:from-gray-900 dark:to-gray-900 p-4 md:p-6">
      <div className="max-w-3xl mx-auto">
        <div className="flex items-center gap-4 mb-6">
          <Button variant="ghost" onClick={() => navigate('/')}>
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div>
            <h1 className="text-2xl md:text-3xl font-bold text-slate-800 dark:text-white flex items-center gap-3">
              <Sparkles className="h-8 w-8 text-purple-600" />
              AI Configuration
            </h1>
            <p className="text-slate-600 dark:text-gray-400">Voice and Vision AI service status</p>
          </div>
          <Button variant="outline" onClick={fetchConfig} className="ml-auto">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        </div>

        {loading ? (
          <div className="text-center py-12">Loading AI configuration...</div>
        ) : config ? (
          <div className="space-y-6">
            <Card className="p-6">
              <h2 className="text-lg font-bold mb-4 flex items-center gap-2">
                <Cpu className="h-5 w-5" />
                Provider Status
              </h2>
              <div className="grid md:grid-cols-2 gap-4">
                <div className="p-4 border rounded-lg">
                  <h3 className="font-semibold mb-2">OpenAI</h3>
                  <StatusBadge active={config.openai_configured} label={config.openai_configured ? 'Configured' : 'Not Configured'} />
                </div>
                <div className="p-4 border rounded-lg">
                  <h3 className="font-semibold mb-2">Google AI</h3>
                  <StatusBadge active={config.google_configured} label={config.google_configured ? 'Configured' : 'Not Configured'} />
                </div>
              </div>
            </Card>

            <Card className="p-6">
              <h2 className="text-lg font-bold mb-4 flex items-center gap-2">
                <Mic className="h-5 w-5" />
                Voice Transcription
              </h2>
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span>Active Provider</span>
                  <span className="font-mono bg-slate-100 dark:bg-gray-700 px-3 py-1 rounded">
                    {config.voice_provider || 'None'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Max Audio Size</span>
                  <span className="font-mono">{config.max_audio_size_mb} MB</span>
                </div>
              </div>
            </Card>

            <Card className="p-6">
              <h2 className="text-lg font-bold mb-4 flex items-center gap-2">
                <Camera className="h-5 w-5" />
                Vision / OCR
              </h2>
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span>Active Provider</span>
                  <span className="font-mono bg-slate-100 dark:bg-gray-700 px-3 py-1 rounded">
                    {config.vision_provider || 'None'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Max Image Size</span>
                  <span className="font-mono">{config.max_image_size_mb} MB</span>
                </div>
              </div>
            </Card>

            <Card className="p-6">
              <h2 className="text-lg font-bold mb-4 flex items-center gap-2">
                <Globe className="h-5 w-5" />
                Supported Languages
              </h2>
              <div className="flex flex-wrap gap-2">
                {config.supported_languages?.map((lang) => (
                  <span key={lang} className="px-3 py-1 bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 rounded-full text-sm">
                    {lang}
                  </span>
                ))}
              </div>
            </Card>
          </div>
        ) : (
          <Card className="p-6 text-center">
            <p className="text-slate-500">Failed to load AI configuration</p>
          </Card>
        )}
      </div>
    </div>
  );
};

export default AIConfigPage;
