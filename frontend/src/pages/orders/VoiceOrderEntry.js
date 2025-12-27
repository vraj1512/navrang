import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { ArrowLeft, Mic, StopCircle, Settings } from 'lucide-react';
import { toast } from 'sonner';

/**
 * 🎤 VOICE ORDER ENTRY - AI-Powered Speech-to-Order
 *
 * PHASE 2 IMPLEMENTATION (Placeholder for now)
 * Will integrate:
 * - OpenAI Whisper / Google Speech-to-Text / ElevenLabs
 * - Claude / GPT-4 / Gemini for data extraction
 * - Gujarati language support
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
    <div className="min-h-screen bg-gradient-to-br from-purple-50 to-pink-50 dark:from-purple-900/20 dark:to-pink-900/20 pb-20">
      {/* Header */}
      <div className="bg-white dark:bg-gray-800 shadow-lg sticky top-0 z-10 p-4">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="sm" onClick={() => navigate('/orders/dashboard')}>
              <ArrowLeft className="h-5 w-5" />
            </Button>
            <div>
              <h1 className="text-xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <Mic className="h-5 w-5 text-purple-500" />
                Voice Order Entry
              </h1>
              <p className="text-xs text-gray-500">Speak in Gujarati or English</p>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={() => navigate('/orders/settings')}>
            <Settings className="h-4 w-4" />
          </Button>
        </div>
        <Badge variant="secondary" className="text-xs">
          🚧 Phase 2: AI Integration Coming Soon
        </Badge>
      </div>

      <div className="p-4 space-y-6">
        {/* Recording Interface */}
        <Card className="p-8">
          <div className="text-center">
            <div className="mb-6">
              {isRecording ? (
                <div className="inline-flex items-center justify-center w-32 h-32 bg-red-500 rounded-full animate-pulse">
                  <Mic className="h-16 w-16 text-white" />
                </div>
              ) : (
                <div className="inline-flex items-center justify-center w-32 h-32 bg-gradient-to-br from-purple-500 to-pink-500 rounded-full">
                  <Mic className="h-16 w-16 text-white" />
                </div>
              )}
            </div>

            <h2 className="text-2xl font-bold mb-2">
              {isRecording ? 'Recording...' : 'Tap to Start Recording'}
            </h2>
            <p className="text-gray-600 dark:text-gray-400 mb-6">
              {isRecording
                ? 'Speak clearly about the order details'
                : 'Speak naturally in Gujarati or English'}
            </p>

            {!isRecording ? (
              <Button
                size="lg"
                onClick={handleStartRecording}
                className="bg-gradient-to-r from-purple-500 to-pink-500 hover:from-purple-600 hover:to-pink-600 text-white px-8"
              >
                <Mic className="h-5 w-5 mr-2" />
                Start Recording
              </Button>
            ) : (
              <Button
                size="lg"
                variant="destructive"
                onClick={handleStopRecording}
                className="px-8"
              >
                <StopCircle className="h-5 w-5 mr-2" />
                Stop Recording
              </Button>
            )}
          </div>
        </Card>

        {/* Transcript Preview */}
        {transcript && (
          <Card className="p-6">
            <h3 className="font-bold mb-3">Transcript:</h3>
            <p className="text-gray-700 dark:text-gray-300">{transcript}</p>
          </Card>
        )}

        {/* Instructions */}
        <Card className="p-6 bg-blue-50 dark:bg-blue-900/20">
          <h3 className="font-bold mb-3 text-blue-900 dark:text-blue-100">How it works:</h3>
          <ol className="list-decimal list-inside space-y-2 text-sm text-blue-800 dark:text-blue-200">
            <li>Tap "Start Recording" and speak about the order</li>
            <li>Mention customer name, phone, item type, weight, purity</li>
            <li>AI will extract order details automatically</li>
            <li>Review and confirm extracted data</li>
            <li>Order created instantly!</li>
          </ol>
        </Card>

        {/* Example Prompts */}
        <Card className="p-6">
          <h3 className="font-bold mb-3">Example voice inputs:</h3>
          <div className="space-y-2 text-sm text-gray-700 dark:text-gray-300">
            <p className="p-2 bg-gray-100 dark:bg-gray-800 rounded">"રમેશભાઈ પટેલ, 9876543210, હાર સેટ, 80 ગ્રામ, 22K"</p>
            <p className="p-2 bg-gray-100 dark:bg-gray-800 rounded">"Customer Ramesh Patel, phone 9876543210, necklace set 80 grams 22 karat gold"</p>
          </div>
        </Card>

        {/* Configuration Notice */}
        <Card className="p-6 bg-yellow-50 dark:bg-yellow-900/20">
          <h3 className="font-bold mb-2 text-yellow-900 dark:text-yellow-100">⚙️ AI Configuration Required</h3>
          <p className="text-sm text-yellow-800 dark:text-yellow-200 mb-3">
            To enable voice entry, configure your preferred AI providers in Settings:
          </p>
          <ul className="text-sm text-yellow-800 dark:text-yellow-200 space-y-1">
            <li>• Speech-to-Text: OpenAI Whisper, Google Speech, ElevenLabs</li>
            <li>• Data Extraction: Claude, GPT-4, Gemini</li>
          </ul>
          <Button
            variant="outline"
            size="sm"
            className="mt-4"
            onClick={() => navigate('/orders/settings')}
          >
            <Settings className="h-4 w-4 mr-2" />
            Configure AI Settings
          </Button>
        </Card>

        {/* Fallback Button */}
        <Button
          variant="outline"
          className="w-full"
          onClick={() => navigate('/orders/new')}
        >
          Use Manual Entry Instead
        </Button>
      </div>
    </div>
  );
};

export default VoiceOrderEntry;
