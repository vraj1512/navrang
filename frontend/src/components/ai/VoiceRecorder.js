import React, { useState, useRef, useEffect } from 'react';
import { toast } from 'sonner';
import apiClient from '../../utils/api';
import { Mic, StopCircle, Loader2, Volume2 } from 'lucide-react';
import { Button } from '../ui/button';
import { Card } from '../ui/card';

/**
 * 🎙️ VOICE RECORDER - Phase 13 AI Voice Order Entry
 *
 * Records audio and extracts order data using AI (OpenAI Whisper or Google Speech-to-Text)
 *
 * Features:
 * - Voice recording with MediaRecorder API
 * - Multi-language support (Gujarati, Hindi, English)
 * - Real-time transcription display
 * - Intelligent data extraction
 * - Auto-fill order form with extracted data
 */
export default function VoiceRecorder({ onExtract, language = 'gujarati' }) {
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [transcription, setTranscription] = useState('');
  const [recordingTime, setRecordingTime] = useState(0);

  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const timerRef = useRef(null);

  // Unmount cleanup: the recording timer is only cleared in MediaRecorder.onstop, so
  // navigating away mid-recording left the interval running (leak + setState-after-unmount).
  // Also release the microphone so the browser's recording indicator turns off.
  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== 'inactive') {
        try { recorder.stop(); } catch { /* already stopped */ }
      }
      recorder?.stream?.getTracks?.().forEach(track => track.stop());
    };
  }, []);

  // Start recording
  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          sampleRate: 44100
        }
      });

      const mediaRecorder = new MediaRecorder(stream, {
        mimeType: MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : 'audio/mp4'
      });

      audioChunksRef.current = [];

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      mediaRecorder.onstop = async () => {
        const audioBlob = new Blob(audioChunksRef.current, {
          type: 'audio/webm'
        });
        await uploadAndExtract(audioBlob);

        // Stop all tracks
        stream.getTracks().forEach(track => track.stop());

        // Reset timer
        clearInterval(timerRef.current);
        setRecordingTime(0);
      };

      mediaRecorder.start(1000); // Collect data every second
      mediaRecorderRef.current = mediaRecorder;
      setIsRecording(true);
      setTranscription('');

      // Start timer
      timerRef.current = setInterval(() => {
        setRecordingTime(prev => prev + 1);
      }, 1000);

      toast.success('🎙️ Recording started...', {
        description: `Speak in ${language === 'gujarati' ? 'Gujarati' : language === 'hindi' ? 'Hindi' : 'English'}`
      });
    } catch (error) {
      console.error('Microphone error:', error);
      toast.error('Microphone access denied', {
        description: 'Please allow microphone access to use voice recording'
      });
    }
  };

  // Stop recording
  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      setIsPaused(false);
      toast.info('⏸️ Processing audio with AI...');
    }
  };

  // Pause/Resume recording
  const togglePause = () => {
    if (!mediaRecorderRef.current) return;

    if (isPaused) {
      mediaRecorderRef.current.resume();
      setIsPaused(false);
      toast.info('▶️ Recording resumed');
    } else {
      mediaRecorderRef.current.pause();
      setIsPaused(true);
      toast.info('⏸️ Recording paused');
    }
  };

  // Upload audio and extract order data
  const uploadAndExtract = async (audioBlob) => {
    setProcessing(true);

    const formData = new FormData();
    formData.append('audio', audioBlob, 'recording.webm');
    formData.append('language', language);

    try {
      // Call AI endpoint for full voice order extraction
      const response = await apiClient.post('/ai/voice/extract-order', formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });

      const { transcription: text, extracted_data } = response.data;

      setTranscription(text);

      // Show success with confidence score
      const confidence = extracted_data.confidence || 0;
      toast.success('✅ Order data extracted from voice!', {
        description: `Confidence: ${(confidence * 100).toFixed(0)}% | Provider: ${response.data.transcription_provider}`
      });

      // Pass extracted data to parent component
      if (onExtract) {
        onExtract(extracted_data);
      }

    } catch (error) {
      console.error('Voice extraction error:', error);
      toast.error('Failed to extract order data', {
        description: error.response?.data?.detail || 'AI processing failed'
      });
    } finally {
      setProcessing(false);
    }
  };

  // Format recording time as MM:SS
  const formatTime = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  return (
    <Card className="p-6 bg-muted border-2 border-border">
      <div className="flex flex-col items-center gap-4">
        {/* Header */}
        <div className="text-center">
          <h3 className="text-lg font-bold text-[#5C4A3F] dark:text-[#CBBBA9] flex items-center justify-center gap-2">
            <Mic className="h-5 w-5" />
            Voice Order Entry (AI)
          </h3>
          <p className="text-xs text-[#5C4A3F] dark:text-[#CBBBA9] mt-1">
            Speak order details in {language === 'gujarati' ? 'Gujarati (ગુજરાતી)' : language === 'hindi' ? 'Hindi (हिन्दी)' : 'English'}
          </p>
        </div>

        {/* Recording Timer */}
        {isRecording && (
          <div className="text-center">
            <div className={`text-3xl font-mono font-bold ${isPaused ? 'text-[#9C7530] dark:text-[#C89B4B]' : 'text-destructive'}`}>
              {formatTime(recordingTime)}
            </div>
            <div className="flex items-center justify-center gap-2 mt-1">
              {!isPaused && (
                <div className="flex gap-1">
                  <div className="w-2 h-2 bg-destructive rounded-full animate-pulse"></div>
                  <div className="w-2 h-2 bg-destructive rounded-full animate-pulse delay-75"></div>
                  <div className="w-2 h-2 bg-destructive rounded-full animate-pulse delay-150"></div>
                </div>
              )}
              <span className="text-xs text-stone-600 dark:text-stone-300">
                {isPaused ? 'Paused' : 'Recording...'}
              </span>
            </div>
          </div>
        )}

        {/* Control Buttons */}
        <div className="flex gap-3">
          {!isRecording && !processing ? (
            <Button
              onClick={startRecording}
              className="flex items-center gap-2 px-6 py-6 bg-destructive text-white shadow-lg"
            >
              <Mic className="h-6 w-6" />
              Start Voice Recording
            </Button>
          ) : isRecording ? (
            <>
              <Button
                onClick={togglePause}
                variant="outline"
                className="flex items-center gap-2 px-4 py-6 border-2 border-[#D9C9A8] dark:border-[#4A3D2A] text-[#9C7530] dark:text-[#C89B4B] hover:bg-[#E9D9B4]/40 dark:hover:bg-[#3A2F1D]"
              >
                {isPaused ? (
                  <>
                    <Volume2 className="h-5 w-5" />
                    Resume
                  </>
                ) : (
                  <>
                    <StopCircle className="h-5 w-5" />
                    Pause
                  </>
                )}
              </Button>
              <Button
                onClick={stopRecording}
                className="flex items-center gap-2 px-6 py-6 bg-primary text-white shadow-lg"
              >
                <StopCircle className="h-5 w-5" />
                Stop & Process
              </Button>
            </>
          ) : (
            <Button
              disabled
              className="flex items-center gap-2 px-6 py-6 bg-purple-400 text-white"
            >
              <Loader2 className="h-5 w-5 animate-spin" />
              Processing with AI...
            </Button>
          )}
        </div>

        {/* Transcription Display */}
        {transcription && (
          <div className="w-full mt-4 p-4 bg-white rounded-lg border-2 border-border">
            <p className="text-xs font-semibold text-[#5C4A3F] dark:text-[#CBBBA9] mb-2">📝 Transcription:</p>
            <p className="text-sm text-stone-800 dark:text-stone-100 leading-relaxed">{transcription}</p>
          </div>
        )}

        {/* Instructions */}
        {!isRecording && !processing && (
          <div className="w-full mt-2 p-3 bg-[#F1ECE3] dark:bg-[#2A231D] rounded-lg border border-border">
            <p className="text-xs text-[#5C4A3F] dark:text-[#CBBBA9] font-semibold mb-1">💡 Tips for best results:</p>
            <ul className="text-xs text-[#5C4A3F] dark:text-[#CBBBA9] space-y-1">
              <li>• Speak clearly and at normal pace</li>
              <li>• Include customer name, phone number</li>
              <li>• Mention item type, purity (22K/18K), weight</li>
              <li>• State delivery date if known</li>
              <li>• Example: "રાકેશ પટેલ, 9876543210, 22K ના 50 ગ્રામ મંગળસૂત્ર, 15 જાન્યુઆરી"</li>
            </ul>
          </div>
        )}

        {/* File size warning */}
        <p className="text-xs text-stone-500 dark:text-stone-400 text-center">
          Max recording: 10 minutes | Supported: MP3, WAV, M4A, WebM
        </p>
      </div>
    </Card>
  );
}
