import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { ArrowLeft, Mic, StopCircle, Settings, Crown, Sparkles } from 'lucide-react';
import { toast } from 'sonner';

/**
 * 🎤 LUXURY GOLD VOICE ORDER ENTRY - AI-Powered Speech-to-Order
 *
 * PHASE 2 IMPLEMENTATION (Placeholder for now)
 * Will integrate:
 * - OpenAI Whisper / Google Speech-to-Text / ElevenLabs
 * - Claude / GPT-4 / Gemini for data extraction
 * - Gujarati language support
 *
 * Premium gold jewellery theme for consistency with Order Manager
 */
const VoiceOrderEntry = () => {
  const navigate = useNavigate();
  const [isRecording, setIsRecording] = useState(false);
  const [transcript, setTranscript] = useState('');

  const handleStartRecording = () => {
    setIsRecording(true);
    toast.info('Voice recording started...');
    // TODO: Initialize Web Speech API or integrate with backend STT service
  };

  const handleStopRecording = () => {
    setIsRecording(false);
    toast.success('Recording stopped');
    // TODO: Send audio to backend for transcription and extraction
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-amber-50 via-yellow-50 to-amber-50 dark:from-gray-900 dark:via-amber-900/10 dark:to-gray-900 pb-20">
      {/* 🏆 LUXURY GOLD HEADER */}
      <div className="bg-gradient-to-r from-amber-600 via-yellow-500 to-amber-600 shadow-2xl sticky top-0 z-10">
        <div className="p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-3">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => navigate('/orders/dashboard')}
                className="text-white hover:bg-white/20 backdrop-blur-sm"
              >
                <ArrowLeft className="h-5 w-5" />
              </Button>
              <div className="flex items-center gap-3">
                <div className="bg-white/20 backdrop-blur-sm p-2 rounded-xl">
                  <Mic className="h-6 w-6 text-white animate-pulse" />
                </div>
                <div>
                  <h1 className="text-xl font-bold text-white drop-shadow-lg flex items-center gap-2">
                    Voice Order Entry
                    <Sparkles className="h-4 w-4 text-yellow-200 animate-pulse" />
                  </h1>
                  <p className="text-xs text-amber-100">Speak in Gujarati or English</p>
                </div>
              </div>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate('/orders/settings')}
              className="text-white hover:bg-white/20 backdrop-blur-sm"
            >
              <Settings className="h-4 w-4" />
            </Button>
          </div>
          <Badge className="bg-white/90 text-amber-700 border-0 font-bold text-xs">
            🚧 Phase 2: AI Integration Coming Soon
          </Badge>
        </div>
      </div>

      <div className="p-4 space-y-6">
        {/* Recording Interface */}
        <Card className="p-8 bg-white/80 backdrop-blur-sm border-2 border-amber-200 shadow-xl">
          <div className="text-center">
            <div className="mb-6">
              {isRecording ? (
                <div className="inline-flex items-center justify-center w-32 h-32 bg-gradient-to-br from-red-500 to-red-600 rounded-full animate-pulse shadow-2xl">
                  <Mic className="h-16 w-16 text-white" />
                </div>
              ) : (
                <div className="inline-flex items-center justify-center w-32 h-32 bg-gradient-to-br from-amber-500 via-yellow-500 to-amber-600 rounded-full shadow-2xl">
                  <Mic className="h-16 w-16 text-white" />
                </div>
              )}
            </div>

            <h2 className="text-2xl font-bold mb-2 text-amber-900">
              {isRecording ? 'Recording...' : 'Tap to Start Recording'}
            </h2>
            <p className="text-amber-700 mb-6">
              {isRecording
                ? 'Speak clearly about the order details'
                : 'Speak naturally in Gujarati or English'}
            </p>

            {!isRecording ? (
              <Button
                size="lg"
                onClick={handleStartRecording}
                className="bg-gradient-to-r from-amber-600 to-yellow-600 hover:from-amber-700 hover:to-yellow-700 text-white px-8 font-bold shadow-xl"
              >
                <Mic className="h-5 w-5 mr-2" />
                Start Recording
              </Button>
            ) : (
              <Button
                size="lg"
                onClick={handleStopRecording}
                className="bg-gradient-to-r from-red-600 to-red-700 hover:from-red-700 hover:to-red-800 text-white px-8 font-bold shadow-xl"
              >
                <StopCircle className="h-5 w-5 mr-2" />
                Stop Recording
              </Button>
            )}
          </div>
        </Card>

        {/* Transcript Preview */}
        {transcript && (
          <Card className="p-6 bg-white/80 backdrop-blur-sm border-2 border-amber-200 shadow-xl">
            <h3 className="font-bold mb-3 text-amber-900">Transcript:</h3>
            <p className="text-amber-800">{transcript}</p>
          </Card>
        )}

        {/* Instructions */}
        <Card className="p-6 bg-gradient-to-br from-blue-50 to-blue-100 border-2 border-blue-200 shadow-xl">
          <h3 className="font-bold mb-3 text-blue-900 flex items-center gap-2">
            <Crown className="h-5 w-5" />
            How it works:
          </h3>
          <ol className="list-decimal list-inside space-y-2 text-sm text-blue-800">
            <li>Tap "Start Recording" and speak about the order</li>
            <li>Mention customer name, phone, item type, weight, purity</li>
            <li>AI will extract order details automatically</li>
            <li>Review and confirm extracted data</li>
            <li>Order created instantly!</li>
          </ol>
        </Card>

        {/* Example Prompts */}
        <Card className="p-6 bg-white/80 backdrop-blur-sm border-2 border-amber-200 shadow-xl">
          <h3 className="font-bold mb-3 text-amber-900">Example voice inputs:</h3>
          <div className="space-y-2 text-sm">
            <p className="p-3 bg-gradient-to-r from-amber-50 to-yellow-50 rounded-lg border border-amber-200 text-amber-900">
              "રમેશભાઈ પટેલ, 9876543210, હાર સેટ, 80 ગ્રામ, 22K"
            </p>
            <p className="p-3 bg-gradient-to-r from-amber-50 to-yellow-50 rounded-lg border border-amber-200 text-amber-900">
              "Customer Ramesh Patel, phone 9876543210, necklace set 80 grams 22 karat gold"
            </p>
          </div>
        </Card>

        {/* Configuration Notice */}
        <Card className="p-6 bg-gradient-to-br from-yellow-50 to-amber-100 border-2 border-yellow-300 shadow-xl">
          <h3 className="font-bold mb-2 text-yellow-900 flex items-center gap-2">
            <Settings className="h-5 w-5" />
            AI Configuration Required
          </h3>
          <p className="text-sm text-yellow-800 mb-3">
            To enable voice entry, configure your preferred AI providers in Settings:
          </p>
          <ul className="text-sm text-yellow-800 space-y-1 mb-4">
            <li>• Speech-to-Text: OpenAI Whisper, Google Speech, ElevenLabs</li>
            <li>• Data Extraction: Claude, GPT-4, Gemini</li>
          </ul>
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate('/orders/settings')}
            className="border-yellow-400 text-yellow-800 hover:bg-yellow-50"
          >
            <Settings className="h-4 w-4 mr-2" />
            Configure AI Settings
          </Button>
        </Card>

        {/* Fallback Button */}
        <Button
          variant="outline"
          className="w-full border-amber-300 text-amber-700 hover:bg-amber-50 font-semibold"
          onClick={() => navigate('/orders/new')}
        >
          Use Manual Entry Instead
        </Button>
      </div>
    </div>
  );
};

export default VoiceOrderEntry;
